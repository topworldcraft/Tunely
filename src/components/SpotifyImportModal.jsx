import React, { useState } from 'react';
import { Link2, Loader2, Sparkles, X } from 'lucide-react';

export function SpotifyImportModal({ onClose, onImported }) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleImport = async (e) => {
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
      if (!res.ok) throw new Error(data.error || 'Import failed');
      onImported(data.playlist);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not import playlist');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 18 }}>
            <Sparkles size={19} color="var(--accent)" />
            <span>Convert Spotify / YT Link</span>
          </div>
          <button className="track-icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 0, lineHeight: 1.45 }}>
          Paste any Spotify playlist, album, or track link (<strong>no track limit</strong>) or a
          YouTube Music playlist link. Tunely auto-creates the playlist with a 4-song cover collage,
          auto-syncs updates, and generates a short share link.
        </p>

        <form onSubmit={handleImport}>
          <div className="ios-search-box" style={{ marginBottom: 12 }}>
            <Link2 size={16} color="var(--text-secondary)" />
            <input
              type="url"
              placeholder="https://open.spotify.com/playlist/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
            />
          </div>

          {error && (
            <div
              style={{
                fontSize: 13,
                color: '#ff453a',
                marginBottom: 12,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'rgba(255,69,58,0.12)',
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="icon-pill-btn accent"
            style={{ width: '100%', height: 44, fontSize: 15, opacity: loading ? 0.7 : 1 }}
          >
            {loading ? (
              <>
                <Loader2 size={17} className="spin" />
                <span>Importing all tracks…</span>
              </>
            ) : (
              <span>Import &amp; Create Playlist</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
