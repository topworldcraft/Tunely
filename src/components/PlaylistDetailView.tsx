import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Dices,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Share2,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { PlaylistArtwork } from './PlaylistArtwork';
import { TrackRow } from './TrackRow';
import { rankTracksForQuery } from '../lib/searchRank';
import type { Playlist, Track } from '../types/music';

interface PlaylistDetailViewProps {
  playlist: Playlist;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  downloadingIds: Set<string>;
  syncing: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onShufflePlay: (list: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onDownloadPlaylist: (
    playlist: Playlist,
    onProgress: (done: number, total: number, failed: number) => void
  ) => Promise<void>;
  onRemoveTrack: (playlistId: string, trackIndex: number) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onSharePlaylist: (playlist: Playlist) => Promise<string>;
  onShuffleCover: (playlistId: string) => void;
  onToggleAutoSync: (playlistId: string) => void;
  onSyncNow: (playlist: Playlist) => void;
}

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({
  playlist,
  currentTrackId,
  isPlaying,
  likedIds,
  offlineIds,
  downloadingIds,
  syncing,
  onBack,
  onPlayTrack,
  onShufflePlay,
  onToggleLike,
  onAddToPlaylist,
  onDownloadTrack,
  onDownloadPlaylist,
  onRemoveTrack,
  onDeletePlaylist,
  onSharePlaylist,
  onShuffleCover,
  onToggleAutoSync,
  onSyncNow,
}) => {
  const [filter, setFilter] = useState('');
  const [sharedUrl, setSharedUrl] = useState('');
  const [dlProgress, setDlProgress] = useState<{ done: number; total: number } | null>(null);

  const rankedTracks = useMemo(
    () => rankTracksForQuery(playlist.tracks, filter),
    [playlist.tracks, filter]
  );

  const matchCount = useMemo(() => {
    if (!filter.trim()) return playlist.tracks.length;
    return rankedTracks.filter((r) => r.matched).length;
  }, [rankedTracks, filter, playlist.tracks.length]);

  const handleShare = async () => {
    const url = await onSharePlaylist(playlist);
    setSharedUrl(url);
    window.setTimeout(() => setSharedUrl(''), 4000);
  };

  const handleDownloadAll = async () => {
    if (dlProgress || playlist.tracks.length === 0) return;
    setDlProgress({ done: 0, total: playlist.tracks.length });
    try {
      await onDownloadPlaylist(playlist, (done, total) => {
        setDlProgress({ done, total });
      });
    } finally {
      setDlProgress(null);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 min-h-[44px] px-2 -ml-2 text-[#FA243C] font-semibold text-sm hover:opacity-80 transition"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Library</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onShuffleCover(playlist.id)}
            className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] text-xs font-medium inline-flex items-center gap-1.5 transition"
            title="Pick 4 new random covers from playlist"
          >
            <Dices className="w-4 h-4 text-[#FA243C]" />
            <span className="hidden sm:inline">Remix Cover</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] text-xs font-medium inline-flex items-center gap-1.5 transition"
            aria-label="Share short playlist link"
          >
            {sharedUrl ? (
              <>
                <Check className="w-4 h-4 text-emerald-500" />
                <span>Link Copied</span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4 text-[#FA243C]" />
                <span>Share</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onDeletePlaylist(playlist.id)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] hover:text-[#FA243C] transition"
            aria-label="Delete playlist"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Apple Music Hero Header */}
      <div className="flex flex-col md:flex-row items-center md:items-end gap-6">
        <PlaylistArtwork
          playlist={playlist}
          className="w-52 h-52 sm:w-60 sm:h-60 shrink-0 shadow-2xl"
          rounded="rounded-2xl"
        />

        <div className="flex-1 min-w-0 text-center md:text-left space-y-2.5">
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-balance">
            {playlist.name}
          </h1>

          <div className="text-sm text-neutral-500 dark:text-neutral-400">
            <span className="font-mono-tabular font-medium text-neutral-800 dark:text-neutral-200">
              {playlist.tracks.length} {playlist.tracks.length === 1 ? 'Song' : 'Songs'}
            </span>
            {playlist.spotifySourceUrl && (
              <>
                <span aria-hidden="true"> · </span>
                <span>Spotify Synced</span>
              </>
            )}
            {playlist.lastSyncedAt && (
              <>
                <span aria-hidden="true"> · </span>
                <span>Updated {new Date(playlist.lastSyncedAt).toLocaleDateString()}</span>
              </>
            )}
          </div>

          {playlist.description && (
            <p className="text-sm text-neutral-500 dark:text-neutral-400 line-clamp-2 max-w-xl">
              {playlist.description}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 pt-2">
            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => onPlayTrack(playlist.tracks[0], playlist.tracks)}
              className="min-h-[44px] px-7 rounded-xl bg-[#FA243C] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#e01e34] disabled:opacity-40 active:scale-[0.98] transition"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>Play</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => onShufflePlay(playlist.tracks)}
              className="min-h-[44px] px-6 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-[#FA243C] font-semibold text-sm inline-flex items-center gap-2 hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] disabled:opacity-40 active:scale-[0.98] transition"
            >
              <Shuffle className="w-4 h-4" />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0 || Boolean(dlProgress)}
              onClick={handleDownloadAll}
              className="min-h-[44px] px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-neutral-800 dark:text-neutral-200 text-xs font-semibold inline-flex items-center gap-2 hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] disabled:opacity-50 transition"
              title="Download entire playlist as a named folder ZIP & save offline"
            >
              {dlProgress ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#FA243C]" />
                  <span className="font-mono-tabular">
                    {dlProgress.done}/{dlProgress.total}
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 text-[#FA243C]" />
                  <span>Download Folder</span>
                </>
              )}
            </button>

            {playlist.spotifySourceUrl && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSyncNow(playlist)}
                className="min-h-[44px] px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-neutral-800 dark:text-neutral-200 text-xs font-semibold inline-flex items-center gap-2 hover:bg-neutral-200 dark:hover:bg-[#2C2C2E] transition"
              >
                {syncing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#FA243C]" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-[#FA243C]" />
                )}
                <span>{syncing ? 'Syncing…' : 'Sync Spotify'}</span>
              </button>
            )}
          </div>

