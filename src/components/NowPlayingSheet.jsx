import React, { useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListMusic,
  MessageSquareQuote,
  Pause,
  Play,
  PlusCircle,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  Waves,
} from 'lucide-react';
import { formatTime } from '../utils/storage.js';
import { LyricsView } from './LyricsView.jsx';

export function NowPlayingSheet({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  shuffle,
  repeat,
  isLiked,
  lyricsEnabled,
  showLyricsPanel,
  onToggleLyricsEnabled,
  onToggleLyricsPanel,
  lyricsData,
  lyricsLoading,
  lyricsOffsetMs,
  onChangeLyricsOffset,
  queue,
  streamStats,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onAddToPlaylist,
  onPlayFromQueue,
}) {
  const [showQueue, setShowQueue] = useState(false);

  if (!track) return null;

  const qualityLabel = track.isLocalLossless
    ? 'Lossless • FLAC / ALAC'
    : streamStats?.bitrate
      ? `${Math.round(streamStats.bitrate / 1000)}kbps • ${streamStats.mimeType?.includes('mp4') ? 'AAC' : 'Opus'} • Ad-Free`
      : 'High Quality • YouTube Music';

  return (
    <div className="now-playing-sheet">
      {track.artwork && (
        <div
          className="np-bg-blur"
          style={{ backgroundImage: `url(${track.artwork})` }}
        />
      )}

      <div className="np-grabber" onClick={onClose} title="Close Now Playing" />

      <div className="np-topbar">
        <button
          onClick={onClose}
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            background: 'rgba(255,255,255,0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          aria-label="Close Now Playing"
        >
          <ChevronDown size={20} />
        </button>

        <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.78, letterSpacing: '0.04em' }}>
          TUNELY • NOW PLAYING
        </div>

        <button
          className={`np-action-pill ${lyricsEnabled ? 'active' : ''}`}
          onClick={onToggleLyricsEnabled}
          style={{ padding: '5px 10px', fontSize: 11.5 }}
          title="Turn Synced Lyrics On or Off"
        >
          Lyrics: {lyricsEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className={`np-body ${lyricsEnabled && showLyricsPanel ? 'with-lyrics' : ''}`}>
        {/* Left / Main Player Column */}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          {(!showLyricsPanel || !lyricsEnabled || window.innerWidth >= 900) && !showQueue && (
            <div className="np-art-container">
              <img
                src={track.artwork || '/tunely-icon.svg'}
                alt={track.title}
                className={`np-art ${isPlaying ? '' : 'paused'}`}
              />
            </div>
          )}

          {showQueue && (
            <div
              style={{
                maxHeight: 320,
                overflowY: 'auto',
                marginBottom: 14,
                padding: 10,
                borderRadius: 14,
                background: 'rgba(255,255,255,0.08)',
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, opacity: 0.85 }}>
                Playing Next ({queue.length})
              </div>
              {queue.length === 0 ? (
                <div style={{ fontSize: 13, opacity: 0.6 }}>Queue is empty</div>
              ) : (
                queue.map((q, idx) => (
                  <div
                    key={`${q.id || q.title}-${idx}`}
                    onClick={() => onPlayFromQueue?.(idx)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '6px 4px',
                      cursor: 'pointer',
                      borderBottom: '0.5px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    <img
                      src={q.artwork || '/tunely-icon.svg'}
                      alt=""
                      style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: q.id === track.id ? '#fa243c' : '#fff',
                        }}
                      >
                        {q.title}
                      </div>
                      <div style={{ fontSize: 12, opacity: 0.68 }}>{q.artist}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          <div>
            <div className="np-meta-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="np-title">{track.title}</div>
                <div className="np-artist">{track.artist}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  onClick={() => onToggleLike?.(track)}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isLiked ? '#fa243c' : '#ffffff',
                  }}
                  title="Favorite"
                >
                  <Heart size={18} fill={isLiked ? '#fa243c' : 'none'} />
                </button>
                <button
                  onClick={() => onAddToPlaylist?.(track)}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="Add to Playlist"
                >
                  <PlusCircle size={18} />
                </button>
              </div>
            </div>

            <div className="np-quality-badge">
              <Waves size={12} />
              <span>{qualityLabel}</span>
            </div>

            {/* Scrubber */}
            <div className="np-scrubber">
              <input
                type="range"
                className="np-range"
                min={0}
                max={duration || track.duration || 100}
                step={0.1}
                value={Math.min(currentTime, duration || track.duration || 100)}
                onChange={(e) => onSeek(Number(e.target.value))}
              />
              <div className="np-time-row">
                <span>{formatTime(currentTime)}</span>
                <span>-{formatTime(Math.max(0, (duration || track.duration || 0) - currentTime))}</span>
              </div>
            </div>

            {/* Transport */}
            <div className="np-controls">
              <button
                onClick={onToggleShuffle}
                style={{ opacity: shuffle ? 1 : 0.5, color: shuffle ? '#fa243c' : '#fff' }}
                title="Shuffle"
              >
                <Shuffle size={20} />
              </button>

              <button onClick={onPrev} title="Previous (Left Arrow)">
                <SkipBack size={32} fill="#fff" />
              </button>

              <button className="np-play-btn" onClick={onTogglePlay} title="Play / Pause (Space)">
                {isPlaying ? <Pause size={42} fill="#fff" /> : <Play size={42} fill="#fff" />}
              </button>

              <button onClick={onNext} title="Next (Right Arrow)">
                <SkipForward size={32} fill="#fff" />
              </button>

              <button
                onClick={onCycleRepeat}
                style={{ opacity: repeat !== 'off' ? 1 : 0.5, color: repeat !== 'off' ? '#fa243c' : '#fff' }}
                title="Repeat"
              >
                {repeat === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
            </div>

            {/* Volume */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0 12px' }}>
              <Volume2 size={16} style={{ opacity: 0.7 }} />
              <input
                type="range"
                className="np-range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
              />
            </div>

            {/* Bottom Actions */}
            <div className="np-bottom-actions">
              <button
                className={`np-action-pill ${lyricsEnabled && showLyricsPanel ? 'active' : ''}`}
                onClick={() => {
                  setShowQueue(false);
                  if (!lyricsEnabled) onToggleLyricsEnabled();
                  onToggleLyricsPanel();
                }}
              >
                <MessageSquareQuote size={16} />
                <span>Lyrics</span>
              </button>

              <button
                className={`np-action-pill ${showQueue ? 'active' : ''}`}
                onClick={() => setShowQueue((q) => !q)}
              >
                <ListMusic size={16} />
                <span>Queue</span>
              </button>
            </div>
          </div>
        </div>

        {/* Lyrics Column */}
        {lyricsEnabled && showLyricsPanel && !showQueue && (
          <LyricsView
            lyricsData={lyricsData}
            loading={lyricsLoading}
            currentTime={currentTime}
            onSeek={onSeek}
            offsetMs={lyricsOffsetMs}
            onChangeOffset={onChangeLyricsOffset}
          />
        )}
      </div>
    </div>
  );
}
