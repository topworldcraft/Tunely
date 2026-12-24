import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MicOff } from 'lucide-react';
import type { LyricsLine, LyricsPayload, LyricsWord } from '../types/music';

interface SyncedLyricsViewProps {
  lyrics: LyricsPayload | null;
  loading: boolean;
  currentTime: number;
  isPlaying?: boolean;
  enabled: boolean;
  onSeek: (time: number) => void;
  onToggleEnabled: () => void;
}

interface WordCluster {
  syllables: LyricsWord[];
  trailingSpace: boolean;
}

/**
 * Groups intra-word syllables together into cohesive whole words so multi-syllable words
 * like "e" + "nough " render as "enough" with zero intra-word spacing, never "e nough" or "wo rd".
 */
function groupWordsIntoClusters(words: LyricsWord[]): WordCluster[] {
  const hasExplicitSpaces = words.some((w) => /\s$/.test(w.text) || /^\s/.test(w.text));
  const clusters: WordCluster[] = [];
  let current: LyricsWord[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.text) continue;

    if (!hasExplicitSpaces) {
      // Provider sent already-delimited full words without trailing spaces
      clusters.push({ syllables: [w], trailingSpace: i < words.length - 1 });
      continue;
    }

    const startsWithSpace = /^\s/.test(w.text);
    const endsWithSpace = /\s$/.test(w.text);

    if (startsWithSpace && current.length > 0) {
      clusters.push({ syllables: current, trailingSpace: true });
      current = [];
    }

    const cleanText = w.text.trim();
    if (cleanText) {
      current.push({ ...w, text: cleanText });
    }

    if (endsWithSpace && current.length > 0) {
      clusters.push({ syllables: current, trailingSpace: true });
      current = [];
    }
  }

  if (current.length > 0) {
    clusters.push({ syllables: current, trailingSpace: false });
  }

  return clusters;
}

