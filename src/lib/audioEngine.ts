import type { DspSettings, EqPresetId, ReverbPresetId, StreamMeta, Track } from '../types/music';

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
  private masterGain: GainNode | null = null;
  private dspAttached = false;

  private ytPlayer: any = null;
  private ytReady = false;
  private ytPollTimer: number | null = null;
  private mode: 'direct' | 'iframe' = 'direct';
  private activeDsp: DspSettings | null = null;
  private currentVolume = 1;
  private crossfadeAppliedForTrack = false;
  private callbacks: AudioEngineCallbacks;
  private currentTrack: Track | null = null;
  private ignoreAudioError = false;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.audio = document.createElement('audio');
    this.audio.preload = 'auto';
    this.audio.setAttribute('playsinline', 'true');
    this.audio.setAttribute('webkit-playsinline', 'true');
    (this.audio as any).playsInline = true;
    // Same-origin AAC. crossOrigin makes iOS reject the stream and fall back
    // to the YouTube player, which cannot play with the screen off.
    if (!this.isIosDevice()) {
      this.audio.crossOrigin = 'anonymous';
    }
    this.audio.setAttribute('aria-hidden', 'true');
    this.audio.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none';
    if (document.body) document.body.appendChild(this.audio);
    else document.addEventListener('DOMContentLoaded', () => document.body.appendChild(this.audio));
    this.enableIosPlaybackSession();

    this.bindAudioEvents();
    this.setupVisibilityHandlers();
  }

  /** Tell iOS this page is long-form media so Safari keeps audio in the background and past the silent switch. */
  private enableIosPlaybackSession() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (!nav.audioSession) return;
    try {
      nav.audioSession.type = 'playback';
    } catch {
      // Older Safari builds expose the object but reject assignment.
    }
  }

  private isIosDevice(): boolean {
    const ua = navigator.userAgent || '';
    const classic = /iPad|iPhone|iPod/.test(ua);
    const ipadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return classic || ipadOs;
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
      this.resumeContextIfNeeded();
      this.callbacks.onPlayStateChange(true);
      this.callbacks.onLoadingChange(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    });

    this.audio.addEventListener('pause', () => {
      if (this.mode !== 'direct') return;
      this.callbacks.onPlayStateChange(false);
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
      this.audio.volume = this.currentVolume;
      this.callbacks.onEnded();
    });

    this.audio.addEventListener('error', () => {
      if (this.ignoreAudioError || this.mode !== 'direct') return;
      const code = this.audio.error?.code;
      // Changing songs aborts the previous request. That is not a failure.
      if (code === MediaError.MEDIA_ERR_ABORTED) return;
      if (this.currentTrack?.ytId) {
        this.switchToIframe(this.currentTrack.ytId, true, this.audio.currentTime || 0);
      } else {
        this.callbacks.onLoadingChange(false);
        this.callbacks.onError('Could not play this audio stream.');
      }
    });
  }

  private setupVisibilityHandlers() {
    document.addEventListener('visibilitychange', () => {
      this.enableIosPlaybackSession();
      // iOS suspends Web Audio when the tab hides. Resume immediately so a
      // direct stream that is still routed through AudioContext keeps going.
      // Never pause here — background playback is the point.
      if (this.ctx && this.ctx.state !== 'closed') {
        this.ctx.resume().catch(() => {});
      }
    });
    window.addEventListener('pagehide', () => {
      this.enableIosPlaybackSession();
    });
  }

  private resumeContextIfNeeded() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private handleCrossfadeEnvelope(cur: number, dur: number) {
    const cf = this.activeDsp?.crossfadeSec || 0;
    if (cf <= 0 || dur <= cf + 2) return;
    const remaining = dur - cur;
    if (remaining <= cf && remaining > 0) {
      const factor = Math.max(0.05, remaining / cf);
      this.audio.volume = this.currentVolume * factor;
      this.crossfadeAppliedForTrack = true;
    } else if (this.crossfadeAppliedForTrack) {
      this.audio.volume = this.currentVolume;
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
    // createMediaElementSource pulls the <audio> element off the iOS media
    // session. Lock screen / background then dies when Safari is suspended.
    // Play natively on iPhone and iPad; EQ still runs on desktop.
    if (this.isIosDevice()) return;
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

      dryGain.connect(master);
      wetGain.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = src;
      this.bassFilter = bass;
      this.eqFilters = eqNodes;
      this.convolver = convolver;
      this.dryGain = dryGain;
      this.wetGain = wetGain;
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
          },
          events: {
            onReady: () => {
              this.ytReady = true;
              resolve();
            },
            onStateChange: (ev: any) => {
              if (this.mode !== 'iframe') return;
              const st = ev.data;
              if (st === 1) {
                this.callbacks.onPlayStateChange(true);
                this.callbacks.onLoadingChange(false);
                this.startYtPoller();
              } else if (st === 2) {
                this.callbacks.onPlayStateChange(false);
                this.stopYtPoller();
              } else if (st === 0) {
                this.stopYtPoller();
                this.callbacks.onEnded();
              } else if (st === 3) {
                this.callbacks.onLoadingChange(true);
              }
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

  private startYtPoller() {
    this.stopYtPoller();
    this.ytPollTimer = window.setInterval(() => {
      if (this.mode === 'iframe' && this.ytPlayer?.getCurrentTime) {
        const cur = this.ytPlayer.getCurrentTime() || 0;
        const dur = this.ytPlayer.getDuration?.() || this.currentTrack?.durationSec || 0;
        this.callbacks.onTimeUpdate(cur, dur);
        this.updateMediaSessionPosition(cur, dur);
      }
    }, 250);
  }

  private stopYtPoller() {
    if (this.ytPollTimer !== null) {
      clearInterval(this.ytPollTimer);
      this.ytPollTimer = null;
    }
  }

  private async switchToIframe(ytId: string, autoPlay: boolean, startTime = 0) {
    this.mode = 'iframe';
    this.audio.pause();
    await this.ensureYouTubeIframe('tunely-yt-iframe-host');
    if (this.ytPlayer?.loadVideoById) {
      if (autoPlay) {
        this.ytPlayer.loadVideoById({ videoId: ytId, startSeconds: startTime });
      } else {
        this.ytPlayer.cueVideoById({ videoId: ytId, startSeconds: startTime });
      }
      this.ytPlayer.setVolume?.(Math.round(this.currentVolume * 100));
    }
    this.callbacks.onMetaChange({
      mode: 'iframe',
      ytId,
      codec: 'Opus / AAC',
      bitrateKbps: 256,
      sampleRateHz: 48000,
      bitDepth: 16,
    });
  }

  public async loadTrack(track: Track, autoPlay = true, startTime = 0): Promise<Track> {
    this.currentTrack = track;
    this.crossfadeAppliedForTrack = false;
    this.callbacks.onLoadingChange(true);
    this.stopYtPoller();
    this.audio.pause();
    if (this.ytPlayer?.pauseVideo) {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }

    // Resolve YouTube Music ID if track originated from Spotify import
    let resolved = track;
    if (!resolved.ytId) {
      const params = new URLSearchParams({
        title: resolved.title,
        artist: resolved.artist,
        duration: String(resolved.durationSec || 0),
      });
      const res = await fetch(`/api/yt/match?${params.toString()}`);
      const data = await res.json();
      if (data?.match?.ytId) {
        resolved = {
          ...resolved,
          ytId: data.match.ytId,
          thumbnail: resolved.thumbnail || data.match.thumbnail,
          durationSec: resolved.durationSec || data.match.durationSec,
        };
      } else {
        this.callbacks.onLoadingChange(false);
        this.callbacks.onError(`Could not locate audio for "${resolved.title}".`);
        return resolved;
      }
    }

    this.currentTrack = resolved;
    this.setupMediaSession(resolved);

    try {
      const metaParams = new URLSearchParams({
        id: resolved.ytId!,
        title: resolved.title,
        artist: resolved.artist,
      });
      if (this.isIosDevice()) metaParams.set('prefer', 'aac');
      const metaRes = await fetch(`/api/stream-meta?${metaParams.toString()}`);
      const meta: StreamMeta = await metaRes.json();

      if (meta.mode === 'direct' && meta.streamUrl) {
        this.mode = 'direct';
        this.initWebAudioGraph();
        const streamUrl = this.isIosDevice()
          ? `${meta.streamUrl}${meta.streamUrl.includes('?') ? '&' : '?'}prefer=aac`
          : meta.streamUrl;
        // iOS leaves the element dead after one track unless the source is cleared first.
        this.ignoreAudioError = true;
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
        this.audio.src = streamUrl;
        this.ignoreAudioError = false;
        this.audio.volume = this.currentVolume;
        if (startTime > 0) {
          this.audio.currentTime = startTime;
        }
        this.callbacks.onMetaChange(meta);
        if (autoPlay) {
          this.enableIosPlaybackSession();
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

    await this.switchToIframe(resolved.ytId!, autoPlay, startTime);
    return resolved;
  }

  public async play() {
    this.enableIosPlaybackSession();
    if (this.mode === 'direct') {
      this.resumeContextIfNeeded();
      if (this.audio.error && this.audio.src) {
        const src = this.audio.src;
        this.ignoreAudioError = true;
        this.audio.removeAttribute('src');
        this.audio.load();
        this.audio.src = src;
        this.ignoreAudioError = false;
      }
      await this.audio.play().catch(() => {});
    } else if (this.ytPlayer?.playVideo) {
      this.ytPlayer.playVideo();
    }
  }

  public pause() {
    if (this.mode === 'direct') {
      this.audio.pause();
    } else if (this.ytPlayer?.pauseVideo) {
      this.ytPlayer.pauseVideo();
    }
  }

  public seek(seconds: number) {
    if (this.mode === 'direct') {
      if (Number.isFinite(seconds)) {
        this.audio.currentTime = Math.max(0, seconds);
      }
    } else if (this.ytPlayer?.seekTo) {
      this.ytPlayer.seekTo(Math.max(0, seconds), true);
    }
  }

  public setVolume(vol: number) {
    this.currentVolume = Math.max(0, Math.min(1, vol));
    this.audio.volume = this.currentVolume;
    if (this.ytPlayer?.setVolume) {
      this.ytPlayer.setVolume(Math.round(this.currentVolume * 100));
    }
  }

  private setupMediaSession(track: Track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || 'Tunely',
        artwork: track.thumbnail
          ? [
              { src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' },
              { src: track.thumbnail, sizes: '256x256', type: 'image/jpeg' },
            ]
          : [{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }],
      });

      const seekBy = (delta: number) => {
        const cur = this.mode === 'direct' ? this.audio.currentTime || 0 : 0;
        this.seek(Math.max(0, cur + delta));
      };

      navigator.mediaSession.setActionHandler('play', () => {
        void this.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.callbacks.onNextTrack());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.callbacks.onPrevTrack());
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        seekBy(-(details.seekOffset || 10));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        seekBy(details.seekOffset || 10);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') this.seek(details.seekTime);
      });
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
        playbackRate: 1,
        position: Math.min(position, duration),
      });
    } catch {
      // ignore
    }
  }
}
