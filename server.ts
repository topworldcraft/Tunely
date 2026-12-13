import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Innertube, Log, Parser, UniversalCache } from 'youtubei.js';
import type {
  HomeSection,
  HomeSectionItem,
  LyricsLine,
  LyricsPayload,
  SearchResults,
  SpotifyImportResponse,
  Track,
} from './src/types/music.ts';

dotenv.config();

// Suppress noisy YouTube.js parser introspection logs for unrecognized YouTube UI nodes (e.g. TextBadge, PlayerErrorCommand)
Log.setLevel(Log.Level.NONE);
Parser.setParserErrorHandler(() => {});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

let ytClientPromise: Promise<Innertube> | null = null;

async function getYouTubeClient(): Promise<Innertube> {
  if (!ytClientPromise) {
    ytClientPromise = Innertube.create({
      cache: new UniversalCache(false),
    }).catch((err) => {
      ytClientPromise = null;
      throw err;
    });
  }
  return ytClientPromise;
}

function upgradeThumbUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    return url
      .replace(/=w\d+-h\d+[^&?\s]*/i, '=w544-h544-l90-rj')
      .replace(/=s\d+[^&?\s]*/i, '=s544-c');
  }
  return url;
}

function pickBestThumb(thumbnails: unknown): string {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) return '';
  const sorted = [...thumbnails].sort((a: any, b: any) => (b?.width || 0) - (a?.width || 0));
  return upgradeThumbUrl(sorted[0]?.url || '');
}

function parseDurationText(text: string | undefined): number {
  if (!text) return 0;
  const parts = text.trim().split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractText(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val.toString === 'function' && val.toString() !== '[object Object]') {
    return val.toString();
  }
  if (Array.isArray(val.runs)) {
    return val.runs.map((r: any) => r.text || '').join('');
  }
  return String(val.text || '');
}

function mapSongItem(item: any): Track | null {
  const id = item?.id || item?.video_id;
  if (!id) return null;
  const title = extractText(item?.title) || extractText(item?.name) || 'Unknown Title';
  let artist = '';
  if (Array.isArray(item?.artists) && item.artists.length > 0) {
    artist = item.artists.map((a: any) => a?.name || extractText(a)).filter(Boolean).join(', ');
  } else if (Array.isArray(item?.authors) && item.authors.length > 0) {
    artist = item.authors.map((a: any) => a?.name || extractText(a)).filter(Boolean).join(', ');
  } else if (item?.short_byline) {
    artist = extractText(item.short_byline);
  } else if (item?.subtitle) {
    artist = extractText(item.subtitle).split('•')[0]?.trim() || '';
  }

  const album = item?.album?.name || extractText(item?.album) || undefined;
  const albumId = item?.album?.id || undefined;
  const artistId = item?.artists?.[0]?.channel_id || item?.authors?.[0]?.channel_id || undefined;
  const durationSec =
    Number(item?.duration?.seconds) ||
    parseDurationText(item?.duration?.text) ||
    parseDurationText(extractText(item?.fixed_columns?.[0]?.title)) ||
    0;

  const thumbnail =
    pickBestThumb(item?.thumbnails) ||
    pickBestThumb(item?.thumbnail) ||
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    id: `yt:${id}`,
    ytId: id,
    title,
    artist: artist || 'YouTube Music',
    artistId,
    album,
    albumId,
    durationSec,
    thumbnail,
    isExplicit: Boolean(
      item?.badges?.some((b: any) => JSON.stringify(b).toLowerCase().includes('explicit'))
    ),
  };
}

// Cache resolved direct audio URLs briefly (15 minutes)
interface CachedAudioSource {
  url: string;
  codec: string;
  bitrateKbps: number;
  sampleRateHz: number;
  expiresAt: number;
}
const audioSourceCache = new Map<string, CachedAudioSource>();

