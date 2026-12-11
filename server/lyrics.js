// Synced lyrics provider inspired by better-lyrics, YouLyPlus, and binimum/am-lyrics.
// Supports syllable/word-level timings (TTML / LyricsPlus / Enhanced LRC) and line-level LRC (LRCLIB).

const lyricsCache = new Map();

function parseLrcTime(tag) {
  const match = tag.match(/(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  return parseInt(match[1], 10) * 60 + parseFloat(match[2]);
}

function parseEnhancedOrStandardLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.split(/\r?\n/);
  const parsed = [];

  for (const rawLine of lines) {
    const lineMatch = rawLine.match(/^\[(\d+:\d+(?:\.\d+)?)\](.*)$/);
    if (!lineMatch) continue;

    const startTime = parseLrcTime(lineMatch[1]);
    let content = lineMatch[2].trim();

    // Check for enhanced LRC word tags: <mm:ss.xx> word
    const wordMatches = [...content.matchAll(/<(\d+:\d+(?:\.\d+)?)>([^<]*)/g)];
    let words = null;

    if (wordMatches.length > 0) {
      words = wordMatches
        .map((m, idx) => {
          const wStart = parseLrcTime(m[1]);
          const nextStart =
            idx + 1 < wordMatches.length ? parseLrcTime(wordMatches[idx + 1][1]) : null;
          return {
            text: m[2],
            startTime: wStart,
            endTime: nextStart,
          };
        })
        .filter((w) => w.text.length > 0);
      content = words.map((w) => w.text).join('').trim();
    }

    if (!content) continue;
    parsed.push({
      startTime,
      endTime: null,
      text: content,
      words,
    });
  }

  // Fill endTime for lines and words
  for (let i = 0; i < parsed.length; i++) {
    const nextStart = i + 1 < parsed.length ? parsed[i + 1].startTime : parsed[i].startTime + 6;
    parsed[i].endTime = Math.max(parsed[i].startTime + 0.5, nextStart);

    if (parsed[i].words && parsed[i].words.length > 0) {
      for (let j = 0; j < parsed[i].words.length; j++) {
        const w = parsed[i].words[j];
        if (!w.endTime) {
          w.endTime =
            j + 1 < parsed[i].words.length
              ? parsed[i].words[j + 1].startTime
              : parsed[i].endTime;
        }
      }
    } else {
      // Synthesize smooth word timings across the line duration so am-lyrics-style sweep always works
      const tokens = parsed[i].text.split(/(\s+)/).filter(Boolean);
      const lineDur = Math.max(0.4, parsed[i].endTime - parsed[i].startTime - 0.15);
      const totalChars = Math.max(1, parsed[i].text.replace(/\s+/g, '').length);
      let cursor = parsed[i].startTime;

      parsed[i].words = tokens.map((tok) => {
        const weight = Math.max(1, tok.trim().length) / totalChars;
        const dur = tok.trim() ? lineDur * weight : 0.02;
        const w = {
          text: tok,
          startTime: cursor,
          endTime: cursor + dur,
          estimated: true,
        };
        cursor += dur;
        return w;
      });
    }
  }

  return parsed;
}

async function fetchLyricsPlus({ title, artist, album, duration }) {
  try {
    const params = new URLSearchParams({
      title: title || '',
      artist: artist || '',
      ...(album ? { album } : {}),
      ...(duration ? { duration: String(Math.round(duration)) } : {}),
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://lyricsplus.binimum.org/v2/lyrics/get?${params.toString()}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Tunely/1.0' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !Array.isArray(data.lyrics) || data.lyrics.length === 0) return null;

    const lines = data.lyrics.map((line) => {
      const startTime = (line.time || 0) / 1000;
      const dur = (line.duration || 3000) / 1000;
      const endTime = startTime + dur;
      const words = Array.isArray(line.syllabus) && line.syllabus.length > 0
        ? line.syllabus.map((syl) => ({
            text: syl.text || '',
            startTime: (syl.time || 0) / 1000,
            endTime: ((syl.time || 0) + (syl.duration || 250)) / 1000,
          }))
        : null;

      return {
        startTime,
        endTime,
        text: line.text || (words ? words.map((w) => w.text).join('') : ''),
        words,
        background: Boolean(line.element?.isBackground),
      };
    });

    return {
      source: 'LyricsPlus (Word-Synced)',
      type: data.type === 'Word' ? 'word' : 'line',
      lines,
    };
  } catch {
    return null;
  }
}

async function fetchLrclib({ title, artist, album, duration }) {
  try {
    const cleanTitle = (title || '').replace(/\s*[\(\[].*?(official|video|audio|lyrics|hd|4k).*?[\)\]]/gi, '').trim();
    const params = new URLSearchParams({
      track_name: cleanTitle || title || '',
      artist_name: artist || '',
      ...(album ? { album_name: album } : {}),
      ...(duration ? { duration: String(Math.round(duration)) } : {}),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Tunely/1.0 (https://tunely.app)' },
    });
    clearTimeout(timer);

    let item = res.ok ? await res.json() : null;

    if (!item || (!item.syncedLyrics && !item.plainLyrics)) {
      const searchParams = new URLSearchParams({
        q: `${cleanTitle} ${artist || ''}`.trim(),
      });
      const c2 = new AbortController();
      const t2 = setTimeout(() => c2.abort(), 5000);
      const sRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
        signal: c2.signal,
        headers: { 'User-Agent': 'Tunely/1.0' },
      });
      clearTimeout(t2);
      if (sRes.ok) {
        const list = await sRes.json();
        if (Array.isArray(list) && list.length > 0) {
          item = list.find((x) => x.syncedLyrics) || list[0];
        }
      }
    }

    if (!item) return null;

    if (item.syncedLyrics) {
      return {
        source: 'LRCLIB (Synced)',
        type: 'line',
        lines: parseEnhancedOrStandardLrc(item.syncedLyrics),
        plainLyrics: item.plainLyrics || '',
      };
    }

    if (item.plainLyrics) {
      const plainLines = item.plainLyrics
        .split(/\r?\n/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text, idx) => ({
          startTime: idx * 3.5,
          endTime: (idx + 1) * 3.5,
          text,
          words: null,
          unsynced: true,
        }));
      return {
        source: 'LRCLIB (Plain)',
        type: 'plain',
        lines: plainLines,
        plainLyrics: item.plainLyrics,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function getSyncedLyrics({ title, artist, album, duration }) {
  const key = `${(title || '').toLowerCase()}::${(artist || '').toLowerCase()}`;
  if (lyricsCache.has(key)) {
    return lyricsCache.get(key);
  }

  // Try word-synced LyricsPlus first, then LRCLIB
  const [lp, lrc] = await Promise.all([
    fetchLyricsPlus({ title, artist, album, duration }),
    fetchLrclib({ title, artist, album, duration }),
  ]);

  const result = (lp && lp.type === 'word' ? lp : null) || lrc || lp || {
    source: 'None',
    type: 'none',
    lines: [],
  };

  if (result.lines.length > 0) {
    lyricsCache.set(key, result);
  }
  return result;
}
