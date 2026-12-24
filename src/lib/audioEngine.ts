import type { DspSettings, EqPresetId, ReverbPresetId, StreamMeta, Track } from '../types/music';
import { getOfflineTrack } from './storage';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: Record<EqPresetId, { label: string; bands: number[] }> = {
  flat: { label: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  'apple-acoustic': { label: 'Acoustic Studio', bands: [2, 1.5, 0.5, 0, 0.5, 1, 1.5, 2, 1.5, 1] },
  'bass-boost': { label: 'Deep Bass', bands: [6, 5, 3.5, 1.5, 0, 0, 0, 0.5, 1, 1] },
  'vocal-clarity': { label: 'Vocal Clarity', bands: [-1.5, -1, 0, 1.5, 3, 3.5, 3, 1.5, 0.5, 0] },
  electronic: { label: 'Electronic', bands: [4.5, 3.5, 1, 0, -1.5, 1, 2.5, 3, 4, 4.5] },
  'late-night': { label: 'Late Night', bands: [3, 2, 1, 0, 0, 1, 2, 2.5, 2, 1.5] },
  custom: { label: 'Custom', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
};

export interface AudioEngineCallbacks {
  onTimeUpdate: (time: number, duration: number) => void;
  onEnded: () => void;
  onPlayStateChange: (isPlaying: boolean) => void;
  onLoadingChange: (isLoading: boolean) => void;
  onMetaChange: (meta: StreamMeta | null) => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onError: (msg: string) => void;
}

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export class TunelyAudioEngine {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassFilter: BiquadFilterNode | null = null;
  private convolver: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private normCompressor: DynamicsCompressorNode | null = null;
  private normGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private dspAttached = false;

  private ytPlayer: any = null;
  private ytReady = false;
  private ytPollTimer: number | null = null;
  private mode: 'direct' | 'iframe' = 'direct';
  private activeDsp: DspSettings | null = null;
  private currentVolume = 1;
  private trackLoudnessFactor = 1;
  private isCurrentlyPlaying = false;
  private crossfadeAppliedForTrack = false;
  private callbacks: AudioEngineCallbacks;
  private currentTrack: Track | null = null;
  private activeOfflineBlobUrl: string | null = null;
  private lastMediaSessionRefresh = 0;
  private loadToken = 0;
  private lastSeekAt = 0;
  private lastSeekTarget = 0;
  private destroyed = false;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    (this.audio as any).playsInline = true;

    this.bindAudioEvents();
    this.setupVisibilityHandlers();
  }

  private bindAudioEvents() {
    this.audio.addEventListener('timeupdate', () => {
      if (this.mode !== 'direct') return;
      const cur = this.audio.currentTime || 0;
      const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.currentTrack?.durationSec || 0;
      this.callbacks.onTimeUpdate(cur, dur);
      this.handleCrossfadeEnvelope(cur, dur);
      this.updateMediaSessionPosition(cur, dur);
    });

    this.audio.addEventListener('play', () => {
      if (this.mode !== 'direct') return;
      this.isCurrentlyPlaying = true;
      this.resumeContextIfNeeded();
      this.callbacks.onPlayStateChange(true);
      this.callbacks.onLoadingChange(false);
      if (this.currentTrack) {
        this.setupMediaSession(this.currentTrack);
      }
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    });

    this.audio.addEventListener('pause', () => {
      if (this.mode !== 'direct') return;
      this.isCurrentlyPlaying = false;
      this.callbacks.onPlayStateChange(false);
      this.callbacks.onLoadingChange(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    });

    this.audio.addEventListener('waiting', () => {
      if (this.mode === 'direct') this.callbacks.onLoadingChange(true);
    });

    this.audio.addEventListener('canplay', () => {
      if (this.mode === 'direct') this.callbacks.onLoadingChange(false);
    });

    this.audio.addEventListener('ended', () => {
      if (this.mode !== 'direct') return;
      this.isCurrentlyPlaying = false;
      this.applyEffectiveVolume(1);
      this.callbacks.onEnded();
    });

    this.audio.addEventListener('error', () => {
      if (this.destroyed || this.mode !== 'direct') return;
      if (!this.audio.getAttribute('src')) return;
      // Fallback to YouTube IFrame if direct stream fails mid-playback
      if (this.currentTrack?.ytId) {
        this.switchToIframe(this.currentTrack.ytId, true, this.audio.currentTime || 0, undefined, this.loadToken);
      } else {
        this.callbacks.onLoadingChange(false);
        this.callbacks.onError('Could not play this audio stream.');
      }
    });
  }

  private setupVisibilityHandlers() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.resumeContextIfNeeded();
      }
    });
  }

  private resumeContextIfNeeded() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private computeLoudnessFactor(loudnessDb?: number): number {
    if (typeof loudnessDb !== 'number' || !Number.isFinite(loudnessDb)) {
      return 1;
    }
    // Target -14 LUFS: YouTube reports loudnessDb relative to -14 LUFS (positive = louder than target)
    // Scale gain gently so quiet tracks are brought up and very loud masters are attenuated
    const rawGain = Math.pow(10, -loudnessDb / 20);
    return Math.max(0.35, Math.min(1.25, rawGain));
  }

  private getEffectiveVolume(envelopeFactor = 1): number {
    const normActive = this.activeDsp?.normalizeEnabled !== false;
    const normScale = this.mode === 'iframe' && normActive ? this.trackLoudnessFactor : 1;
    return Math.max(0, Math.min(1, this.currentVolume * normScale * envelopeFactor));
  }

  private applyEffectiveVolume(envelopeFactor = 1) {
    const target = this.getEffectiveVolume(envelopeFactor);
    if (this.mode === 'direct') {
      this.audio.volume = Math.max(0, Math.min(1, this.currentVolume * envelopeFactor));
    } else {
      this.audio.volume = this.currentVolume;
    }
    if (this.ytPlayer) {
      try {
        if (target <= 0.001) {
          this.ytPlayer.mute?.();
          this.ytPlayer.setVolume?.(0);
        } else {
          this.ytPlayer.unMute?.();
          this.ytPlayer.setVolume?.(Math.round(target * 100));
        }
      } catch {
        // ignore if player not ready yet
      }
    }
  }

  private handleCrossfadeEnvelope(cur: number, dur: number) {
    const cf = this.activeDsp?.crossfadeSec || 0;
    if (cf <= 0 || dur <= cf + 2) return;
    const remaining = dur - cur;
    if (remaining <= cf && remaining > 0) {
      const factor = Math.max(0.05, remaining / cf);
      this.applyEffectiveVolume(factor);
      this.crossfadeAppliedForTrack = true;
    } else if (this.crossfadeAppliedForTrack) {
      this.applyEffectiveVolume(1);
      this.crossfadeAppliedForTrack = false;
    }
  }

  private createImpulseResponse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  private initWebAudioGraph() {
    if (this.dspAttached) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      // Avoid Web Audio routing on iOS Safari standalone if user prefers native lock-screen stability?
      // Actually AudioContext works well on iOS when unlocked inside user click; we wrap safely in try/catch.
      const ctx = new AudioCtx();
      const src = ctx.createMediaElementSource(this.audio);

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 85;
      bass.gain.value = 0;

      const eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.4;
        filter.gain.value = 0;
        return filter;
      });

      const convolver = ctx.createConvolver();
      convolver.buffer = this.createImpulseResponse(ctx, 1.4, 2.5);

      const dryGain = ctx.createGain();
      dryGain.gain.value = 1;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0;

      // Broadcast-style loudness normalization (Sound Check) for direct & offline streams
      const normCompressor = ctx.createDynamicsCompressor();
      normCompressor.threshold.value = -24;
      normCompressor.knee.value = 24;
      normCompressor.ratio.value = 4.5;
      normCompressor.attack.value = 0.015;
      normCompressor.release.value = 0.25;

      const normGain = ctx.createGain();
      normGain.gain.value = 1;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 4;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.08;

      const master = ctx.createGain();
      master.gain.value = 1;

      src.connect(bass);
      let chain: AudioNode = bass;
      for (const node of eqNodes) {
        chain.connect(node);
        chain = node;
      }

      chain.connect(dryGain);
      chain.connect(convolver);
      convolver.connect(wetGain);

      dryGain.connect(normCompressor);
      wetGain.connect(normCompressor);
      normCompressor.connect(normGain);
      normGain.connect(limiter);
      limiter.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = src;
      this.bassFilter = bass;
      this.eqFilters = eqNodes;
      this.convolver = convolver;
      this.dryGain = dryGain;
      this.wetGain = wetGain;
      this.normCompressor = normCompressor;
      this.normGain = normGain;
      this.limiter = limiter;
      this.masterGain = master;
      this.dspAttached = true;

      if (this.activeDsp) {
        this.applyDsp(this.activeDsp);
      }
    } catch {
      // Safe fallback to native HTML5 <audio> without DSP graph
    }
  }

  public applyDsp(dsp: DspSettings) {
    this.activeDsp = dsp;
    // Update YouTube IFrame normalized volume immediately
    this.applyEffectiveVolume(1);

    if (!this.dspAttached || !this.ctx) return;

    const now = this.ctx.currentTime;
    const eqActive = dsp.eqEnabled;

    this.eqFilters.forEach((filter, idx) => {
      const targetGain = eqActive ? dsp.eqBands[idx] ?? 0 : 0;
      filter.gain.setTargetAtTime(targetGain, now, 0.04);
    });

    if (this.bassFilter) {
      const bassDb = dsp.losslessEnabled ? (dsp.bassEnhance / 100) * 5.5 : 0;
      this.bassFilter.gain.setTargetAtTime(bassDb, now, 0.05);
    }

    if (this.normCompressor && this.normGain) {
      if (dsp.normalizeEnabled !== false) {
        this.normCompressor.threshold.setTargetAtTime(-24, now, 0.06);
        this.normCompressor.ratio.setTargetAtTime(4.5, now, 0.06);
        this.normCompressor.knee.setTargetAtTime(24, now, 0.06);
        this.normGain.gain.setTargetAtTime(1.55, now, 0.08);
      } else {
        // Bypass compressor cleanly when Sound Check is disabled
        this.normCompressor.threshold.setTargetAtTime(0, now, 0.06);
        this.normCompressor.ratio.setTargetAtTime(1, now, 0.06);
        this.normGain.gain.setTargetAtTime(1, now, 0.08);
      }
    }

    this.applyReverb(dsp.reverbPreset);
  }

  private applyReverb(preset: ReverbPresetId) {
    if (!this.ctx || !this.convolver || !this.dryGain || !this.wetGain) return;
    const now = this.ctx.currentTime;
    if (preset === 'off') {
      this.dryGain.gain.setTargetAtTime(1, now, 0.05);
      this.wetGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const configs: Record<Exclude<ReverbPresetId, 'off'>, { sec: number; decay: number; wet: number }> = {
      'studio-room': { sec: 0.9, decay: 3.2, wet: 0.16 },
      'concert-hall': { sec: 2.1, decay: 2.4, wet: 0.25 },
      cathedral: { sec: 3.4, decay: 1.9, wet: 0.34 },
    };
    const cfg = configs[preset];
    this.convolver.buffer = this.createImpulseResponse(this.ctx, cfg.sec, cfg.decay);
    this.dryGain.gain.setTargetAtTime(1 - cfg.wet * 0.4, now, 0.05);
    this.wetGain.gain.setTargetAtTime(cfg.wet, now, 0.05);
  }

  private ensureYouTubeIframe(containerId: string): Promise<void> {
    if (this.ytReady && this.ytPlayer) return Promise.resolve();
    return new Promise((resolve) => {
      const init = () => {
        if (this.ytPlayer) {
          resolve();
          return;
        }
        this.ytPlayer = new window.YT.Player(containerId, {
          height: '1',
          width: '1',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (this.destroyed) {
                resolve();
                return;
              }
              this.ytReady = true;
              this.applyEffectiveVolume(1);
              resolve();
            },
            onStateChange: (ev: any) => {
              if (this.destroyed || this.mode !== 'iframe') return;
              const st = ev.data;
              if (st === 1) {
                this.isCurrentlyPlaying = true;
                this.callbacks.onPlayStateChange(true);
                this.callbacks.onLoadingChange(false);
                if (this.currentTrack) {
                  this.setupMediaSession(this.currentTrack);
                }
                if ('mediaSession' in navigator) {
                  navigator.mediaSession.playbackState = 'playing';
                }
                this.applyEffectiveVolume(1);
                this.startYtPoller();
              } else if (st === 2) {
                this.isCurrentlyPlaying = false;
                this.callbacks.onPlayStateChange(false);
                this.callbacks.onLoadingChange(false);
                if (this.currentTrack) {
                  this.setupMediaSession(this.currentTrack);
                }
                if ('mediaSession' in navigator) {
                  navigator.mediaSession.playbackState = 'paused';
                }
                this.stopYtPoller();
              } else if (st === 0) {
                this.isCurrentlyPlaying = false;
                this.callbacks.onLoadingChange(false);
                this.stopYtPoller();
                this.callbacks.onEnded();
              } else if (st === 3) {
                this.callbacks.onLoadingChange(true);
              } else if (st === 5 || st === -1) {
                this.isCurrentlyPlaying = false;
                this.callbacks.onPlayStateChange(false);
                this.callbacks.onLoadingChange(false);
              }
            },
            onError: async (ev: any) => {
              if (this.destroyed || this.mode !== 'iframe') return;
              // If video is embed-restricted (101/150) or unplayable, try an alternate YouTube Music match once
              const failedId = this.currentTrack?.ytId;
              if ((ev?.data === 101 || ev?.data === 150 || ev?.data === 100) && this.currentTrack && failedId && !this.retriedExcludeIds.has(failedId)) {
                this.retriedExcludeIds.add(failedId);
                try {
                  const params = new URLSearchParams({
                    title: this.currentTrack.title,
                    artist: this.currentTrack.artist,
                    duration: String(this.currentTrack.durationSec || 0),
                    excludeId: failedId,
                  });
                  if (this.currentTrack.isExplicit) params.set('explicit', '1');
                  const res = await fetch(`/api/yt/match?${params.toString()}`);
                  const data = await res.json();
                  if (data?.match?.ytId) {
                    this.currentTrack = { ...this.currentTrack, ytId: data.match.ytId };
                    this.ytPlayer?.loadVideoById?.({ videoId: data.match.ytId, startSeconds: 0 });
                    return;
                  }
                } catch {
                  // fall through
                }
              }
              this.callbacks.onLoadingChange(false);
              this.callbacks.onError('Could not play this YouTube Music track.');
            },
          },
        });
      };

      if (window.YT?.Player) {
        init();
        return;
      }

      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        init();
      };
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(tag);
      }
    });
  }

  private retriedExcludeIds = new Set<string>();

  private startYtPoller() {
    this.stopYtPoller();
    this.ytPollTimer = window.setInterval(() => {
      if (this.destroyed) {
        this.stopYtPoller();
        return;
      }
      if (this.mode === 'iframe' && this.ytPlayer?.getCurrentTime) {
        const rawCur = this.ytPlayer.getCurrentTime() || 0;
        const dur = this.ytPlayer.getDuration?.() || this.currentTrack?.durationSec || 0;
        // Avoid snapping the playback slider back to the old timestamp while YouTube IFrame processes a seek
        const cur =
          Date.now() - this.lastSeekAt < 600 && Math.abs(rawCur - this.lastSeekTarget) > 1.5
            ? this.lastSeekTarget
            : rawCur;
        this.callbacks.onTimeUpdate(cur, dur);
        this.handleCrossfadeEnvelope(cur, dur);
        this.updateMediaSessionPosition(cur, dur);

        // Keep iOS Lock Screen / Control Center / CarPlay locked on Prev/Next track buttons instead of ±10s seek
        if (this.currentTrack && Date.now() - this.lastMediaSessionRefresh > 4500) {
          this.refreshMediaSessionActions();
        }
      }
    }, 100);
  }

  private stopYtPoller() {
    if (this.ytPollTimer !== null) {
      clearInterval(this.ytPollTimer);
      this.ytPollTimer = null;
    }
  }

  private async switchToIframe(ytId: string, autoPlay: boolean, startTime = 0, loudnessDb?: number, token?: number) {
    this.mode = 'iframe';
    this.trackLoudnessFactor = this.computeLoudnessFactor(loudnessDb);
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // ignore
    }
    await this.ensureYouTubeIframe('tunely-yt-iframe-host');
    if (this.destroyed || (token !== undefined && token !== this.loadToken)) return;
    if (this.ytPlayer?.loadVideoById) {
      try {
        if (autoPlay) {
          this.ytPlayer.loadVideoById({ videoId: ytId, startSeconds: startTime });
        } else {
          this.ytPlayer.cueVideoById({ videoId: ytId, startSeconds: startTime });
          this.isCurrentlyPlaying = false;
          this.callbacks.onPlayStateChange(false);
          this.callbacks.onLoadingChange(false);
        }
      } catch {
        this.callbacks.onLoadingChange(false);
      }
      this.applyEffectiveVolume(1);
    } else {
      this.callbacks.onLoadingChange(false);
    }
    if (this.currentTrack) {
      this.setupMediaSession(this.currentTrack);
    }
    this.callbacks.onMetaChange({
      mode: 'iframe',
      ytId,
      codec: 'Opus / AAC',
      bitrateKbps: 256,
      sampleRateHz: 48000,
      bitDepth: 16,
      loudnessDb,
    });
  }

  public async loadTrack(track: Track, autoPlay = true, startTime = 0): Promise<Track> {
    const token = ++this.loadToken;
    this.currentTrack = track;
    this.trackLoudnessFactor = 1;
    this.crossfadeAppliedForTrack = false;
    this.lastSeekAt = 0;
    this.callbacks.onLoadingChange(autoPlay);
    this.stopYtPoller();
    this.audio.pause();
    if (this.activeOfflineBlobUrl) {
      URL.revokeObjectURL(this.activeOfflineBlobUrl);
      this.activeOfflineBlobUrl = null;
    }
    if (this.ytPlayer?.pauseVideo) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }

    // Play immediately from IndexedDB if track was downloaded for offline playback (bounded so IDB can never stall playback)
    const offlineRecord = await Promise.race([
      getOfflineTrack(track),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);
    if (token !== this.loadToken || this.destroyed) return track;
    if (offlineRecord?.blob) {
      const blobUrl = URL.createObjectURL(offlineRecord.blob);
      this.activeOfflineBlobUrl = blobUrl;
      this.mode = 'direct';
      this.initWebAudioGraph();
      this.setupMediaSession(track);
      this.audio.src = blobUrl;
      this.applyEffectiveVolume(1);
      if (startTime > 0) {
        this.audio.currentTime = startTime;
      }
      this.callbacks.onMetaChange({
        mode: 'direct',
        ytId: track.ytId || offlineRecord.ytId || track.id,
        codec: offlineRecord.ext === 'mp3' ? 'Offline MP3 320' : 'Offline AAC',
        bitrateKbps: 320,
        sampleRateHz: 48000,
        bitDepth: 24,
      });
      if (autoPlay) {
        this.resumeContextIfNeeded();
        await this.audio.play();
      } else {
        this.callbacks.onLoadingChange(false);
      }
      return track;
    }

    // Resolve YouTube Music ID if track originated from Spotify import
    let resolved = track;
    if (!resolved.ytId) {
      const params = new URLSearchParams({
        title: resolved.title,
        artist: resolved.artist,
        duration: String(resolved.durationSec || 0),
      });
      if (resolved.isExplicit) {
        params.set('explicit', '1');
      }
      const matchController = new AbortController();
      const matchTimer = window.setTimeout(() => matchController.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(`/api/yt/match?${params.toString()}`, { signal: matchController.signal });
      } finally {
        window.clearTimeout(matchTimer);
      }
      const data = await res.json();
      if (token !== this.loadToken || this.destroyed) return resolved;
      if (data?.match?.ytId) {
        resolved = {
          ...resolved,
          ytId: data.match.ytId,
          thumbnail: resolved.thumbnail || data.match.thumbnail,
          durationSec: resolved.durationSec || data.match.durationSec,
          isExplicit: Boolean(resolved.isExplicit || data.match.isExplicit),
        };
      } else {
        this.callbacks.onLoadingChange(false);
        this.callbacks.onError(`Could not locate audio for "${resolved.title}".`);
        return resolved;
      }
    }

    if (token !== this.loadToken || this.destroyed) return resolved;
    this.currentTrack = resolved;
    this.setupMediaSession(resolved);

    let metaLoudnessDb: number | undefined;
    try {
      const metaParams = new URLSearchParams({
        id: resolved.ytId!,
        title: resolved.title,
        artist: resolved.artist,
      });
      if (resolved.isExplicit) {
        metaParams.set('explicit', '1');
      }
      const metaController = new AbortController();
      const metaTimer = window.setTimeout(() => metaController.abort(), 7000);
      let metaRes: Response;
      try {
        metaRes = await fetch(`/api/stream-meta?${metaParams.toString()}`, { signal: metaController.signal });
      } finally {
        window.clearTimeout(metaTimer);
      }
      const meta: StreamMeta = await metaRes.json();
      if (token !== this.loadToken || this.destroyed) return resolved;
      metaLoudnessDb = meta.loudnessDb;
      this.trackLoudnessFactor = this.computeLoudnessFactor(meta.loudnessDb);

      if (meta.mode === 'direct' && meta.streamUrl) {
        this.mode = 'direct';
        this.initWebAudioGraph();
        this.audio.src = meta.streamUrl;
        this.applyEffectiveVolume(1);
        if (startTime > 0) {
          this.audio.currentTime = startTime;
        }
        this.callbacks.onMetaChange(meta);
        if (autoPlay) {
          this.resumeContextIfNeeded();
          await this.audio.play();
        } else {
          this.callbacks.onLoadingChange(false);
        }
        return resolved;
      }
    } catch {
      // fall through to iframe
    }

    if (token !== this.loadToken || this.destroyed) return resolved;
    await this.switchToIframe(resolved.ytId!, autoPlay, startTime, metaLoudnessDb, token);
    return resolved;
  }

  public async play() {
    if (this.destroyed) return;
    if (this.mode === 'direct') {
      this.resumeContextIfNeeded();
      await this.audio.play().catch(() => {});
    } else if (this.ytPlayer?.playVideo) {
      try {
        this.applyEffectiveVolume(1);
        this.ytPlayer.playVideo();
      } catch {
        // ignore transient player error
      }
    } else if (this.currentTrack) {
      await this.loadTrack(this.currentTrack, true, this.lastSeekTarget || 0);
    }
  }

  public pause() {
    if (this.destroyed) return;
    if (this.mode === 'direct') {
      this.audio.pause();
    } else if (this.ytPlayer?.pauseVideo) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  public seek(seconds: number) {
    if (this.destroyed || !Number.isFinite(seconds)) return;
    const target = Math.max(0, seconds);
    this.lastSeekAt = Date.now();
    this.lastSeekTarget = target;
    if (this.mode === 'direct') {
      try {
        this.audio.currentTime = target;
      } catch {
        // ignore
      }
      const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.currentTrack?.durationSec || 0;
      this.callbacks.onTimeUpdate(target, dur);
    } else if (this.ytPlayer?.seekTo) {
      try {
        this.ytPlayer.seekTo(target, true);
        const dur = this.ytPlayer.getDuration?.() || this.currentTrack?.durationSec || 0;
        this.callbacks.onTimeUpdate(target, dur);
      } catch {
        // ignore
      }
    }
  }

  public setVolume(vol: number) {
    this.currentVolume = Math.max(0, Math.min(1, vol));
    this.applyEffectiveVolume(1);
  }

  public destroy() {
    this.destroyed = true;
    this.loadToken++;
    this.stopYtPoller();
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // ignore
    }
    if (this.activeOfflineBlobUrl) {
      URL.revokeObjectURL(this.activeOfflineBlobUrl);
      this.activeOfflineBlobUrl = null;
    }
    if (this.ytPlayer?.destroy) {
      try {
        this.ytPlayer.destroy();
      } catch {
        // ignore
      }
      this.ytPlayer = null;
    }
  }

  private refreshMediaSessionActions() {
    if (!('mediaSession' in navigator)) return;
    this.lastMediaSessionRefresh = Date.now();
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // ignore unsupported action on this browser
      }
    };

    // Explicitly clear seekbackward/seekforward so iPhone Lock Screen, Control Center, AirPods & CarPlay
    // display Previous Song / Next Song buttons instead of -10s / +10s skip buttons.
    safeSet('seekbackward', null);
    safeSet('seekforward', null);

    safeSet('play', () => this.play());
    safeSet('pause', () => this.pause());
    safeSet('stop', () => this.pause());
    safeSet('previoustrack', () => this.callbacks.onPrevTrack());
    safeSet('nexttrack', () => this.callbacks.onNextTrack());
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') this.seek(details.seekTime);
    });
  }

  private setupMediaSession(track: Track) {
    if (!('mediaSession' in navigator)) return;
    try {
      const artwork = track.thumbnail
        ? [
            { src: track.thumbnail, sizes: '96x96', type: 'image/jpeg' },
            { src: track.thumbnail, sizes: '128x128', type: 'image/jpeg' },
            { src: track.thumbnail, sizes: '256x256', type: 'image/jpeg' },
            { src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' },
          ]
        : [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          ];

      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'Tunely',
        artwork,
      });

      this.refreshMediaSessionActions();
    } catch {
      // ignore unsupported MediaSession actions
    }
  }

  private updateMediaSessionPosition(position: number, duration: number) {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    if (!duration || duration <= 0 || !Number.isFinite(duration)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.isCurrentlyPlaying ? 1 : 0,
        position: Math.max(0, Math.min(position, duration)),
      });
    } catch {
      // ignore
    }
  }
}