function normalizeQuery(str: string): string {
  return str
    .replace(/\(feat\.[^)]*\)/gi, '')
    .replace(/\[feat\.[^\]]*\]/gi, '')
    .replace(/\(official[^)]*\)/gi, '')
    .replace(/\(audio[^)]*\)/gi, '')
    .replace(/\(lyrics[^)]*\)/gi, '')
    .replace(/[-–|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function similarityScore(a: string, b: string): number {
  const wa = new Set(normalizeQuery(a).toLowerCase().split(' ').filter(Boolean));
  const wb = new Set(normalizeQuery(b).toLowerCase().split(' ').filter(Boolean));
  if (wa.size === 0 || wb.size === 0) return 0;
  let overlap = 0;
  for (const w of wa) {
    if (wb.has(w)) overlap++;
  }
  return overlap / Math.max(wa.size, wb.size);
}

function isCensoredOrAltVariant(candTitle: string, requestedTitle: string): boolean {
  const c = candTitle.toLowerCase();
  const r = requestedTitle.toLowerCase();
  const bannedTags = [
    '(clean',
    '[clean',
    'clean version',
    'clean edit',
    'radio edit',
    'censored',
    '(edited',
    '[edited',
    'kidz bop',
    'slowed',
    'reverb',
    'sped up',
    'nightcore',
    'karaoke',
    'instrumental',
    '8d audio',
  ];
  return bannedTags.some((tag) => c.includes(tag) && !r.includes(tag.replace(/[([\]]/g, '')));
}

async function resolveDirectAudioSource(
  ytId: string,
  title?: string,
  artist?: string,
  preferExplicit?: boolean
): Promise<CachedAudioSource | null> {
  const cacheKey = `${ytId}:${title || ''}:${artist || ''}:${preferExplicit ? 'exp' : 'any'}`;
  const cached = audioSourceCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  // Strategy 1: Attempt direct YouTube InnerTube audio stream (always original YouTube Music track)
  try {
    const yt = await getYouTubeClient();
    const info = await yt.getBasicInfo(ytId, { client: 'ANDROID' });
    const format = info.chooseFormat({ type: 'audio', quality: 'best' });
    if (format?.url) {
      const entry: CachedAudioSource = {
        url: format.url,
        codec: format.mime_type?.includes('opus') ? 'Opus' : 'AAC-LC',
        bitrateKbps: Math.round((format.bitrate || 160000) / 1000),
        sampleRateHz: format.audio_sample_rate ? Number(format.audio_sample_rate) : 48000,
        expiresAt: Date.now() + 15 * 60 * 1000,
      };
      audioSourceCache.set(cacheKey, entry);
      return entry;
    }
  } catch {
    // continue to Strategy 2
  }

  // Strategy 2: Resolve high-bitrate 320kbps AAC/M4A stream, strictly preferring original uncensored version
  let lookupTitle = title || '';
  let lookupArtist = artist || '';
  if (!lookupTitle) {
    try {
      const yt = await getYouTubeClient();
      const info = await yt.getBasicInfo(ytId);
      lookupTitle = info.basic_info?.title || '';
      lookupArtist = info.basic_info?.author || '';
    } catch {
      // ignore
    }
  }

  if (lookupTitle) {
    const q = normalizeQuery(`${lookupTitle} ${lookupArtist}`);
    const saavnEndpoints = [
      `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(q)}&limit=10`,
      `https://saavn.dev/api/search/songs?query=${encodeURIComponent(q)}&limit=10`,
    ];

    for (const endpoint of saavnEndpoints) {
      try {
        const res = await fetch(endpoint, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) continue;
        const json: any = await res.json();
        const results: any[] = json?.data?.results || [];

        interface ScoredCandidate {
          url: string;
          isExp: boolean;
          score: number;
        }
        const scored: ScoredCandidate[] = [];

        for (const candidate of results.slice(0, 10)) {
          const candName = String(candidate?.name || '')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"');
          if (isCensoredOrAltVariant(candName, lookupTitle)) continue;

          const candArtists = String(
            candidate?.primaryArtists ||
              candidate?.artists?.primary?.map((a: any) => a.name).join(', ') ||
              ''
          );
          const titleScore = similarityScore(lookupTitle, candName);
          const artistScore = lookupArtist ? similarityScore(lookupArtist, candArtists) : 0.5;
          if (titleScore < 0.48 || (lookupArtist && artistScore < 0.2)) continue;

          const urls: any[] = candidate?.downloadUrl || [];
          const best = urls[urls.length - 1];
          const streamUrl = best?.link || best?.url;
          if (!streamUrl) continue;

          const isExp =
            candidate?.explicitContent === 1 ||
            candidate?.explicitContent === '1' ||
            candidate?.explicitContent === true;

          // Always prioritize explicit/original tracks above clean/censored duplicates
          const score = titleScore * 10 + artistScore * 5 + (isExp ? 100 : 0);
          scored.push({ url: streamUrl, isExp, score });
        }

        scored.sort((a, b) => b.score - a.score);
        const top = scored[0];
        if (top) {
          // If track is known explicit and CDN only returned censored (exp=0), fall back to original YouTube Music track
          if (preferExplicit && !top.isExp) {
            return null;
          }
          const entry: CachedAudioSource = {
            url: top.url,
            codec: 'AAC-LC 320',
            bitrateKbps: 320,
            sampleRateHz: 48000,
            expiresAt: Date.now() + 25 * 60 * 1000,
          };
          audioSourceCache.set(cacheKey, entry);
          return entry;
        }
      } catch {
        // try next endpoint
      }
    }
  }

  return null;
}

// Parse standard [mm:ss.xx] LRC format
function parseLrcText(lrc: string): LyricsLine[] {
  const rawLines = lrc.split('\n');
  const parsed: LyricsLine[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const raw of rawLines) {
    const matches = [...raw.matchAll(tagRegex)];
    if (matches.length === 0) continue;
    const text = raw.replace(tagRegex, '').trim();
    for (const m of matches) {
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      const msPart = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
      const time = mins * 60 + secs + msPart / 1000;
      parsed.push({ time, duration: 4, text: text || '♪' });
    }
  }

  parsed.sort((a, b) => a.time - b.time);
  for (let i = 0; i < parsed.length - 1; i++) {
    parsed[i].duration = Math.max(0.8, parsed[i + 1].time - parsed[i].time);
  }
  return parsed;
}

function parseTtmlTimestamp(ts: string): number {
  const clean = ts.trim();
  if (!clean) return 0;
  if (/^\d+(\.\d+)?$/.test(clean)) return Number(clean);
  if (clean.endsWith('s')) return Number(clean.slice(0, -1)) || 0;
  const parts = clean.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(parts[0]) || 0;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

// Parse Apple Music / BetterLyrics / lrc.red TTML preserving exact word boundaries vs intra-word syllables
function parseTtmlLyrics(ttml: string, source: string): LyricsPayload | null {
  if (!ttml || !ttml.includes('<p')) return null;
  const isWordTiming = /itunes:timing="Word"/i.test(ttml) || /<span[^>]+begin=/i.test(ttml);
  const pRegex = /<p([^>]*)>([\s\S]*?)<\/p>/gi;
  const lines: LyricsLine[] = [];

  for (const pMatch of ttml.matchAll(pRegex)) {
    const pAttrs = pMatch[1] || '';
    const pBody = pMatch[2] || '';
    const beginMatch = pAttrs.match(/begin="([^"]+)"/i);
    const endMatch = pAttrs.match(/end="([^"]+)"/i);
    const isBgLine = /ttm:role="x-bg"/i.test(pAttrs);

    const lineTime = beginMatch ? parseTtmlTimestamp(beginMatch[1]) : 0;
    const lineEnd = endMatch ? parseTtmlTimestamp(endMatch[1]) : lineTime + 3.5;
    const lineDuration = Math.max(0.4, lineEnd - lineTime);

    const spanRegex = /<span([^>]*)>([\s\S]*?)<\/span>(\s*)/gi;
    const words: LyricsLine['words'] = [];

    for (const sMatch of pBody.matchAll(spanRegex)) {
      const sAttrs = sMatch[1] || '';
      const rawInner = decodeXmlEntities(sMatch[2].replace(/<[^>]+>/g, ''));
      const trailingSpace = sMatch[3] && sMatch[3].length > 0 ? ' ' : '';
      const sBegin = sAttrs.match(/begin="([^"]+)"/i);
      const sEnd = sAttrs.match(/end="([^"]+)"/i);
      const isBgWord = isBgLine || /ttm:role="x-bg"/i.test(sAttrs);

      if (!rawInner) continue;
      const wTime = sBegin ? parseTtmlTimestamp(sBegin[1]) : lineTime;
      const wEnd = sEnd ? parseTtmlTimestamp(sEnd[1]) : wTime + 0.35;
      words.push({
        time: wTime,
        duration: Math.max(0.06, wEnd - wTime),
        text: rawInner + trailingSpace,
        isBackground: isBgWord,
      });
    }

    const plainText = decodeXmlEntities(pBody.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!plainText && words.length === 0) continue;

    lines.push({
      time: lineTime,
      duration: lineDuration,
      text: plainText || words.map((w) => w.text).join('').trim(),
      words: words.length > 0 ? words : undefined,
      isBackground: isBgLine,
    });
  }

  if (lines.length === 0) return null;
  lines.sort((a, b) => a.time - b.time);
  return {
    mode: isWordTiming && lines.some((l) => l.words && l.words.length > 0) ? 'word' : 'line',
    source,
    lines,
  };
}