          {playlist.spotifySourceUrl && (
            <div className="flex items-center justify-center md:justify-start gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(playlist.autoSync)}
                  onChange={() => onToggleAutoSync(playlist.id)}
                  className="accent-[#FA243C] rounded"
                />
                <span>Auto-update from Spotify link when opened</span>
              </label>
            </div>
          )}

          {sharedUrl && (
            <div className="text-xs font-mono-tabular text-emerald-600 dark:text-emerald-400 break-all">
              Short share link copied: {sharedUrl}
            </div>
          )}
        </div>
      </div>

      {/* Filter within playlist (Title -> Artist -> Album, non-matches dimmed) */}
      {playlist.tracks.length > 0 && (
        <div className="space-y-1.5 max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search title, artist, or album…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-neutral-100 dark:bg-[#1C1C1E] text-sm outline-none border border-transparent focus:border-[#FA243C]"
            />
          </div>
          {filter.trim() && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 px-1">
              {matchCount > 0
                ? `${matchCount} match${matchCount === 1 ? '' : 'es'} ranked by title, artist & album · ${playlist.tracks.length - matchCount} dimmed`
                : 'No matches — all songs kept below (greyed out)'}
            </p>
          )}
        </div>
      )}

      {/* Track List */}
      <div className="divide-y divide-black/5 dark:divide-white/5">
        {rankedTracks.map(({ track: t, matched }, idx) => (
          <TrackRow
            key={`${t.id}-${idx}`}
            track={t}
            index={idx}
            isActive={Boolean(currentTrackId && (t.id === currentTrackId || t.ytId === currentTrackId))}
            isPlaying={isPlaying}
            isLiked={likedIds.has(t.id) || (t.ytId ? likedIds.has(`yt:${t.ytId}`) : false)}
            isOffline={offlineIds.has(t.id) || (t.ytId ? offlineIds.has(`yt:${t.ytId}`) : false)}
            isDownloading={downloadingIds.has(t.id)}
            dimmed={Boolean(filter.trim() && !matched)}
            onPlay={() => onPlayTrack(t, playlist.tracks)}
            onToggleLike={() => onToggleLike(t)}
            onAddToPlaylist={() => onAddToPlaylist(t)}
            onDownload={() => onDownloadTrack(t)}
            onRemove={() => {
              const realIdx = playlist.tracks.indexOf(t);
              if (realIdx >= 0) onRemoveTrack(playlist.id, realIdx);
            }}
          />
        ))}
      </div>
    </div>
  );
};
