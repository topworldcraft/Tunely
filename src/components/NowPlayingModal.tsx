import React, { useState } from 'react';
import {
  AudioLines,
  ChevronDown,
  Heart,
  Infinity as InfinityIcon,
  ListMusic,
  ListPlus,
  Loader2,
  MessageSquareQuote,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ArtworkImage } from './PlaylistArtwork';
import { SyncedLyricsView } from './SyncedLyricsView';
import { formatRemainingTime, formatTime } from '../lib/format';
import type { DspSettings, LyricsPayload, RepeatMode, StreamMeta, Track } from '../types/music';

interface NowPlayingModalProps {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  isLiked: boolean;
  lyricsEnabled: boolean;
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;
  queue: Track[];
  dsp: DspSettings;
  streamMeta: StreamMeta | null;
  sleepMinutesLeft: number | null;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutoplay: () => void;
  onToggleLike: (track: Track) => void;
  onToggleLyricsEnabled: () => void;
  onOpenDspSheet: () => void;
  onAddToPlaylist: (track: Track) => void;
  onPlayQueueIndex: (index: number) => void;
  onRemoveQueueIndex: (index: number) => void;
  onSetSleepTimer: (minutes: number | null) => void;
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  open,
  onClose,
  track,
  isPlaying,
  isLoading,
  currentTime,
  duration,
  volume,
  shuffle,
  repeatMode,
  autoplay,
  isLiked,
  lyricsEnabled,
  lyrics,
  lyricsLoading,
  queue,
  dsp,
  streamMeta,
  sleepMinutesLeft,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutoplay,
  onToggleLike,
  onToggleLyricsEnabled,
  onOpenDspSheet,
  onAddToPlaylist,
  onPlayQueueIndex,
  onRemoveQueueIndex,
  onSetSleepTimer,
}) => {
  const [panel, setPanel] = useState<'art' | 'lyrics' | 'queue'>('art');
  const [showSleepMenu, setShowSleepMenu] = useState(false);

  if (!open || !track) return null;

  const effectiveDuration = duration || track.durationSec || 0;
  const progressPct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-neutral-950 text-white select-none">
      {/* Dynamic blurred artwork mesh background */}
      {track.thumbnail && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={track.thumbnail}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover blur-[72px] saturate-150 opacity-65 animate-mesh-drift"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/55 to-black/85" />
        </div>
      )}

      {/* Top safe-area grabber & dismiss bar */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-safe pt-3 pb-2">
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 transition"
          aria-label="Collapse player"
        >
          <ChevronDown className="w-6 h-6 text-white/85" />
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Drag down handle"
          className="w-10 h-1.5 rounded-full bg-white/30 hover:bg-white/50 transition"
        />

        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSleepMenu((v) => !v)}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 transition ${
              sleepMinutesLeft ? 'text-[#FA243C]' : 'text-white/80'
            }`}
            aria-label="Sleep timer"
          >
            <Moon className="w-5 h-5" />
          </button>

          {showSleepMenu && (
            <div className="absolute right-0 top-12 w-44 rounded-2xl bg-[#1C1C1E]/95 backdrop-blur-xl border border-white/15 p-2 shadow-2xl z-30">
              <div className="px-3 py-1.5 text-xs font-semibold text-white/60">
                Sleep Timer {sleepMinutesLeft ? `(${sleepMinutesLeft}m)` : ''}
              </div>
              {[null, 15, 30, 45, 60].map((m) => (
                <button
                  key={String(m)}
                  type="button"
                  onClick={() => {
                    onSetSleepTimer(m);
                    setShowSleepMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-sm hover:bg-white/10 transition flex items-center justify-between"
                >
                  <span>{m === null ? 'Off' : `${m} minutes`}</span>
                  {sleepMinutesLeft === m && <span className="text-[#FA243C] text-xs font-bold">Active</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Stage: Responsive Split on Desktop, Switchable Stage on Mobile */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-6 sm:px-10 pb-safe flex flex-col lg:grid lg:grid-cols-12 lg:gap-12 items-center">
        {/* Left / Primary Player Column */}
        <div
          className={`w-full lg:col-span-5 flex flex-col justify-between h-full max-h-[820px] py-2 ${
            panel !== 'art' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Large Apple Music Artwork */}
          <div className="flex-1 flex items-center justify-center py-2 sm:py-4 min-h-0">
            <div
              className={`relative w-full max-w-[330px] sm:max-w-[380px] aspect-square rounded-2xl overflow-hidden shadow-[0_28px_70px_rgba(0,0,0,0.6)] transition-transform duration-500 ease-out ${
                isPlaying ? 'scale-100' : 'scale-[0.91]'
              }`}
            >
              <ArtworkImage
                src={track.thumbnail}
                alt={track.title}
                className="w-full h-full"
              />
            </div>
          </div>

          {/* Track Metadata + Like + Add to Playlist */}
          <div className="flex items-center justify-between gap-4 mt-3">
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold truncate leading-tight">
                {track.title}
              </h2>
              <p className="text-base text-white/70 truncate mt-0.5">{track.artist}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition"
                aria-label={isLiked ? 'Remove from Favorites' : 'Favorite song'}
              >
                <Heart
                  className={`w-5 h-5 transition-colors ${
                    isLiked ? 'fill-[#FA243C] text-[#FA243C]' : 'text-white'
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => onAddToPlaylist(track)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition"
                aria-label="Add to playlist"
              >
                <ListPlus className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>

          {/* Scrubber + Apple Music Lossless Interactive Indicator */}
          <div className="mt-5">
            <div className="relative w-full h-6 flex items-center group">
              <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-white/90 rounded-full transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={effectiveDuration || 1}
                step={0.25}
                value={Math.min(currentTime, effectiveDuration || 1)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Seek audio position"
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-white/60 mt-0.5">
              <span>{formatTime(currentTime)}</span>
              <button
                type="button"
                onClick={onOpenDspSheet}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-semibold tracking-wide text-white/90 transition"
              >
                <AudioLines className="w-3 h-3 text-[#FA243C]" />
                <span>{dsp.losslessEnabled ? 'Hi-Res Lossless' : 'High Quality'}</span>
              </button>
              <span>{formatRemainingTime(currentTime, effectiveDuration)}</span>
            </div>
          </div>

          {/* Main Transport Controls */}
          <div className="flex items-center justify-between mt-4 px-1">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition ${
                shuffle ? 'text-[#FA243C] bg-white/10' : 'text-white/60 hover:text-white'
              }`}
              aria-label="Shuffle"
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full hover:bg-white/10 active:scale-90 transition"
              aria-label="Previous track"
            >
              <SkipBack className="w-8 h-8 fill-white text-white" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoading ? (
                <Loader2 className="w-7 h-7 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-7 h-7 fill-black" />
              ) : (
                <Play className="w-7 h-7 fill-black ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full hover:bg-white/10 active:scale-90 transition"
              aria-label="Next track"
            >
              <SkipForward className="w-8 h-8 fill-white text-white" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition ${
                repeatMode !== 'off' ? 'text-[#FA243C] bg-white/10' : 'text-white/60 hover:text-white'
              }`}
              aria-label="Repeat mode"
            >
              {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
            </button>
          </div>

          {/* Volume Slider */}
          <div className="flex items-center gap-3 mt-4 px-1">
            <button
              type="button"
              onClick={() => onVolumeChange(volume > 0 ? 0 : 1)}
              className="text-white/60 hover:text-white transition"
              aria-label="Toggle mute"
            >
              {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="flex-1 h-1.5 accent-white cursor-pointer"
            />
          </div>
        </div>

        {/* Right / Secondary Column (Synced Lyrics & Up Next Queue) */}
        <div
          className={`w-full lg:col-span-7 flex-1 min-h-0 flex flex-col h-full lg:max-h-[820px] ${
            panel === 'art' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Compact Mini Header inside Mobile Lyrics / Queue view */}
          <div className="flex lg:hidden items-center justify-between gap-3 py-2 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <ArtworkImage src={track.thumbnail} alt={track.title} className="w-11 h-11 rounded-lg shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{track.title}</div>
                <div className="text-xs text-white/65 truncate">{track.artist}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onTogglePlay}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/15"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-white" /> : <Play className="w-5 h-5 fill-white ml-0.5" />}
            </button>
          </div>

          {/* Desktop Panel Switcher (Lyrics vs Queue) */}
          <div className="hidden lg:flex items-center justify-between pt-2 pb-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/10">
              <button
                type="button"
                onClick={() => setPanel('lyrics')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  panel !== 'queue' ? 'bg-white text-black' : 'text-white/75 hover:text-white'
                }`}
              >
                Synced Lyrics
              </button>
              <button
                type="button"
                onClick={() => setPanel('queue')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  panel === 'queue' ? 'bg-white text-black' : 'text-white/75 hover:text-white'
                }`}
              >
                Playing Next ({queue.length})
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleLyricsEnabled}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                lyricsEnabled ? 'bg-[#FA243C] text-white' : 'bg-white/10 text-white/70'
              }`}
            >
              Lyrics: {lyricsEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Active Secondary Content */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {panel === 'queue' ? (
              <div className="h-full overflow-y-auto no-scrollbar py-3 space-y-2">
                <div className="flex items-center justify-between px-2 pb-2">
                  <div>
                    <h3 className="font-display text-lg font-bold">Playing Next</h3>
                    <p className="text-xs text-white/60">
                      {queue.length} queued · {streamMeta?.codec || 'Direct Stream'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleAutoplay}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                      autoplay ? 'bg-white text-black' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    <InfinityIcon className="w-4 h-4" />
                    <span>Autoplay</span>
                  </button>
                </div>

                {queue.length === 0 ? (
                  <p className="text-sm text-white/50 text-center py-12">
                    Queue is empty. Enable Autoplay to keep music going automatically.
                  </p>
                ) : (
                  queue.map((qTrack, idx) => {
                    const isCurrent = qTrack.id === track.id;
                    return (
                      <div
                        key={`${qTrack.id}-${idx}`}
                        className={`flex items-center justify-between gap-3 p-2.5 rounded-xl transition ${
                          isCurrent ? 'bg-white/15' : 'hover:bg-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPlayQueueIndex(idx)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left"
                        >
                          <ArtworkImage src={qTrack.thumbnail} alt={qTrack.title} className="w-11 h-11 rounded-lg shrink-0" />
                          <div className="min-w-0">
                            <div className={`text-sm font-semibold truncate ${isCurrent ? 'text-[#FA243C]' : 'text-white'}`}>
                              {qTrack.title}
                            </div>
                            <div className="text-xs text-white/60 truncate">{qTrack.artist}</div>
                          </div>
                        </button>
                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => onRemoveQueueIndex(idx)}
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-white/40 hover:text-white transition"
                            aria-label="Remove from queue"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <SyncedLyricsView
                lyrics={lyrics}
                loading={lyricsLoading}
                currentTime={currentTime}
                isPlaying={isPlaying}
                enabled={lyricsEnabled}
                onSeek={onSeek}
                onToggleEnabled={onToggleLyricsEnabled}
              />
            )}
          </div>
        </div>
      </div>

      {/* Apple Music Bottom Utility Bar (Lyrics Toggle, Lossless DSP, Queue) */}
      <div className="relative z-10 max-w-md w-full mx-auto px-8 pb-safe pb-5 pt-2 flex items-center justify-around">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (panel === 'lyrics') {
                setPanel('art');
              } else {
                setPanel('lyrics');
              }
            }}
            className={`min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl transition ${
              panel === 'lyrics' ? 'bg-white text-black' : 'text-white/75 hover:bg-white/10'
            }`}
            aria-label="Show synced lyrics"
          >
            <MessageSquareQuote className="w-5 h-5" />
            <span className="text-xs font-semibold">Lyrics</span>
          </button>
          <button
            type="button"
            onClick={onToggleLyricsEnabled}
            className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold transition ${
              lyricsEnabled ? 'bg-[#FA243C] text-white' : 'bg-white/15 text-white/70'
            }`}
            aria-label="Toggle lyrics on or off"
          >
            {lyricsEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenDspSheet}
          className="min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl text-white/80 hover:bg-white/10 transition"
          aria-label="Open Lossless and Equalizer DSP"
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span className="text-xs font-semibold hidden sm:inline">EQ</span>
        </button>

        <button
          type="button"
          onClick={() => setPanel((p) => (p === 'queue' ? 'art' : 'queue'))}
          className={`min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl transition ${
            panel === 'queue' ? 'bg-white text-black' : 'text-white/75 hover:bg-white/10'
          }`}
          aria-label="Show Up Next queue"
        >
          <ListMusic className="w-5 h-5" />
          <span className="text-xs font-semibold hidden sm:inline">Queue</span>
        </button>
      </div>
    </div>
  );
};
