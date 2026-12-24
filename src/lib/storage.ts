import type {
  DspSettings,
  ListeningProfile,
  LyricsPayload,
  OfflineTrackMeta,
  Playlist,
  RepeatMode,
  Track,
} from '../types/music';

const DB_NAME = 'tunely_storage_v1';
const DB_VERSION = 2;

export const DEFAULT_DSP: DspSettings = {
  losslessEnabled: true,
  normalizeEnabled: true,
  qualityMode: 'lossless',
  eqEnabled: true,
  eqPreset: 'apple-acoustic',
  eqBands: [2, 1.5, 0.5, 0, 0.5, 1, 1.5, 2, 1.5, 1],
  reverbPreset: 'off',
  bassEnhance: 25,
  crossfadeSec: 3,
};

export interface PersistedPlaybackState {
  currentTrack: Track | null;
  queue: Track[];
  originalQueue: Track[];
  currentTime: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  volume: number;
  lyricsEnabled: boolean;
  dsp: DspSettings;
}

const KEYS = {
  THEME: 'tunely_theme_v1',
  SEARCH_HISTORY: 'tunely_search_history_v1',
  PLAYBACK: 'tunely_playback_v1',
  LIKED_TRACKS: 'tunely_liked_tracks_v1',
  RECENTLY_PLAYED: 'tunely_recently_played_v1',
  PLAYLISTS_FALLBACK: 'tunely_playlists_fallback_v1',
  LISTENING_PROFILE: 'tunely_listening_profile_v1',
  SEARCH_AUTO_RADIO: 'tunely_search_auto_radio_v1',
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('lyrics')) {
        db.createObjectStore('lyrics', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('offlineAudio')) {
        db.createObjectStore('offlineAudio', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(KEYS.THEME);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark'; // Dark default as requested
}

export function saveTheme(theme: 'dark' | 'light') {
  try {
    localStorage.setItem(KEYS.THEME, theme);
  } catch {
    // ignore
  }
}

export function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.SEARCH_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSearchHistory(history: string[]) {
  try {
    localStorage.setItem(KEYS.SEARCH_HISTORY, JSON.stringify(history.slice(0, 30)));
  } catch {
    // ignore
  }
}

export function loadPlaybackState(): PersistedPlaybackState {
  const defaults: PersistedPlaybackState = {
    currentTrack: null,
    queue: [],
    originalQueue: [],
    currentTime: 0,
    shuffle: false,
    repeatMode: 'off',
    autoplay: true,
    volume: 1,
    lyricsEnabled: true,
    dsp: DEFAULT_DSP,
  };
  try {
    const raw = localStorage.getItem(KEYS.PLAYBACK);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      queue: Array.isArray(parsed.queue) ? parsed.queue.slice(0, 150) : [],
      originalQueue: Array.isArray(parsed.originalQueue) ? parsed.originalQueue.slice(0, 150) : [],
      dsp: { ...DEFAULT_DSP, ...(parsed.dsp || {}) },
    };
  } catch {
    return defaults;
  }
}

export function savePlaybackState(state: PersistedPlaybackState) {
  try {
    // Keep localStorage payload compact even if queue came from a 2000-track playlist
    const compact: PersistedPlaybackState = {
      ...state,
      queue: state.queue.slice(0, 150),
      originalQueue: state.originalQueue.slice(0, 150),
    };
    localStorage.setItem(KEYS.PLAYBACK, JSON.stringify(compact));
  } catch {
    // ignore quota issues
  }
}

export function loadLikedTracks(): Track[] {
  try {
    const raw = localStorage.getItem(KEYS.LIKED_TRACKS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLikedTracks(tracks: Track[]) {
  try {
    localStorage.setItem(KEYS.LIKED_TRACKS, JSON.stringify(tracks));
  } catch {
    // ignore
  }
}

export function loadRecentlyPlayed(): Track[] {
  try {
    const raw = localStorage.getItem(KEYS.RECENTLY_PLAYED);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentlyPlayed(tracks: Track[]) {
  try {
    localStorage.setItem(KEYS.RECENTLY_PLAYED, JSON.stringify(tracks.slice(0, 40)));
  } catch {
    // ignore
  }
}

export function loadListeningProfile(): ListeningProfile {
  try {
    const raw = localStorage.getItem(KEYS.LISTENING_PROFILE);
    if (!raw) return { trackCounts: {}, artistCounts: {} };
    const parsed = JSON.parse(raw);
    return {
      trackCounts: parsed?.trackCounts && typeof parsed.trackCounts === 'object' ? parsed.trackCounts : {},
      artistCounts: parsed?.artistCounts && typeof parsed.artistCounts === 'object' ? parsed.artistCounts : {},
    };
  } catch {
    return { trackCounts: {}, artistCounts: {} };
  }
}

export function recordTrackPlayInProfile(track: Track): ListeningProfile {
  const profile = loadListeningProfile();
  const key = track.ytId ? `yt:${track.ytId}` : track.id;
  const now = Date.now();
  const prev = profile.trackCounts[key];
  profile.trackCounts[key] = {
    track,
    count: (prev?.count || 0) + 1,
    lastPlayedAt: now,
  };

  // Keep profile bounded (top 60 most recent/played tracks)
  const entries = Object.entries(profile.trackCounts);
  if (entries.length > 60) {
    entries.sort((a, b) => b[1].lastPlayedAt - a[1].lastPlayedAt);
    profile.trackCounts = Object.fromEntries(entries.slice(0, 60));
  }

  const artists = String(track.artist || '')
    .split(/,|&|feat\./i)
    .map((s) => s.trim())
    .filter((s) => s.length > 1 && s.toLowerCase() !== 'youtube music' && s.toLowerCase() !== 'unknown artist');
  for (const a of artists.slice(0, 2)) {
    profile.artistCounts[a] = (profile.artistCounts[a] || 0) + 1;
  }

  try {
    localStorage.setItem(KEYS.LISTENING_PROFILE, JSON.stringify(profile));
  } catch {
    // ignore
  }
  return profile;
}

export function loadSearchAutoRadio(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.SEARCH_AUTO_RADIO);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function saveSearchAutoRadio(enabled: boolean) {
  try {
    localStorage.setItem(KEYS.SEARCH_AUTO_RADIO, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function loadPlaylists(): Promise<Playlist[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('playlists', 'readonly');
      const store = tx.objectStore('playlists');
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as Playlist[]) || [];
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(KEYS.PLAYLISTS_FALLBACK);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('playlists', 'readwrite');
      tx.objectStore('playlists').put(playlist);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = await loadPlaylists();
    const updated = [playlist, ...existing.filter((p) => p.id !== playlist.id)];
    try {
      localStorage.setItem(KEYS.PLAYLISTS_FALLBACK, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }
}

export async function deletePlaylistFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('playlists', 'readwrite');
      tx.objectStore('playlists').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = await loadPlaylists();
    const updated = existing.filter((p) => p.id !== id);
    try {
      localStorage.setItem(KEYS.PLAYLISTS_FALLBACK, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }
}

export async function getCachedLyrics(key: string): Promise<LyricsPayload | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('lyrics', 'readonly');
      const req = tx.objectStore('lyrics').get(key);
      req.onsuccess = () => resolve(req.result?.payload || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedLyrics(key: string, payload: LyricsPayload): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('lyrics', 'readwrite');
      tx.objectStore('lyrics').put({ key, payload, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export interface OfflineTrackRecord extends OfflineTrackMeta {
  blob: Blob;
}

export async function saveOfflineTrack(record: OfflineTrackRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('offlineAudio', 'readwrite');
    tx.objectStore('offlineAudio').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineTrack(track: {
  id: string;
  ytId?: string;
}): Promise<OfflineTrackRecord | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('offlineAudio', 'readonly');
      const store = tx.objectStore('offlineAudio');
      const req = store.get(track.id);
      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result as OfflineTrackRecord);
        } else if (track.ytId) {
          const ytReq = store.get(`yt:${track.ytId}`);
          ytReq.onsuccess = () => resolve((ytReq.result as OfflineTrackRecord) || null);
          ytReq.onerror = () => resolve(null);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function listOfflineTracksMeta(): Promise<OfflineTrackMeta[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('offlineAudio', 'readonly');
      const req = tx.objectStore('offlineAudio').getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineTrackRecord[]) || [];
        const metas: OfflineTrackMeta[] = rows.map(({ blob: _b, ...meta }) => meta);
        metas.sort((a, b) => b.savedAt - a.savedAt);
        resolve(metas);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteOfflineTrack(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('offlineAudio', 'readwrite');
      tx.objectStore('offlineAudio').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

/**
 * Generates a 2x2 collage thumbnail using 4 randomly selected track thumbnails from the playlist.
 */
export function pickFourRandomCollageThumbs(tracks: Track[]): string[] {
  const valid = Array.from(
    new Set(tracks.map((t) => t.thumbnail).filter((url) => Boolean(url && url.startsWith('http'))))
  );
  if (valid.length === 0) return [];
  if (valid.length <= 4) {
    const shuffled = [...valid].sort(() => Math.random() - 0.5);
    while (shuffled.length < 4) {
      shuffled.push(valid[shuffled.length % valid.length]);
    }
    return shuffled.slice(0, 4);
  }
  const pool = [...valid];
  const picked: string[] = [];
  for (let i = 0; i < 4; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Generates the shortest possible shareable link for a playlist.
 * - Spotify-linked playlist: /#s=<spotifyId> (~35 chars)
 * - Custom playlist: deflate-compressed compact track manifest in /#p=<token>
 */
export async function generateShortShareUrl(playlist: Playlist): Promise<string> {
  const base = `${window.location.origin}${window.location.pathname}`;
  if (playlist.spotifyPlaylistId) {
    return `${base}#s=${playlist.spotifyPlaylistId}`;
  }

  // Compact representation: [playlistName, [ytId|title|artist|duration, ...]]
  const compactRows = playlist.tracks.slice(0, 60).map((t) =>
    t.ytId
      ? `${t.ytId}~${t.title.slice(0, 40)}~${t.artist.slice(0, 28)}~${t.durationSec}`
      : `~${t.title.slice(0, 40)}~${t.artist.slice(0, 28)}~${t.durationSec}`
  );
  const payload = JSON.stringify({ n: playlist.name.slice(0, 50), t: compactRows });
  const rawBytes = new TextEncoder().encode(payload);

  try {
    if (typeof CompressionStream !== 'undefined') {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return `${base}#p=${toBase64Url(new Uint8Array(buf))}`;
    }
  } catch {
    // fallback below
  }
  return `${base}#j=${toBase64Url(rawBytes)}`;
}

export async function decodeShareHash(
  hash: string
): Promise<
  | { type: 'spotify'; spotifyId: string }
  | { type: 'custom'; name: string; tracks: Track[] }
  | null
> {
  if (!hash || hash.length < 4) return null;
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  if (clean.startsWith('s=')) {
    const spotifyId = clean.slice(2).trim();
    return spotifyId ? { type: 'spotify', spotifyId } : null;
  }

  try {
    let jsonStr = '';
    if (clean.startsWith('p=') && typeof DecompressionStream !== 'undefined') {
      const bytes = fromBase64Url(clean.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes as unknown as BufferSource);
      writer.close();
      jsonStr = await new Response(ds.readable).text();
    } else if (clean.startsWith('j=')) {
      const bytes = fromBase64Url(clean.slice(2));
      jsonStr = new TextDecoder().decode(bytes);
    } else {
      return null;
    }

    const parsed = JSON.parse(jsonStr);
    const tracks: Track[] = (parsed.t || []).map((row: string, idx: number) => {
      const [ytId, title, artist, dur] = row.split('~');
      const id = ytId || `shared-${idx}-${Date.now()}`;
      return {
        id: ytId ? `yt:${ytId}` : id,
        ytId: ytId || undefined,
        title: title || 'Track',
        artist: artist || 'Unknown Artist',
        durationSec: Number(dur) || 0,
        thumbnail: ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '',
      };
    });
    return { type: 'custom', name: parsed.n || 'Shared Playlist', tracks };
  } catch {
    return null;
  }
}
