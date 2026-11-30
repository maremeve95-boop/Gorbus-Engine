// Gorbus HTML Runtime — virtual file system and package import/export.
// Pure ES module: no dependency on the editor, so it can be unit-tested in Node and in a browser.

export const LIMITS = Object.freeze({
  maxFiles: 6000,
  maxTotalBytes: 400 * 1024 * 1024,
  maxFileBytes: 200 * 1024 * 1024,
});

const MIME_TYPES = {
  html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml',
  js: 'text/javascript', mjs: 'text/javascript', cjs: 'text/javascript',
  css: 'text/css', json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', xml: 'application/xml', svg: 'image/svg+xml',
  glsl: 'text/plain', vert: 'text/plain', frag: 'text/plain', wgsl: 'text/plain', obj: 'text/plain', mtl: 'text/plain', tmx: 'application/xml', tsx: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', cur: 'image/x-icon',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', mid: 'audio/midi', midi: 'audio/midi',
  mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  zip: 'application/zip', pdf: 'application/pdf', ktx2: 'image/ktx2', basis: 'application/octet-stream', hdr: 'application/octet-stream',
};
const ALREADY_COMPRESSED = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp3', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'mp4', 'webm', 'ogv', 'mov', 'woff', 'woff2', 'zip', 'glb', 'ktx2']);
const JUNK = /(^|\/)(__MACOSX|\.git|\.svn|node_modules\/\.cache)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

export function extensionOf(path) {
  const name = String(path).split('/').pop();
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}
export function guessMime(path) { return MIME_TYPES[extensionOf(path)] || 'application/octet-stream'; }
export function isHtmlPath(path) { return /\.(html?|xhtml)$/i.test(path); }
export function isCssPath(path) { return /\.css$/i.test(path); }
export function isScriptPath(path) { return /\.(m?js|cjs)$/i.test(path); }

/** Normalises a package path. Returns null when it would escape the package root. */
export function normalizePath(input) {
  const parts = [];
  for (const part of String(input ?? '').replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); continue; }
    parts.push(part);
  }
  return parts.join('/');
}
export function dirname(path) { const i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i); }
export function splitReference(ref) {
  const hashAt = ref.indexOf('#');
  const hash = hashAt >= 0 ? ref.slice(hashAt) : '';
  const rest = hashAt >= 0 ? ref.slice(0, hashAt) : ref;
  const queryAt = rest.indexOf('?');
  return { path: queryAt >= 0 ? rest.slice(0, queryAt) : rest, query: queryAt >= 0 ? rest.slice(queryAt) : '', hash };
}
/** True for references that point outside the package (absolute URLs, data:, anchors…). */
export function isExternalReference(ref) {
  const value = String(ref ?? '').trim();
  return !value || value.startsWith('#') || value.startsWith('//') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
}
/** Resolves a reference found inside `fromPath` to a package path (or null). */
export function resolveReference(ref, fromPath) {
  if (isExternalReference(ref)) return null;
  let { path } = splitReference(String(ref).trim());
  try { path = decodeURIComponent(path); } catch { /* keep raw */ }
  if (!path) return null;
  return normalizePath(path.startsWith('/') ? path : `${dirname(fromPath)}/${path}`);
}

// ---------------------------------------------------------------------------------------------
// Package container
// ---------------------------------------------------------------------------------------------

