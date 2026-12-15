import JSZip from 'jszip';
import type { OfflineTrackMeta, Playlist, Track } from '../types/music';
import { getOfflineTrack, saveOfflineTrack } from './storage';

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTrackFilename(track: Pick<Track, 'title' | 'artist'>, ext = 'mp3'): string {
  const title = sanitizeFilename(track.title) || 'Track';
  const artist = sanitizeFilename(track.artist) || 'Artist';
  return `${title} - ${artist}.${ext}`;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function resolveTrackAndFetchAudio(
  track: Track
): Promise<{ blob: Blob; ext: string; mimeType: string; ytId?: string }> {
  const cached = await getOfflineTrack(track);
  if (cached?.blob) {
    return {
      blob: cached.blob,
      ext: cached.ext || 'mp3',
      mimeType: cached.mimeType || 'audio/mpeg',
      ytId: cached.ytId || track.ytId,
    };
  }

  let ytId = track.ytId;
  let isExplicit = Boolean(track.isExplicit);
  if (!ytId) {
    try {
      const mParams = new URLSearchParams({
        title: track.title,
        artist: track.artist,
        duration: String(track.durationSec || 0),
      });
      if (isExplicit) mParams.set('explicit', '1');
      const mRes = await fetch(`/api/yt/match?${mParams.toString()}`);
      if (mRes.ok) {
        const mData = await mRes.json();
        if (mData?.match?.ytId) {
          ytId = mData.match.ytId;
          isExplicit = Boolean(isExplicit || mData.match.isExplicit);
        }
      }
    } catch {
      // continue without ytId
    }
  }

  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
  });
  if (ytId) params.set('id', ytId);
  if (track.album) params.set('album', track.album);
  if (track.thumbnail) params.set('thumb', track.thumbnail);
  if (track.durationSec) params.set('duration', String(track.durationSec));
  if (isExplicit) params.set('explicit', '1');

  const res = await fetch(`/api/download?${params.toString()}`);
  if (!res.ok) {
    let errMsg = 'Download unavailable for this track.';
    try {
      const json = await res.json();
      if (json?.error) errMsg = json.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const ext = res.headers.get('X-File-Ext') || 'mp3';
  const mimeType = res.headers.get('Content-Type') || (ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4');
  const blob = await res.blob();

  const meta: OfflineTrackMeta = {
    id: track.id,
    ytId,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSec: track.durationSec,
    thumbnail: track.thumbnail,
    ext,
    mimeType,
    sizeBytes: blob.size,
    savedAt: Date.now(),
  };

  await saveOfflineTrack({ ...meta, blob });
  if (ytId && track.id !== `yt:${ytId}`) {
    await saveOfflineTrack({ ...meta, id: `yt:${ytId}`, blob });
  }

  return { blob, ext, mimeType, ytId };
}

export async function downloadTrackOfflineAndFile(
  track: Track,
  saveFileToDevice = true
): Promise<{ filename: string; sizeBytes: number }> {
  const { blob, ext } = await resolveTrackAndFetchAudio(track);
  const filename = buildTrackFilename(track, ext);
  if (saveFileToDevice) {
    triggerBlobDownload(blob, filename);
  }
  return { filename, sizeBytes: blob.size };
}

export async function downloadPlaylistFolderZip(
  playlist: Playlist,
  onProgress?: (done: number, total: number, failed: number) => void
): Promise<{ downloaded: number; failed: number; zipName: string }> {
  const zip = new JSZip();
  const folderName = sanitizeFilename(playlist.name) || 'Tunely Playlist';
  const folder = zip.folder(folderName) || zip;

  const usedNames = new Set<string>();
  let done = 0;
  let failed = 0;
  const total = playlist.tracks.length;
  onProgress?.(0, total, 0);

  // Process 3 tracks concurrently for fast playlist downloads without overwhelming server
  const queue = [...playlist.tracks];
  const worker = async () => {
    while (queue.length > 0) {
      const track = queue.shift();
      if (!track) break;
      try {
        const { blob, ext } = await resolveTrackAndFetchAudio(track);
        let base = `${sanitizeFilename(track.title) || 'Track'} - ${sanitizeFilename(track.artist) || 'Artist'}`;
        let candidate = `${base}.${ext}`;
        let counter = 2;
        while (usedNames.has(candidate.toLowerCase())) {
          candidate = `${base} (${counter}).${ext}`;
          counter++;
        }
        usedNames.add(candidate.toLowerCase());
        folder.file(candidate, blob);
      } catch {
        failed++;
      } finally {
        done++;
        onProgress?.(done, total, failed);
      }
    }
  };

  await Promise.all([worker(), worker(), worker()]);

  if (done - failed === 0) {
    throw new Error('Could not download any tracks from this playlist.');
  }

  // Also include playlist cover thumbnail inside the folder if available
  const coverUrl = playlist.collageThumbs?.[0] || playlist.tracks.find((t) => t.thumbnail)?.thumbnail;
  if (coverUrl && coverUrl.startsWith('http')) {
    try {
      const cRes = await fetch(coverUrl);
      if (cRes.ok) {
        folder.file('cover.jpg', await cRes.blob());
      }
    } catch {
      // optional cover
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipName = `${folderName}.zip`;
  triggerBlobDownload(zipBlob, zipName);
  return { downloaded: done - failed, failed, zipName };
}
