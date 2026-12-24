import React from 'react';
import { CheckCircle2, Download, Heart, ListPlus, Loader2, Play, Trash2 } from 'lucide-react';
import { ArtworkImage } from './PlaylistArtwork';
import { formatTime } from '../lib/format';
import type { Track } from '../types/music';

interface TrackRowProps {
  track: Track;
  index?: number;
  isActive?: boolean;
  isPlaying?: boolean;
  isLiked?: boolean;
  isOffline?: boolean;
  isDownloading?: boolean;
  dimmed?: boolean;
  onPlay: () => void;
  onToggleLike?: () => void;
  onAddToPlaylist?: () => void;
  onDownload?: () => void;
  onRemove?: () => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  isActive = false,
  isPlaying = false,
  isLiked = false,
  isOffline = false,
  isDownloading = false,
  dimmed = false,
  onPlay,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onRemove,
}) => {
  return (
    <div
      className={`group flex items-center justify-between gap-3 px-2.5 py-2 rounded-2xl transition-all ${
        isActive
          ? 'bg-[#FA243C]/10 dark:bg-[#FA243C]/15'
          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
      } ${dimmed ? 'opacity-35 grayscale-[55%] hover:opacity-70' : ''}`}
      data-dimmed={dimmed ? 'true' : undefined}
    >
      <button
        type="button"
        onClick={onPlay}
        className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[44px]"
      >
        {typeof index === 'number' && (
          <span
            className={`w-6 text-center text-xs font-mono-tabular shrink-0 ${
              isActive ? 'text-[#FA243C] font-bold' : 'text-neutral-400 dark:text-neutral-500'
            }`}
          >
            {isActive && isPlaying ? '▶' : index + 1}
          </span>
        )}
        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow-sm">
          <ArtworkImage src={track.thumbnail} alt={track.title} className="w-full h-full" />
          <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <Play className="w-5 h-5 text-white fill-white" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={`text-sm font-semibold truncate flex items-center gap-1.5 ${
              isActive ? 'text-[#FA243C]' : 'text-neutral-950 dark:text-white'
            }`}
          >
            <span className="truncate">{track.title}</span>
            {isOffline && (
              <CheckCircle2
                className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                aria-label="Available offline"
              />
            )}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
            {track.artist}
            {track.durationSec > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-tabular">{formatTime(track.durationSec)}</span>
              </>
            )}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        {onDownload && (
          <button
            type="button"
            disabled={isDownloading}
            onClick={onDownload}
            className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition ${
              isOffline
                ? 'text-emerald-500'
                : 'text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
            }`}
            aria-label={isOffline ? 'Save audio file again' : 'Download for offline'}
            title={
              isOffline
                ? 'Saved offline · Click to export MP3 with cover art'
                : 'Download MP3 with cover art & save offline'
            }
          >
            {isDownloading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FA243C]" />
            ) : isOffline ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>
        )}
        {onToggleLike && (
          <button
            type="button"
            onClick={onToggleLike}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label={isLiked ? 'Unlike song' : 'Like song'}
          >
            <Heart
              className={`w-4 h-4 ${
                isLiked ? 'fill-[#FA243C] text-[#FA243C]' : 'text-neutral-400 dark:text-neutral-500'
              }`}
            />
          </button>
        )}
        {onAddToPlaylist && (
          <button
            type="button"
            onClick={onAddToPlaylist}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label="Add to playlist"
          >
            <ListPlus className="w-4 h-4" />
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-neutral-400 hover:text-[#FA243C] hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label="Remove track"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
