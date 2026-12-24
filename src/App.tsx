import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Clock,
  Disc3,
  Download,
  Flame,
  Heart,
  Home,
  LayoutGrid,
  Library,
  Link2,
  ListMusic,
  Loader2,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Share2,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { LosslessDspSheet } from './components/LosslessDspSheet';
import { NowPlayingModal } from './components/NowPlayingModal';
import { ArtworkImage, PlaylistArtwork } from './components/PlaylistArtwork';
import { PlaylistDetailView } from './components/PlaylistDetailView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SpotifyImportModal } from './components/SpotifyImportModal';
import { TrackRow } from './components/TrackRow';
import { TunelyLogo } from './components/TunelyLogo';
import { useAppUpdater } from './hooks/useAppUpdater';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { TunelyAudioEngine } from './lib/audioEngine';
import { downloadPlaylistFolderZip, downloadTrackOfflineAndFile } from './lib/downloader';
import { formatTime } from './lib/format';
import { rankTracksForQuery } from './lib/searchRank';
import {
  decodeShareHash,
  deleteOfflineTrack,
  deletePlaylistFromDb,
  generateShortShareUrl,
  getCachedLyrics,
  listOfflineTracksMeta,
  loadLikedTracks,
  loadListeningProfile,
  loadPlaybackState,
  loadPlaylists,
  loadRecentlyPlayed,
  loadSearchAutoRadio,
  loadSearchHistory,
  loadTheme,
  pickFourRandomCollageThumbs,
  recordTrackPlayInProfile,
  saveLikedTracks,
  savePlaybackState,
  savePlaylist,
  saveRecentlyPlayed,
  saveSearchAutoRadio,
  saveSearchHistory,
  saveTheme,
  setCachedLyrics,
} from './lib/storage';
import type {
  DspSettings,
  HomeSection,
  HomeSectionItem,
  LyricsPayload,
  OfflineTrackMeta,
  Playlist,
  RecommendationsResponse,
  RelatedTracksResponse,
  RepeatMode,
  SearchResults,
  SpotifyImportResponse,
  StreamMeta,
  Track,
  TrendingResponse,
} from './types/music';

type TabId = 'home' | 'new' | 'radio' | 'library' | 'search';

const BROWSE_GENRES = [
  { label: 'Spatial Pop', query: 'pop hits 2025', gradient: 'from-rose-500 to-pink-600' },
  { label: 'Hip-Hop & R&B', query: 'hip hop r&b top', gradient: 'from-amber-500 to-orange-600' },
  { label: 'Late Night Chill', query: 'chill electronic ambient', gradient: 'from-indigo-500 to-slate-800' },
  { label: 'Indie & Alt', query: 'indie alternative hits', gradient: 'from-emerald-500 to-teal-700' },
  { label: 'K-Pop & Global', query: 'kpop hits', gradient: 'from-fuchsia-500 to-purple-700' },
  { label: 'Rock Classics', query: 'classic rock anthem', gradient: 'from-red-600 to-stone-900' },
];

