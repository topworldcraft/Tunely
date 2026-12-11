import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { PlaylistArt } from './TunelyLogo.jsx';

export function AddToPlaylistModal({ track, playlists, onClose, onAdd, onCreateAndAdd }) {
  const [newName, setNewName] = useState('');
  if (!track) return null;

  const handleCreate = (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateAndAdd(newName.trim(), track);
    setNewName('');
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 18 }}>Add to a Playlist</div>
          <button className="track-icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleCreate} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <div className="ios-search-box" style={{ flex: 1, marginBottom: 0 }}>
            <Plus size={16} color="var(--accent)" />
            <input
              type="text"
              placeholder="New playlist name…"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <button type="submit" className="icon-pill-btn accent" style={{ height: 42 }}>
            Create
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {playlists.length === 0 ? (
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', textAlign: 'center', padding: 14 }}>
              No playlists yet. Create one above!
            </div>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                className="track-row"
                style={{ width: '100%', textAlign: 'left', border: 'none' }}
                onClick={() => {
                  onAdd(pl.id, track);
                  onClose();
                }}
              >
                <div style={{ width: 44, height: 44, flexShrink: 0 }}>
                  <PlaylistArt covers={pl.covers} tracks={pl.tracks} size={44} radius={7} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="track-row-title">{pl.name}</div>
                  <div className="track-row-sub">{pl.tracks?.length || 0} songs</div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
