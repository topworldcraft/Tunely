const KEYS = {
  PLAYLISTS: 'tunely_playlists_v1',
  LIKED: 'tunely_liked_v1',
  SEARCH_HISTORY: 'tunely_search_history_v1',
  PLAYBACK: 'tunely_playback_v1',
  THEME: 'tunely_theme_v1',
  SETTINGS: 'tunely_settings_v1',
};

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export const storage = {
  getPlaylists: () => loadJSON(KEYS.PLAYLISTS, []),
  savePlaylists: (list) => saveJSON(KEYS.PLAYLISTS, list),

  getLiked: () => loadJSON(KEYS.LIKED, []),
  saveLiked: (list) => saveJSON(KEYS.LIKED, list),

  getSearchHistory: () => loadJSON(KEYS.SEARCH_HISTORY, []),
  saveSearchHistory: (list) => saveJSON(KEYS.SEARCH_HISTORY, list.slice(0, 20)),

  getPlayback: () =>
    loadJSON(KEYS.PLAYBACK, {
      currentTrack: null,
      queue: [],
      currentTime: 0,
      volume: 0.9,
      shuffle: false,
      repeat: 'off',
      lyricsEnabled: true,
    }),
  savePlayback: (state) => saveJSON(KEYS.PLAYBACK, state),

  getTheme: () => localStorage.getItem(KEYS.THEME) || 'dark',
  saveTheme: (theme) => localStorage.setItem(KEYS.THEME, theme),

  getSettings: () =>
    loadJSON(KEYS.SETTINGS, {
      audioQuality: 'high',
      crossfade: false,
      lyricsOffsetMs: 0,
    }),
  saveSettings: (s) => saveJSON(KEYS.SETTINGS, s),
};

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export function pickFourRandomCovers(tracks = []) {
  const unique = [];
  const seen = new Set();
  for (const t of tracks) {
    if (t?.artwork && !seen.has(t.artwork)) {
      seen.add(t.artwork);
      unique.push(t.artwork);
    }
  }
  const pool = unique.length >= 4 ? unique : tracks.map((t) => t?.artwork).filter(Boolean);
  return [...pool].sort(() => Math.random() - 0.5).slice(0, 4);
}
