import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nanoid } from 'nanoid';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const PLAYLISTS_FILE = path.join(DATA_DIR, 'playlists.json');

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(PLAYLISTS_FILE)) {
    fs.writeFileSync(PLAYLISTS_FILE, JSON.stringify({ playlists: {} }, null, 2), 'utf8');
  }
}

function readStore() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(PLAYLISTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : { playlists: {} };
  } catch {
    return { playlists: {} };
  }
}

function writeStore(data) {
  ensureDataFile();
  fs.writeFileSync(PLAYLISTS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

export function getSharedPlaylist(shortId) {
  const store = readStore();
  return store.playlists[shortId] || null;
}

export function saveSharedPlaylist(playlist) {
  const store = readStore();
  const shortId = playlist.shortId && /^[a-zA-Z0-9_-]{4,16}$/.test(playlist.shortId)
    ? playlist.shortId
    : nanoid(6);

  const record = {
    ...playlist,
    shortId,
    updatedAt: Date.now(),
    createdAt: playlist.createdAt || Date.now(),
  };

  store.playlists[shortId] = record;
  writeStore(store);
  return record;
}

export function listSharedPlaylists() {
  const store = readStore();
  return Object.values(store.playlists).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