async function fetchSyncedLyrics(
  title: string,
  artist: string,
  album?: string,
  duration?: number,
  ytId?: string,
  isrc?: string
): Promise<LyricsPayload> {
  const cleanTitle = normalizeQuery(title);
  const cleanArtist = normalizeQuery(artist.split(',')[0] || artist);

  // 1. BetterLyrics API (Apple Music Word-Synced TTML)
  try {
    const blParams = new URLSearchParams({
      s: cleanTitle || title,
      a: cleanArtist || artist,
    });
    if (album) blParams.set('al', album);
    if (duration && duration > 0) blParams.set('d', String(Math.round(duration)));
    const blRes = await fetch(`https://lyrics-api.boidu.dev/getLyrics?${blParams.toString()}`, {
      headers: { 'User-Agent': 'Tunely/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (blRes.ok) {
      const blJson: any = await blRes.json();
      if (blJson?.ttml) {
        const parsed = parseTtmlLyrics(blJson.ttml, 'BetterLyrics');
        if (parsed && parsed.mode === 'word') return parsed;
      }
    }
  } catch {
    // continue cascade
  }

  // 2. LyricsPlus (Binimum / YouLyPlus network — aggregates Apple, lrc.red, Musixmatch, Spotify)
  const lpMirrors = [
    'https://lyricsplus.binimum.org',
    'https://lyricsplus.atomix.one',
    'https://lyricsplus-seven.vercel.app',
  ];

  for (const base of lpMirrors) {
    try {
      const params = new URLSearchParams({
        title: cleanTitle || title,
        artist: cleanArtist || artist,
        source: 'apple,musixmatch,spotify,lyricsplus',
      });
      if (album) params.set('album', album);
      if (duration && duration > 0) params.set('duration', String(Math.round(duration)));
      if (isrc) params.set('isrc', isrc);

      const res = await fetch(`${base}/v2/lyrics/get?${params.toString()}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data: any = await res.json();
      if (Array.isArray(data?.lyrics) && data.lyrics.length > 0) {
        const isWord = String(data.type || '').toLowerCase() === 'word';
        const lines: LyricsLine[] = data.lyrics.map((l: any) => {
          const lineTime = (Number(l.time) || 0) / 1000;
          const lineDur = (Number(l.duration) || 3000) / 1000;
          const words = Array.isArray(l.syllabus)
            ? l.syllabus.map((w: any) => ({
                time: (Number(w.time) || 0) / 1000,
                duration: Math.max(0.06, (Number(w.duration) || 300) / 1000),
                text: String(w.text || ''),
                isBackground: Boolean(w.isBackground),
              }))
            : undefined;
          return {
            time: lineTime,
            duration: lineDur,
            text: String(l.text || ''),
            words,
            isBackground: Boolean(l.isBackground),
          };
        });
        return {
          mode: isWord ? 'word' : 'line',
          source: data?.metadata?.sourceUrl?.includes('lrc.red') ? 'LyricsPlus · lrc.red' : 'LyricsPlus',
          lines,
        };
      }
    } catch {
      // try next mirror
    }
  }

  // 3. lrc.red direct ISRC TTML lookup
  if (isrc) {
    try {
      const lrcRedRes = await fetch(`https://lrc.red/s/${encodeURIComponent(isrc)}.ttml`, {
        headers: { 'User-Agent': 'Tunely/1.0' },
        signal: AbortSignal.timeout(3500),
      });
      if (lrcRedRes.ok) {
        const ttml = await lrcRedRes.text();
        const parsed = parseTtmlLyrics(ttml, 'lrc.red');
        if (parsed) return parsed;
      }
    } catch {
      // continue
    }
  }

  // 4. BiniLyrics direct endpoint
  try {
    const biniRes = await fetch(
      `https://lyrics-api.binimum.org/getLyrics?track=${encodeURIComponent(cleanTitle || title)}&artist=${encodeURIComponent(cleanArtist || artist)}`,
      { headers: { 'User-Agent': 'Tunely/1.0' }, signal: AbortSignal.timeout(3500) }
    );
    if (biniRes.ok && biniRes.headers.get('content-type')?.includes('json')) {
      const biniJson: any = await biniRes.json();
      if (biniJson?.ttml) {
        const parsed = parseTtmlLyrics(biniJson.ttml, 'BiniLyrics');
        if (parsed) return parsed;
      }
    }
  } catch {
    // continue
  }

  // 5. SimpMusic & Unison (Video ID synced lyrics)
  if (ytId) {
    for (const [srcName, url] of [
      ['SimpMusic', `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(ytId)}`],
      ['Unison', `https://unison.betterlyrics.org/api/lyrics?videoId=${encodeURIComponent(ytId)}`],
    ] as const) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'SimpMusic/1.0' },
          signal: AbortSignal.timeout(3500),
        });
        if (!res.ok || !res.headers.get('content-type')?.includes('json')) continue;
        const json: any = await res.json();
        const lrcStr = json?.data?.[0]?.syncedLyrics || json?.syncedLyrics || json?.lrc;
        if (typeof lrcStr === 'string' && lrcStr.trim()) {
          const lines = parseLrcText(lrcStr);
          if (lines.length > 0) return { mode: 'line', source: srcName, lines };
        }
        if (typeof json?.ttml === 'string') {
          const parsed = parseTtmlLyrics(json.ttml, srcName);
          if (parsed) return parsed;
        }
      } catch {
        // continue
      }
    }
  }

  // 6. LRCLIB
  try {
    const params = new URLSearchParams({
      track_name: cleanTitle || title,
      artist_name: cleanArtist || artist,
    });
    if (album) params.set('album_name', album);
    if (duration && duration > 0) params.set('duration', String(Math.round(duration)));

    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      signal: AbortSignal.timeout(4000),
    });

    let item: any = res.ok ? await res.json() : null;
    if (!item || (!item.syncedLyrics && !item.plainLyrics)) {
      const searchRes = await fetch(
        `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (searchRes.ok) {
        const arr: any[] = await searchRes.json();
        item = arr.find((x) => x.syncedLyrics) || arr[0] || null;
      }
    }

    if (item?.syncedLyrics) {
      const lines = parseLrcText(item.syncedLyrics);
      if (lines.length > 0) {
        return { mode: 'line', source: 'LRCLIB', lines };
      }
    }
    if (item?.plainLyrics) {
      const lines: LyricsLine[] = String(item.plainLyrics)
        .split('\n')
        .filter((s) => s.trim())
        .map((text, idx) => ({ time: idx * 3, duration: 3, text: text.trim() }));
      return { mode: 'plain', source: 'LRCLIB', lines };
    }
  } catch {
    // continue
  }

  // 7. KuGou synced LRC fallback
  try {
    const kgSearch = await fetch(
      `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}&page=1&pagesize=3`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (kgSearch.ok) {
      const kgJson: any = await kgSearch.json();
      const match = (kgJson?.data?.info || []).find(
        (s: any) => similarityScore(cleanTitle, String(s?.songname || '')) >= 0.5
      );
      if (match?.hash) {
        const durMs = (Number(match.duration) || duration || 180) * 1000;
        const candRes = await fetch(
          `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(cleanTitle)}&duration=${durMs}&hash=${match.hash}`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (candRes.ok) {
          const candJson: any = await candRes.json();
          const cand = candJson?.candidates?.[0];
          if (cand?.id && cand?.accesskey) {
            const dlRes = await fetch(
              `https://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=lrc`,
              { signal: AbortSignal.timeout(4000) }
            );
            if (dlRes.ok) {
              const dlJson: any = await dlRes.json();
              const lrcStr = dlJson?.content
                ? Buffer.from(dlJson.content, 'base64').toString('utf8')
                : '';
              const lines = parseLrcText(lrcStr);
              if (lines.length > 2) {
                return { mode: 'line', source: 'KuGou', lines };
              }
            }
          }
        }
      }
    }
  } catch {
    // continue
  }

  // 8. Megalobiz LRC fallback
  try {
    const mbRes = await fetch(
      `https://www.megalobiz.com/search/all?qry=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(3500) }
    );
    if (mbRes.ok) {
      const html = await mbRes.text();
      const linkMatch = html.match(/href="(\/lrc\/maker\/[^"]+)"/i);
      if (linkMatch) {
        const lrcPage = await fetch(`https://www.megalobiz.com${linkMatch[1]}`, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(3500),
        });
        if (lrcPage.ok) {
          const pageHtml = await lrcPage.text();
          const lrcSpan = pageHtml.match(/<span id="lrc_[^"]+"[^>]*>([\s\S]*?)<\/span>/i);
          if (lrcSpan) {
            const rawLrc = decodeXmlEntities(lrcSpan[1].replace(/<br\s*\/?>/gi, '\n'));
            const lines = parseLrcText(rawLrc);
            if (lines.length > 0) return { mode: 'line', source: 'Megalobiz', lines };
          }
        }
      }
    }
  } catch {
    // continue
  }

  // 9. Genius plain lyrics fallback
  try {
    const gSearch = await fetch(
      `https://genius.com/api/search/multi?per_page=3&q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (gSearch.ok) {
      const gJson: any = await gSearch.json();
      const hit = gJson?.response?.sections
        ?.flatMap((s: any) => s.hits || [])
        ?.find((h: any) => h.type === 'song')?.result;
      if (hit?.url) {
        const pageRes = await fetch(hit.url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(4000),
        });
        if (pageRes.ok) {
          const pageHtml = await pageRes.text();
          const blocks = [...pageHtml.matchAll(/<div[^>]*data-lyrics-container="true"[^>]*>([\s\S]*?)<\/div>/gi)];
          if (blocks.length > 0) {
            const plain = blocks
              .map((b) => decodeXmlEntities(b[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')))
              .join('\n')
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
            if (plain.length > 0) {
              return {
                mode: 'plain',
                source: 'Genius',
                lines: plain.map((text, idx) => ({ time: idx * 3, duration: 3, text })),
              };
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }

  return { mode: 'none', source: 'None', lines: [] };
}

// Parse Spotify playlist/album/track with unlimited pagination
function parseSpotifyUri(input: string): { kind: 'playlist' | 'album' | 'track'; id: string } | null {
  const trimmed = input.trim();
  const uriMatch = trimmed.match(/spotify:(playlist|album|track):([a-zA-Z0-9]+)/);
  if (uriMatch) {
    return { kind: uriMatch[1] as 'playlist' | 'album' | 'track', id: uriMatch[2] };
  }
  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track)\/([a-zA-Z0-9]+)/);
  if (urlMatch) {
    return { kind: urlMatch[1] as 'playlist' | 'album' | 'track', id: urlMatch[2] };
  }
  return null;
}

async function getSpotifyEmbedSession(kind: string, id: string): Promise<{ token: string | null; entity: any }> {
  const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Spotify returned HTTP ${res.status}`);
  }
  const html = await res.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/);
  if (!match) {
    throw new Error('Could not parse Spotify playlist metadata');
  }
  const data = JSON.parse(match[1]);
  const token = data?.props?.pageProps?.state?.settings?.session?.accessToken || null;
  const entity = data?.props?.pageProps?.state?.data?.entity || null;
  return { token, entity };
}