export default function App() {
  const isOnline = useOnlineStatus();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme());
  const [activeTab, setActiveTab] = useState<TabId>('home');

  // Persisted initial playback snapshot
  const initialPlayback = useMemo(() => loadPlaybackState(), []);

  // Playback & Queue state
  const [currentTrack, setCurrentTrack] = useState<Track | null>(initialPlayback.currentTrack);
  const [queue, setQueue] = useState<Track[]>(initialPlayback.queue);
  const [originalQueue, setOriginalQueue] = useState<Track[]>(initialPlayback.originalQueue);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialPlayback.currentTime || 0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [duration, setDuration] = useState(initialPlayback.currentTrack?.durationSec || 0);
  const [volume, setVolume] = useState(initialPlayback.volume ?? 1);
  const [shuffle, setShuffle] = useState(initialPlayback.shuffle);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialPlayback.repeatMode);
  const [autoplay, setAutoplay] = useState(initialPlayback.autoplay);
  const [lyricsEnabled, setLyricsEnabled] = useState(initialPlayback.lyricsEnabled);
  const [dsp, setDsp] = useState<DspSettings>(initialPlayback.dsp);
  const [streamMeta, setStreamMeta] = useState<StreamMeta | null>(null);

  // Lyrics state
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Library, Likes, Offline, History state
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => loadLikedTracks());
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() => loadRecentlyPlayed());
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());

  // Navigation & Modal state
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [dspSheetOpen, setDspSheetOpen] = useState(false);
  const [spotifyModalOpen, setSpotifyModalOpen] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [librarySubView, setLibrarySubView] = useState<'root' | 'favorites' | 'recent' | 'downloaded'>('root');
  const [newPlaylistModalOpen, setNewPlaylistModalOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [syncingPlaylistId, setSyncingPlaylistId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Shared playlist preview banner/modal
  const [sharedPreview, setSharedPreview] = useState<{
    name: string;
    tracks: Track[];
    spotifyUrl?: string;
    spotifyId?: string;
  } | null>(null);

  // YouTube Music Home, Trending, Recommendations & Search state
  const [homeSections, setHomeSections] = useState<HomeSection[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [recommendedBasis, setRecommendedBasis] = useState<string>('Popular picks tailored to your taste');
  const [recommendedLoading, setRecommendedLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchAutoRadio, setSearchAutoRadio] = useState<boolean>(() => loadSearchAutoRadio());
  const [similarTracks, setSimilarTracks] = useState<Track[]>([]);
  const [similarGenreHint, setSimilarGenreHint] = useState('');
  const [similarLoading, setSimilarLoading] = useState(false);
  const [activeCollection, setActiveCollection] = useState<{
    id: string;
    type: string;
    title: string;
    subtitle: string;
    thumbnail: string;
    tracks: Track[];
  } | null>(null);
  const [collectionLoading, setCollectionLoading] = useState(false);

  // Sleep Timer
  const [sleepMinutesLeft, setSleepMinutesLeft] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<TunelyAudioEngine | null>(null);
  const restoredFirstLoadRef = useRef(false);
  const playCountSinceRecsRef = useRef(0);
  const prevVolumeRef = useRef<number>((initialPlayback.volume ?? 1) > 0 ? (initialPlayback.volume ?? 1) : 1);
  const isDraggingSeekRef = useRef(false);
  const scrubTimeRef = useRef<number | null>(null);
  const callbacksRef = useRef<{
    onNext: () => void;
    onPrev: () => void;
    onError: (msg: string) => void;
  }>({
    onNext: () => {},
    onPrev: () => {},
    onError: () => {},
  });

  // Latest state refs for engine callbacks
  const stateRef = useRef({
    currentTrack,
    queue,
    originalQueue,
    currentTime,
    isPlaying,
    shuffle,
    repeatMode,
    autoplay,
    searchAutoRadio,
    volume,
    lyricsEnabled,
    dsp,
  });
  stateRef.current = {
    currentTrack,
    queue,
    originalQueue,
    currentTime,
    isPlaying,
    shuffle,
    repeatMode,
    autoplay,
    searchAutoRadio,
    volume,
    lyricsEnabled,
    dsp,
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const {
    updateAvailable,
    isChecking: isCheckingUpdate,
    isUpdating: isApplyingUpdate,
    checkForUpdate,
    applyUpdate,
  } = useAppUpdater(isPlaying, showToast);

  // Apply Dark / Light theme cleanly to <html> and iOS status bar meta
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff');
    }
    saveTheme(theme);
  }, [theme]);

  // Load IndexedDB playlists & offline audio metadata on startup + handle shared URL hashes (#s= or #p=)
  useEffect(() => {
    loadPlaylists().then(setPlaylists);
    listOfflineTracksMeta().then(setOfflineTracks);

    const handleHash = async () => {
      const decoded = await decodeShareHash(window.location.hash);
      if (!decoded) return;
      if (decoded.type === 'spotify') {
        try {
          const res = await fetch('/api/spotify/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: `https://open.spotify.com/playlist/${decoded.spotifyId}`,
            }),
          });
          if (res.ok) {
            const data: SpotifyImportResponse = await res.json();
            setSharedPreview({
              name: data.name,
              tracks: data.tracks,
              spotifyUrl: data.sourceUrl,
              spotifyId: data.spotifyPlaylistId,
            });
          }
        } catch {
          // ignore
        }
      } else if (decoded.type === 'custom') {
        setSharedPreview({ name: decoded.name, tracks: decoded.tracks });
      }
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const fetchRecommendations = useCallback(async (seedTrack?: Track) => {
    setRecommendedLoading(true);
    try {
      const profile = loadListeningProfile();
      const sortedTracks = Object.values(profile.trackCounts).sort(
        (a, b) => b.lastPlayedAt - a.lastPlayedAt
      );
      const recentIds = sortedTracks
        .map((e) => e.track.ytId)
        .filter((id): id is string => Boolean(id))
        .slice(0, 6);
      const topArtists = Object.entries(profile.artistCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([name]) => name)
        .slice(0, 4);
      const latest = seedTrack || sortedTracks[0]?.track || loadRecentlyPlayed()[0];

      const res = await fetch('/api/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recentIds,
          topArtists,
          seedTitle: latest?.title || '',
          seedArtist: latest?.artist || '',
        }),
      });
      if (res.ok) {
        const data: RecommendationsResponse = await res.json();
        setRecommendedTracks(Array.isArray(data.tracks) ? data.tracks : []);
        if (data.basis) setRecommendedBasis(data.basis);
      }
    } catch {
      // ignore
    } finally {
      setRecommendedLoading(false);
    }
  }, []);

  // Fetch YouTube Music Home, Trending mainstream songs & Personalized Recommendations
  useEffect(() => {
    let mounted = true;
    setHomeLoading(true);
    setTrendingLoading(true);

    fetch('/api/yt/home')
      .then((r) => r.json())
      .then((data) => {
        if (mounted && Array.isArray(data.sections)) {
          setHomeSections(data.sections);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setHomeLoading(false);
      });

    fetch('/api/trending')
      .then((r) => r.json())
      .then((data: TrendingResponse) => {
        if (mounted && Array.isArray(data.tracks)) {
          setTrendingTracks(data.tracks);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setTrendingLoading(false);
      });

    fetchRecommendations();

    return () => {
      mounted = false;
    };
  }, []);

  // Load Lyrics whenever currentTrack changes
  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      return;
    }
    let cancelled = false;
    const cacheKey = `v2:${currentTrack.ytId || ''}::${currentTrack.title}::${currentTrack.artist}`.toLowerCase();

    const fetchTrackLyrics = async () => {
      setLyricsLoading(true);
      const cached = await getCachedLyrics(cacheKey);
      if (cached && !cancelled) {
        setLyrics(cached);
        setLyricsLoading(false);
        return;
      }
      try {
        const params = new URLSearchParams({
          title: currentTrack.title,
          artist: currentTrack.artist,
        });
        if (currentTrack.album) params.set('album', currentTrack.album);
        if (currentTrack.durationSec) params.set('duration', String(currentTrack.durationSec));
        if (currentTrack.ytId) params.set('ytId', currentTrack.ytId);
        const res = await fetch(`/api/lyrics?${params.toString()}`);
        const data: LyricsPayload = await res.json();
        if (!cancelled) {
          setLyrics(data);
          if (data.mode !== 'none') {
            setCachedLyrics(cacheKey, data);
          }
        }
      } catch {
        if (!cancelled) setLyrics({ mode: 'none', source: 'None', lines: [] });
      } finally {
        if (!cancelled) setLyricsLoading(false);
      }
    };

    fetchTrackLyrics();
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist]);

  // Persist playback state smoothly
  useEffect(() => {
    const timer = window.setTimeout(() => {
      savePlaybackState({
        currentTrack,
        queue,
        originalQueue,
        currentTime,
        shuffle,
        repeatMode,
        autoplay,
        volume,
        lyricsEnabled,
        dsp,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [currentTrack, queue, originalQueue, Math.floor(currentTime), shuffle, repeatMode, autoplay, volume, lyricsEnabled, dsp]);

  // Play track helper
  const playTrack = useCallback(
    async (track: Track, contextList?: Track[], autoPlay = true, startAt = 0) => {
      if (contextList && contextList.length > 0) {
        setOriginalQueue(contextList);
        if (stateRef.current.shuffle) {
          const rest = contextList.filter((t) => t.id !== track.id).sort(() => Math.random() - 0.5);
          setQueue([track, ...rest]);
        } else {
          setQueue(contextList);
        }
      } else if (!stateRef.current.queue.some((t) => t.id === track.id)) {
        setQueue((prev) => [track, ...prev]);
        setOriginalQueue((prev) => [track, ...prev]);
      }

      setCurrentTrack(track);
      setCurrentTime(startAt);
      setDuration(track.durationSec || 0);

      // Record Recently Played & update personalized listening profile
      setRecentlyPlayed((prev) => {
        const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 40);
        saveRecentlyPlayed(next);
        return next;
      });
      try {
        recordTrackPlayInProfile(track);
      } catch {
        // ignore profile storage issues
      }
      playCountSinceRecsRef.current += 1;
      if (playCountSinceRecsRef.current >= 3) {
        playCountSinceRecsRef.current = 0;
        fetchRecommendations(track);
      }

      if (engineRef.current) {
        try {
          const resolved = await engineRef.current.loadTrack(track, autoPlay, startAt);
          if (resolved.ytId && resolved.ytId !== track.ytId) {
            setCurrentTrack(resolved);
            setQueue((prev) => prev.map((t) => (t.id === track.id ? resolved : t)));
          }
        } catch {
          setIsAudioLoading(false);
          showToast('Could not load this song. Please try another track.');
        }
      }
    },
    [fetchRecommendations, showToast]
  );

  const handleNextTrack = useCallback(async () => {
    const { currentTrack: cur, queue: q, repeatMode: rep, autoplay: auto, searchAutoRadio: sRadio } = stateRef.current;
    if (!cur) return;

    if (rep === 'one') {
      engineRef.current?.seek(0);
      engineRef.current?.play();
      return;
    }

    const idx = q.findIndex((t) => t.id === cur.id || (Boolean(cur.ytId) && t.ytId === cur.ytId));
    if (idx >= 0 && idx + 1 < q.length) {
      await playTrack(q[idx + 1]);
      return;
    }

    if (rep === 'all' && q.length > 0) {
      await playTrack(q[0]);
      return;
    }

    if (auto || sRadio) {
      try {
        const url = cur.ytId
          ? `/api/yt/related?id=${encodeURIComponent(cur.ytId)}&title=${encodeURIComponent(cur.title)}&artist=${encodeURIComponent(cur.artist)}`
          : `/api/yt/related?title=${encodeURIComponent(cur.title)}&artist=${encodeURIComponent(cur.artist)}`;
        const res = await fetch(url);
        const data: RelatedTracksResponse = await res.json();
        const nextTracks: Track[] = data.tracks || [];
        const fresh = nextTracks.filter((nt) => !q.some((qt) => qt.ytId === nt.ytId));
        if (fresh.length > 0) {
          const updated = [...q, ...fresh];
          setQueue(updated);
          setOriginalQueue(updated);
          await playTrack(fresh[0]);
          return;
        }
      } catch {
        // ignore
      }
    }

    setIsPlaying(false);
  }, [playTrack]);

  const handlePrevTrack = useCallback(async () => {
    const { currentTrack: cur, queue: q, currentTime: pos, repeatMode: rep } = stateRef.current;
    if (!cur) return;
    if (pos > 3) {
      engineRef.current?.seek(0);
      setCurrentTime(0);
      return;
    }
    const idx = q.findIndex((t) => t.id === cur.id || (Boolean(cur.ytId) && t.ytId === cur.ytId));
    if (idx > 0) {
      await playTrack(q[idx - 1]);
    } else if (rep === 'all' && q.length > 0) {
      await playTrack(q[q.length - 1]);
    } else {
      engineRef.current?.seek(0);
      setCurrentTime(0);
    }
  }, [playTrack]);

  // Keep engine event callbacks always pointing at latest handlers without recreating the engine
  callbacksRef.current = {
    onNext: () => {
      void handleNextTrack();
    },
    onPrev: () => {
      void handlePrevTrack();
    },
    onError: showToast,
  };

  const applyVolume = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    if (clamped > 0.001) {
      prevVolumeRef.current = clamped;
    }
    setVolume(clamped);
    engineRef.current?.setVolume(clamped);
  }, []);

  const toggleMute = useCallback(() => {
    if (stateRef.current.volume > 0.001) {
      prevVolumeRef.current = stateRef.current.volume;
      setVolume(0);
      engineRef.current?.setVolume(0);
    } else {
      const restore = prevVolumeRef.current > 0.001 ? prevVolumeRef.current : 1;
      setVolume(restore);
      engineRef.current?.setVolume(restore);
    }
  }, []);

  // Initialize TunelyAudioEngine exactly once for the lifetime of the app
  useEffect(() => {
    const engine = new TunelyAudioEngine({
      onTimeUpdate: (t, d) => {
        if (!isDraggingSeekRef.current) {
          setCurrentTime(t);
        }
        if (d > 0) setDuration(d);
      },
      onEnded: () => {
        callbacksRef.current.onNext();
      },
      onPlayStateChange: (playing) => setIsPlaying(playing),
      onLoadingChange: (loading) => setIsAudioLoading(loading),
      onMetaChange: (meta) => setStreamMeta(meta),
      onNextTrack: () => callbacksRef.current.onNext(),
      onPrevTrack: () => callbacksRef.current.onPrev(),
      onError: (msg) => callbacksRef.current.onError(msg),
    });
    engine.setVolume(initialPlayback.volume ?? 1);
    engine.applyDsp(initialPlayback.dsp);
    engineRef.current = engine;

    // Restore last played track silently (paused at saved position)
    if (!restoredFirstLoadRef.current && initialPlayback.currentTrack) {
      restoredFirstLoadRef.current = true;
      engine.loadTrack(initialPlayback.currentTrack, false, initialPlayback.currentTime || 0);
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Sync DSP changes to engine
  useEffect(() => {
    engineRef.current?.applyDsp(dsp);
  }, [dsp]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepMinutesLeft === null) return;
    if (sleepMinutesLeft <= 0) {
      engineRef.current?.pause();
      setSleepMinutesLeft(null);
      showToast('Sleep timer ended — playback paused.');
      return;
    }
    const timer = window.setTimeout(() => {
      setSleepMinutesLeft((m) => (m !== null ? m - 1 : null));
    }, 60_000);
    return () => window.clearTimeout(timer);
  }, [sleepMinutesLeft, showToast]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) {
      if (recentlyPlayed.length > 0) {
        playTrack(recentlyPlayed[0], recentlyPlayed);
      }
      return;
    }
    if (isPlaying) {
      engineRef.current?.pause();
    } else {
      engineRef.current?.play();
    }
  }, [currentTrack, isPlaying, playTrack, recentlyPlayed]);

  // Global Keyboard Shortcuts (Space/K = Pause/Play, ArrowRight/N = Next, ArrowLeft/P = Prev, L = Lyrics, M = Mute, / = Search)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isInput) return;

      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.code === 'ArrowRight' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (e.shiftKey) {
          engineRef.current?.seek(stateRef.current.currentTime + 10);
        } else {
          handleNextTrack();
        }
      } else if (e.code === 'ArrowLeft' || e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (e.shiftKey) {
          engineRef.current?.seek(Math.max(0, stateRef.current.currentTime - 10));
        } else {
          handlePrevTrack();
        }
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLyricsEnabled((v) => !v);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === '/') {
        e.preventDefault();
        setActiveTab('search');
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNextTrack, handlePrevTrack, toggleMute, togglePlayPause]);

  // Liked tracks helpers
  const likedIds = useMemo(() => {
    const s = new Set<string>();
    for (const t of likedTracks) {
      s.add(t.id);
      if (t.ytId) s.add(`yt:${t.ytId}`);
    }
    return s;
  }, [likedTracks]);

  const toggleLike = useCallback(
    (track: Track) => {
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id || (track.ytId && t.ytId === track.ytId));
        const next = exists
          ? prev.filter((t) => t.id !== track.id && (!track.ytId || t.ytId !== track.ytId))
          : [track, ...prev];
        saveLikedTracks(next);
        showToast(exists ? 'Removed from Favorite Songs' : 'Added to Favorite Songs');
        return next;
      });
    },
    [showToast]
  );

  // Offline downloads & ZIP folder helpers
  const offlineIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of offlineTracks) {
      s.add(o.id);
      if (o.ytId) s.add(`yt:${o.ytId}`);
    }
    return s;
  }, [offlineTracks]);

  const refreshOfflineList = useCallback(async () => {
    const list = await listOfflineTracksMeta();
    setOfflineTracks(list);
  }, []);

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      setDownloadingIds((prev) => new Set(prev).add(track.id));
      try {
        showToast(`Preparing "${track.title} - ${track.artist}"…`);
        const { filename } = await downloadTrackOfflineAndFile(track, true);
        await refreshOfflineList();
        showToast(`Saved offline & downloaded ${filename}`);
      } catch (err: any) {
        showToast(err?.message || `Could not download "${track.title}".`);
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [refreshOfflineList, showToast]
  );

  const handleRemoveOfflineTrack = useCallback(
    async (meta: OfflineTrackMeta) => {
      await deleteOfflineTrack(meta.id);
      if (meta.ytId && meta.id !== `yt:${meta.ytId}`) {
        await deleteOfflineTrack(`yt:${meta.ytId}`);
      }
      await refreshOfflineList();
      showToast(`Removed "${meta.title}" from offline storage`);
    },
    [refreshOfflineList, showToast]
  );

  const handleDownloadPlaylist = useCallback(
    async (
      playlist: Playlist,
      onProgress: (done: number, total: number, failed: number) => void
    ) => {
      try {
        showToast(`Creating "${playlist.name}" folder…`);
        const res = await downloadPlaylistFolderZip(playlist, onProgress);
        await refreshOfflineList();
        showToast(
          res.failed > 0
            ? `Saved ${res.downloaded} songs into ${res.zipName} (${res.failed} unavailable)`
            : `Downloaded ${res.downloaded} songs into ${res.zipName}`
        );
      } catch (err: any) {
        showToast(err?.message || 'Could not download playlist folder.');
      }
    },
    [refreshOfflineList, showToast]
  );

  // Playlist CRUD + 4-random-thumbnail collage + Spotify Auto-Sync
  const handleSpotifyImported = useCallback(
    async (data: SpotifyImportResponse, autoSync: boolean) => {
      const existing = data.spotifyPlaylistId
        ? playlists.find((p) => p.spotifyPlaylistId === data.spotifyPlaylistId)
        : undefined;

      const collage = pickFourRandomCollageThumbs(data.tracks);
      const now = Date.now();
      const pl: Playlist = existing
        ? {
            ...existing,
            name: data.name,
            description: data.description,
            tracks: data.tracks,
            collageThumbs: collage,
            autoSync,
            lastSyncedAt: now,
            updatedAt: now,
          }
        : {
            id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
            name: data.name,
            description: data.description,
            tracks: data.tracks,
            collageThumbs: collage,
            spotifySourceUrl: data.sourceUrl,
            spotifyPlaylistId: data.spotifyPlaylistId,
            autoSync,
            lastSyncedAt: now,
            createdAt: now,
            updatedAt: now,
          };

      await savePlaylist(pl);
      setPlaylists((prev) => [pl, ...prev.filter((p) => p.id !== pl.id)]);
      setActiveTab('library');
      setLibrarySubView('root');
      setSelectedPlaylistId(pl.id);
      showToast(`Imported "${pl.name}" (${pl.tracks.length} tracks)`);
    },
    [playlists, showToast]
  );

  const syncPlaylistFromSpotify = useCallback(
    async (playlist: Playlist) => {
      if (!playlist.spotifySourceUrl) return;
      setSyncingPlaylistId(playlist.id);
      try {
        const res = await fetch('/api/spotify/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: playlist.spotifySourceUrl }),
        });
        if (!res.ok) throw new Error('Sync failed');
        const data: SpotifyImportResponse = await res.json();
        const existingMap = new Map(playlist.tracks.map((t) => [t.spotifyId || t.id, t]));
        const merged: Track[] = data.tracks.map((fresh) => {
          const prev = existingMap.get(fresh.spotifyId || fresh.id);
          return prev?.ytId ? { ...fresh, ytId: prev.ytId } : fresh;
        });

        const updated: Playlist = {
          ...playlist,
          name: data.name || playlist.name,
          tracks: merged,
          collageThumbs:
            playlist.collageThumbs.length === 4
              ? playlist.collageThumbs
              : pickFourRandomCollageThumbs(merged),
          lastSyncedAt: Date.now(),
          updatedAt: Date.now(),
        };
        await savePlaylist(updated);
        setPlaylists((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        showToast(`Synced "${updated.name}" · ${updated.tracks.length} tracks`);
      } catch {
        showToast('Could not auto-sync Spotify playlist right now.');
      } finally {
        setSyncingPlaylistId(null);
      }
    },
    [showToast]
  );

  // Auto-update Spotify playlist when opened if autoSync is enabled and > 10m stale
  useEffect(() => {
    if (!selectedPlaylistId) return;
    const pl = playlists.find((p) => p.id === selectedPlaylistId);
    if (!pl || !pl.autoSync || !pl.spotifySourceUrl) return;
    const tenMin = 10 * 60 * 1000;
    if (!pl.lastSyncedAt || Date.now() - pl.lastSyncedAt > tenMin) {
      syncPlaylistFromSpotify(pl);
    }
  }, [selectedPlaylistId]);

  const handleCreatePlaylist = async (name: string, initialTracks: Track[] = []) => {
    const now = Date.now();
    const pl: Playlist = {
      id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      tracks: initialTracks,
      collageThumbs: pickFourRandomCollageThumbs(initialTracks),
      createdAt: now,
      updatedAt: now,
    };
    await savePlaylist(pl);
    setPlaylists((prev) => [pl, ...prev]);
    showToast(`Created "${name}"`);
    return pl;
  };

  const handleAddTrackToPlaylist = async (playlistId: string, track: Track) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    if (target.tracks.some((t) => t.id === track.id || (track.ytId && t.ytId === track.ytId))) {
      showToast(`Already in "${target.name}"`);
      return;
    }
    const nextTracks = [...target.tracks, track];
    const updated: Playlist = {
      ...target,
      tracks: nextTracks,
      collageThumbs: pickFourRandomCollageThumbs(nextTracks),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
    showToast(`Added to "${target.name}"`);
  };

  const handleRemoveTrackFromPlaylist = async (playlistId: string, index: number) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    const nextTracks = target.tracks.filter((_, idx) => idx !== index);
    const updated: Playlist = {
      ...target,
      tracks: nextTracks,
      collageThumbs: pickFourRandomCollageThumbs(nextTracks),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
  };

  const handleShufflePlaylistCover = async (playlistId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    const updated: Playlist = {
      ...target,
      collageThumbs: pickFourRandomCollageThumbs(target.tracks),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
    showToast('Generated new 4-track collage cover');
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    await deletePlaylistFromDb(playlistId);
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
    setSelectedPlaylistId(null);
    showToast('Playlist deleted');
  };

  const handleSharePlaylist = async (playlist: Playlist) => {
    const shortUrl = await generateShortShareUrl(playlist);
    try {
      if (navigator.share && /iphone|ipad|android/i.test(navigator.userAgent)) {
        await navigator.share({ title: `${playlist.name} on Tunely`, url: shortUrl });
      } else {
        await navigator.clipboard.writeText(shortUrl);
      }
    } catch {
      try {
        await navigator.clipboard.writeText(shortUrl);
      } catch {
        // ignore
      }
    }
    return shortUrl;
  };

  // Persist searchAutoRadio toggle
  useEffect(() => {
    saveSearchAutoRadio(searchAutoRadio);
  }, [searchAutoRadio]);

  // Deduplicated pool of all user library tracks for instant Title -> Artist -> Album filtering with dimmed non-matches
  const libraryTrackPool = useMemo(() => {
    const seen = new Set<string>();
    const pool: Track[] = [];
    const add = (t: Track) => {
      const k = t.ytId ? `yt:${t.ytId}` : t.id;
      if (seen.has(k)) return;
      seen.add(k);
      pool.push(t);
    };
    likedTracks.forEach(add);
    recentlyPlayed.forEach(add);
    playlists.forEach((p) => p.tracks.forEach(add));
    offlineTracks.forEach((o) =>
      add({
        id: o.id,
        ytId: o.ytId,
        title: o.title,
        artist: o.artist,
        album: o.album,
        durationSec: o.durationSec,
        thumbnail: o.thumbnail,
      })
    );
    return pool;
  }, [likedTracks, recentlyPlayed, playlists, offlineTracks]);

  // Live Title -> Artist -> Album ranking of library tracks (never deletes non-matches; greys them out)
  const rankedLibrarySearch = useMemo(
    () => rankTracksForQuery(libraryTrackPool, searchQuery),
    [libraryTrackPool, searchQuery]
  );

  // Live Title -> Artist -> Album ranking of active online search results (keeps non-matching dimmed)
  const rankedOnlineSongs = useMemo(
    () => (searchResults ? rankTracksForQuery(searchResults.songs, searchQuery) : []),
    [searchResults, searchQuery]
  );

  // Live debounced Similar Genre discovery when typing a song in Search:
  // if player is NOT paused/stopped and Auto-Radio is on, queue similar-genre songs seamlessly!
  useEffect(() => {
    const q = searchQuery.trim();
    if (activeTab !== 'search' || q.length < 3) {
      if (q.length === 0) {
        setSimilarTracks([]);
        setSimilarGenreHint('');
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSimilarLoading(true);
      try {
        const res = await fetch(`/api/yt/related?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data: RelatedTracksResponse = await res.json();
        if (cancelled) return;
        const found = Array.isArray(data.tracks) ? data.tracks : [];
        setSimilarTracks(found);
        setSimilarGenreHint(data.genreHint || `Similar to "${q}"`);

        // Only auto-queue when Auto-Radio is enabled AND player is currently playing (not paused/stopped)
        if (stateRef.current.searchAutoRadio && stateRef.current.isPlaying && found.length > 0) {
          setQueue((prev) => {
            const cur = stateRef.current.currentTrack;
            const curIdx = cur
              ? prev.findIndex((t) => t.id === cur.id || (Boolean(cur.ytId) && t.ytId === cur.ytId))
              : -1;
            const existingIds = new Set(prev.map((t) => t.ytId || t.id));
            const fresh = found.filter((t) => !existingIds.has(t.ytId || t.id)).slice(0, 12);
            if (fresh.length === 0) return prev;
            if (curIdx >= 0) {
              return [...prev.slice(0, curIdx + 1), ...fresh, ...prev.slice(curIdx + 1)];
            }
            return [...prev, ...fresh];
          });
        }
      } catch {
        // ignore transient errors
      } finally {
        if (!cancelled) setSimilarLoading(false);
      }
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, activeTab]);

  // Helper to play a song from Search and automatically attach similar-genre tracks behind it
  const playTrackWithSimilarRadio = useCallback(
    async (song: Track, baseList: Track[]) => {
      const merged = [...baseList];
      if (searchAutoRadio && similarTracks.length > 0) {
        const seen = new Set(merged.map((t) => t.ytId || t.id));
        for (const sim of similarTracks) {
          const key = sim.ytId || sim.id;
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(sim);
          }
        }
      }
      await playTrack(song, merged);

      // Refresh true radio matches specifically for the chosen song ID in background
      if (searchAutoRadio && song.ytId) {
        try {
          const res = await fetch(
            `/api/yt/related?id=${encodeURIComponent(song.ytId)}&title=${encodeURIComponent(song.title)}&artist=${encodeURIComponent(song.artist)}`
          );
          if (res.ok) {
            const data: RelatedTracksResponse = await res.json();
            if (Array.isArray(data.tracks) && data.tracks.length > 0) {
              setSimilarTracks(data.tracks);
              setSimilarGenreHint(data.genreHint || `Similar to ${song.title}`);
              setQueue((prev) => {
                const seenIds = new Set(prev.map((t) => t.ytId || t.id));
                const fresh = data.tracks.filter((t) => !seenIds.has(t.ytId || t.id));
                return fresh.length > 0 ? [...prev, ...fresh] : prev;
              });
            }
          }
        } catch {
          // ignore
        }
      }
    },
    [playTrack, searchAutoRadio, similarTracks]
  );

  // Search Execution + Search History Persistence
  const executeSearch = useCallback(async (queryText: string) => {
    const q = queryText.trim();
    if (!q) return;
    setSearchQuery(q);
    setActiveTab('search');
    setSearchLoading(true);
    setActiveCollection(null);

    setSearchHistory((prev) => {
      const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 25);
      saveSearchHistory(next);
      return next;
    });

    try {
      const res = await fetch(`/api/yt/search?q=${encodeURIComponent(q)}`);
      const data: SearchResults = await res.json();
      setSearchResults(data);
    } catch {
      showToast('Search failed. Check your connection.');
    } finally {
      setSearchLoading(false);
    }
  }, [showToast]);

  const openCollection = async (item: HomeSectionItem) => {
    if (item.type === 'song') {
      playTrack({
        id: `yt:${item.id}`,
        ytId: item.id,
        title: item.title,
        artist: item.subtitle || 'YouTube Music',
        durationSec: item.durationSec || 0,
        thumbnail: item.thumbnail,
      });
      return;
    }

    setCollectionLoading(true);
    try {
      const res = await fetch(
        `/api/yt/collection?id=${encodeURIComponent(item.id)}&type=${encodeURIComponent(item.type)}`
      );
      const data = await res.json();
      if (data?.tracks) {
        setActiveCollection(data);
      }
    } catch {
      showToast('Could not load collection.');
    } finally {
      setCollectionLoading(false);
    }
  };

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  const toggleShuffle = () => {
    setShuffle((prev) => {
      const next = !prev;
      if (next && currentTrack) {
        const rest = originalQueue.filter((t) => t.id !== currentTrack.id).sort(() => Math.random() - 0.5);
        setQueue([currentTrack, ...rest]);
      } else {
        setQueue(originalQueue);
      }
      return next;
    });
  };

  const cycleRepeat = () => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  };

  const renderCollectionModal = () => {
    if (!activeCollection && !collectionLoading) return null;
    return (
      <div className="space-y-6 pb-8">
        <button
          type="button"
          onClick={() => setActiveCollection(null)}
          className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-[#FA243C] font-semibold text-sm"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Back</span>
        </button>

        {collectionLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-[#FA243C]" />
          </div>
        ) : (
          activeCollection && (
            <>
              <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
                <ArtworkImage
                  src={activeCollection.thumbnail}
                  alt={activeCollection.title}
                  className="w-48 h-48 sm:w-56 sm:h-56 rounded-2xl shadow-xl shrink-0"
                />
                <div className="text-center sm:text-left space-y-2">
                  <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-balance">
                    {activeCollection.title}
                  </h1>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">
                    {activeCollection.subtitle} · {activeCollection.tracks.length} tracks
                  </p>
                  <div className="flex flex-wrap justify-center sm:justify-start gap-3 pt-2">
                    <button
                      type="button"
                      disabled={activeCollection.tracks.length === 0}
                      onClick={() => playTrack(activeCollection.tracks[0], activeCollection.tracks)}
                      className="min-h-[44px] px-7 rounded-xl bg-[#FA243C] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#e01e34] transition"
                    >
                      <Play className="w-4 h-4 fill-white" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCreatePlaylist(activeCollection.title, activeCollection.tracks)
                      }
                      className="min-h-[44px] px-5 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-sm font-semibold inline-flex items-center gap-2"
                    >
                      <Plus className="w-4 h-4 text-[#FA243C]" />
                      <span>Save to Library</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-black/5 dark:divide-white/5">
                {activeCollection.tracks.map((t, idx) => (
                  <TrackRow
                    key={`${t.id}-${idx}`}
                    track={t}
                    index={idx}
                    isActive={Boolean(currentTrack && (t.id === currentTrack.id || t.ytId === currentTrack.ytId))}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(t.id) || (t.ytId ? likedIds.has(`yt:${t.ytId}`) : false)}
                    isOffline={offlineIds.has(t.id) || (t.ytId ? offlineIds.has(`yt:${t.ytId}`) : false)}
                    isDownloading={downloadingIds.has(t.id)}
                    onPlay={() => playTrack(t, activeCollection.tracks)}
                    onToggleLike={() => toggleLike(t)}
                    onAddToPlaylist={() => setAddToPlaylistTrack(t)}
                    onDownload={() => handleDownloadTrack(t)}
                  />
                ))}
              </div>
            </>
          )
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh md:h-dvh md:overflow-hidden flex bg-white dark:bg-black text-neutral-950 dark:text-white">
      {/* Hidden YouTube Music Player Host */}
      <div className="fixed bottom-0 right-0 w-px h-px opacity-[0.001] overflow-hidden pointer-events-none">
        <div id="tunely-yt-iframe-host" />
      </div>

      {/* Desktop Left Apple Music Sidebar (Seamless scrolling when playlists grow) */}
      <aside className="hidden md:flex md:h-dvh md:overflow-y-auto seamless-scroll md:w-64 lg:w-72 shrink-0 flex-col border-r border-black/[0.08] dark:border-white/[0.08] bg-neutral-50/80 dark:bg-[#111113]/90 backdrop-blur-2xl px-4 py-5 select-none">
        <div className="flex items-center justify-between px-2 mb-5">
          <TunelyLogo size={28} />
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label="Toggle dark or light theme"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-neutral-300" /> : <Moon className="w-4 h-4 text-neutral-700" />}
          </button>
        </div>

        {/* Desktop Quick Search */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeSearch(searchQuery);
          }}
          className="relative mb-5"
        >
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            placeholder="Search songs, artists…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm outline-none border border-transparent focus:border-[#FA243C]"
          />
        </form>

        <nav className="space-y-1">
          {[
            { id: 'home' as const, label: 'Home', icon: Home },
            { id: 'new' as const, label: 'New', icon: LayoutGrid },
            { id: 'radio' as const, label: 'Radio', icon: Radio },
            { id: 'library' as const, label: 'Library', icon: Library },
            { id: 'search' as const, label: 'Search', icon: Search },
          ].map((nav) => {
            const Icon = nav.icon;
            const active = activeTab === nav.id && !activeCollection;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  setActiveTab(nav.id);
                  setActiveCollection(null);
                  if (nav.id === 'library') {
                    setSelectedPlaylistId(null);
                    setLibrarySubView('root');
                  }
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                  active
                    ? 'bg-[#FA243C]/12 text-[#FA243C]'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{nav.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-6 pt-5 border-t border-black/[0.08] dark:border-white/[0.08] flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Playlists
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSpotifyModalOpen(true)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#FA243C]"
                title="Import Spotify link"
              >
                <Link2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setNewPlaylistModalOpen(true)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                title="Create playlist"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[160px] overflow-y-auto seamless-scroll mask-scroll-y space-y-1 pr-1 py-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setSelectedPlaylistId(null);
                setLibrarySubView('favorites');
                setActiveCollection(null);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition ${
                activeTab === 'library' && librarySubView === 'favorites' && !selectedPlaylistId
                  ? 'bg-[#FA243C]/12 text-[#FA243C]'
                  : 'hover:bg-black/5 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Heart className="w-4 h-4 text-[#FA243C] fill-[#FA243C] shrink-0" />
              <span className="truncate flex-1">Favorite Songs</span>
              <span className="font-mono-tabular text-neutral-400">{likedTracks.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setSelectedPlaylistId(null);
                setLibrarySubView('downloaded');
                setActiveCollection(null);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition ${
                activeTab === 'library' && librarySubView === 'downloaded' && !selectedPlaylistId
                  ? 'bg-[#FA243C]/12 text-[#FA243C]'
                  : 'hover:bg-black/5 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Download className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate flex-1">Offline Songs</span>
              <span className="font-mono-tabular text-neutral-400">{offlineTracks.length}</span>
            </button>

            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  setActiveTab('library');
                  setLibrarySubView('root');
                  setSelectedPlaylistId(pl.id);
                  setActiveCollection(null);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-left transition ${
                  selectedPlaylistId === pl.id && activeTab === 'library'
                    ? 'bg-[#FA243C]/12 text-[#FA243C]'
                    : 'hover:bg-black/5 dark:hover:bg-white/[0.06]'
                }`}
              >
                <PlaylistArtwork playlist={pl} className="w-6 h-6 shrink-0" rounded="rounded-md" />
                <span className="truncate flex-1">{pl.name}</span>
              </button>
            ))}
          </div>

          <div className="pt-2 space-y-2 pb-1 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => (updateAvailable ? applyUpdate() : checkForUpdate(true))}
              disabled={isCheckingUpdate || isApplyingUpdate}
              className={`w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                updateAvailable
                  ? 'bg-[#FA243C] text-white hover:bg-[#e01e34]'
                  : 'bg-neutral-100/80 dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/80 dark:hover:bg-white/10'
              } disabled:opacity-60`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isCheckingUpdate || isApplyingUpdate ? 'animate-spin' : ''}`}
              />
              <span>
                {isApplyingUpdate
                  ? 'Updating…'
                  : updateAvailable
                    ? 'Update Available'
                    : isCheckingUpdate
                      ? 'Checking…'
                      : 'Check for Updates'}
              </span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Scrollable Viewport (seamless independent scroll on desktop) */}
      <main className="flex-1 min-w-0 md:h-dvh md:overflow-y-auto seamless-scroll scroll-smooth flex flex-col">
        <div
          className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 pt-safe pt-4 pb-[calc(148px+env(safe-area-inset-bottom,0px))] md:pb-32"
        >
          {/* Mobile Top Brand Header */}
          <div className="flex md:hidden items-center justify-between gap-3 pb-4">
            <TunelyLogo size={26} />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSpotifyModalOpen(true)}
                className="min-w-[40px] min-h-[40px] px-3 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-[#FA243C]" />
                <span>Spotify</span>
              </button>
              <button
                type="button"
                onClick={() => (updateAvailable ? applyUpdate() : checkForUpdate(true))}
                disabled={isCheckingUpdate || isApplyingUpdate}
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition ${
                  updateAvailable
                    ? 'bg-[#FA243C] text-white'
                    : 'bg-neutral-100 dark:bg-[#1C1C1E]'
                }`}
                aria-label={updateAvailable ? 'Update app' : 'Check for updates'}
                title={updateAvailable ? 'Update app' : 'Check for updates'}
              >
                <RefreshCw
                  className={`w-4 h-4 ${isCheckingUpdate || isApplyingUpdate ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-[#1C1C1E]"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Update Available Banner (only shown when a newer version is live on the server) */}
          {updateAvailable && (
            <div className="mb-5 px-4 py-3 rounded-2xl bg-[#FA243C]/12 border border-[#FA243C]/25 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-neutral-950 dark:text-white">
                  New version available
                </div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300">
                  Refresh app files without losing playlists, likes, or offline songs.
                </div>
              </div>
              <button
                type="button"
                onClick={() => applyUpdate()}
                disabled={isApplyingUpdate}
                className="shrink-0 min-h-[38px] px-4 rounded-xl bg-[#FA243C] text-white text-xs font-semibold hover:bg-[#e01e34] transition disabled:opacity-60"
              >
                {isApplyingUpdate ? 'Updating…' : 'Update Now'}
              </button>
            </div>
          )}

          {/* Shared Playlist Preview Banner */}
          {sharedPreview && (
            <div className="mb-6 p-4 rounded-2xl bg-[#FA243C]/10 border border-[#FA243C]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[#FA243C]">Shared Tunely Playlist</div>
                <h3 className="font-display text-lg font-bold">{sharedPreview.name}</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {sharedPreview.tracks.length} tracks ready to play or save
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (sharedPreview.tracks[0]) {
                      playTrack(sharedPreview.tracks[0], sharedPreview.tracks);
                    }
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#FA243C] text-white text-xs font-semibold"
                >
                  Play Now
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (sharedPreview.spotifyUrl) {
                      await handleSpotifyImported(
                        {
                          name: sharedPreview.name,
                          description: '',
                          sourceUrl: sharedPreview.spotifyUrl,
                          spotifyPlaylistId: sharedPreview.spotifyId,
                          totalCount: sharedPreview.tracks.length,
                          tracks: sharedPreview.tracks,
                        },
                        true
                      );
                    } else {
                      const created = await handleCreatePlaylist(
                        sharedPreview.name,
                        sharedPreview.tracks
                      );
                      setActiveTab('library');
                      setSelectedPlaylistId(created.id);
                    }
                    window.history.replaceState(null, '', window.location.pathname);
                    setSharedPreview(null);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-white dark:bg-[#1C1C1E] text-xs font-semibold border border-black/10 dark:border-white/10"
                >
                  Save Playlist
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState(null, '', window.location.pathname);
                    setSharedPreview(null);
                  }}
                  className="p-2 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                  aria-label="Dismiss"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Collection Drill-Down */}
          {(activeCollection || collectionLoading) ? (
            renderCollectionModal()
          ) : (
            <>
              {/* HOME TAB */}
              {activeTab === 'home' && (
                <div className="space-y-8">
                  <div className="mt-4 md:mt-6 flex items-end justify-between gap-4 border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                      Home
                    </h1>
                    <button
                      type="button"
                      onClick={() => setDspSheetOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-xs font-semibold hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] transition"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#FA243C]" />
                      <span>{dsp.losslessEnabled ? 'Lossless DSP' : 'Audio EQ'}</span>
                    </button>
                  </div>

                  {/* Editorial Spatial Spotlight */}
                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    <div className="lg:col-span-7 relative rounded-3xl overflow-hidden min-h-[210px] sm:min-h-[250px] flex flex-col justify-end p-6 text-white shadow-lg">
                      <img
                        src="/src/assets/images/tunely_editorial_spatial_1796961178725.jpg"
                        alt="Lossless Audio Studio"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
                      <div className="relative z-10 max-w-md space-y-2">
                        <div className="text-xs font-semibold text-[#FF5C77]">
                          Ad-Free YouTube Music · 24-Bit DSP
                        </div>
                        <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-balance">
                          Import unlimited Spotify playlists in seconds.
                        </h2>
                        <div className="pt-1 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSpotifyModalOpen(true)}
                            className="min-h-[40px] px-4 rounded-xl bg-[#FA243C] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#e01e34] transition"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Import Spotify URL</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDspSheetOpen(true)}
                            className="min-h-[40px] px-4 rounded-xl bg-white/15 backdrop-blur-md text-white text-xs font-semibold hover:bg-white/25 transition"
                          >
                            Configure Lossless EQ
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Recently Played Quick Grid */}
                    <div className="lg:col-span-5 rounded-3xl bg-neutral-100 dark:bg-[#1C1C1E] p-5 flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-display text-lg font-bold">Recently Played</h3>
                        {recentlyPlayed.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('library');
                              setLibrarySubView('recent');
                            }}
                            className="text-xs font-semibold text-[#FA243C]"
                          >
                            See All
                          </button>
                        )}
                      </div>
                      {recentlyPlayed.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-center py-6 text-neutral-500 dark:text-neutral-400">
                          <Disc3 className="w-8 h-8 mb-2 opacity-40" />
                          <p className="text-xs">
                            Your recently played tracks and last playback position save automatically.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {recentlyPlayed.slice(0, 3).map((t) => (
                            <TrackRow
                              key={t.id}
                              track={t}
                              isActive={Boolean(currentTrack && currentTrack.id === t.id)}
                              isPlaying={isPlaying}
                              onPlay={() => playTrack(t, recentlyPlayed)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Saved Playlists Shelf */}
                  {playlists.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-xl font-bold">Your Playlists</h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab('library')}
                          className="text-xs font-semibold text-[#FA243C]"
                        >
                          Library
                        </button>
                      </div>
                      <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                        {playlists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('library');
                              setSelectedPlaylistId(pl.id);
                            }}
                            className="w-40 sm:w-44 shrink-0 text-left group"
                          >
                            <PlaylistArtwork
                              playlist={pl}
                              className="w-full aspect-square group-hover:scale-[1.02] transition-transform"
                              rounded="rounded-2xl"
                            />
                            <div className="mt-2 text-sm font-semibold truncate">{pl.name}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular">
                              {pl.tracks.length} tracks
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Personalized Recommendations Based on Listening History */}
                  <section className="space-y-3">
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FA243C]">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Made For You</span>
                        </div>
                        <h2 className="font-display text-xl font-bold">Recommended For You</h2>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                          {recommendedBasis}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {recommendedTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(recommendedTracks[0], recommendedTracks)}
                            className="min-h-[36px] px-3.5 rounded-xl bg-[#FA243C] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#e01e34] transition"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>Play Mix</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => fetchRecommendations()}
                          disabled={recommendedLoading}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] transition"
                          aria-label="Refresh recommendations"
                        >
                          <RefreshCw className={`w-4 h-4 text-[#FA243C] ${recommendedLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {recommendedLoading && recommendedTracks.length === 0 ? (
                      <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                        {[1, 2, 3, 4, 5].map((i) => (
                          <div key={`rec-sk-${i}`} className="w-40 sm:w-44 shrink-0 space-y-2">
                            <div className="aspect-square rounded-2xl bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                            <div className="h-4 w-3/4 rounded bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                        {recommendedTracks.map((t) => (
                          <button
                            key={`rec-${t.id}`}
                            type="button"
                            onClick={() => playTrack(t, recommendedTracks)}
                            className="w-40 sm:w-44 shrink-0 text-left group"
                          >
                            <div className="relative aspect-square rounded-2xl overflow-hidden shadow-sm">
                              <ArtworkImage
                                src={t.thumbnail}
                                alt={t.title}
                                className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                              />
                              <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <div className="w-10 h-10 rounded-full bg-[#FA243C] text-white flex items-center justify-center shadow-lg">
                                  <Play className="w-4 h-4 fill-white ml-0.5" />
                                </div>
                              </div>
                            </div>
                            <div className="mt-2 text-sm font-semibold truncate">{t.title}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                              {t.artist}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Trending Mainstream & Popular Songs Chart */}
                  <section className="space-y-3">
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FA243C]">
                          <Flame className="w-3.5 h-3.5" />
                          <span>Popular & Mainstream</span>
                        </div>
                        <h2 className="font-display text-xl font-bold">Trending Now</h2>
                      </div>
                      {trendingTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => playTrack(trendingTracks[0], trendingTracks)}
                          className="min-h-[36px] px-3.5 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-[#FA243C] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] transition"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play All</span>
                        </button>
                      )}
                    </div>

                    {trendingLoading && trendingTracks.length === 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                          <div key={`tr-sk-${i}`} className="h-16 rounded-2xl bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1 rounded-3xl bg-neutral-50 dark:bg-[#1C1C1E]/70 p-2 sm:p-3 border border-black/[0.04] dark:border-white/[0.06]">
                        {trendingTracks.slice(0, 12).map((t, idx) => (
                          <TrackRow
                            key={`trend-${t.id}`}
                            track={t}
                            index={idx}
                            isActive={Boolean(
                              currentTrack &&
                                (currentTrack.id === t.id || (t.ytId && currentTrack.ytId === t.ytId))
                            )}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(t.id) || (t.ytId ? likedIds.has(`yt:${t.ytId}`) : false)}
                            isOffline={offlineIds.has(t.id) || (t.ytId ? offlineIds.has(`yt:${t.ytId}`) : false)}
                            isDownloading={downloadingIds.has(t.id)}
                            onPlay={() => playTrack(t, trendingTracks)}
                            onToggleLike={() => toggleLike(t)}
                            onAddToPlaylist={() => setAddToPlaylistTrack(t)}
                            onDownload={() => handleDownloadTrack(t)}
                          />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* YouTube Music Live Feed Sections */}
                  {homeLoading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div key={i} className="space-y-2">
                          <div className="aspect-square rounded-2xl bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                          <div className="h-4 w-3/4 rounded bg-neutral-200 dark:bg-neutral-800 animate-pulse" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    homeSections.slice(0, 4).map((sec) => (
                      <section key={sec.id} className="space-y-3">
                        <h2 className="font-display text-xl font-bold">{sec.title}</h2>
                        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                          {sec.items.map((item) => (
                            <button
                              key={`${sec.id}-${item.id}`}
                              type="button"
                              onClick={() => openCollection(item)}
                              className="w-40 sm:w-44 shrink-0 text-left group"
                            >
                              <div className="relative aspect-square rounded-2xl overflow-hidden shadow-sm">
                                <ArtworkImage
                                  src={item.thumbnail}
                                  alt={item.title}
                                  className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                                />
                              </div>
                              <div className="mt-2 text-sm font-semibold truncate">{item.title}</div>
                              <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                {item.subtitle}
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>
                    ))
                  )}
                </div>
              )}

              {/* NEW TAB */}
              {activeTab === 'new' && (
                <div className="space-y-8">
                  <div className="mt-4 md:mt-6 border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                      New
                    </h1>
                  </div>

                  {homeSections.slice(2).concat(homeSections.slice(0, 2)).map((sec) => (
                    <section key={`new-${sec.id}`} className="space-y-3">
                      <h2 className="font-display text-xl font-bold">{sec.title}</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                        {sec.items.slice(0, 10).map((item) => (
                          <button
                            key={`new-item-${item.id}`}
                            type="button"
                            onClick={() => openCollection(item)}
                            className="text-left group"
                          >
                            <div className="aspect-square rounded-2xl overflow-hidden shadow-sm">
                              <ArtworkImage
                                src={item.thumbnail}
                                alt={item.title}
                                className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                              />
                            </div>
                            <div className="mt-2 text-sm font-semibold truncate">{item.title}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                              {item.subtitle}
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              {/* RADIO TAB */}
              {activeTab === 'radio' && (
                <div className="space-y-8">
                  <div className="mt-4 md:mt-6 border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                      Radio
                    </h1>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {[
                      {
                        title: 'Tunely Hits Radio',
                        subtitle: 'Non-stop global chart toppers with infinite Autoplay',
                        query: 'top pop hits 2025',
                        image: '/src/assets/images/tunely_radio_hits_1796961176972.jpg',
                      },
                      {
                        title: 'Tunely Chill & Late Night',
                        subtitle: 'Atmospheric electronic, ambient R&B, and deep focus',
                        query: 'late night chill r&b electronic',
                        image: '/src/assets/images/tunely_radio_chill_1796961177910.jpg',
                      },
                    ].map((station) => (
                      <button
                        key={station.title}
                        type="button"
                        onClick={async () => {
                          showToast(`Tuning into ${station.title}…`);
                          try {
                            const res = await fetch(
                              `/api/yt/search?q=${encodeURIComponent(station.query)}`
                            );
                            const data: SearchResults = await res.json();
                            if (data.songs.length > 0) {
                              setAutoplay(true);
                              playTrack(data.songs[0], data.songs);
                            }
                          } catch {
                            showToast('Could not start radio station.');
                          }
                        }}
                        className="group relative rounded-3xl overflow-hidden aspect-[16/10] flex flex-col justify-end p-6 text-left text-white shadow-lg"
                      >
                        <img
                          src={station.image}
                          alt={station.title}
                          className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                        <div className="relative z-10">
                          <div className="text-xs font-semibold text-[#FF5C77] mb-1">Live Station</div>
                          <h2 className="font-display text-2xl font-bold">{station.title}</h2>
                          <p className="text-xs text-white/75 mt-1">{station.subtitle}</p>
                        </div>
                      </button>
                    ))}
                  </div>

                  <section className="space-y-3">
                    <h2 className="font-display text-xl font-bold">Instant Mood Stations</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {BROWSE_GENRES.map((g) => (
                        <button
                          key={`radio-${g.label}`}
                          type="button"
                          onClick={async () => {
                            showToast(`Starting ${g.label} Radio…`);
                            const res = await fetch(`/api/yt/search?q=${encodeURIComponent(g.query)}`);
                            const data: SearchResults = await res.json();
                            if (data.songs.length > 0) {
                              setAutoplay(true);
                              playTrack(data.songs[0], data.songs);
                            }
                          }}
                          className={`h-24 rounded-2xl bg-gradient-to-br ${g.gradient} p-4 flex items-end text-left text-white font-display font-bold text-base shadow-sm hover:scale-[1.01] transition`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {/* LIBRARY TAB */}
              {activeTab === 'library' && (
                <div>
                  {selectedPlaylist ? (
                    <PlaylistDetailView
                      playlist={selectedPlaylist}
                      currentTrackId={currentTrack?.id}
                      isPlaying={isPlaying}
                      likedIds={likedIds}
                      offlineIds={offlineIds}
                      downloadingIds={downloadingIds}
                      syncing={syncingPlaylistId === selectedPlaylist.id}
                      onBack={() => setSelectedPlaylistId(null)}
                      onPlayTrack={(track, list) => playTrack(track, list)}
                      onShufflePlay={(list) => {
                        if (list.length === 0) return;
                        setShuffle(true);
                        const rand = list[Math.floor(Math.random() * list.length)];
                        playTrack(rand, list);
                      }}
                      onToggleLike={toggleLike}
                      onAddToPlaylist={(t) => setAddToPlaylistTrack(t)}
                      onDownloadTrack={handleDownloadTrack}
                      onDownloadPlaylist={handleDownloadPlaylist}
                      onRemoveTrack={handleRemoveTrackFromPlaylist}
                      onDeletePlaylist={handleDeletePlaylist}
                      onSharePlaylist={handleSharePlaylist}
                      onShuffleCover={handleShufflePlaylistCover}
                      onToggleAutoSync={async (id) => {
                        const target = playlists.find((p) => p.id === id);
                        if (!target) return;
                        const updated = { ...target, autoSync: !target.autoSync };
                        await savePlaylist(updated);
                        setPlaylists((prev) => prev.map((p) => (p.id === id ? updated : p)));
                      }}
                      onSyncNow={syncPlaylistFromSpotify}
                    />
                  ) : librarySubView === 'favorites' ? (
                    <div className="space-y-5">
                      <button
                        type="button"
                        onClick={() => setLibrarySubView('root')}
                        className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-[#FA243C] font-semibold text-sm"
                      >
                        <ChevronLeft className="w-5 h-5" />
                        <span>Library</span>
                      </button>
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h1 className="font-display text-3xl font-extrabold">Favorite Songs</h1>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular mt-1">
                            {likedTracks.length} songs saved locally
                          </p>
                        </div>
                        {likedTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(likedTracks[0], likedTracks)}
                            className="min-h-[44px] px-5 rounded-xl bg-[#FA243C] text-white text-sm font-semibold inline-flex items-center gap-2"
                          >
                            <Play className="w-4 h-4 fill-white" />
                            <span>Play All</span>
                          </button>
                        )}
                      </div>
                      {likedTracks.length === 0 ? (
                        <p className="py-12 text-center text-sm text-neutral-500">
                          Tap the heart icon on any song to save it to Favorite Songs.
                        </p>
                      ) : (
                        <div className="divide-y divide-black/5 dark:divide-white/5">
                          {likedTracks.map((t, idx) => (
                            <TrackRow
                              key={t.id}
                              track={t}
                              index={idx}
                              isActive={Boolean(currentTrack && currentTrack.id === t.id)}
                              isPlaying={isPlaying}
                              isLiked={true}
                              isOffline={offlineIds.has(t.id) || (t.ytId ? offlineIds.has(`yt:${t.ytId}`) : false)}
                              isDownloading={downloadingIds.has(t.id)}
                              onPlay={() => playTrack(t, likedTracks)}
                              onToggleLike={() => toggleLike(t)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(t)}
                              onDownload={() => handleDownloadTrack(t)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : librarySubView === 'downloaded' ? (
                    <div className="space-y-5">
                      <button
                        type="button"
                        onClick={() => setLibrarySubView('root')}
                        className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-[#FA243C] font-semibold text-sm"
                      >
                        <ChevronLeft className="w-5 h-5" />
                        <span>Library</span>
                      </button>
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <h1 className="font-display text-3xl font-extrabold">Offline Songs</h1>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular mt-1">
                            {offlineTracks.length} songs ready to play without internet
                          </p>
                        </div>
                        {offlineTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(offlineTracks[0], offlineTracks)}
                            className="min-h-[44px] px-5 rounded-xl bg-[#FA243C] text-white text-sm font-semibold inline-flex items-center gap-2"
                          >
                            <Play className="w-4 h-4 fill-white" />
                            <span>Play Offline</span>
                          </button>
                        )}
                      </div>
                      {offlineTracks.length === 0 ? (
                        <p className="py-12 text-center text-sm text-neutral-500">
                          Tap the download icon on any song or playlist to save audio with cover art for offline playback.
                        </p>
                      ) : (
                        <div className="divide-y divide-black/5 dark:divide-white/5">
                          {offlineTracks.map((t, idx) => (
                            <TrackRow
                              key={t.id}
                              track={t}
                              index={idx}
                              isActive={Boolean(currentTrack && (currentTrack.id === t.id || (t.ytId && currentTrack.ytId === t.ytId)))}
                              isPlaying={isPlaying}
                              isLiked={likedIds.has(t.id)}
                              isOffline={true}
                              isDownloading={downloadingIds.has(t.id)}
                              onPlay={() => playTrack(t, offlineTracks)}
                              onToggleLike={() => toggleLike(t)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(t)}
                              onDownload={() => handleDownloadTrack(t)}
                              onRemove={() => handleRemoveOfflineTrack(t)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : librarySubView === 'recent' ? (
                    <div className="space-y-5">
                      <button
                        type="button"
                        onClick={() => setLibrarySubView('root')}
                        className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-[#FA243C] font-semibold text-sm"
                      >
                        <ChevronLeft className="w-5 h-5" />
                        <span>Library</span>
                      </button>
                      <h1 className="font-display text-3xl font-extrabold">Recently Played</h1>
                      {recentlyPlayed.length === 0 ? (
                        <p className="py-12 text-center text-sm text-neutral-500">
                          No listening history yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-black/5 dark:divide-white/5">
                          {recentlyPlayed.map((t, idx) => (
                            <TrackRow
                              key={`${t.id}-${idx}`}
                              track={t}
                              index={idx}
                              isActive={Boolean(currentTrack && currentTrack.id === t.id)}
                              isPlaying={isPlaying}
                              isLiked={likedIds.has(t.id)}
                              isOffline={offlineIds.has(t.id) || (t.ytId ? offlineIds.has(`yt:${t.ytId}`) : false)}
                              isDownloading={downloadingIds.has(t.id)}
                              onPlay={() => playTrack(t, recentlyPlayed)}
                              onToggleLike={() => toggleLike(t)}
                              onAddToPlaylist={() => setAddToPlaylistTrack(t)}
                              onDownload={() => handleDownloadTrack(t)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      <div className="mt-4 md:mt-6 flex items-center justify-between gap-4 border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
                        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                          Library
                        </h1>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSpotifyModalOpen(true)}
                            className="min-h-[40px] px-3.5 rounded-xl bg-[#FA243C] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#e01e34] transition"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Import Spotify</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewPlaylistModalOpen(true)}
                            className="min-h-[40px] px-3.5 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Plus className="w-4 h-4 text-[#FA243C]" />
                            <span>New</span>
                          </button>
                        </div>
                      </div>

                      {/* Apple Music Library List Rows */}
                      <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08] rounded-2xl bg-neutral-50 dark:bg-[#1C1C1E] px-4">
                        <button
                          type="button"
                          onClick={() => setLibrarySubView('favorites')}
                          className="w-full flex items-center justify-between py-3.5 min-h-[52px] text-left"
                        >
                          <div className="flex items-center gap-3">
                            <Heart className="w-5 h-5 text-[#FA243C] fill-[#FA243C]" />
                            <span className="font-semibold text-base">Favorite Songs</span>
                          </div>
                          <span className="text-sm font-mono-tabular text-neutral-400">
                            {likedTracks.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setLibrarySubView('downloaded')}
                          className="w-full flex items-center justify-between py-3.5 min-h-[52px] text-left"
                        >
                          <div className="flex items-center gap-3">
                            <Download className="w-5 h-5 text-emerald-500" />
                            <span className="font-semibold text-base">Downloaded (Offline)</span>
                          </div>
                          <span className="text-sm font-mono-tabular text-neutral-400">
                            {offlineTracks.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setLibrarySubView('recent')}
                          className="w-full flex items-center justify-between py-3.5 min-h-[52px] text-left"
                        >
                          <div className="flex items-center gap-3">
                            <Clock className="w-5 h-5 text-[#FA243C]" />
                            <span className="font-semibold text-base">Recently Played</span>
                          </div>
                          <span className="text-sm font-mono-tabular text-neutral-400">
                            {recentlyPlayed.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDspSheetOpen(true)}
                          className="w-full flex items-center justify-between py-3.5 min-h-[52px] text-left"
                        >
                          <div className="flex items-center gap-3">
                            <SlidersHorizontal className="w-5 h-5 text-[#FA243C]" />
                            <span className="font-semibold text-base">Lossless Audio & Equalizer</span>
                          </div>
                          <span className="text-xs font-semibold text-[#FA243C]">
                            {dsp.losslessEnabled ? 'Hi-Res On' : 'Standard'}
                          </span>
                        </button>
                      </div>

                      {/* Mobile PWA Install Button */}
                      <div className="md:hidden">
                        <PWAInstallButton />
                      </div>

                      {/* Saved Playlists Grid */}
                      <div className="space-y-3">
                        <h2 className="font-display text-xl font-bold">Playlists</h2>
                        {playlists.length === 0 ? (
                          <div className="rounded-3xl border border-dashed border-black/15 dark:border-white/15 p-8 text-center space-y-3">
                            <ListMusic className="w-10 h-10 mx-auto text-[#FA243C] opacity-80" />
                            <div className="font-display text-lg font-bold">
                              No Playlists Saved Yet
                            </div>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
                              Paste any public Spotify playlist link to auto-create a playlist with 4-tile artwork, or start a custom playlist.
                            </p>
                            <div className="flex justify-center gap-2 pt-2">
                              <button
                                type="button"
                                onClick={() => setSpotifyModalOpen(true)}
                                className="min-h-[44px] px-5 rounded-xl bg-[#FA243C] text-white text-xs font-semibold"
                              >
                                Import Spotify Link
                              </button>
                              <button
                                type="button"
                                onClick={() => setNewPlaylistModalOpen(true)}
                                className="min-h-[44px] px-5 rounded-xl bg-neutral-100 dark:bg-[#2C2C2E] text-xs font-semibold"
                              >
                                Create Empty
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                            {playlists.map((pl) => (
                              <div key={pl.id} className="group text-left">
                                <button
                                  type="button"
                                  onClick={() => setSelectedPlaylistId(pl.id)}
                                  className="w-full text-left"
                                >
                                  <PlaylistArtwork
                                    playlist={pl}
                                    className="w-full aspect-square group-hover:scale-[1.02] transition-transform"
                                    rounded="rounded-2xl"
                                  />
                                  <div className="mt-2 text-sm font-semibold truncate">{pl.name}</div>
                                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular">
                                    {pl.tracks.length} songs
                                    {pl.spotifySourceUrl ? ' · Sync' : ''}
                                  </div>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SEARCH TAB */}
              {activeTab === 'search' && (
                <div className="space-y-6">
                  <div className="mt-4 md:mt-6 border-b border-black/[0.06] dark:border-white/[0.08] pb-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
                      Search
                    </h1>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      executeSearch(searchQuery);
                    }}
                    className="flex gap-2"
                  >
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        ref={searchInputRef}
                        type="search"
                        placeholder="Artists, Songs, Lyrics, and More"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-sm outline-none border border-transparent focus:border-[#FA243C]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-xl bg-[#FA243C] text-white text-sm font-semibold hover:bg-[#e01e34] transition shrink-0"
                    >
                      Search
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-500 dark:text-neutral-400">
                      Ranks Title first, then Artist &amp; Album. Non-matching songs stay dimmed below.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchAutoRadio((v) => {
                          const next = !v;
                          showToast(
                            next
                              ? 'Similar-genre Auto-Radio enabled'
                              : 'Similar-genre Auto-Radio paused'
                          );
                          return next;
                        });
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold transition ${
                        searchAutoRadio
                          ? 'bg-[#FA243C]/15 text-[#FA243C]'
                          : 'bg-neutral-100 dark:bg-[#1C1C1E] text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Similar Genre Auto-Play: {searchAutoRadio ? 'On' : 'Off'}</span>
                    </button>
                  </div>

                  {/* Search History */}
                  {searchHistory.length > 0 && !searchLoading && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                          Recent Searches
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchHistory([]);
                            saveSearchHistory([]);
                          }}
                          className="text-xs font-semibold text-[#FA243C]"
                        >
                          Clear
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {searchHistory.map((q) => (
                          <div
                            key={q}
                            className="inline-flex items-center rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => executeSearch(q)}
                              className="px-3 py-1.5 text-xs font-medium hover:text-[#FA243C] transition"
                            >
                              {q}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = searchHistory.filter((item) => item !== q);
                                setSearchHistory(next);
                                saveSearchHistory(next);
                              }}
                              className="pr-2.5 pl-1 py-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                              aria-label={`Remove ${q} from history`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Instant Library Matches while typing (Title -> Artist -> Album, non-matches dimmed) */}
                  {searchQuery.trim().length > 0 && libraryTrackPool.length > 0 && (
                    <section className="space-y-2 rounded-3xl bg-neutral-50 dark:bg-[#1C1C1E]/60 p-3 sm:p-4 border border-black/[0.04] dark:border-white/[0.06]">
                      <div className="flex items-center justify-between gap-2 px-1">
                        <h2 className="font-display text-base font-bold">In Your Library</h2>
                        <span className="text-[11px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                          {rankedLibrarySearch.filter((r) => r.matched).length} matched ·{' '}
                          {rankedLibrarySearch.filter((r) => !r.matched).length} dimmed
                        </span>
                      </div>
                      <div className="max-h-72 overflow-y-auto seamless-scroll divide-y divide-black/5 dark:divide-white/5">
                        {rankedLibrarySearch.slice(0, 30).map(({ track: libSong, matched }, idx) => (
                          <TrackRow
                            key={`lib-search-${libSong.id}-${idx}`}
                            track={libSong}
                            isActive={Boolean(
                              currentTrack &&
                                (currentTrack.id === libSong.id ||
                                  (libSong.ytId && currentTrack.ytId === libSong.ytId))
                            )}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(libSong.id)}
                            isOffline={
                              offlineIds.has(libSong.id) ||
                              (libSong.ytId ? offlineIds.has(`yt:${libSong.ytId}`) : false)
                            }
                            isDownloading={downloadingIds.has(libSong.id)}
                            dimmed={!matched}
                            onPlay={() => playTrackWithSimilarRadio(libSong, libraryTrackPool)}
                            onToggleLike={() => toggleLike(libSong)}
                            onAddToPlaylist={() => setAddToPlaylistTrack(libSong)}
                            onDownload={() => handleDownloadTrack(libSong)}
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Similar Genre Auto-Radio Section (auto-finds similar songs as you type) */}
                  {searchQuery.trim().length >= 3 && (similarLoading || similarTracks.length > 0) && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FA243C]">
                            <Radio className="w-3.5 h-3.5" />
                            <span>
                              {isPlaying && searchAutoRadio
                                ? 'Queued to Auto-Play Next'
                                : 'Similar Genre Radio'}
                            </span>
                          </div>
                          <h2 className="font-display text-lg font-bold truncate">
                            {similarGenreHint || `Similar to "${searchQuery.trim()}"`}
                          </h2>
                        </div>
                        {similarTracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(similarTracks[0], similarTracks)}
                            className="min-h-[36px] px-3.5 rounded-xl bg-[#FA243C] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>Play Station</span>
                          </button>
                        )}
                      </div>

                      {similarLoading && similarTracks.length === 0 ? (
                        <div className="flex items-center gap-2 text-xs text-neutral-500 py-2">
                          <Loader2 className="w-4 h-4 animate-spin text-[#FA243C]" />
                          <span>Finding similar-genre songs…</span>
                        </div>
                      ) : (
                        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2">
                          {similarTracks.slice(0, 14).map((sim) => (
                            <button
                              key={`sim-${sim.id}`}
                              type="button"
                              onClick={() => playTrack(sim, similarTracks)}
                              className="w-36 sm:w-40 shrink-0 text-left group"
                            >
                              <div className="aspect-square rounded-2xl overflow-hidden shadow-sm">
                                <ArtworkImage
                                  src={sim.thumbnail}
                                  alt={sim.title}
                                  className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                                />
                              </div>
                              <div className="mt-1.5 text-xs font-semibold truncate">{sim.title}</div>
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                {sim.artist}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {searchLoading && (
                    <div className="flex items-center justify-center py-16">
                      <Loader2 className="w-7 h-7 animate-spin text-[#FA243C]" />
                    </div>
                  )}

                  {!searchLoading && searchResults && (
                    <div className="space-y-8">
                      {rankedOnlineSongs.length > 0 && (
                        <section className="space-y-2">
                          <h2 className="font-display text-lg font-bold">Songs</h2>
                          <div className="divide-y divide-black/5 dark:divide-white/5">
                            {rankedOnlineSongs.map(({ track: song, matched }) => (
                              <TrackRow
                                key={song.id}
                                track={song}
                                isActive={Boolean(
                                  currentTrack &&
                                    (currentTrack.id === song.id || currentTrack.ytId === song.ytId)
                                )}
                                isPlaying={isPlaying}
                                isLiked={likedIds.has(song.id)}
                                isOffline={offlineIds.has(song.id) || (song.ytId ? offlineIds.has(`yt:${song.ytId}`) : false)}
                                isDownloading={downloadingIds.has(song.id)}
                                dimmed={Boolean(searchQuery.trim() && !matched)}
                                onPlay={() => playTrackWithSimilarRadio(song, rankedOnlineSongs.map((r) => r.track))}
                                onToggleLike={() => toggleLike(song)}
                                onAddToPlaylist={() => setAddToPlaylistTrack(song)}
                                onDownload={() => handleDownloadTrack(song)}
                              />
                            ))}
                          </div>
                        </section>
                      )}

                      {searchResults.albums.length > 0 && (
                        <section className="space-y-3">
                          <h2 className="font-display text-lg font-bold">Albums</h2>
                          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                            {searchResults.albums.map((alb) => (
                              <button
                                key={alb.id}
                                type="button"
                                onClick={() => openCollection(alb)}
                                className="w-36 sm:w-40 shrink-0 text-left"
                              >
                                <ArtworkImage
                                  src={alb.thumbnail}
                                  alt={alb.title}
                                  className="w-full aspect-square rounded-2xl"
                                />
                                <div className="mt-2 text-sm font-semibold truncate">{alb.title}</div>
                                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                  {alb.subtitle}
                                </div>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {searchResults.playlists.length > 0 && (
                        <section className="space-y-3">
                          <h2 className="font-display text-lg font-bold">Playlists</h2>
                          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                            {searchResults.playlists.map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                onClick={() => openCollection(pl)}
                                className="w-36 sm:w-40 shrink-0 text-left"
                              >
                                <ArtworkImage
                                  src={pl.thumbnail}
                                  alt={pl.title}
                                  className="w-full aspect-square rounded-2xl"
                                />
                                <div className="mt-2 text-sm font-semibold truncate">{pl.title}</div>
                                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                                  {pl.subtitle}
                                </div>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {searchResults.artists.length > 0 && (
                        <section className="space-y-3">
                          <h2 className="font-display text-lg font-bold">Artists</h2>
                          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                            {searchResults.artists.map((art) => (
                              <button
                                key={art.id}
                                type="button"
                                onClick={() => openCollection(art)}
                                className="w-32 shrink-0 text-center"
                              >
                                <ArtworkImage
                                  src={art.thumbnail}
                                  alt={art.title}
                                  className="w-32 h-32 rounded-full mx-auto"
                                />
                                <div className="mt-2 text-sm font-semibold truncate">{art.title}</div>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}
                    </div>
                  )}

                  {/* Browse Categories when no search active */}
                  {!searchLoading && !searchResults && (
                    <section className="space-y-3">
                      <h2 className="font-display text-lg font-bold">Browse Categories</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {BROWSE_GENRES.map((g) => (
                          <button
                            key={g.label}
                            type="button"
                            onClick={() => executeSearch(g.query)}
                            className={`h-24 rounded-2xl bg-gradient-to-br ${g.gradient} p-4 flex items-end text-left text-white font-display font-bold text-base shadow-sm hover:scale-[1.01] transition`}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* DESKTOP FLOATING DOCKED PLAYER BAR */}
      {currentTrack && (
        <div className="hidden md:flex fixed bottom-4 left-64 lg:left-72 right-4 z-40 pointer-events-none justify-center px-4">
          <div className="pointer-events-auto w-full max-w-4xl min-h-[72px] py-2 rounded-2xl bg-white/85 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl border border-black/10 dark:border-white/10 shadow-[0_14px_40px_rgba(0,0,0,0.28)] px-4 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="flex items-center gap-3 min-w-0 flex-1 text-left"
            >
              <ArtworkImage
                src={currentTrack.thumbnail}
                alt={currentTrack.title}
                className="w-11 h-11 rounded-xl shrink-0"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{currentTrack.title}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {currentTrack.artist}
                </div>
              </div>
            </button>

            <div className="flex flex-col items-center justify-center gap-1 flex-[1.2] max-w-md min-w-[200px]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevTrack}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition"
                  aria-label="Previous"
                >
                  <SkipBack className="w-4 h-4 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="w-9 h-9 rounded-full bg-[#FA243C] text-white flex items-center justify-center hover:scale-105 transition"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isAudioLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 fill-white" />
                  ) : (
                    <Play className="w-4 h-4 fill-white ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleNextTrack}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition"
                  aria-label="Next"
                >
                  <SkipForward className="w-4 h-4 fill-current" />
                </button>
              </div>

              {/* Middle Song Progress Slider */}
              {(() => {
                const effectiveDuration = duration || currentTrack.durationSec || 0;
                const displayedTime = Math.min(scrubTime ?? currentTime, effectiveDuration || 1);
                const progressPct =
                  effectiveDuration > 0
                    ? Math.min(100, Math.max(0, (displayedTime / effectiveDuration) * 100))
                    : 0;
                const commitScrub = () => {
                  const target = scrubTimeRef.current;
                  isDraggingSeekRef.current = false;
                  scrubTimeRef.current = null;
                  setScrubTime(null);
                  if (target !== null) {
                    setCurrentTime(target);
                    engineRef.current?.seek(target);
                  }
                };
                return (
                  <div className="w-full flex items-center gap-2">
                    <span className="text-[10px] font-mono-tabular text-neutral-500 dark:text-neutral-400 w-8 text-right shrink-0">
                      {formatTime(displayedTime)}
                    </span>
                    <div className="relative flex-1 h-5 flex items-center group">
                      <div className="w-full h-1 group-hover:h-1.5 transition-all rounded-full bg-black/15 dark:bg-white/20 overflow-hidden">
                        <div
                          className="h-full bg-[#FA243C] rounded-full transition-[width] duration-100"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[#FA243C] shadow-sm opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                        style={{ left: `${progressPct}%` }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={effectiveDuration || 1}
                        step={0.25}
                        value={displayedTime}
                        onPointerDown={() => {
                          isDraggingSeekRef.current = true;
                        }}
                        onChange={(e) => {
                          const sec = Number(e.target.value);
                          scrubTimeRef.current = sec;
                          setScrubTime(sec);
                          if (!isDraggingSeekRef.current) {
                            setCurrentTime(sec);
                            engineRef.current?.seek(sec);
                            scrubTimeRef.current = null;
                            setScrubTime(null);
                          }
                        }}
                        onPointerUp={commitScrub}
                        onPointerCancel={commitScrub}
                        onBlur={commitScrub}
                        aria-label="Seek song progress"
                        className="absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                    <span className="text-[10px] font-mono-tabular text-neutral-500 dark:text-neutral-400 w-8 shrink-0">
                      {formatTime(effectiveDuration)}
                    </span>
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-end gap-1.5 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                aria-label="Favorite"
              >
                <Heart
                  className={`w-4 h-4 ${
                    likedIds.has(currentTrack.id)
                      ? 'fill-[#FA243C] text-[#FA243C]'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                />
              </button>

              {/* Volume Slider */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition"
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                >
                  {volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <div className="relative w-20 lg:w-24 h-5 flex items-center group">
                  <div className="w-full h-1 group-hover:h-1.5 transition-all rounded-full bg-black/15 dark:bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-neutral-700 dark:bg-white/90 rounded-full transition-[width] duration-75"
                      style={{ width: `${Math.round(volume * 100)}%` }}
                    />
                  </div>
                  <div
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-neutral-800 dark:bg-white shadow-sm opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                    style={{ left: `${Math.round(volume * 100)}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => applyVolume(Number(e.target.value))}
                    aria-label="Volume"
                    className="absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MOBILE / IPHONE SAFARI BOTTOM MINIPLAYER + 5-TAB BAR OVERLAPPING SAFE AREA */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
        {currentTrack && (
          <div className="px-3 pb-2 pointer-events-auto">
            <div className="h-[56px] rounded-2xl bg-white/85 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl border border-black/10 dark:border-white/10 shadow-[0_8px_28px_rgba(0,0,0,0.28)] px-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setNowPlayingOpen(true)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
              >
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  className="w-10 h-10 rounded-xl shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate leading-tight">
                    {currentTrack.title}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {currentTrack.artist}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isAudioLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#FA243C]" />
                  ) : isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleNextTrack}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full"
                  aria-label="Next song"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 1:1 Apple Music 5-Tab Bottom Navigation overlapping iOS Safari bottom bar */}
        <nav
          aria-label="Primary"
          className="pointer-events-auto bg-white/85 dark:bg-[#161618]/85 backdrop-blur-2xl border-t border-black/[0.08] dark:border-white/[0.1] pb-safe"
        >
          <div className="grid grid-cols-5 h-[52px] items-center">
            {[
              { id: 'home' as const, label: 'Home', icon: Home },
              { id: 'new' as const, label: 'New', icon: LayoutGrid },
              { id: 'radio' as const, label: 'Radio', icon: Radio },
              { id: 'library' as const, label: 'Library', icon: Library },
              { id: 'search' as const, label: 'Search', icon: Search },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id && !activeCollection;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setActiveCollection(null);
                    if (tab.id === 'library') {
                      setSelectedPlaylistId(null);
                      setLibrarySubView('root');
                    }
                  }}
                  className={`flex flex-col items-center justify-center min-h-[44px] gap-0.5 transition-colors ${
                    active
                      ? 'text-[#FA243C]'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  <Icon className="w-[21px] h-[21px]" />
                  <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
          <WifiOff className="w-4 h-4" />
          <span>Offline — Cached Library Active</span>
        </div>
      )}

      {/* Subtle Feedback Toast */}
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-2xl bg-neutral-900/95 dark:bg-white/95 text-white dark:text-black text-xs font-semibold shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      )}

      {/* Create Empty Playlist Modal */}
      {newPlaylistModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setNewPlaylistModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newPlaylistName.trim()) return;
              const created = await handleCreatePlaylist(newPlaylistName.trim());
              setNewPlaylistName('');
              setNewPlaylistModalOpen(false);
              setActiveTab('library');
              setSelectedPlaylistId(created.id);
            }}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] p-6 pb-safe border border-black/10 dark:border-white/10 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-lg font-bold">New Playlist</h3>
            <input
              type="text"
              autoFocus
              required
              placeholder="Playlist title"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-neutral-100 dark:bg-[#2C2C2E] text-sm outline-none border border-transparent focus:border-[#FA243C]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNewPlaylistModalOpen(false)}
                className="flex-1 h-11 rounded-xl bg-neutral-100 dark:bg-[#2C2C2E] text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-[#FA243C] text-white text-sm font-semibold"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingModal
        open={nowPlayingOpen}
        onClose={() => setNowPlayingOpen(false)}
        track={currentTrack}
        isPlaying={isPlaying}
        isLoading={isAudioLoading}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        shuffle={shuffle}
        repeatMode={repeatMode}
        autoplay={autoplay}
        isLiked={currentTrack ? likedIds.has(currentTrack.id) : false}
        lyricsEnabled={lyricsEnabled}
        lyrics={lyrics}
        lyricsLoading={lyricsLoading}
        queue={queue}
        dsp={dsp}
        streamMeta={streamMeta}
        sleepMinutesLeft={sleepMinutesLeft}
        onTogglePlay={togglePlayPause}
        onNext={handleNextTrack}
        onPrev={handlePrevTrack}
        onSeek={(sec) => {
          setCurrentTime(sec);
          engineRef.current?.seek(sec);
        }}
        onVolumeChange={applyVolume}
        onToggleShuffle={toggleShuffle}
        onCycleRepeat={cycleRepeat}
        onToggleAutoplay={() => setAutoplay((a) => !a)}
        onToggleLike={toggleLike}
        onToggleLyricsEnabled={() => setLyricsEnabled((v) => !v)}
        onOpenDspSheet={() => setDspSheetOpen(true)}
        onAddToPlaylist={(t) => setAddToPlaylistTrack(t)}
        onPlayQueueIndex={(idx) => {
          if (queue[idx]) playTrack(queue[idx]);
        }}
        onRemoveQueueIndex={(idx) => {
          setQueue((prev) => prev.filter((_, i) => i !== idx));
        }}
        onSetSleepTimer={(m) => {
          setSleepMinutesLeft(m);
          showToast(m ? `Sleep timer set for ${m} minutes` : 'Sleep timer off');
        }}
      />

      {/* Lossless & EQ Sheet */}
      <LosslessDspSheet
        open={dspSheetOpen}
        onClose={() => setDspSheetOpen(false)}
        dsp={dsp}
        streamMeta={streamMeta}
        onChange={setDsp}
      />

      {/* Spotify Public Link Importer */}
      <SpotifyImportModal
        open={spotifyModalOpen}
        onClose={() => setSpotifyModalOpen(false)}
        onImported={handleSpotifyImported}
      />

      {/* Add to Playlist Sheet */}
      <AddToPlaylistModal
        track={addToPlaylistTrack}
        playlists={playlists}
        onClose={() => setAddToPlaylistTrack(null)}
        onAddTrack={handleAddTrackToPlaylist}
        onCreatePlaylistWithTrack={(name, t) => handleCreatePlaylist(name, [t])}
      />
    </div>
  );
}