export class GamePackage {
  constructor(name = 'Juego HTML') {
    this.name = name;
    this.files = new Map(); // path -> { data: Uint8Array, mime }
    this.warnings = [];
  }
  get totalBytes() { let sum = 0; for (const file of this.files.values()) sum += file.data.byteLength; return sum; }
  get fileCount() { return this.files.size; }
  has(path) { return this.files.has(path); }
  get(path) { return this.files.get(path) || null; }
  add(path, data, mime) {
    const clean = normalizePath(path);
    if (clean === null || clean === '') { this.warnings.push(`Ruta ignorada por seguridad: ${path}`); return false; }
    if (JUNK.test(clean)) return false;
    if (this.files.size >= LIMITS.maxFiles) throw new Error(`El paquete supera el límite de ${LIMITS.maxFiles} archivos.`);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.byteLength > LIMITS.maxFileBytes) throw new Error(`"${clean}" supera el límite de ${Math.round(LIMITS.maxFileBytes / 1048576)} MB por archivo.`);
    if (this.totalBytes + bytes.byteLength > LIMITS.maxTotalBytes) throw new Error(`El paquete supera el límite total de ${Math.round(LIMITS.maxTotalBytes / 1048576)} MB.`);
    this.files.set(clean, { data: bytes, mime: mime || guessMime(clean) });
    return true;
  }
  text(path) { const file = this.files.get(path); return file ? new TextDecoder('utf-8').decode(file.data) : null; }
  paths() { return [...this.files.keys()].sort(); }
  /** If every file lives under one folder and there is no root HTML, hoist that folder to the root. */
  stripCommonRoot() {
    const paths = [...this.files.keys()];
    if (!paths.length) return;
    if (paths.some((p) => !p.includes('/'))) return;
    const first = paths[0].split('/')[0];
    if (!paths.every((p) => p.startsWith(first + '/'))) return;
    const next = new Map();
    for (const [path, file] of this.files) next.set(path.slice(first.length + 1), file);
    this.files = next;
    this.stripCommonRoot();
  }
  /** Ranked list of HTML files that can act as the game entry point. */
  entryCandidates() {
    const scored = [];
    for (const path of this.files.keys()) {
      if (!isHtmlPath(path)) continue;
      const depth = path.split('/').length - 1;
      const base = path.split('/').pop().toLowerCase();
      let score = 40 - depth * 8;
      if (base === 'index.html' || base === 'index.htm') score += 60;
      else if (/^(game|main|play|app)\.html?$/.test(base)) score += 30;
      if (/(^|\/)(docs?|test|tests|examples?|node_modules|vendor|lib)\//i.test(path)) score -= 50;
      scored.push({ path, score });
    }
    return scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).map((item) => item.path);
  }
}

// ---------------------------------------------------------------------------------------------
// ZIP
// ---------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function streamToBytes(stream, maxBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } throw new Error('Un archivo del ZIP se expande por encima de su tamaño declarado.'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
async function inflateRaw(bytes, expectedSize) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no soporta DecompressionStream; actualiza Chrome/Edge o importa la carpeta sin comprimir.');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return streamToBytes(stream, Math.max(expectedSize, 0) + 16);
}
async function deflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return streamToBytes(stream, bytes.byteLength * 2 + 1024);
}

/** Reads a ZIP archive into a GamePackage. Supports stored/deflate entries; rejects ZIP64 and encrypted entries with a clear message. */
export async function readZip(buffer, name = 'Juego HTML') {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('El archivo no es un ZIP válido (no se encontró el directorio central).');
  const total = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (total === 0xffff || cdOffset === 0xffffffff) throw new Error('ZIP64 no está soportado. Vuelve a comprimir el juego en un ZIP estándar.');
  if (total > LIMITS.maxFiles * 2) throw new Error('El ZIP contiene demasiados archivos.');
  const pkg = new GamePackage(name);
  let cursor = cdOffset;
  let declaredTotal = 0;
  const decoder = new TextDecoder('utf-8');
  for (let n = 0; n < total; n++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Directorio central del ZIP dañado.');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const entryName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
    if (entryName.endsWith('/')) continue;
    if (JUNK.test(entryName)) continue;
    if (flags & 1) { pkg.warnings.push(`Entrada cifrada omitida: ${entryName}`); continue; }
    if (size === 0xffffffff || compressedSize === 0xffffffff) throw new Error('ZIP64 no está soportado.');
    declaredTotal += size;
    if (declaredTotal > LIMITS.maxTotalBytes) throw new Error('El ZIP descomprimido supera el límite permitido.');
    if (size > LIMITS.maxFileBytes) throw new Error(`"${entryName}" supera el límite por archivo.`);
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`Cabecera local dañada en ${entryName}.`);
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw, size);
    else { pkg.warnings.push(`Método de compresión ${method} no soportado: ${entryName}`); continue; }
    if (data.byteLength !== size) pkg.warnings.push(`Tamaño inesperado en ${entryName}`);
    pkg.add(entryName, data);
  }
  pkg.stripCommonRoot();
  return pkg;
}

