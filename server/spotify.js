// Unlimited Spotify playlist/album/track importer without 100-track cap.
// Fetches anonymous web player token or embed payload, paginates all tracks, and matches to YouTube Music.

import { searchYouTubeMusic } from './ytmusic.js';

export function parseSpotifyUrl(input) {
  if (!input) return null;
  const trimmed = input.trim();

  // spotify:playlist:xxx
  const uriMatch = trimmed.match(/^spotify:(playlist|album|track):([a-zA-Z0-9]+)/);
  if (uriMatch) {
    return { type: uriMatch[1], id: uriMatch[2] };
  }

  // https://open.spotify.com/playlist/xxx?si=...
  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track)\/([a-zA-Z0-9]+)/);
  if (urlMatch) {
    return { type: urlMatch[1], id: urlMatch[2] };
  }

  return null;
}

async function getSpotifyAnonymousToken() {
  // Method 1: open.spotify.com/get_access_token
  try {
    const res = await fetch(
      'https://open.spotify.com/get_access_token?reason=transport&productType=web_player',
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.accessToken) return data.accessToken;
    }
  } catch {
    // ignore and try embed fallback
  }

  // Method 2: Scrape token from embed page
  try {
    const res = await fetch('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (res.ok) {
      const html = await res.text();
      const tokenMatch = html.match(/"accessToken":"([^"]+)"/);
      if (tokenMatch) return tokenMatch[1];
    }
  } catch {
    // ignore
  }

  return null;
}

function mapSpotifyTrack(trackObj, fallbackArtwork = '') {
  if (!trackObj || !trackObj.name) return null;
  const artists = Array.isArray(trackObj.artists)
    ? trackObj.artists.map((a) => a.name).filter(Boolean).join(', ')
    : trackObj.subtitle || 'Unknown Artist';
  const artwork =
    trackObj.album?.images?.[0]?.url ||
    trackObj.images?.[0]?.url ||
    fallbackArtwork ||
    '';

  return {
    spotifyId: trackObj.id || null,
    title: trackObj.name,
    artist: artists || 'Unknown Artist',
    album: trackObj.album?.name || '',
    duration: Math.round((trackObj.duration_ms || trackObj.duration || 0) / 1000),
    artwork,
    source: 'spotify',
  };
}

async function fetchFromEmbedPage(type, id) {
  const res = await fetch(`https://open.spotify.com/embed/${type}/${id}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
  });
  if (!res.ok) throw new Error('Failed to load Spotify embed page');
  const html = await res.text();
  const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!nextDataMatch) throw new Error('Could not parse Spotify playlist data');

  const json = JSON.parse(nextDataMatch[1]);
  const entity = json?.props?.pageProps?.state?.data?.entity;
  if (!entity) throw new Error('Spotify entity not found');

  const artwork = type === 'playlist' ? '' : (entity.coverArt?.sources?.[0]?.url || '');
  const trackList = Array.isArray(entity.trackList)
    ? entity.trackList.map((t) => ({
        spotifyId: t.uri?.split(':').pop() || null,
        title: t.title || 'Unknown',
        artist: t.subtitle || 'Unknown Artist',
        album: type === 'album' ? (entity.name || '') : '',
        duration: Math.round((t.duration || 0) / 1000),
        artwork,
        source: 'spotify',
      }))
    : type === 'track'
      ? [
          {
            spotifyId: id,
            title: entity.name || entity.title || 'Unknown',
            artist: entity.artists?.map((a) => a.name).join(', ') || entity.subtitle || 'Unknown Artist',
            album: '',
            duration: Math.round((entity.duration || 0) / 1000),
            artwork: entity.coverArt?.sources?.[0]?.url || '',
            source: 'spotify',
          },
        ]
      : [];

  return {
    name: entity.name || entity.title || 'Spotify Playlist',
    description: entity.subtitle || '',
    tracks: trackList,
  };
}

export async function fetchSpotifyCollection(spotifyUrl) {
  const parsed = parseSpotifyUrl(spotifyUrl);
  if (!parsed) {
    throw new Error('Invalid Spotify URL. Paste a playlist, album, or track link.');
  }

  const token = await getSpotifyAnonymousToken();

  if (token) {
    const headers = { Authorization: `Bearer ${token}` };

    if (parsed.type === 'track') {
      const res = await fetch(`https://api.spotify.com/v1/tracks/${parsed.id}`, { headers });
      if (res.ok) {
        const track = await res.json();
        const mapped = mapSpotifyTrack(track);
        return {
          name: mapped.title,
          description: `Single by ${mapped.artist}`,
          sourceUrl: spotifyUrl,
          tracks: [mapped],
        };
      }
    }

    if (parsed.type === 'album') {
      const albumRes = await fetch(`https://api.spotify.com/v1/albums/${parsed.id}`, { headers });
      if (albumRes.ok) {
        const album = await albumRes.json();
        const artwork = album.images?.[0]?.url || '';
        const tracks = [];
        let nextUrl = `https://api.spotify.com/v1/albums/${parsed.id}/tracks?limit=50&offset=0`;
        while (nextUrl) {
          const pageRes = await fetch(nextUrl, { headers });
          if (!pageRes.ok) break;
          const page = await pageRes.json();
          for (const item of page.items || []) {
            const mapped = mapSpotifyTrack({ ...item, album: { name: album.name, images: album.images } }, artwork);
            if (mapped) tracks.push(mapped);
          }
          nextUrl = page.next;
        }
        return {
          name: album.name || 'Spotify Album',
          description: album.artists?.map((a) => a.name).join(', ') || '',
          sourceUrl: spotifyUrl,
          tracks,
        };
      }
    }

    if (parsed.type === 'playlist') {
      const plRes = await fetch(
        `https://api.spotify.com/v1/playlists/${parsed.id}?fields=name,description,owner(display_name),images,tracks(total,next,items(track(id,name,duration_ms,artists(name),album(name,images))))`,
        { headers }
      );
      if (plRes.ok) {
        const pl = await plRes.json();
        const tracks = [];
        const addItems = (items = []) => {
          for (const entry of items) {
            const mapped = mapSpotifyTrack(entry?.track);
            if (mapped) tracks.push(mapped);
          }
        };

        addItems(pl.tracks?.items);
        let nextUrl = pl.tracks?.next || null;

        // Paginate ALL remaining tracks — NO 100-track limit!
        while (nextUrl) {
          const pageRes = await fetch(nextUrl, { headers });
          if (!pageRes.ok) break;
          const page = await pageRes.json();
          addItems(page.items);
          nextUrl = page.next || null;
        }

        return {
          name: pl.name || 'Imported Spotify Playlist',
          description: pl.description || (pl.owner?.display_name ? `By ${pl.owner.display_name}` : ''),
          sourceUrl: spotifyUrl,
          tracks,
        };
      }
    }
  }

  // Fallback to embed scraping if token API is unavailable
  const embedData = await fetchFromEmbedPage(parsed.type, parsed.id);
  return {
    ...embedData,
    sourceUrl: spotifyUrl,
  };
}

export async function matchTrackToYouTubeMusic(track) {
  if (track.id && track.source === 'ytmusic') return track;
  const query = `${track.title} ${track.artist}`.trim();
  const results = await searchYouTubeMusic(query, 'song');
  const best = results[0];
  if (!best) return null;
  return {
    ...best,
    // Keep Spotify's crisp square artwork if available, otherwise YT Music artwork
    artwork: track.artwork || best.artwork,
    album: track.album || best.album,
    spotifyId: track.spotifyId || null,
  };
}
