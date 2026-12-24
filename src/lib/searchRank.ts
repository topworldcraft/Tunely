import type { Track } from '../types/music';

export interface RankedTrackResult {
  track: Track;
  matched: boolean;
  /** Lower tier = higher priority:
   * 0: exact title, 1: title prefix, 2: title substring/words,
   * 3: artist prefix, 4: artist substring/words,
   * 5: album prefix, 6: album substring/words,
   * 7: cross-field match, 99: no match (dimmed, never deleted)
   */
  tier: number;
  score: number;
}

function norm(str: string | undefined): string {
  return (str || '')
    .toLowerCase()
    .replace(/[()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function rankTrackMatch(track: Track, rawQuery: string): RankedTrackResult {
  const q = norm(rawQuery);
  if (!q) {
    return { track, matched: true, tier: 0, score: 100 };
  }

  const tokens = q.split(' ').filter(Boolean);
  const title = norm(track.title);
  const artist = norm(track.artist);
  const album = norm(track.album);

  // 1. Title matches first
  if (title === q) {
    return { track, matched: true, tier: 0, score: 1000 };
  }
  if (title.startsWith(q)) {
    return { track, matched: true, tier: 1, score: 900 - title.length * 0.1 };
  }
  if (title.includes(q)) {
    return { track, matched: true, tier: 2, score: 800 - title.indexOf(q) };
  }
  if (tokens.length > 1 && tokens.every((tok) => title.includes(tok))) {
    return { track, matched: true, tier: 2, score: 760 };
  }

  // 2. Artist matches second
  if (artist.startsWith(q)) {
    return { track, matched: true, tier: 3, score: 650 };
  }
  if (artist.includes(q)) {
    return { track, matched: true, tier: 4, score: 600 - artist.indexOf(q) };
  }
  if (tokens.length > 1 && tokens.every((tok) => artist.includes(tok))) {
    return { track, matched: true, tier: 4, score: 560 };
  }

  // 3. Album matches third
  if (album && album.startsWith(q)) {
    return { track, matched: true, tier: 5, score: 450 };
  }
  if (album && album.includes(q)) {
    return { track, matched: true, tier: 6, score: 400 - album.indexOf(q) };
  }
  if (album && tokens.length > 1 && tokens.every((tok) => album.includes(tok))) {
    return { track, matched: true, tier: 6, score: 360 };
  }

  // 4. Cross-field (all tokens present somewhere across title + artist + album)
  const combined = `${title} ${artist} ${album}`;
  if (tokens.length > 1 && tokens.every((tok) => combined.includes(tok))) {
    return { track, matched: true, tier: 7, score: 250 };
  }

  // 5. Partial token match (only if at least one meaningful token >= 2 chars hits title/artist/album)
  const titleHits = tokens.filter((tok) => tok.length >= 2 && title.includes(tok)).length;
  const artistHits = tokens.filter((tok) => tok.length >= 2 && artist.includes(tok)).length;
  const albumHits = tokens.filter((tok) => tok.length >= 2 && album.includes(tok)).length;
  if (titleHits > 0) {
    return { track, matched: true, tier: 2, score: 200 + titleHits * 30 };
  }
  if (artistHits > 0) {
    return { track, matched: true, tier: 4, score: 150 + artistHits * 25 };
  }
  if (albumHits > 0) {
    return { track, matched: true, tier: 6, score: 100 + albumHits * 20 };
  }

  // Non-matching: kept in list, marked dimmed (never deleted)
  return { track, matched: false, tier: 99, score: 0 };
}

/**
 * Ranks all tracks by Title -> Artist -> Album match priority.
 * Non-matching tracks are preserved at the bottom with matched: false so they can be greyed out instead of removed.
 */
export function rankTracksForQuery(tracks: Track[], query: string): RankedTrackResult[] {
  const q = norm(query);
  if (!q) {
    return tracks.map((track) => ({ track, matched: true, tier: 0, score: 100 }));
  }

  return tracks
    .map((track, originalIdx) => ({ ...rankTrackMatch(track, q), originalIdx }))
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (b.score !== a.score) return b.score - a.score;
      return a.originalIdx - b.originalIdx;
    })
    .map(({ originalIdx: _idx, ...rest }) => rest);
}
