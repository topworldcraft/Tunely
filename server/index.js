import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  searchYouTubeMusic,
  getHomeCharts,
  getYouTubePlaylist,
  resolveAudioStream,
} from './ytmusic.js';
import {
  fetchSpotifyCollection,
  matchTrackToYouTubeMusic,
  parseSpotifyUrl,
} from './spotify.js';
import { getSyncedLyrics } from './lyrics.js';
import { getSharedPlaylist, saveSharedPlaylist } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'Tunely', timestamp: Date.now() });
});

app.get('/api/home', async (_req, res) => {
  try {
    const sections = await getHomeCharts();
    res.json({ sections });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load home feed' });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const type = String(req.query.type || 'song');
    if (!q) return res.json({ results: [] });

    // If user pasted a Spotify link directly in Search, return a quick hint
    if (parseSpotifyUrl(q)) {
      const col = await fetchSpotifyCollection(q);
      return res.json({ spotifyCollection: col, results: [] });
    }

    const results = await searchYouTubeMusic(q, type);
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Search failed' });
  }
});

app.get('/api/track/info/:id', async (req, res) => {
  try {
    const preferMp4 = req.query.ios === '1';
    const stream = await resolveAudioStream(req.params.id, preferMp4);
    res.json({
      mimeType: stream.mimeType,
      bitrate: stream.bitrate,
      codec: stream.codec,
      sampleRate: stream.sampleRate,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to inspect track' });
  }
});

app.get('/api/stream/:id', async (req, res) => {
  try {
    const ua = req.headers['user-agent'] || '';
    const isIOS = /iPhone|iPad|iPod|Safari/i.test(ua) && !/Chrome/i.test(ua);
    const stream = await resolveAudioStream(req.params.id, isIOS || req.query.ios === '1');

    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    };
    if (req.headers.range) {
      headers.Range = req.headers.range;
    }

    const upstream = await fetch(stream.url, { headers });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).end();
    }

    const contentType = upstream.headers.get('content-type') || stream.mimeType || 'audio/mp4';
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) return res.end();

    const reader = upstream.body.getReader();
    req.on('close', () => {
      reader.cancel().catch(() => {});
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded) {
        res.write(value);
      }
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || 'Audio stream error' });
    } else {
      res.end();
    }
  }
});

app.get('/api/lyrics', async (req, res) => {
  try {
    const { title, artist, album, duration } = req.query;
    if (!title) return res.json({ source: 'None', type: 'none', lines: [] });
    const data = await getSyncedLyrics({
      title: String(title),
      artist: String(artist || ''),
      album: String(album || ''),
      duration: duration ? Number(duration) : undefined,
    });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Lyrics lookup failed' });
  }
});

function pickFourRandomArtworks(tracks) {
  const withArt = tracks.filter((t) => t.artwork);
  const unique = [];
  const seen = new Set();
  for (const t of withArt) {
    if (!seen.has(t.artwork)) {
      seen.add(t.artwork);
      unique.push(t.artwork);
    }
  }
  const pool = unique.length >= 4 ? unique : withArt.map((t) => t.artwork);
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 4);
}

