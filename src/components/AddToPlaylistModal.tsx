import React, { useState } from 'react';
import { Check, ListPlus, Plus, X } from 'lucide-react';
import { PlaylistArtwork } from './PlaylistArtwork';
import type { Playlist, Track } from '../types/music';

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onAddTrack: (playlistId: string, track: Track) => void;
  onCreatePlaylistWithTrack: (name: string, track: Track) => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  playlists,
  onClose,
  onAddTrack,
  onCreatePlaylistWithTrack,
}) => {
  const [newName, setNewName] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  if (!track) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreatePlaylistWithTrack(newName.trim(), track);
    setNewName('');
    setShowCreate(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[82vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] text-neutral-950 dark:text-white border border-black/10 dark:border-white/10 shadow-2xl p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between pb-3 border-b border-black/10 dark:border-white/10">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold truncate">Add to Playlist</h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-neutral-100 dark:bg-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="pt-4 space-y-2">
          {!showCreate ? (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="w-full flex items-center gap-3 p-3 rounded-2xl bg-[#FA243C]/10 text-[#FA243C] font-semibold text-sm hover:bg-[#FA243C]/15 transition"
            >
              <div className="w-11 h-11 rounded-xl bg-[#FA243C] text-white flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <span>New Playlist…</span>
            </button>
          ) : (
            <form onSubmit={handleCreate} className="flex gap-2 p-2 rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E]">
              <input
                type="text"
                autoFocus
                placeholder="Playlist name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="flex-1 bg-transparent px-3 py-2 text-sm outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FA243C] text-white text-xs font-semibold"
              >
                Create
              </button>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
              <ListPlus className="w-8 h-8 mx-auto mb-2 opacity-40" />
              No playlists yet. Create your first one above.
            </div>
          ) : (
            playlists.map((pl) => {
              const alreadyIn = pl.tracks.some(
                (t) => (t.ytId && t.ytId === track.ytId) || t.id === track.id
              );
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    onAddTrack(pl.id, track);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-neutral-100 dark:hover:bg-white/10 transition text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PlaylistArtwork playlist={pl} className="w-12 h-12 shrink-0" rounded="rounded-xl" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{pl.name}</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                      </div>
                    </div>
                  </div>
                  {alreadyIn && (
                    <span className="w-7 h-7 rounded-full bg-[#FA243C]/15 text-[#FA243C] flex items-center justify-center shrink-0">
                      <Check className="w-4 h-4" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
