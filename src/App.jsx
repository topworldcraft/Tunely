import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Compass,
  FolderPlus,
  Heart,
  Home,
  Library,
  Link2,
  ListPlus,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shuffle,
  SkipForward,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { TunelyLogo, PlaylistArt } from './components/TunelyLogo.jsx';
import { NowPlayingSheet } from './components/NowPlayingSheet.jsx';
import { SpotifyImportModal } from './components/SpotifyImportModal.jsx';
import { AddToPlaylistModal } from './components/AddToPlaylistModal.jsx';
import { pickFourRandomCovers, storage } from './utils/storage.js';

export default function App() {
  const savedPlayback = useMemo(() => storage.getPlayback(), []);

  const [theme, setTheme] = useState(() => storage.getTheme());
  const [tab, setTab] = useState('home'); // 'home' | 'new' | 'library' | 'search'
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(null);

  const [homeSections, setHomeSections] = useState([]);
  const [homeLoading, setHomeLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchHistory, setSearchHistory] = useState(() => storage.getSearchHistory());

  const [playlists, setPlaylists] = useState(() => storage.getPlaylists());
  const [likedTracks, setLikedTracks] = useState(() => storage.getLiked());

  // Player state
  const [currentTrack, setCurrentTrack] = useState(savedPlayback.currentTrack || null);
  const [queue, setQueue] = useState(savedPlayback.queue || []);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(savedPlayback.currentTime || 0);
  const [duration, setDuration] = useState(savedPlayback.currentTrack?.duration || 0);
  const [volume, setVolume] = useState(savedPlayback.volume ?? 0.9);
  const [shuffle, setShuffle] = useState(Boolean(savedPlayback.shuffle));
  const [repeat, setRepeat] = useState(savedPlayback.repeat || 'off'); // 'off' | 'all' | 'one'

  // Lyrics & UI state
  const [lyricsEnabled, setLyricsEnabled] = useState(savedPlayback.lyricsEnabled ?? true);
  const [showLyricsPanel, setShowLyricsPanel] = useState(false);
  const [lyricsData, setLyricsData] = useState(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [settings, setSettings] = useState(() => storage.getSettings());

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [playlistModalTrack, setPlaylistModalTrack] = useState(null);
  const [streamStats, setStreamStats] = useState(null);
  const [toast, setToast] = useState('');
  const [syncingId, setSyncingId] = useState(null);

  const audioRef = useRef(null);
  const searchInputRef = useRef(null);
  const restoredTimeRef = useRef(false);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 2800);
  }, []);

  // Apply Dark / Light mode
  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove('dark', 'light');
    html.classList.add(theme);
    storage.saveTheme(theme);
  }, [theme]);

  // Persist Library & Settings
  useEffect(() => storage.savePlaylists(playlists), [playlists]);
  useEffect(() => storage.saveLiked(likedTracks), [likedTracks]);
  useEffect(() => storage.saveSearchHistory(searchHistory), [searchHistory]);
  useEffect(() => storage.saveSettings(settings), [settings]);

  // Persist Playback State (last played song + currentTime + queue + options)
  useEffect(() => {
    storage.savePlayback({
      currentTrack,
      queue: queue.slice(0, 100),
      currentTime,
      volume,
      shuffle,
      repeat,
      lyricsEnabled,
    });
  }, [currentTrack, queue, currentTime, volume, shuffle, repeat, lyricsEnabled]);

  // Load Home feed
  useEffect(() => {
    let active = true;
    setHomeLoading(true);
    fetch('/api/home')
      .then((r) => r.json())
      .then((d) => {
        if (active && Array.isArray(d.sections)) {
          setHomeSections(d.sections);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHomeLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load shared playlist if URL is /p/:shortId
  useEffect(() => {
    const match = window.location.pathname.match(/^\/p\/([a-zA-Z0-9_-]+)/);
    if (!match) return;
    const shortId = match[1];
    fetch(`/api/playlist/${shortId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.playlist) return;
        const incoming = {
          ...data.playlist,
          id: data.playlist.id || `pl-${shortId}`,
        };
        setPlaylists((prev) => {
          const exists = prev.some((p) => p.shortId === shortId);
          return exists
            ? prev.map((p) => (p.shortId === shortId ? incoming : p))
            : [incoming, ...prev];
        });
        setSelectedPlaylistId(incoming.id);
        setTab('library');
        showToast(`Loaded shared playlist "${incoming.name}"`);
      })
      .catch(() => {});
  }, [showToast]);

  // Resolve audio src for current track (supports YouTube Music & Local Lossless FLAC/ALAC)
  const playTrack = useCallback(
    async (track, trackQueue = null) => {
      if (!track) return;
      let resolved = track;

      // Lazy-match Spotify-imported tracks to YouTube Music on first play
      if (!resolved.id && !resolved.localUrl) {
        showToast(`Finding "${resolved.title}" on YouTube Music…`);
        try {
          const res = await fetch('/api/spotify/match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ track: resolved }),
          });
          const data = await res.json();
          if (res.ok && data.track) {
            resolved = data.track;
            // Cache matched ID back into playlists
            setPlaylists((prev) =>
              prev.map((pl) => ({
                ...pl,
                tracks: (pl.tracks || []).map((t) =>
                  t.title === track.title && t.artist === track.artist ? resolved : t
                ),
              }))
            );
          } else {
            showToast('Could not find audio stream for this track');
            return;
          }
        } catch {
          showToast('Network error matching track');
          return;
        }
      }

      if (Array.isArray(trackQueue) && trackQueue.length > 0) {
        setQueue(trackQueue);
      } else if (!queue.some((q) => q.id === resolved.id && q.title === resolved.title)) {
        setQueue((prev) => [resolved, ...prev]);
      }

      restoredTimeRef.current = true;
      setCurrentTrack(resolved);
      setCurrentTime(0);
      setIsPlaying(true);

      const audio = audioRef.current;
      if (audio) {
        const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
        audio.src = resolved.localUrl
          ? resolved.localUrl
          : `/api/stream/${encodeURIComponent(resolved.id)}${isIOS ? '?ios=1' : ''}`;
        audio.volume = volume;
        audio.play().catch(() => setIsPlaying(false));
      }

      if (resolved.id && !resolved.localUrl) {
        fetch(`/api/track/info/${encodeURIComponent(resolved.id)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((stats) => setStreamStats(stats))
          .catch(() => setStreamStats(null));
      } else {
        setStreamStats(null);
      }
    },
    [queue, showToast, volume]
  );

  // Restore last played track on initial mount (paused at saved position)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !savedPlayback.currentTrack) return;
    const t = savedPlayback.currentTrack;
    if (t.id && !t.localUrl) {
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      audio.src = `/api/stream/${encodeURIComponent(t.id)}${isIOS ? '?ios=1' : ''}`;
      audio.volume = savedPlayback.volume ?? 0.9;
      const onMeta = () => {
        if (!restoredTimeRef.current && savedPlayback.currentTime > 0) {
          audio.currentTime = Math.min(savedPlayback.currentTime, audio.duration || savedPlayback.currentTime);
          restoredTimeRef.current = true;
        }
      };
      audio.addEventListener('loadedmetadata', onMeta, { once: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch synced lyrics whenever currentTrack changes & lyrics are enabled
  useEffect(() => {
    if (!currentTrack || !lyricsEnabled) {
      setLyricsData(null);
      return;
    }
    let active = true;
    setLyricsLoading(true);
    const params = new URLSearchParams({
      title: currentTrack.title || '',
      artist: currentTrack.artist || '',
      ...(currentTrack.album ? { album: currentTrack.album } : {}),
      ...(currentTrack.duration ? { duration: String(currentTrack.duration) } : {}),
    });
    fetch(`/api/lyrics?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (active) setLyricsData(data);
      })
      .catch(() => {
        if (active) setLyricsData(null);
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentTrack, lyricsEnabled]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack]);

  const playNext = useCallback(() => {
    if (!queue.length || !currentTrack) return;
    if (repeat === 'one') {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }
      return;
    }
    const idx = queue.findIndex(
      (t) => (t.id && t.id === currentTrack.id) || (t.title === currentTrack.title && t.artist === currentTrack.artist)
    );
    let nextIdx;
    if (shuffle && queue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queue.length);
      } while (nextIdx === idx);
    } else {
      nextIdx = idx + 1;
      if (nextIdx >= queue.length) {
        if (repeat === 'all') nextIdx = 0;
        else return;
      }
    }
    playTrack(queue[nextIdx], queue);
  }, [currentTrack, playTrack, queue, repeat, shuffle]);

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (!queue.length || !currentTrack) return;
    const idx = queue.findIndex(
      (t) => (t.id && t.id === currentTrack.id) || (t.title === currentTrack.title && t.artist === currentTrack.artist)
    );
    const prevIdx = idx <= 0 ? queue.length - 1 : idx - 1;
    playTrack(queue[prevIdx], queue);
  }, [currentTrack, playTrack, queue]);

  // iPhone / iOS Safari Background Playback & Lock Screen Media Session API
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title || 'Tunely',
      artist: currentTrack.artist || 'Unknown Artist',
      album: currentTrack.album || 'Tunely',
      artwork: currentTrack.artwork
        ? [
            { src: currentTrack.artwork, sizes: '512x512', type: 'image/jpeg' },
          ]
        : [{ src: '/tunely-icon.svg', sizes: '512x512', type: 'image/svg+xml' }],
    });

    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

    navigator.mediaSession.setActionHandler('play', () => togglePlay());
    navigator.mediaSession.setActionHandler('pause', () => togglePlay());
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (audioRef.current && Number.isFinite(details.seekTime)) {
        audioRef.current.currentTime = details.seekTime;
        setCurrentTime(details.seekTime);
      }
    });
  }, [currentTrack, isPlaying, playNext, playPrev, togglePlay]);

  // Keyboard shortcuts: Space (Pause/Play), ArrowRight (Next), ArrowLeft (Previous), Up/Down (Volume), L (Lyrics), / (Search)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        playNext();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        playPrev();
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        const v = Math.min(1, volume + 0.05);
        setVolume(v);
        if (audioRef.current) audioRef.current.volume = v;
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        const v = Math.max(0, volume - 0.05);
        setVolume(v);
        if (audioRef.current) audioRef.current.volume = v;
      } else if (e.key === 'l' || e.key === 'L') {
        setLyricsEnabled((prev) => !prev);
      } else if (e.key === '/') {
        e.preventDefault();
        setTab('search');
        setTimeout(() => searchInputRef.current?.focus(), 60);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playNext, playPrev, togglePlay, volume]);

  const handleSearch = async (queryText) => {
    const q = (queryText ?? searchQuery).trim();
    if (!q) return;
    setSearchQuery(q);
    setSearchLoading(true);

    // Save to search history
    setSearchHistory((prev) => [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 20));

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&type=song`);
      const data = await res.json();
      if (data.spotifyCollection) {
        // User pasted a Spotify link directly in Search! Auto-convert & create playlist
        const impRes = await fetch('/api/spotify/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: q }),
        });
        const impData = await impRes.json();
        if (impRes.ok && impData.playlist) {
          handlePlaylistImported(impData.playlist);
          setSearchLoading(false);
          return;
        }
      }
      setSearchResults(data.results || []);
    } catch {
      showToast('Search failed');
    } finally {
      setSearchLoading(false);
    }
  };

  const handlePlaylistImported = (playlist) => {
    const newPl = {
      ...playlist,
      id: playlist.id || `pl-${playlist.shortId || Date.now()}`,
      covers: playlist.covers?.length ? playlist.covers : pickFourRandomCovers(playlist.tracks || []),
    };
    setPlaylists((prev) => [newPl, ...prev.filter((p) => p.shortId !== newPl.shortId)]);
    setSelectedPlaylistId(newPl.id);
    setTab('library');
    showToast(`Imported "${newPl.name}" (${newPl.tracks?.length || 0} songs)`);
  };

  const syncPlaylistFromSource = useCallback(
    async (pl) => {
      if (!pl?.sourceUrl) return;
      setSyncingId(pl.id);
      try {
        const res = await fetch('/api/playlist/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceUrl: pl.sourceUrl,
            shortId: pl.shortId,
            existingTracks: pl.tracks || [],
          }),
        });
        const data = await res.json();
        if (res.ok && data.playlist) {
          setPlaylists((prev) =>
            prev.map((item) =>
              item.id === pl.id
                ? {
                    ...item,
                    ...data.playlist,
                    id: item.id,
                    covers: data.playlist.covers?.length
                      ? data.playlist.covers
                      : pickFourRandomCovers(data.playlist.tracks),
                  }
                : item
            )
          );
          showToast(`Synced "${pl.name}" (${data.playlist.tracks?.length || 0} tracks)`);
        }
      } catch {
        showToast('Auto-update failed');
      } finally {
        setSyncingId(null);
      }
    },
    [showToast]
  );

  // Auto-update playlist when opened if autoUpdate is enabled and older than 10 minutes
  useEffect(() => {
    if (!selectedPlaylistId) return;
    const pl = playlists.find((p) => p.id === selectedPlaylistId);
    if (pl?.sourceUrl && pl.autoUpdate) {
      const age = Date.now() - (pl.updatedAt || 0);
      if (age > 10 * 60 * 1000) {
        syncPlaylistFromSource(pl);
      }
    }
  }, [selectedPlaylistId, playlists, syncPlaylistFromSource]);

  const sharePlaylist = async (pl) => {
    try {
      let shortId = pl.shortId;
      if (!shortId) {
        const res = await fetch('/api/playlist/share', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playlist: pl }),
        });
        const data = await res.json();
        if (res.ok && data.shortId) {
          shortId = data.shortId;
          setPlaylists((prev) =>
            prev.map((p) => (p.id === pl.id ? { ...p, shortId } : p))
          );
        }
      }
      const shareUrl = `${window.location.origin}/p/${shortId}`;
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      if (navigator.share) {
        navigator.share({ title: pl.name, url: shareUrl }).catch(() => {});
      }
      showToast(`Short link copied: /p/${shortId}`);
    } catch {
      showToast('Could not generate share link');
    }
  };

  const toggleLike = (track) => {
    if (!track) return;
    setLikedTracks((prev) => {
      const exists = prev.some(
        (t) => (t.id && t.id === track.id) || (t.title === track.title && t.artist === track.artist)
      );
      if (exists) {
        return prev.filter(
          (t) => !((t.id && t.id === track.id) || (t.title === track.title && t.artist === track.artist))
        );
      }
      return [track, ...prev];
    });
  };

  const isTrackLiked = (track) =>
    Boolean(
      track &&
        likedTracks.some(
          (t) => (t.id && t.id === track.id) || (t.title === track.title && t.artist === track.artist)
        )
    );

  const addTrackToPlaylist = (playlistId, track) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const tracks = [...(pl.tracks || []), track];
        return {
          ...pl,
          tracks,
          covers: pickFourRandomCovers(tracks),
          updatedAt: Date.now(),
        };
      })
    );
    showToast(`Added "${track.title}"`);
  };

  const createPlaylistWithTrack = (name, track = null) => {
    const tracks = track ? [track] : [];
    const newPl = {
      id: `pl-${Date.now()}`,
      name,
      tracks,
      covers: pickFourRandomCovers(tracks),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setPlaylists((prev) => [newPl, ...prev]);
    showToast(`Created "${name}"`);
  };

  const handleLocalLosslessFiles = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const localTracks = files.map((file, i) => ({
      id: `local-${Date.now()}-${i}`,
      title: file.name.replace(/\.[^/.]+$/, ''),
      artist: 'Local Lossless Audio',
      album: 'Hi-Res Library',
      duration: 0,
      artwork: '/tunely-icon.svg',
      localUrl: URL.createObjectURL(file),
      isLocalLossless: true,
    }));
    playTrack(localTracks[0], localTracks);
    showToast(`Playing Lossless: ${localTracks[0].title}`);
  };

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  const renderTrackRow = (track, list, idx) => {
    const active =
      currentTrack &&
      ((track.id && currentTrack.id === track.id) ||
        (track.title === currentTrack.title && track.artist === currentTrack.artist));
    return (
      <div
        key={`${track.id || track.title}-${idx}`}
        className={`track-row ${active ? 'playing' : ''}`}
        onClick={() => playTrack(track, list)}
        style={{ cursor: 'pointer' }}
      >
        <img
          src={track.artwork || '/tunely-icon.svg'}
          alt=""
          className="track-row-art"
          loading="lazy"
        />
        <div className="track-row-meta">
          <div className="track-row-title">{track.title}</div>
          <div className="track-row-sub">{track.artist}</div>
        </div>
        <div className="track-row-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className={`track-icon-btn ${isTrackLiked(track) ? 'liked' : ''}`}
            onClick={() => toggleLike(track)}
            title="Favorite"
          >
            <Heart size={17} fill={isTrackLiked(track) ? 'currentColor' : 'none'} />
          </button>
          <button
            className="track-icon-btn"
            onClick={() => setPlaylistModalTrack(track)}
            title="Add to Playlist"
          >
            <ListPlus size={18} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="tunely-shell">
      {/* Real HTML5 Audio element for iPhone Safari Background Playback */}
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          if ('mediaSession' in navigator && Number.isFinite(e.currentTarget.duration)) {
            try {
              navigator.mediaSession.setPositionState({
                duration: e.currentTarget.duration,
                playbackRate: e.currentTarget.playbackRate || 1,
                position: Math.min(t, e.currentTarget.duration),
              });
            } catch {
              // ignore
            }
          }
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || currentTrack?.duration || 0)}
        onEnded={() => playNext()}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={async () => {
          setIsPlaying(false);
          if (currentTrack?.id && !currentTrack?.localUrl) {
            try {
              const r = await fetch(`/api/track/info/${encodeURIComponent(currentTrack.id)}`);
              const d = await r.json().catch(() => ({}));
              showToast(d.error || 'Playback error: stream blocked or unavailable');
            } catch {
              showToast('Playback error: cannot reach stream server');
            }
          }
        }}
      />

      {/* Desktop / iPad Sidebar */}
      <aside className="tunely-sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-left">
            <TunelyLogo size={30} />
            <span className="sidebar-brand-name">Tunely</span>
          </div>
          <button
            className="track-icon-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title="Toggle Dark / Light Mode"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        <div className="sidebar-nav-group">
          <button
            className={`sidebar-item ${tab === 'home' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('home');
            }}
          >
            <Home size={18} />
            <span>Home</span>
          </button>
          <button
            className={`sidebar-item ${tab === 'new' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('new');
            }}
          >
            <Compass size={18} />
            <span>New</span>
          </button>
          <button
            className={`sidebar-item ${tab === 'library' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('library');
            }}
          >
            <Library size={18} />
            <span>Library</span>
          </button>
          <button
            className={`sidebar-item ${tab === 'search' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('search');
            }}
          >
            <Search size={18} />
            <span>Search</span>
          </button>
        </div>

        <button
          className="icon-pill-btn accent"
          style={{ width: '100%', marginBottom: 14 }}
          onClick={() => setImportModalOpen(true)}
        >
          <Link2 size={15} />
          <span>Import Spotify Link</span>
        </button>

        <div className="sidebar-section-label">Playlists</div>
        <div className="sidebar-nav-group">
          {playlists.map((pl) => (
            <button
              key={pl.id}
              className={`sidebar-item ${selectedPlaylistId === pl.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedPlaylistId(pl.id);
                setTab('library');
              }}
            >
              <div style={{ width: 24, height: 24, flexShrink: 0 }}>
                <PlaylistArt covers={pl.covers} tracks={pl.tracks} size={24} radius={5} />
              </div>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {pl.name}
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Main Content */}
      <main className="tunely-main">
        <div className="tunely-scroll">
          {/* Top Mobile Brand + Quick Actions */}
          {!selectedPlaylist && (
            <div className="ios-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <TunelyLogo size={32} />
                <h1 className="ios-large-title">
                  {tab === 'home'
                    ? 'Home'
                    : tab === 'new'
                      ? 'New'
                      : tab === 'library'
                        ? 'Library'
                        : 'Search'}
                </h1>
              </div>

              <div className="ios-header-actions">
                <button
                  className="icon-pill-btn"
                  onClick={() => setImportModalOpen(true)}
                  title="Import Spotify / YT Playlist"
                >
                  <Sparkles size={15} color="var(--accent)" />
                  <span>Spotify</span>
                </button>
                <button
                  className="icon-pill-btn"
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  aria-label="Toggle Theme"
                >
                  {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                </button>
              </div>
            </div>
          )}

          {/* PLAYLIST DETAIL VIEW */}
          {selectedPlaylist && (
            <div>
              <button
                className="icon-pill-btn"
                style={{ marginBottom: 16 }}
                onClick={() => setSelectedPlaylistId(null)}
              >
                <ArrowLeft size={16} />
                <span>Back to Library</span>
              </button>

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 20,
                  alignItems: 'flex-end',
                  marginBottom: 22,
                }}
              >
                <div
                  style={{
                    width: 190,
                    height: 190,
                    borderRadius: 14,
                    overflow: 'hidden',
                    boxShadow: 'var(--shadow-elevated)',
                    flexShrink: 0,
                  }}
                >
                  <PlaylistArt
                    covers={selectedPlaylist.covers}
                    tracks={selectedPlaylist.tracks}
                    size={190}
                    radius={14}
                  />
                </div>

                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>
                    {selectedPlaylist.sourceUrl ? 'AUTO-SYNCED PLAYLIST' : 'TUNELY PLAYLIST'}
                  </div>
                  <h2 style={{ fontSize: 28, fontWeight: 800, margin: '0 0 6px', letterSpacing: -0.5 }}>
                    {selectedPlaylist.name}
                  </h2>
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 14 }}>
                    {selectedPlaylist.tracks?.length || 0} songs
                    {selectedPlaylist.shortId ? ` • /p/${selectedPlaylist.shortId}` : ''}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      className="icon-pill-btn accent"
                      onClick={() => {
                        if (selectedPlaylist.tracks?.length) {
                          playTrack(selectedPlaylist.tracks[0], selectedPlaylist.tracks);
                        }
                      }}
                    >
                      <Play size={15} fill="#fff" />
                      <span>Play</span>
                    </button>

                    <button
                      className="icon-pill-btn"
                      onClick={() => {
                        if (selectedPlaylist.tracks?.length) {
                          const shuffled = [...selectedPlaylist.tracks].sort(() => Math.random() - 0.5);
                          setShuffle(true);
                          playTrack(shuffled[0], shuffled);
                        }
                      }}
                    >
                      <Shuffle size={15} />
                      <span>Shuffle</span>
                    </button>

                    <button
                      className="icon-pill-btn"
                      onClick={() => sharePlaylist(selectedPlaylist)}
                    >
                      <Share2 size={15} />
                      <span>Share</span>
                    </button>

                    {selectedPlaylist.sourceUrl && (
                      <button
                        className="icon-pill-btn"
                        onClick={() => syncPlaylistFromSource(selectedPlaylist)}
                      >
                        <RefreshCw
                          size={15}
                          className={syncingId === selectedPlaylist.id ? 'spin' : ''}
                        />
                        <span>Sync</span>
                      </button>
                    )}

                    <button
                      className="icon-pill-btn"
                      onClick={() => {
                        setPlaylists((prev) => prev.filter((p) => p.id !== selectedPlaylist.id));
                        setSelectedPlaylistId(null);
                        showToast('Playlist deleted');
                      }}
                      title="Delete Playlist"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="track-list">
                {(selectedPlaylist.tracks || []).map((t, i) =>
                  renderTrackRow(t, selectedPlaylist.tracks, i)
                )}
              </div>
            </div>
          )}

          {/* HOME & NEW TABS */}
          {!selectedPlaylist && (tab === 'home' || tab === 'new') && (
            <div>
              {/* Quick Spotify / Lossless Banner */}
              <div
                style={{
                  borderRadius: 16,
                  padding: '18px 20px',
                  marginBottom: 20,
                  background:
                    'linear-gradient(135deg, rgba(250,36,60,0.22) 0%, rgba(140,36,250,0.18) 100%)',
                  border: '0.5px solid var(--separator)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 3 }}>
                    Ad-Free YouTube Music + Unlimited Spotify Import
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                    Synced word-by-word lyrics, 4-song playlist collages, and iPhone background audio.
                  </div>
                </div>
                <button className="icon-pill-btn accent" onClick={() => setImportModalOpen(true)}>
                  <Link2 size={15} />
                  <span>Convert Spotify Link</span>
                </button>
              </div>

              {homeLoading ? (
                <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Loading YouTube Music feed…
                </div>
              ) : (
                homeSections.map((sec, sIdx) => (
                  <section key={sIdx}>
                    <div className="section-row">
                      <h2 className="section-title">{sec.title}</h2>
                    </div>
                    <div className="h-carousel">
                      {sec.items.map((item, iIdx) => (
                        <div
                          key={`${item.id}-${iIdx}`}
                          className="music-card"
                          onClick={() => playTrack(item, sec.items)}
                        >
                          <div className="music-card-art-wrap">
                            <img
                              src={item.artwork || '/tunely-icon.svg'}
                              alt={item.title}
                              className="music-card-art"
                              loading="lazy"
                            />
                            <div className="music-card-play-overlay">
                              <Play size={16} fill="#fff" />
                            </div>
                          </div>
                          <div className="music-card-title">{item.title}</div>
                          <div className="music-card-sub">{item.artist}</div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          )}

          {/* LIBRARY TAB */}
          {!selectedPlaylist && tab === 'library' && (
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
                <button
                  className="icon-pill-btn accent"
                  onClick={() => {
                    const name = prompt('New playlist name:');
                    if (name?.trim()) createPlaylistWithTrack(name.trim());
                  }}
                >
                  <FolderPlus size={15} />
                  <span>New Playlist</span>
                </button>
                <button className="icon-pill-btn" onClick={() => setImportModalOpen(true)}>
                  <Link2 size={15} />
                  <span>Import Spotify</span>
                </button>
                <label className="icon-pill-btn" style={{ cursor: 'pointer' }}>
                  <Upload size={15} />
                  <span>Play Local FLAC/ALAC</span>
                  <input
                    type="file"
                    accept=".flac,.alac,.wav,.m4a,.mp3,audio/*"
                    multiple
                    hidden
                    onChange={handleLocalLosslessFiles}
                  />
                </label>
              </div>

              <div className="section-row">
                <h2 className="section-title">Your Playlists ({playlists.length})</h2>
              </div>

              {playlists.length === 0 ? (
                <div
                  style={{
                    padding: 24,
                    borderRadius: 14,
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-secondary)',
                    fontSize: 14,
                    marginBottom: 22,
                  }}
                >
                  No playlists saved yet. Import any Spotify link or create one above!
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))',
                    gap: 16,
                    marginBottom: 28,
                  }}
                >
                  {playlists.map((pl) => (
                    <div
                      key={pl.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedPlaylistId(pl.id)}
                    >
                      <div
                        style={{
                          width: '100%',
                          aspectRatio: '1',
                          borderRadius: 12,
                          overflow: 'hidden',
                          marginBottom: 8,
                          boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
                        }}
                      >
                        <PlaylistArt covers={pl.covers} tracks={pl.tracks} size="100%" radius={12} />
                      </div>
                      <div className="music-card-title">{pl.name}</div>
                      <div className="music-card-sub">{pl.tracks?.length || 0} songs</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="section-row">
                <h2 className="section-title">Favorite Songs ({likedTracks.length})</h2>
              </div>
              <div className="track-list">
                {likedTracks.map((t, i) => renderTrackRow(t, likedTracks, i))}
              </div>
            </div>
          )}

          {/* SEARCH TAB */}
          {!selectedPlaylist && tab === 'search' && (
            <div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSearch();
                }}
              >
                <div className="ios-search-box">
                  <Search size={18} color="var(--text-secondary)" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    placeholder="Artists, Songs, Lyrics, or Spotify Link"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </form>

              {searchHistory.length > 0 && (
                <div style={{ marginBottom: 18 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Recent Searches
                    </span>
                    <button
                      style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 600 }}
                      onClick={() => setSearchHistory([])}
                    >
                      Clear
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {searchHistory.map((h, i) => (
                      <button key={i} className="chip" onClick={() => handleSearch(h)}>
                        {h}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchLoading ? (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Searching YouTube Music…
                </div>
              ) : (
                <div className="track-list">
                  {searchResults.map((t, i) => renderTrackRow(t, searchResults, i))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Floating Apple Music MiniPlayer */}
        {currentTrack && (
          <div className="miniplayer-wrap">
            <div className="miniplayer" onClick={() => setNowPlayingOpen(true)}>
              <img
                src={currentTrack.artwork || '/tunely-icon.svg'}
                alt=""
                className="miniplayer-art"
              />
              <div className="miniplayer-info">
                <div className="miniplayer-title">{currentTrack.title}</div>
                <div className="miniplayer-artist">{currentTrack.artist}</div>
              </div>
              <div className="miniplayer-controls" onClick={(e) => e.stopPropagation()}>
                <button className="miniplayer-btn" onClick={togglePlay} aria-label="Play or Pause">
                  {isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
                </button>
                <button className="miniplayer-btn" onClick={playNext} aria-label="Next Track">
                  <SkipForward size={20} fill="currentColor" />
                </button>
              </div>
              <div className="miniplayer-progress">
                <div
                  className="miniplayer-progress-fill"
                  style={{
                    width: `${
                      duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* iOS Bottom Tab Bar */}
        <nav className="ios-tabbar">
          <button
            className={`ios-tab ${tab === 'home' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('home');
            }}
          >
            <Home size={22} />
            <span>Home</span>
          </button>
          <button
            className={`ios-tab ${tab === 'new' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('new');
            }}
          >
            <Compass size={22} />
            <span>New</span>
          </button>
          <button
            className={`ios-tab ${tab === 'library' || selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('library');
            }}
          >
            <Library size={22} />
            <span>Library</span>
          </button>
          <button
            className={`ios-tab ${tab === 'search' && !selectedPlaylist ? 'active' : ''}`}
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('search');
            }}
          >
            <Search size={22} />
            <span>Search</span>
          </button>
        </nav>
      </main>

      {/* Fullscreen Apple Music Now Playing + Lyrics */}
      {nowPlayingOpen && (
        <NowPlayingSheet
          track={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          shuffle={shuffle}
          repeat={repeat}
          isLiked={isTrackLiked(currentTrack)}
          lyricsEnabled={lyricsEnabled}
          showLyricsPanel={showLyricsPanel}
          onToggleLyricsEnabled={() => setLyricsEnabled((v) => !v)}
          onToggleLyricsPanel={() => setShowLyricsPanel((v) => !v)}
          lyricsData={lyricsData}
          lyricsLoading={lyricsLoading}
          lyricsOffsetMs={settings.lyricsOffsetMs || 0}
          onChangeLyricsOffset={(ms) => setSettings((s) => ({ ...s, lyricsOffsetMs: ms }))}
          queue={queue}
          streamStats={streamStats}
          onClose={() => setNowPlayingOpen(false)}
          onTogglePlay={togglePlay}
          onNext={playNext}
          onPrev={playPrev}
          onSeek={(t) => {
            if (audioRef.current) {
              audioRef.current.currentTime = t;
              setCurrentTime(t);
            }
          }}
          onVolumeChange={(v) => {
            setVolume(v);
            if (audioRef.current) audioRef.current.volume = v;
          }}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
          }
          onToggleLike={toggleLike}
          onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
          onPlayFromQueue={(idx) => playTrack(queue[idx], queue)}
        />
      )}

      {/* Modals */}
      {importModalOpen && (
        <SpotifyImportModal
          onClose={() => setImportModalOpen(false)}
          onImported={handlePlaylistImported}
        />
      )}

      {playlistModalTrack && (
        <AddToPlaylistModal
          track={playlistModalTrack}
          playlists={playlists}
          onClose={() => setPlaylistModalTrack(null)}
          onAdd={addTrackToPlaylist}
          onCreateAndAdd={(name, t) => createPlaylistWithTrack(name, t)}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(18px + env(safe-area-inset-top))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100,
            background: 'var(--bg-elevated)',
            border: '0.5px solid var(--separator)',
            padding: '10px 16px',
            borderRadius: 999,
            boxShadow: 'var(--shadow-elevated)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          <Check size={15} color="var(--accent)" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