app.post('/api/spotify/import', async (req, res) => {
  try {
    const { url } = req.body || {};
    if (!url) return res.status(400).json({ error: 'Missing Spotify or YouTube Music URL' });

    // Support YouTube Music playlist URLs too
    const ytPlMatch = String(url).match(/[?&]list=([a-zA-Z0-9_-]+)/);
    if (ytPlMatch && !parseSpotifyUrl(url)) {
      const ytPl = await getYouTubePlaylist(ytPlMatch[1]);
      const playlist = saveSharedPlaylist({
        name: ytPl.title,
        description: ytPl.description,
        sourceUrl: url,
        autoUpdate: true,
        covers: pickFourRandomArtworks(ytPl.tracks),
        tracks: ytPl.tracks,
      });
      return res.json({ playlist });
    }

    const collection = await fetchSpotifyCollection(url);

    // Match tracks in parallel batches (up to 40 immediately) so every song has its own individual thumbnail
    const immediateCount = Math.min(40, collection.tracks.length);
    const matchedImmediate = [];
    for (let i = 0; i < immediateCount; i += 8) {
      const batch = collection.tracks.slice(i, i + 8);
      const resBatch = await Promise.all(
        batch.map((t) => matchTrackToYouTubeMusic(t).catch(() => t))
      );
      matchedImmediate.push(...resBatch.map((m, idx) => m || batch[idx]));
    }

    const allTracks = [
      ...matchedImmediate,
      ...collection.tracks.slice(immediateCount),
    ];

    const playlist = saveSharedPlaylist({
      name: collection.name,
      description: collection.description,
      sourceUrl: url,
      autoUpdate: true,
      covers: pickFourRandomArtworks(allTracks),
      tracks: allTracks,
    });

    res.json({ playlist });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Spotify import failed' });
  }
});

app.post('/api/spotify/match', async (req, res) => {
  try {
    const { track } = req.body || {};
    if (!track || !track.title) return res.status(400).json({ error: 'Track required' });
    const matched = await matchTrackToYouTubeMusic(track);
    if (!matched) return res.status(404).json({ error: 'No matching YouTube Music track found' });
    res.json({ track: matched });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Track match failed' });
  }
});

app.post('/api/playlist/sync', async (req, res) => {
  try {
    const { sourceUrl, shortId, existingTracks = [] } = req.body || {};
    if (!sourceUrl) return res.status(400).json({ error: 'No sourceUrl to sync' });

    const existingMap = new Map();
    for (const t of existingTracks) {
      if (t.spotifyId && t.id) existingMap.set(t.spotifyId, t);
      existingMap.set(`${t.title}::${t.artist}`.toLowerCase(), t);
    }

    let fresh;
    const ytPlMatch = String(sourceUrl).match(/[?&]list=([a-zA-Z0-9_-]+)/);
    if (ytPlMatch && !parseSpotifyUrl(sourceUrl)) {
      const ytPl = await getYouTubePlaylist(ytPlMatch[1]);
      fresh = { name: ytPl.title, description: ytPl.description, tracks: ytPl.tracks };
    } else {
      fresh = await fetchSpotifyCollection(sourceUrl);
    }

    const mergedTracks = fresh.tracks.map((t) => {
      const hit =
        (t.spotifyId && existingMap.get(t.spotifyId)) ||
        existingMap.get(`${t.title}::${t.artist}`.toLowerCase());
      return hit || t;
    });

    const updated = {
      shortId,
      name: fresh.name,
      description: fresh.description,
      sourceUrl,
      autoUpdate: true,
      covers: pickFourRandomArtworks(mergedTracks),
      tracks: mergedTracks,
      updatedAt: Date.now(),
    };

    if (shortId) saveSharedPlaylist(updated);
    res.json({ playlist: updated });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Auto-update sync failed' });
  }
});

app.post('/api/playlist/share', (req, res) => {
  try {
    const { playlist } = req.body || {};
    if (!playlist || !playlist.name) {
      return res.status(400).json({ error: 'Playlist data required' });
    }
    const saved = saveSharedPlaylist({
      ...playlist,
      covers: playlist.covers?.length ? playlist.covers : pickFourRandomArtworks(playlist.tracks || []),
    });
    res.json({ shortId: saved.shortId, playlist: saved });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to share playlist' });
  }
});

app.get('/api/playlist/:shortId', (req, res) => {
  const pl = getSharedPlaylist(req.params.shortId);
  if (!pl) return res.status(404).json({ error: 'Shared playlist not found' });
  res.json({ playlist: pl });
});

// Serve built frontend in production
const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(distDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('Run `npm run build` or `npm run dev`');
  });
});

app.listen(PORT, () => {
  console.log(`Tunely backend running on http://localhost:${PORT}`);
});