/** Writes a package to a standard ZIP (deflate when it helps, stored otherwise). */
export async function writeZip(pkg) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const push = (chunk) => { parts.push(chunk); offset += chunk.byteLength; };
  for (const path of pkg.paths()) {
    const file = pkg.get(path);
    const nameBytes = encoder.encode(path);
    const crc = crc32(file.data);
    let method = 0;
    let payload = file.data;
    if (file.data.byteLength > 128 && !ALREADY_COMPRESSED.has(extensionOf(path)) && typeof CompressionStream !== 'undefined') {
      const compressed = await deflateRaw(file.data);
      if (compressed.byteLength < file.data.byteLength) { method = 8; payload = compressed; }
    }
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true); lv.setUint16(12, 0x21, true); // 1980-01-01
    lv.setUint32(14, crc, true); lv.setUint32(18, payload.byteLength, true); lv.setUint32(22, file.data.byteLength, true);
    lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    const headerOffset = offset;
    push(local); push(payload);
    const entry = new Uint8Array(46 + nameBytes.length);
    const ev = new DataView(entry.buffer);
    ev.setUint32(0, 0x02014b50, true); ev.setUint16(4, 20, true); ev.setUint16(6, 20, true); ev.setUint16(8, 0x0800, true); ev.setUint16(10, method, true);
    ev.setUint16(12, 0, true); ev.setUint16(14, 0x21, true); ev.setUint32(16, crc, true);
    ev.setUint32(20, payload.byteLength, true); ev.setUint32(24, file.data.byteLength, true); ev.setUint16(28, nameBytes.length, true);
    ev.setUint32(42, headerOffset, true);
    entry.set(nameBytes, 46);
    central.push(entry);
  }
  const centralStart = offset;
  for (const entry of central) push(entry);
  const end = new Uint8Array(22);
  const dv = new DataView(end.buffer);
  dv.setUint32(0, 0x06054b50, true); dv.setUint16(8, central.length, true); dv.setUint16(10, central.length, true);
  dv.setUint32(12, offset - centralStart, true); dv.setUint32(16, centralStart, true);
  push(end);
  const out = new Uint8Array(offset);
  let at = 0;
  for (const chunk of parts) { out.set(chunk, at); at += chunk.byteLength; }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Importers for browser File / FileList / DataTransfer inputs
// ---------------------------------------------------------------------------------------------

const baseName = (name) => String(name).replace(/\.[^.]+$/, '');

/** Builds a package from File objects (single html, zip, loose files or a folder picked via webkitdirectory). */
export async function packageFromFiles(fileList) {
  const files = [...fileList];
  if (!files.length) throw new Error('No se seleccionó ningún archivo.');
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) return readZip(await files[0].arrayBuffer(), baseName(files[0].name));
  const folderName = files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : '';
  const pkg = new GamePackage(folderName || (files.length === 1 ? baseName(files[0].name) : 'Juego HTML'));
  for (const file of files) {
    const path = file.webkitRelativePath || file._gePath || file.name;
    pkg.add(path, new Uint8Array(await file.arrayBuffer()));
  }
  pkg.stripCommonRoot();
  return pkg;
}

function readEntries(reader) { return new Promise((resolve, reject) => reader.readEntries(resolve, reject)); }
function entryFile(entry) { return new Promise((resolve, reject) => entry.file(resolve, reject)); }
async function walkEntry(entry, prefix, out) {
  if (entry.isFile) {
    const file = await entryFile(entry);
    out.push({ file, path: prefix + entry.name });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await readEntries(reader);
      if (!batch.length) break;
      for (const child of batch) await walkEntry(child, `${prefix}${entry.name}/`, out);
    }
  }
}
/** Accepts the DataTransfer of a drop event. Entries must be captured synchronously, then walked asynchronously. */
export async function packageFromDataTransfer(dataTransfer) {
  const items = [...(dataTransfer.items || [])];
  const entries = items.map((item) => (item.kind === 'file' && item.webkitGetAsEntry ? item.webkitGetAsEntry() : null)).filter(Boolean);
  const plainFiles = [...(dataTransfer.files || [])];
  if (!entries.length || (entries.length === 1 && entries[0].isFile)) return packageFromFiles(plainFiles);
  const collected = [];
  for (const entry of entries) await walkEntry(entry, '', collected);
  const pkg = new GamePackage(entries.length === 1 && entries[0].isDirectory ? entries[0].name : 'Juego HTML');
  for (const { file, path } of collected) pkg.add(path, new Uint8Array(await file.arrayBuffer()));
  pkg.stripCommonRoot();
  return pkg;
}

/** Plain-object snapshot used by the persistent store and by the iframe loader. */
export function packageToRecordFiles(pkg) {
  return [...pkg.files.entries()].map(([path, file]) => ({ path, mime: file.mime, data: file.data }));
}
export function packageFromRecordFiles(name, list) {
  const pkg = new GamePackage(name);
  for (const item of list) {
    const data = item.data instanceof Uint8Array ? item.data : new Uint8Array(item.data);
    pkg.files.set(item.path, { data, mime: item.mime || guessMime(item.path) });
  }
  return pkg;
}
