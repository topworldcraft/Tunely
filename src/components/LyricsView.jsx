import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Sparkles } from 'lucide-react';

export function LyricsView({
  lyricsData,
  loading,
  currentTime,
  onSeek,
  offsetMs = 0,
  onChangeOffset,
}) {
  const containerRef = useRef(null);
  const lineRefs = useRef([]);
  const [smoothTime, setSmoothTime] = useState(currentTime);

  // Smooth interpolation between timeupdate ticks for fluid am-lyrics word fill
  useEffect(() => {
    setSmoothTime(currentTime);
  }, [currentTime]);

  useEffect(() => {
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      setSmoothTime((prev) => prev + Math.min(dt, 0.08));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const effectiveTime = smoothTime + offsetMs / 1000;
  const lines = lyricsData?.lines || [];

  let activeIndex = -1;
  if (lyricsData?.type !== 'plain') {
    for (let i = 0; i < lines.length; i++) {
      if (effectiveTime >= lines[i].startTime) {
        activeIndex = i;
      } else {
        break;
      }
    }
  }

  // Reset scroll to top when a new song's lyrics load
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [lyricsData]);

  // Auto-scroll active lyric line smoothly inside container (never scrolling outer sheet)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (activeIndex < 0) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = lineRefs.current[activeIndex];
    if (el) {
      const targetTop = Math.max(0, el.offsetTop - container.clientHeight * 0.32);
      container.scrollTo({
        top: targetTop,
        behavior: 'smooth',
      });
    }
  }, [activeIndex]);

  if (loading) {
    return (
      <div
        className="lyrics-panel"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.7 }}
      >
        Loading synced lyrics…
      </div>
    );
  }

  if (!lines.length) {
    return (
      <div
        className="lyrics-panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 8,
          opacity: 0.7,
        }}
      >
        <Sparkles size={26} />
        <div style={{ fontSize: 16, fontWeight: 600 }}>No synced lyrics found</div>
        <div style={{ fontSize: 13, opacity: 0.75 }}>
          Enjoy the music — you can toggle lyrics anytime.
        </div>
      </div>
    );
  }

  return (
    <div className="lyrics-wrapper">
      {/* YouLyPlus-style timing & provider bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11.5,
          color: 'rgba(255,255,255,0.65)',
          paddingBottom: 6,
        }}
      >
        <span>{lyricsData.source || 'Synced Lyrics'}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>Sync: {(offsetMs / 1000).toFixed(1)}s</span>
          <button
            className="np-action-pill"
            style={{ padding: '3px 7px', fontSize: 11 }}
            onClick={() => onChangeOffset?.(offsetMs - 250)}
            title="Shift lyrics -0.25s"
          >
            <Minus size={11} />
          </button>
          <button
            className="np-action-pill"
            style={{ padding: '3px 7px', fontSize: 11 }}
            onClick={() => onChangeOffset?.(offsetMs + 250)}
            title="Shift lyrics +0.25s"
          >
            <Plus size={11} />
          </button>
        </div>
      </div>

      <div className="lyrics-panel" ref={containerRef}>
        {lines.map((line, idx) => {
          const isActive = idx === activeIndex;
          const isNear = Math.abs(idx - activeIndex) <= 2;

          return (
            <div
              key={idx}
              ref={(el) => {
                lineRefs.current[idx] = el;
              }}
              className={`lyric-line ${isActive ? 'active' : isNear ? 'near' : ''}`}
              onClick={() => {
                if (!line.unsynced) {
                  onSeek?.(Math.max(0, line.startTime - offsetMs / 1000));
                }
              }}
            >
              {isActive && Array.isArray(line.words) && line.words.length > 0 ? (
                line.words.map((w, wIdx) => {
                  const dur = Math.max(0.08, (w.endTime || line.endTime) - w.startTime);
                  const prog = Math.max(0, Math.min(1, (effectiveTime - w.startTime) / dur));
                  const pct = Math.round(prog * 100);
                  const isLit = prog > 0.05 && prog < 1;

                  return (
                    <span
                      key={wIdx}
                      className="lyric-word"
                      style={{
                        backgroundImage: `linear-gradient(90deg, #ffffff ${pct}%, rgba(255,255,255,0.38) ${pct}%)`,
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        color: 'transparent',
                        transform: isLit ? 'translateY(-1px)' : 'none',
                      }}
                    >
                      {w.text}
                    </span>
                  );
                })
              ) : (
                <span>{line.text}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