function mapPathfinderItem(node: any): Track | null {
  const data = node?.itemV2?.data;
  if (!data || data.__typename !== 'Track') return null;
  const uri: string = data.uri || '';
  const spotifyId = uri.split(':').pop() || undefined;
  const title = data.name || 'Unknown Track';
  const artists =
    data.artists?.items
      ?.map((a: any) => a?.profile?.name)
      .filter(Boolean)
      .join(', ') || 'Unknown Artist';
  const album = data.albumOfTrack?.name || undefined;
  const sources: any[] = data.albumOfTrack?.coverArt?.sources || [];
  const bestCover = [...sources].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || '';
  const durationSec = Math.round((Number(data.trackDuration?.totalMilliseconds) || 0) / 1000);

  return {
    id: spotifyId ? `sp:${spotifyId}` : `sp:${title}-${artists}`,
    spotifyId,
    title,
    artist: artists,
    album,
    durationSec,
    thumbnail: bestCover,
    isExplicit: data.contentRating?.label === 'EXPLICIT',
  };
}

async function importSpotifyUrl(rawUrl: string): Promise<SpotifyImportResponse> {
  const parsed = parseSpotifyUri(rawUrl);
  if (!parsed) {
    throw new Error('Invalid Spotify URL. Paste a public playlist, album, or track link.');
  }

  const { token, entity } = await getSpotifyEmbedSession(parsed.kind, parsed.id);

  if (parsed.kind === 'track') {
    const title = entity?.name || entity?.title || 'Track';
    const artist =
      entity?.artists?.map((a: any) => a.name).join(', ') || entity?.subtitle || 'Unknown Artist';
    const thumb = entity?.coverArt?.sources?.[0]?.url || entity?.visualIdentity?.image?.[0]?.url || '';
    const track: Track = {
      id: `sp:${parsed.id}`,
      spotifyId: parsed.id,
      title,
      artist,
      durationSec: Math.round((Number(entity?.duration) || 0) / 1000),
      thumbnail: thumb,
    };
    return {
      name: `${title} — Radio`,
      description: `Imported Spotify track`,
      spotifyPlaylistId: parsed.id,
      sourceUrl: rawUrl,
      totalCount: 1,
      tracks: [track],
    };
  }

  if (parsed.kind === 'playlist' && token) {
    const fetchPage = async (offset: number, limit = 100) => {
      const res = await fetch('https://api-partner.spotify.com/pathfinder/v1/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0',
        },
        body: JSON.stringify({
          variables: {
            uri: `spotify:playlist:${parsed.id}`,
            offset,
            limit,
            enableWatchFeedEntrypoint: false,
          },
          operationName: 'fetchPlaylist',
          extensions: {
            persistedQuery: {
              version: 1,
              sha256Hash: '7982b11e21535cd2594badc40030b745671b61a1fa66766e569d45e6364f3422',
            },
          },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`Pathfinder HTTP ${res.status}`);
      return res.json();
    };

    try {
      const firstPage: any = await fetchPage(0, 100);
      const playlistV2 = firstPage?.data?.playlistV2;
      const totalCount = Number(playlistV2?.content?.totalCount || 0);
      const allTracks: Track[] = [];
      for (const item of playlistV2?.content?.items || []) {
        const mapped = mapPathfinderItem(item);
        if (mapped) allTracks.push(mapped);
      }

      // Fetch remaining pages in parallel chunks of 5 (no track limit)
      const offsets: number[] = [];
      for (let off = 100; off < totalCount; off += 100) {
        offsets.push(off);
      }
      for (let i = 0; i < offsets.length; i += 5) {
        const chunk = offsets.slice(i, i + 5);
        const pages = await Promise.all(chunk.map((off) => fetchPage(off, 100).catch(() => null)));
        for (const p of pages) {
          const items = p?.data?.playlistV2?.content?.items || [];
          for (const item of items) {
            const mapped = mapPathfinderItem(item);
            if (mapped) allTracks.push(mapped);
          }
        }
      }

      if (allTracks.length > 0) {
        return {
          name: playlistV2?.name || entity?.name || 'Imported Spotify Playlist',
          description: playlistV2?.description || '',
          spotifyPlaylistId: parsed.id,
          sourceUrl: `https://open.spotify.com/playlist/${parsed.id}`,
          totalCount: allTracks.length,
          tracks: allTracks,
        };
      }
    } catch {
      // Fallback to embed trackList below
    }
  }

  // Fallback to embed entity trackList (up to 100 items)
  const fallbackList: any[] = entity?.trackList || [];
  const defaultCover = entity?.coverArt?.sources?.[0]?.url || '';
  const tracks: Track[] = fallbackList.map((t, idx) => {
    const spId = String(t?.uri || '').split(':').pop() || `${parsed.id}-${idx}`;
    return {
      id: `sp:${spId}`,
      spotifyId: spId,
      title: t?.title || 'Unknown Track',
      artist: t?.subtitle || 'Unknown Artist',
      durationSec: Math.round((Number(t?.duration) || 0) / 1000),
      thumbnail: defaultCover,
      isExplicit: Boolean(t?.isExplicit),
    };
  });

  if (tracks.length === 0) {
    throw new Error('No tracks found. Make sure the Spotify playlist is public.');
  }

  return {
    name: entity?.name || entity?.title || 'Spotify Playlist',
    description: entity?.subtitle || '',
    spotifyPlaylistId: parsed.id,
    sourceUrl: rawUrl,
    totalCount: tracks.length,
    tracks,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Home & Explore Feed from YouTube Music
  app.get('/api/yt/home', async (_req, res) => {
    try {
      const yt = await getYouTubeClient();
      const [homeFeed, exploreFeed] = await Promise.all([
        yt.music.getHomeFeed().catch(() => null),
        yt.music.getExplore().catch(() => null),
      ]);

      const sections: HomeSection[] = [];
      const rawSections = [
        ...((homeFeed as any)?.sections || []),
        ...((exploreFeed as any)?.sections || []),
      ];

      for (let i = 0; i < rawSections.length; i++) {
        const sec = rawSections[i];
        const title = extractText(sec?.header?.title);
        const contents: any[] = sec?.contents || [];
        if (!title || contents.length === 0) continue;

        const items: HomeSectionItem[] = [];
        for (const item of contents.slice(0, 18)) {
          const id = item?.id || item?.video_id;
          const itemTitle = extractText(item?.title) || extractText(item?.name);
          if (!id || !itemTitle) continue;

          const thumb =
            pickBestThumb(item?.thumbnails) ||
            pickBestThumb(item?.thumbnail) ||
            (item?.item_type === 'song' || item?.type === 'MusicResponsiveListItem'
              ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
              : '');

          let itemType: HomeSectionItem['type'] = 'playlist';
          if (item?.item_type === 'song' || item?.type === 'MusicResponsiveListItem' || item?.duration) {
            itemType = 'song';
          } else if (item?.item_type === 'album' || String(id).startsWith('MPRE')) {
            itemType = 'album';
          } else if (item?.item_type === 'artist' || String(id).startsWith('UC')) {
            itemType = 'artist';
          }

          let subtitle = '';
          if (Array.isArray(item?.artists) && item.artists.length > 0) {
            subtitle = item.artists.map((a: any) => a?.name).filter(Boolean).join(', ');
          } else {
            subtitle = extractText(item?.subtitle) || 'Tunely Curated';
          }

          items.push({
            id,
            type: itemType,
            title: itemTitle,
            subtitle,
            thumbnail: thumb,
            durationSec: Number(item?.duration?.seconds) || undefined,
          });
        }

        if (items.length > 0) {
          sections.push({
            id: `sec-${i}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            title,
            items,
          });
        }
      }

      res.json({ sections });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load YouTube Music home feed' });
    }
  });

  // 2. YouTube Music Categorized Search
  app.get('/api/yt/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        return res.json({ songs: [], albums: [], artists: [], playlists: [] } satisfies SearchResults);
      }

      const yt = await getYouTubeClient();
      const [songSearch, allSearch] = await Promise.all([
        yt.music.search(q, { type: 'song' }).catch(() => null),
        yt.music.search(q).catch(() => null),
      ]);

      const songs: Track[] = [];
      const seenSongIds = new Set<string>();
      for (const item of (songSearch as any)?.songs?.contents || []) {
        const mapped = mapSongItem(item);
        if (mapped?.ytId && !seenSongIds.has(mapped.ytId)) {
          seenSongIds.add(mapped.ytId);
          songs.push(mapped);
        }
      }

      const albums: HomeSectionItem[] = [];
      const artists: HomeSectionItem[] = [];
      const playlists: HomeSectionItem[] = [];

      for (const shelf of (allSearch as any)?.contents || []) {
        for (const item of shelf?.contents || []) {
          const id = item?.id || item?.video_id;
          const title = extractText(item?.title) || extractText(item?.name);
          if (!id || !title) continue;
          const thumb = pickBestThumb(item?.thumbnails) || pickBestThumb(item?.thumbnail);
          const subtitle =
            item?.artists?.map((a: any) => a.name).join(', ') || extractText(item?.subtitle) || '';

          if (item?.item_type === 'song' && !seenSongIds.has(id)) {
            const mapped = mapSongItem(item);
            if (mapped) {
              seenSongIds.add(id);
              songs.push(mapped);
            }
          } else if (item?.item_type === 'album' || String(id).startsWith('MPRE')) {
            if (!albums.some((a) => a.id === id)) {
              albums.push({ id, type: 'album', title, subtitle, thumbnail: thumb });
            }
          } else if (item?.item_type === 'artist' || String(id).startsWith('UC')) {
            if (!artists.some((a) => a.id === id)) {
              artists.push({ id, type: 'artist', title, subtitle: subtitle || 'Artist', thumbnail: thumb });
            }
          } else if (item?.item_type === 'playlist' || String(id).startsWith('VL') || String(id).startsWith('PL')) {
            if (!playlists.some((p) => p.id === id)) {
              playlists.push({ id, type: 'playlist', title, subtitle, thumbnail: thumb });
            }
          }
        }
      }

      res.json({
        songs: songs.slice(0, 30),
        albums: albums.slice(0, 12),
        artists: artists.slice(0, 10),
        playlists: playlists.slice(0, 12),
      } satisfies SearchResults);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Search failed' });
    }
  });

  // 3. YouTube Music Album / Playlist / Artist Detail
  app.get('/api/yt/collection', async (req, res) => {
    try {
      const id = String(req.query.id || '').trim();
      const type = String(req.query.type || 'playlist');
      if (!id) return res.status(400).json({ error: 'Missing id' });

      const yt = await getYouTubeClient();
      if (type === 'album') {
        const album: any = await yt.music.getAlbum(id);
        const title = extractText(album?.header?.title) || 'Album';
        const subtitle = extractText(album?.header?.subtitle) || '';
        const cover = pickBestThumb(album?.header?.thumbnails) || pickBestThumb(album?.header?.thumbnail?.contents);
        const tracks: Track[] = [];
        for (const item of album?.contents || []) {
          const mapped = mapSongItem(item);
          if (mapped) {
            if (!mapped.thumbnail && cover) mapped.thumbnail = cover;
            if (!mapped.album) mapped.album = title;
            if (!mapped.artist || mapped.artist === 'YouTube Music') {
              mapped.artist = subtitle.split('•')[1]?.trim() || subtitle || 'Artist';
            }
            tracks.push(mapped);
          }
        }
        return res.json({ id, type, title, subtitle, thumbnail: cover, tracks });
      }

      if (type === 'artist') {
        const artistData: any = await yt.music.getArtist(id);
        const title = extractText(artistData?.header?.title) || 'Artist';
        const subtitle = extractText(artistData?.header?.subtitle) || 'Artist';
        const cover = pickBestThumb(artistData?.header?.thumbnails) || pickBestThumb(artistData?.header?.thumbnail?.contents);
        const tracks: Track[] = [];
        for (const sec of artistData?.sections || []) {
          for (const item of sec?.contents || []) {
            const mapped = mapSongItem(item);
            if (mapped) {
              if (!mapped.artist || mapped.artist === 'YouTube Music') mapped.artist = title;
              tracks.push(mapped);
            }
          }
        }
        return res.json({ id, type, title, subtitle, thumbnail: cover, tracks });
      }

      const plId = id.startsWith('VL') ? id.slice(2) : id;
      const pl: any = await yt.music.getPlaylist(plId);
      const title = extractText(pl?.header?.title) || 'Playlist';
      const subtitle = extractText(pl?.header?.subtitle) || '';
      const cover = pickBestThumb(pl?.header?.thumbnails) || pickBestThumb(pl?.header?.thumbnail?.contents);
      const tracks: Track[] = [];
      for (const item of pl?.items || pl?.contents || []) {
        const mapped = mapSongItem(item);
        if (mapped) tracks.push(mapped);
      }
      return res.json({ id, type, title, subtitle, thumbnail: cover, tracks });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load collection' });
    }
  });

  // 4. YouTube Music Up Next / Radio Endless Autoplay
  app.get('/api/yt/upnext', async (req, res) => {
    try {
      const id = String(req.query.id || '').trim();
      if (!id) return res.status(400).json({ error: 'Missing id' });
      const yt = await getYouTubeClient();
      const upNext: any = await yt.music.getUpNext(id);
      const tracks: Track[] = [];
      for (const item of upNext?.contents || []) {
        const vid = item?.video_id || item?.id;
        if (!vid || vid === id) continue;
        const mapped = mapSongItem(item);
        if (mapped) tracks.push(mapped);
      }
      res.json({ tracks: tracks.slice(0, 25) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'UpNext failed' });
    }
  });

  // 5. Fast Song Matcher (maps Spotify Track -> YouTube Music ytId, strictly preferring original uncensored version)
  app.get('/api/yt/match', async (req, res) => {
    try {
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      const duration = Number(req.query.duration || 0);
      const preferExplicit = req.query.explicit === '1' || req.query.explicit === 'true';
      if (!title) return res.status(400).json({ error: 'Missing title' });

      const yt = await getYouTubeClient();
      const query = `${title} ${artist.split(',')[0] || ''}`.trim();
      const search: any = await yt.music.search(query, { type: 'song' });
      const candidates: Track[] = [];
      for (const item of search?.songs?.contents || []) {
        const mapped = mapSongItem(item);
        if (mapped?.ytId) candidates.push(mapped);
      }

      if (candidates.length === 0) {
        const fallback: any = await yt.music.search(query);
        for (const shelf of fallback?.contents || []) {
          for (const item of shelf?.contents || []) {
            const mapped = mapSongItem(item);
            if (mapped?.ytId) candidates.push(mapped);
          }
        }
      }

      let best = candidates[0] || null;
      if (candidates.length > 1) {
        best = [...candidates].sort((a, b) => {
          const scoreTrack = (t: Track) => {
            let s = similarityScore(title, t.title) * 20;
            if (isCensoredOrAltVariant(t.title, title)) s -= 150;
            if (t.isExplicit) s += preferExplicit ? 80 : 25;
            if (duration > 0 && t.durationSec > 0) {
              s -= Math.min(20, Math.abs(t.durationSec - duration) * 0.5);
            }
            return s;
          };
          return scoreTrack(b) - scoreTrack(a);
        })[0];
      }

      res.json({ match: best });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Match failed' });
    }
  });

  // 6. Stream Meta Check (Direct Stream vs IFrame fallback + original uncensored enforcement)
  app.get('/api/stream-meta', async (req, res) => {
    try {
      const ytId = String(req.query.id || '').trim();
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      const preferExplicit = req.query.explicit === '1' || req.query.explicit === 'true';
      if (!ytId) return res.status(400).json({ error: 'Missing id' });

      const source = await resolveDirectAudioSource(ytId, title, artist, preferExplicit);
      if (source) {
        const params = new URLSearchParams({ id: ytId });
        if (title) params.set('title', title);
        if (artist) params.set('artist', artist);
        if (preferExplicit) params.set('explicit', '1');
        return res.json({
          mode: 'direct',
          streamUrl: `/api/stream?${params.toString()}`,
          ytId,
          codec: source.codec,
          bitrateKbps: source.bitrateKbps,
          sampleRateHz: source.sampleRateHz,
          bitDepth: 24,
        });
      }

      return res.json({
        mode: 'iframe',
        ytId,
        codec: 'Opus / AAC',
        bitrateKbps: 256,
        sampleRateHz: 48000,
        bitDepth: 16,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Stream meta check failed' });
    }
  });

  // 7. HTTP Byte-Range Direct Audio Proxy (Supports iOS Safari scrubbing + Web Audio EQ + Background Audio)
  app.get('/api/stream', async (req, res) => {
    try {
      const ytId = String(req.query.id || '').trim();
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      const preferExplicit = req.query.explicit === '1' || req.query.explicit === 'true';
      if (!ytId) return res.status(400).send('Missing id');

      const source = await resolveDirectAudioSource(ytId, title, artist, preferExplicit);
      if (!source?.url) {
        return res.status(404).send('Direct audio stream unavailable for this track');
      }

      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      };
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      const upstream = await fetch(source.url, { headers });
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(502).send(`Upstream error ${upstream.status}`);
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get('accept-ranges')) {
        res.setHeader('Accept-Ranges', 'bytes');
      }
      res.setHeader('Cache-Control', 'public, max-age=1800');

      const reader = upstream.body?.getReader();
      if (!reader) return res.end();

      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) {
          res.write(value);
        }
      }
      if (!res.writableEnded) res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).send(err?.message || 'Stream proxy error');
      }
    }
  });

  // 8. Multi-Provider Word & Line Synced Lyrics
  app.get('/api/lyrics', async (req, res) => {
    try {
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      const album = String(req.query.album || '').trim() || undefined;
      const duration = Number(req.query.duration || 0) || undefined;
      const ytId = String(req.query.ytId || '').trim() || undefined;
      const isrc = String(req.query.isrc || '').trim() || undefined;
      if (!title) return res.status(400).json({ error: 'Missing title' });

      const payload = await fetchSyncedLyrics(title, artist, album, duration, ytId, isrc);
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Lyrics fetch failed' });
    }
  });

  // 9. Unlimited Public Spotify Playlist / Album / Track Importer
  app.post('/api/spotify/import', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      if (!url) return res.status(400).json({ error: 'Please paste a public Spotify URL' });
      const imported = await importSpotifyUrl(url);
      res.json(imported);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to import Spotify link' });
    }
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev, or serve dist/ in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
    data: {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Tunely server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server error:', err);
  process.exit(1);
});
