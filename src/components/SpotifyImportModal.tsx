import React, { useState } from 'react';
import { Link2, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { SpotifyImportResponse } from '../types/music';

interface SpotifyImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (data: SpotifyImportResponse, autoSync: boolean) => void;
}

export const SpotifyImportModal: React.FC<SpotifyImportModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const [url, setUrl] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/spotify/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not import Spotify link.');
      }
      onImported(data as SpotifyImportResponse, autoSync);
      setUrl('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Import failed. Make sure the Spotify link is public.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white border border-black/10 dark:border-white/10 shadow-2xl p-6 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FA243C]/15 text-[#FA243C] flex items-center justify-center">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold">Import Spotify Playlist</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Unlimited tracks · No login needed
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-neutral-100 dark:bg-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1.5">
              Public Spotify Link (Playlist, Album, or Track)
            </label>
            <input
              type="url"
              required
              placeholder="https://open.spotify.com/playlist/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-neutral-100 dark:bg-[#2C2C2E] border border-transparent focus:border-[#FA243C] outline-none text-sm"
            />
          </div>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E] cursor-pointer">
            <div className="flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-[#FA243C]" />
              <div>
                <div className="text-sm font-medium">Auto-Update Playlist</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  Sync new songs automatically from this link
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="w-5 h-5 accent-[#FA243C] rounded"
            />
          </label>

          {error && (
            <p className="text-xs text-[#FA243C] bg-[#FA243C]/10 px-3.5 py-2.5 rounded-xl">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="w-full h-12 rounded-xl bg-[#FA243C] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#e01e34] disabled:opacity-50 active:scale-[0.99] transition"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Converting All Tracks…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Convert & Create Playlist</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
