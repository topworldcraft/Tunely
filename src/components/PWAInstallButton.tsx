import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`flex items-center justify-center gap-2 rounded-xl bg-[#FA243C] text-white font-semibold transition hover:bg-[#e01e34] active:scale-[0.98] whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'w-full px-4 py-2.5 text-sm min-h-[44px]'
        }`}
      >
        <Download className="w-4 h-4" />
        <span>Install Tunely</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center justify-center gap-2 rounded-xl bg-neutral-100 dark:bg-[#2C2C2E] text-neutral-900 dark:text-white font-semibold transition hover:bg-neutral-200 dark:hover:bg-white/15 whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'w-full px-4 py-2.5 text-sm min-h-[44px]'
          }`}
        >
          <Smartphone className="w-4 h-4 text-[#FA243C]" />
          <span>Add to iPhone</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white p-6 pb-safe border border-black/10 dark:border-white/10 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-lg font-bold">Install Tunely on iPhone</h3>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-neutral-100 dark:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-3 text-sm text-neutral-600 dark:text-neutral-300">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#FA243C]/15 text-[#FA243C] font-bold text-xs flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Tap the <Share className="w-4 h-4 inline mx-0.5 text-[#FA243C]" /> <strong>Share</strong> button in iOS Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#FA243C]/15 text-[#FA243C] font-bold text-xs flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Scroll down and select <strong>Add to Home Screen</strong> for full-screen background playback.
                  </span>
                </li>
              </ol>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
