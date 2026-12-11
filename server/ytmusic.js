import { Innertube, UniversalCache } from 'youtubei.js';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';

const execFileAsync = promisify(execFile);

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.adminforge.de',
];

function getCookieFilePath() {
  const raw = process.env.YT_COOKIES;
  if (!raw) return null;
  const p = path.join(os.tmpdir(), 'tunely_yt_cookies.txt');
  fs.writeFileSync(p, raw, 'utf8');
  return p;
}

async function resolveViaPiped(videoId) {
  for (const base of PIPED_INSTANCES) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${base}/streams/${videoId}`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const streams = (data.audioStreams || []).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const best = streams.find((s) => (s.mimeType || '').includes('mp4')) || streams[0];
      if (best?.url) {
        return {
          url: best.url,
          mimeType: (best.mimeType || 'audio/mp4').split(';')[0],
          bitrate: best.bitrate || 128000,
          codec: best.mimeType || 'audio/mp4',
          sampleRate: 44100,
          contentLength: best.contentLength || null,
        };
      }
    } catch {
      // try next instance
    }
  }
  return null;
}

let ytPromise = null;
const streamUrlCache = new Map();

export async function getInnertube() {
  if (!ytPromise) {
    ytPromise = Innertube.create({
      cache: new UniversalCache(false),
      generate_session_locally: true,
    }).catch((err) => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}

function pickBestThumbnail(thumbnails) {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) {
    return '';
  }
  const sorted = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
  let url = sorted[0]?.url || '';
  if (url.startsWith('//')) url = 'https:' + url;
  // Upgrade Googleusercontent thumbnails to crisp 544x544
  if (url.includes('lh3.googleusercontent.com') && url.includes('=w')) {
    url = url.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
  }
  return url;
}

function parseDurationText(durText) {
  if (!durText || typeof durText !== 'string') return 0;
  const parts = durText.split(':').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function normalizeMusicItem(item) {
  if (!item) return null;
  const id = item.id || item.video_id || item.videoId;
  if (!id) return null;

  const title = item.title?.text || item.title || item.name || 'Unknown Track';
  const artistsArr = item.artists || item.author ? (Array.isArray(item.artists) ? item.artists : [item.author]) : [];
  const artist =
    artistsArr
      .map((a) => (typeof a === 'string' ? a : a?.name || a?.text || ''))
      .filter(Boolean)
      .join(', ') ||
    item.subtitle?.text?.split('•')?.[0]?.trim() ||
    'Unknown Artist';

  const album = item.album?.name || item.album?.text || '';
  const duration =
    item.duration?.seconds ||
    (typeof item.duration === 'number' ? item.duration : parseDurationText(item.duration?.text));
  const artwork =
    pickBestThumbnail(item.thumbnails || item.thumbnail?.contents || item.thumbnail) ||
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    id,
    title: String(title),
    artist: String(artist),
    album: String(album),
    duration: Number(duration) || 0,
    artwork,
    source: 'ytmusic',
  };
}

export async function searchYouTubeMusic(query, type = 'song') {
  const yt = await getInnertube();
  try {
    const res = await yt.music.search(query, { type });
    const items = [];

    if (Array.isArray(res?.results)) {
      for (const item of res.results) {
        const norm = normalizeMusicItem(item);
        if (norm) items.push(norm);
      }
    }

    if (Array.isArray(res?.contents)) {
      for (const shelf of res.contents) {
        if (Array.isArray(shelf?.contents)) {
          for (const item of shelf.contents) {
            const norm = normalizeMusicItem(item);
            if (norm) items.push(norm);
          }
        }
      }
    }

    // Deduplicate by id
    const seen = new Set();
    return items.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  } catch (err) {
    // Fallback to regular YouTube search if music shelf fails
    const ytRes = await yt.search(query, { type: 'video' });
    const results = (ytRes?.videos || []).slice(0, 20).map((v) => ({
      id: v.id,
      title: v.title?.text || 'Unknown',
      artist: v.author?.name || 'YouTube',
      album: '',
      duration: v.duration?.seconds || 0,
      artwork: pickBestThumbnail(v.thumbnails) || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      source: 'ytmusic',
    }));
    return results;
  }
}

export async function getHomeCharts() {
  const yt = await getInnertube();
  const sections = [];
  try {
    const home = await yt.music.getHomeFeed();
    if (Array.isArray(home?.sections)) {
      for (const sec of home.sections.slice(0, 6)) {
        const title = sec.header?.title?.text || sec.title?.text || 'Featured';
        const items = (sec.contents || [])
          .map((item) => normalizeMusicItem(item))
          .filter(Boolean)
          .slice(0, 12);
        if (items.length > 0) {
          sections.push({ title, items });
        }
      }
    }
  } catch {
    // Ignore home feed error and fallback to curated searches
  }

  if (sections.length === 0) {
    const [topHits, chill, pop] = await Promise.all([
      searchYouTubeMusic('Top Global Hits 2026 official audio', 'song'),
      searchYouTubeMusic('Lofi Chill Beats official audio', 'song'),
      searchYouTubeMusic('Apple Music Today Hits official audio', 'song'),
    ]);
    if (topHits.length) sections.push({ title: 'Top Picks for You', items: topHits.slice(0, 12) });
    if (pop.length) sections.push({ title: 'New & Trending', items: pop.slice(0, 12) });
    if (chill.length) sections.push({ title: 'Chill & Focus', items: chill.slice(0, 12) });
  }

  return sections;
}

export async function getYouTubePlaylist(playlistId) {
  const yt = await getInnertube();
  const pl = await yt.music.getPlaylist(playlistId);
  const items = (pl?.items || []).map(normalizeMusicItem).filter(Boolean);
  return {
    title: pl?.header?.title?.text || 'YouTube Music Playlist',
    description: pl?.header?.description?.text || '',
    tracks: items,
  };
}

export async function resolveAudioStream(videoId, preferMp4 = false) {
  const cached = streamUrlCache.get(`${videoId}:${preferMp4}`);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const yt = await getInnertube();
  let info;
  try {
    info = await yt.getBasicInfo(videoId, 'IOS');
  } catch {
    info = await yt.getBasicInfo(videoId);
  }

  const formats = [
    ...(info?.streaming_data?.adaptive_formats || []),
    ...(info?.streaming_data?.formats || []),
  ].filter((f) => f.has_audio && !f.has_video);

  // Fallback to muxed formats if no audio-only format found
  const pool =
    formats.length > 0
      ? formats
      : (info?.streaming_data?.formats || []).filter((f) => f.has_audio);

  if (pool.length === 0) {
    throw new Error('No playable audio stream found for this track');
  }

  // Sort by preference (mp4/aac for iOS Safari compatibility or highest bitrate)
  pool.sort((a, b) => {
    if (preferMp4) {
      const aMp4 = (a.mime_type || '').includes('mp4') ? 1 : 0;
      const bMp4 = (b.mime_type || '').includes('mp4') ? 1 : 0;
      if (aMp4 !== bMp4) return bMp4 - aMp4;
    }
    return (b.bitrate || 0) - (a.bitrate || 0);
  });

  const best = pool[0];
  let url = best?.url;
  if (!url && best && typeof best.decipher === 'function') {
    try {
      url = await best.decipher(yt.session.player);
    } catch {
      url = null;
    }
  }

  let mimeType = (best?.mime_type || 'audio/mp4').split(';')[0];
  let bitrate = best?.bitrate || 128000;
  let codec = best?.mime_type || 'audio/mp4';
  let sampleRate = best?.audio_sample_rate || 44100;
  let contentLength = best?.content_length ? Number(best.content_length) : null;

  // Fallback 1: yt-dlp with iOS/Android client (bypasses most datacenter bot checks)
  if (!url) {
    try {
      const fmt = 'bestaudio[ext=m4a]/bestaudio';
      const args = [
        '-f',
        fmt,
        '--no-playlist',
        '--extractor-args',
        'youtube:player_client=ios,android,mweb',
        '-g',
      ];
      const cookieFile = getCookieFilePath();
      if (cookieFile) {
        args.push('--cookies', cookieFile);
      }
      args.push(`https://music.youtube.com/watch?v=${videoId}`);
      const { stdout } = await execFileAsync('yt-dlp', args, { timeout: 15000 });
      url = stdout.trim().split(/\r?\n/)[0];
      mimeType = 'audio/mp4';
    } catch (ytdlpErr) {
      // Fallback 2: Piped public instances (useful when cloud IP like Railway is rate-limited)
      const piped = await resolveViaPiped(videoId);
      if (piped) {
        url = piped.url;
        mimeType = piped.mimeType;
        bitrate = piped.bitrate;
        codec = piped.codec;
        sampleRate = piped.sampleRate;
        contentLength = piped.contentLength;
      } else {
        throw new Error(
          ytdlpErr?.stderr?.split('\n')?.[0] || ytdlpErr?.message || 'Unable to resolve audio stream'
        );
      }
    }
  }

  if (!url) {
    throw new Error('Unable to resolve audio stream URL');
  }

  const entry = {
    url,
    mimeType,
    bitrate,
    codec,
    sampleRate,
    contentLength,
    expiresAt: Date.now() + 4 * 60 * 60 * 1000, // 4 hours
  };

  streamUrlCache.set(`${videoId}:${preferMp4}`, entry);
  return entry;
}
