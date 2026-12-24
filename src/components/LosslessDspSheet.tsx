import React from 'react';
import { AudioLines, Check, Sliders, Sparkles, X } from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../lib/audioEngine';
import type { DspSettings, EqPresetId, ReverbPresetId, StreamMeta } from '../types/music';

interface LosslessDspSheetProps {
  open: boolean;
  onClose: () => void;
  dsp: DspSettings;
  streamMeta: StreamMeta | null;
  onChange: (next: DspSettings) => void;
}

const REVERB_OPTIONS: { id: ReverbPresetId; label: string }[] = [
  { id: 'off', label: 'Dry (Off)' },
  { id: 'studio-room', label: 'Studio Room' },
  { id: 'concert-hall', label: 'Concert Hall' },
  { id: 'cathedral', label: 'Cathedral' },
];

export const LosslessDspSheet: React.FC<LosslessDspSheetProps> = ({
  open,
  onClose,
  dsp,
  streamMeta,
  onChange,
}) => {
  if (!open) return null;

  const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

  const handlePreset = (presetId: EqPresetId) => {
    const preset = EQ_PRESETS[presetId];
    onChange({
      ...dsp,
      eqEnabled: true,
      eqPreset: presetId,
      eqBands: [...preset.bands],
    });
  };

  const handleBandChange = (index: number, db: number) => {
    const nextBands = [...dsp.eqBands];
    nextBands[index] = db;
    onChange({
      ...dsp,
      eqEnabled: true,
      eqPreset: 'custom',
      eqBands: nextBands,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white border border-black/10 dark:border-white/10 shadow-2xl p-5 sm:p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-4 pb-4 border-b border-black/10 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FA243C]/15 text-[#FA243C] flex items-center justify-center">
              <AudioLines className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold leading-tight">Lossless & DSP Studio</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular mt-0.5">
                {streamMeta
                  ? `${streamMeta.codec} · ${streamMeta.bitDepth}-bit / ${(streamMeta.sampleRateHz / 1000).toFixed(0)} kHz · ${streamMeta.bitrateKbps} kbps`
                  : '24-bit / 48 kHz Web Audio Pipeline'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-neutral-100 dark:bg-white/10 hover:bg-neutral-200 dark:hover:bg-white/20 transition"
            aria-label="Close audio settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-6 pt-5">
          {/* Laya-inspired Lossless Upsampling / Harmonic Exciter Toggle */}
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Sparkles className="w-4 h-4 text-[#FA243C]" />
                <span>Hi-Res Lossless Mastering</span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Applies Web Audio dynamic warmth, sub-bass extension, and zero-clipping output.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dsp.losslessEnabled}
              onClick={() => onChange({ ...dsp, losslessEnabled: !dsp.losslessEnabled })}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                dsp.losslessEnabled ? 'bg-[#FA243C]' : 'bg-neutral-300 dark:bg-neutral-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  dsp.losslessEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Audio Normalization (Sound Check) Toggle */}
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AudioLines className="w-4 h-4 text-[#FA243C]" />
                <span>Normalize All Song Audio (Sound Check)</span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Automatically levels quiet and loud tracks so you do not have to keep adjusting volume.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dsp.normalizeEnabled !== false}
              onClick={() =>
                onChange({ ...dsp, normalizeEnabled: dsp.normalizeEnabled === false ? true : false })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                dsp.normalizeEnabled !== false ? 'bg-[#FA243C]' : 'bg-neutral-300 dark:bg-neutral-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  dsp.normalizeEnabled !== false ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* 10-Band Parametric Equalizer */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sliders className="w-4 h-4 text-[#FA243C]" />
                <span>10-Band Equalizer</span>
              </div>
              <button
                type="button"
                onClick={() => onChange({ ...dsp, eqEnabled: !dsp.eqEnabled })}
                className={`text-xs font-semibold px-3 py-1 rounded-full transition ${
                  dsp.eqEnabled
                    ? 'bg-[#FA243C] text-white'
                    : 'bg-neutral-200 dark:bg-white/10 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {dsp.eqEnabled ? 'EQ On' : 'EQ Off'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(EQ_PRESETS) as EqPresetId[])
                .filter((id) => id !== 'custom')
                .map((id) => {
                  const active = dsp.eqPreset === id && dsp.eqEnabled;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handlePreset(id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        active
                          ? 'bg-[#FA243C] text-white'
                          : 'bg-neutral-100 dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-white/15'
                      }`}
                    >
                      {EQ_PRESETS[id].label}
                    </button>
                  );
                })}
            </div>

            <div className="grid grid-cols-10 gap-1 sm:gap-2 p-3 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
              {EQ_FREQUENCIES.map((freq, idx) => {
                const val = dsp.eqBands[idx] ?? 0;
                return (
                  <div key={freq} className="flex flex-col items-center gap-2">
                    <span className="text-[10px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                      {val > 0 ? `+${val}` : val}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                      aria-label={`${freq} Hz gain`}
                      className="h-24 w-4 accent-[#FA243C] cursor-pointer [writing-mode:vertical-lr] [direction:rtl]"
                    />
                    <span className="text-[10px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                      {formatFreq(freq)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Studio Reverb (Laya inspired) */}
          <div className="space-y-2.5">
            <span className="text-sm font-semibold block">Acoustic Space Reverb</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {REVERB_OPTIONS.map((opt) => {
                const active = dsp.reverbPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ ...dsp, reverbPreset: opt.id })}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-medium border transition ${
                      active
                        ? 'bg-[#FA243C] text-white border-[#FA243C]'
                        : 'bg-neutral-100 dark:bg-[#2C2C2E] border-transparent text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bass Enhancement & Crossfade */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
              <div className="flex justify-between text-xs font-medium mb-2">
                <span>Sub-Bass Boost</span>
                <span className="font-mono-tabular text-[#FA243C]">{dsp.bassEnhance}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={dsp.bassEnhance}
                onChange={(e) => onChange({ ...dsp, bassEnhance: Number(e.target.value) })}
                className="w-full accent-[#FA243C]"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
              <div className="flex justify-between text-xs font-medium mb-2">
                <span>Gapless Crossfade</span>
                <span className="font-mono-tabular text-[#FA243C]">{dsp.crossfadeSec}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={dsp.crossfadeSec}
                onChange={(e) => onChange({ ...dsp, crossfadeSec: Number(e.target.value) })}
                className="w-full accent-[#FA243C]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
