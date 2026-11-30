// Gorbus HTML Runtime — persistence in IndexedDB (falls back to memory when IndexedDB is unavailable).
import { GamePackage, guessMime } from './vfs.js';

const DB_NAME = 'gorbus-html-games';
const memory = { games: new Map(), saves: new Map() };
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
const wrap = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
async function tx(store, mode, fn) {
  const db = await openDb();
  if (!db) return null;
  const transaction = db.transaction(store, mode);
  const result = await fn(transaction.objectStore(store));
  await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); });
  return result;
}

export const newId = () => 'html-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

export function metaOf(record) {
  const { id, name, entry, updatedAt, size, fileCount, settings, cover } = record;
  return { id, name, entry, updatedAt, size, fileCount, settings, cover };
}

export async function saveGame({ id, name, entry, settings, cover }, pkg) {
  const record = {
    id: id || newId(), name, entry, settings: settings || {}, cover: cover || null, updatedAt: Date.now(), size: pkg.totalBytes, fileCount: pkg.fileCount,
    files: [...pkg.files.entries()].map(([path, file]) => ({ path, mime: file.mime, blob: new Blob([file.data], { type: file.mime }) })),
  };
  const db = await openDb();
  if (db) await tx('games', 'readwrite', (store) => wrap(store.put(record)));
  else memory.games.set(record.id, record);
  return metaOf(record);
}
export async function updateGameMeta(id, patch) {
  const db = await openDb();
  if (db) {
    await tx('games', 'readwrite', async (store) => { const record = await wrap(store.get(id)); if (record) await wrap(store.put({ ...record, ...patch, updatedAt: Date.now() })); });
  } else { const record = memory.games.get(id); if (record) memory.games.set(id, { ...record, ...patch, updatedAt: Date.now() }); }
}
export async function listGames() {
  const db = await openDb();
  if (!db) return [...memory.games.values()].map(metaOf).sort((a, b) => b.updatedAt - a.updatedAt);
  const all = await tx('games', 'readonly', (store) => wrap(store.getAll()));
  return (all || []).map(metaOf).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function loadGame(id) {
  const db = await openDb();
  const record = db ? await tx('games', 'readonly', (store) => wrap(store.get(id))) : memory.games.get(id);
  if (!record) return null;
  const pkg = new GamePackage(record.name);
  for (const file of record.files) pkg.files.set(file.path, { data: new Uint8Array(await file.blob.arrayBuffer()), mime: file.mime || guessMime(file.path) });
  return { meta: metaOf(record), pkg };
}
export async function deleteGame(id) {
  const db = await openDb();
  if (db) { await tx('games', 'readwrite', (store) => wrap(store.delete(id))); await tx('saves', 'readwrite', (store) => wrap(store.delete(id))); }
  memory.games.delete(id); memory.saves.delete(id);
}

// Save data written by the game through the localStorage shim, kept per game.
const pendingSaves = new Map();
export async function loadSaves(id) {
  const db = await openDb();
  const record = db ? await tx('saves', 'readonly', (store) => wrap(store.get(id))) : memory.saves.get(id);
  return { local: { ...(record?.local || {}) } };
}
export function applySaveEvent(id, state, event) {
  if (event.area !== 'local') return;
  if (event.op === 'set') state.local[event.key] = event.value;
  else if (event.op === 'remove') delete state.local[event.key];
  else if (event.op === 'clear') state.local = {};
  clearTimeout(pendingSaves.get(id));
  pendingSaves.set(id, setTimeout(() => { pendingSaves.delete(id); flushSaves(id, state); }, 250));
}
export async function flushSaves(id, state) {
  clearTimeout(pendingSaves.get(id)); pendingSaves.delete(id);
  const db = await openDb();
  const record = { id, local: state.local, updatedAt: Date.now() };
  if (db) await tx('saves', 'readwrite', (store) => wrap(store.put(record)));
  else memory.saves.set(id, record);
}
export async function clearSaves(id) { await flushSaves(id, { local: {} }); }
