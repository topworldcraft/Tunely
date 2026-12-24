export interface Track {
  id: string;
  ytId?: string;
  spotifyId?: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  durationSec: number;
  thumbnail: string;
  isExplicit?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  tracks: Track[];
  /** 4 randomly selected thumbnails from tracks in this playlist */
  collageThumbs: string[];
  spotifySourceUrl?: string;
  spotifyPlaylistId?: string;
  autoSync?: boolean;
  lastSyncedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface LyricsWord {
  time: number; // seconds
  duration: number; // seconds
  text: string;
  isBackground?: boolean;
}

export interface LyricsLine {
  time: number; // seconds
  duration: number; // seconds
  text: string;
  words?: LyricsWord[];
  isBackground?: boolean;
}

export interface LyricsPayload {
  mode: 'word' | 'line' | 'plain' | 'none';
  source: string;
  lines: LyricsLine[];
}

export type RepeatMode = 'off' | 'all' | 'one';

export type EqPresetId =
  | 'flat'
  | 'apple-acoustic'
  | 'bass-boost'
  | 'vocal-clarity'
  | 'electronic'
  | 'late-night'
  | 'custom';

export type ReverbPresetId = 'off' | 'studio-room' | 'concert-hall' | 'cathedral';

export type AudioQualityMode = 'lossless' | 'high-res' | 'high' | 'data-saver';

export interface DspSettings {
  losslessEnabled: boolean;
  normalizeEnabled: boolean;
  qualityMode: AudioQualityMode;
  eqEnabled: boolean;
  eqPreset: EqPresetId;
  /** 10-band gain values in dB (-12 to +12): 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k */
  eqBands: number[];
  reverbPreset: ReverbPresetId;
  bassEnhance: number; // 0 to 100
  crossfadeSec: number; // 0 to 12
}

export interface StreamMeta {
  mode: 'direct' | 'iframe';
  streamUrl?: string;
  ytId: string;
  codec: string;
  bitrateKbps: number;
  sampleRateHz: number;
  bitDepth: number;
  loudnessDb?: number;
}

export interface HomeSectionItem {
  id: string;
  type: 'song' | 'playlist' | 'album' | 'artist';
  title: string;
  subtitle: string;
  thumbnail: string;
  durationSec?: number;
}

export interface HomeSection {
  id: string;
  title: string;
  items: HomeSectionItem[];
}

export interface SearchResults {
  songs: Track[];
  albums: HomeSectionItem[];
  artists: HomeSectionItem[];
  playlists: HomeSectionItem[];
}

export interface SpotifyImportResponse {
  name: string;
  description: string;
  spotifyPlaylistId?: string;
  sourceUrl: string;
  totalCount: number;
  tracks: Track[];
}

export interface OfflineTrackMeta {
  id: string;
  ytId?: string;
  title: string;
  artist: string;
  album?: string;
  durationSec: number;
  thumbnail: string;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  savedAt: number;
}

export interface ListeningProfile {
  trackCounts: Record<string, { track: Track; count: number; lastPlayedAt: number }>;
  artistCounts: Record<string, number>;
}

export interface RecommendationsResponse {
  basis: string;
  tracks: Track[];
}

export interface RelatedTracksResponse {
  seedTrack: Track | null;
  genreHint: string;
  tracks: Track[];
}

export interface TrendingResponse {
  title: string;
  tracks: Track[];
}
