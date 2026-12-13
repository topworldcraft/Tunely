import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MicOff } from 'lucide-react';
import type { LyricsLine, LyricsPayload } from '../types/music';

interface SyncedLyricsViewProps {
  lyrics: LyricsPayload | null;
  loading: boolean;
  currentTime: number;
  enabled: boolean;
  onSeek: (time: number) => void;
  onToggleEnabled: () => void;
}

export const SyncedLyricsView: React.FC<SyncedLyricsViewProps> = ({
  lyrics,
  loading,
  currentTime,
  enabled,
  onSeek,
  onToggleEnabled,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [userScrolling, setUserScrolling] = useState(false);
  const userScrollTimerRef = useRef<number | null>(null);

  const activeIndex = useMemo(() => {
    if (!lyrics || lyrics.lines.length === 0 || lyrics.mode === 'plain') return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (currentTime + 0.15 >= lyrics.lines[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, currentTime]);

  useEffect(() => {
    if (!enabled || userScrolling || activeIndex < 0) return;
    const el = lineRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIndex, enabled, userScrolling]);

  const handleManualScroll = () => {
    setUserScrolling(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      setUserScrolling(false);
    }, 3200);
  };

  if (!enabled) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12">
        <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mb-4">
          <MicOff className="w-6 h-6 text-white/70" />
        </div>
        <p className="text-lg font-display font-semibold text-white">Lyrics Paused</p>
        <p className="text-sm text-white/60 mt-1 max-w-xs">
          Turn synced lyrics back on to follow word-by-word timing.
        </p>
        <button
          onClick={onToggleEnabled}
          className="mt-5 px-5 py-2.5 rounded-full bg-white text-black text-sm font-semibold hover:bg-white/90 active:scale-95 transition"
        >
          Turn On Lyrics
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col justify-center gap-6 px-6 py-12 h-full">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="h-7 rounded-lg bg-white/10 animate-pulse"
            style={{ width: `${55 + ((i * 17) % 35)}%` }}
          />
        ))}
      </div>
    );
  }

  if (!lyrics || lyrics.mode === 'none' || lyrics.lines.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12">
        <p className="text-lg font-display font-semibold text-white/85">Lyrics Unavailable</p>
        <p className="text-sm text-white/50 mt-1 max-w-xs">
          No synchronized or plain lyrics were found for this track yet.
        </p>
      </div>
    );
  }

  const renderLineContent = (line: LyricsLine, isActive: boolean, isPast: boolean) => {
    // Word-level Apple Music / am-lyrics style karaoke highlight
    if (lyrics.mode === 'word' && line.words && line.words.length > 0) {
      return (
        <span className="inline-flex flex-wrap gap-x-[0.26em] gap-y-1">
          {line.words.map((word, wIdx) => {
            const wordEnd = word.time + word.duration;
            const progress =
              currentTime >= wordEnd
                ? 1
                : currentTime <= word.time
                  ? 0
                  : Math.min(1, Math.max(0, (currentTime - word.time) / word.duration));
            const isSinging = currentTime >= word.time && currentTime <= wordEnd;

            return (
              <span
                key={`${wIdx}-${word.time}`}
                className="relative inline-block transition-transform duration-200 ease-out origin-bottom"
                style={{
                  transform: isSinging
                    ? 'translateY(-1.5px) scale(1.035)'
                    : isActive && progress === 1
                      ? 'translateY(-0.5px) scale(1)'
                      : 'translateY(0) scale(1)',
                }}
              >
                <span className="text-white/30">{word.text}</span>
                <span
                  aria-hidden="true"
                  className="absolute inset-0 overflow-hidden text-white whitespace-nowrap pointer-events-none"
                  style={{
                    width: isPast ? '100%' : isActive ? `${Math.round(progress * 100)}%` : '0%',
                    textShadow: isSinging ? '0 0 18px rgba(255,255,255,0.45)' : 'none',
                  }}
                >
                  {word.text}
                </span>
              </span>
            );
          })}
        </span>
      );
    }

    return <span>{line.text}</span>;
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleManualScroll}
      onTouchStart={handleManualScroll}
      className="h-full overflow-y-auto no-scrollbar px-4 sm:px-8 py-[28vh] space-y-5 sm:space-y-6 mask-gradient"
    >
      {lyrics.lines.map((line, idx) => {
        const isActive = idx === activeIndex;
        const isPast = activeIndex >= 0 && idx < activeIndex;
        const distance = activeIndex >= 0 ? Math.abs(idx - activeIndex) : 0;
        const blurClass =
          lyrics.mode === 'plain'
            ? ''
            : isActive
              ? 'blur-0'
              : distance === 1
                ? 'blur-[0.4px]'
                : 'blur-[1.1px]';

        return (
          <button
            key={`${idx}-${line.time}`}
            ref={(el) => {
              lineRefs.current[idx] = el;
            }}
            type="button"
            onClick={() => {
              if (lyrics.mode !== 'plain') {
                setUserScrolling(false);
                onSeek(line.time);
              }
            }}
            className={`group block w-full text-left font-display font-bold tracking-tight leading-[1.22] transition-all duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded-lg px-2 py-1 ${
              line.isBackground ? 'text-xl sm:text-2xl italic' : 'text-2xl sm:text-3xl md:text-4xl'
            } ${blurClass} ${
              lyrics.mode === 'plain'
                ? 'text-white/90'
                : isActive
                  ? 'text-white opacity-100 scale-[1.02] origin-left'
                  : isPast
                    ? 'text-white/35 hover:text-white/80 hover:blur-0'
                    : 'text-white/40 hover:text-white/85 hover:blur-0'
            }`}
          >
            {renderLineContent(line, isActive, isPast)}
          </button>
        );
      })}
      <div className="pt-8 pb-4 text-xs text-white/40 font-medium">
        Lyrics provided by {lyrics.source} · Tap any line to jump
      </div>
    </div>
  );
};