export const SyncedLyricsView: React.FC<SyncedLyricsViewProps> = ({
  lyrics,
  loading,
  currentTime,
  isPlaying = false,
  enabled,
  onSeek,
  onToggleEnabled,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [userScrolling, setUserScrolling] = useState(false);
  const userScrollTimerRef = useRef<number | null>(null);

  // 60fps interpolated clock for silky binimum/am-lyrics sweep animations
  const [smoothTime, setSmoothTime] = useState(currentTime);
  const clockRef = useRef({ baseTime: currentTime, updatedAt: performance.now() });

  useEffect(() => {
    clockRef.current = { baseTime: currentTime, updatedAt: performance.now() };
    setSmoothTime(currentTime);
  }, [currentTime]);

  useEffect(() => {
    if (!enabled || !isPlaying || lyrics?.mode !== 'word') return;
    let rafId = 0;
    const tick = (now: number) => {
      const elapsed = (now - clockRef.current.updatedAt) / 1000;
      const estimated = clockRef.current.baseTime + Math.max(0, elapsed);
      setSmoothTime(estimated);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [enabled, isPlaying, lyrics?.mode]);

  const effectiveTime = lyrics?.mode === 'word' && isPlaying ? smoothTime : currentTime;

  const activeIndex = useMemo(() => {
    if (!lyrics || lyrics.lines.length === 0 || lyrics.mode === 'plain') return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (effectiveTime + 0.14 >= lyrics.lines[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, effectiveTime]);

  // Pre-compute word clusters per line for zero re-splitting during 60fps sweeps
  const clusteredLines = useMemo(() => {
    if (!lyrics) return [];
    return lyrics.lines.map((line) => ({
      line,
      clusters: line.words && line.words.length > 0 ? groupWordsIntoClusters(line.words) : null,
    }));
  }, [lyrics]);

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

  const renderLineContent = (
    line: LyricsLine,
    clusters: WordCluster[] | null,
    isActive: boolean,
    isPast: boolean
  ) => {
    // Word-level binimum/am-lyrics feathered gradient sweep + spring lift animation
    if (lyrics.mode === 'word' && clusters && clusters.length > 0) {
      return (
        <span className="inline-flex flex-wrap items-baseline gap-y-1">
          {clusters.map((cluster, cIdx) => (
            <span
              key={`c-${cIdx}`}
              className={`inline-flex flex-nowrap whitespace-nowrap items-baseline ${
                cluster.trailingSpace ? 'mr-[0.27em]' : ''
              }`}
            >
              {cluster.syllables.map((syl, sIdx) => {
                const sylEnd = syl.time + Math.max(0.08, syl.duration);
                const rawProgress = isPast
                  ? 1
                  : !isActive && effectiveTime < syl.time
                    ? 0
                    : Math.min(1, Math.max(0, (effectiveTime - syl.time) / Math.max(0.08, syl.duration)));

                const isSinging = isActive && effectiveTime >= syl.time && effectiveTime <= sylEnd;
                const feather = 18;
                const sweep = rawProgress * (100 + feather);
                const stopA = Math.max(0, sweep - feather).toFixed(1);
                const stopB = Math.min(100, sweep).toFixed(1);
                const liftArc = isSinging ? Math.sin(rawProgress * Math.PI) : 0;
                const yOffset = isSinging
                  ? -2.5 * liftArc
                  : isActive && rawProgress >= 1
                    ? -0.6
                    : 0;
                const scaleVal = isSinging ? 1 + 0.035 * liftArc : 1;

                return (
                  <span
                    key={`${cIdx}-${sIdx}-${syl.time}`}
                    className="inline-block will-change-transform origin-bottom"
                    style={{
                      backgroundImage:
                        rawProgress >= 1
                          ? 'linear-gradient(90deg, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.98) 100%)'
                          : rawProgress <= 0
                            ? 'linear-gradient(90deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.34) 100%)'
                            : `linear-gradient(90deg, rgba(255,255,255,0.99) 0%, rgba(255,255,255,0.99) ${stopA}%, rgba(255,255,255,0.34) ${stopB}%, rgba(255,255,255,0.34) 100%)`,
                      WebkitBackgroundClip: 'text',
                      backgroundClip: 'text',
                      color: 'transparent',
                      transform: `translate3d(0, ${yOffset.toFixed(2)}px, 0) scale(${scaleVal.toFixed(4)})`,
                      filter: isSinging
                        ? `drop-shadow(0 0 ${(10 + 8 * liftArc).toFixed(1)}px rgba(255,255,255,0.45))`
                        : 'none',
                      transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    {syl.text}
                  </span>
                );
              })}
            </span>
          ))}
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
      {clusteredLines.map(({ line, clusters }, idx) => {
        const isActive = idx === activeIndex;
        const isPast = activeIndex >= 0 && idx < activeIndex;
        const distance = activeIndex >= 0 ? Math.abs(idx - activeIndex) : 0;
        const blurClass =
          lyrics.mode === 'plain'
            ? ''
            : isActive
              ? 'blur-0'
              : distance === 1
                ? 'blur-[0.55px]'
                : 'blur-[1.3px]';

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
            className={`group block w-full text-left font-display font-bold tracking-tight leading-[1.24] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 rounded-lg px-2 py-1 ${
              line.isBackground
                ? 'text-lg sm:text-xl md:text-2xl italic opacity-85 pl-4'
                : 'text-2xl sm:text-3xl md:text-4xl'
            } ${blurClass} ${
              lyrics.mode === 'plain'
                ? 'text-white/90'
                : isActive
                  ? 'text-white opacity-100 scale-[1.02] origin-left'
                  : isPast
                    ? 'text-white/32 opacity-75 scale-[0.97] origin-left hover:text-white/80 hover:opacity-100 hover:blur-0'
                    : 'text-white/38 opacity-85 scale-[0.97] origin-left hover:text-white/85 hover:opacity-100 hover:blur-0'
            }`}
          >
            {renderLineContent(line, clusters, isActive, isPast)}
          </button>
        );
      })}
      <div className="pt-8 pb-4 text-xs text-white/40 font-medium">
        Lyrics provided by {lyrics.source} · Tap any line to jump
      </div>
    </div>
  );
};
