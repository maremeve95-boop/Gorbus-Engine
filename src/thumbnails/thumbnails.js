// GE 3.4.0 — project thumbnails: 16:9 "cover" capture (never stretched), WebGL-safe fallback, persistent IndexedDB store.
export const THUMB_W = 640;
export const THUMB_H = 360;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const DB_NAME = 'gorbus-thumbnails', STORE = 'thumbs', LS_PREFIX = 'gorbus-thumb:';
const SAFE_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

/** Largest 16:9 window of the source, centred: the image is cropped, never distorted. */
export function coverCrop(srcW, srcH, dstW = THUMB_W, dstH = THUMB_H) {
  const target = dstW / dstH, source = srcW / srcH;
  if (!(srcW > 0 && srcH > 0)) return null;
  if (source > target) { const sw = Math.round(srcH * target); return { sx: Math.round((srcW - sw) / 2), sy: 0, sw, sh: srcH }; }
  const sh = Math.round(srcW / target); return { sx: 0, sy: Math.round((srcH - sh) / 2), sw: srcW, sh };
}
export const isSafeThumbnail = (value) => typeof value === 'string' && value.length <= 900_000 && SAFE_DATA_URL.test(value);

/** True when a canvas is (almost) uniformly black/transparent: the typical symptom of reading a WebGL canvas after compositing. */
export function isBlankCanvas(canvas) {
  try {
    const probe = document.createElement('canvas'); probe.width = 32; probe.height = 18;
    const ctx = probe.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, 32, 18);
    const d = ctx.getImageData(0, 0, 32, 18).data; let bright = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] > 36 && d[i + 3] > 8) bright++ }
    return bright < 6; // only (almost) all-black/transparent counts as a failed read; a uniform coloured frame is a valid image
  } catch { return false; }
}
export function canvasToThumbnail(source, srcW = source.width, srcH = source.height, quality = 0.82) {
  const crop = coverCrop(srcW, srcH); if (!crop) throw new Error('La imagen de origen está vacía.');
  const out = document.createElement('canvas'); out.width = THUMB_W; out.height = THUMB_H;
  const ctx = out.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, THUMB_W, THUMB_H);
  return out.toDataURL('image/jpeg', quality);
}

/** Editor viewport capture. Direct canvas read first; if the result is blank, render into an offscreen target and read pixels. */
export function captureThreeViewport({ renderer, scene, camera, THREE }) {
  const attempts = [];
  try {
    renderer.render(scene, camera);
    const src = renderer.domElement;
    if (src.width > 1 && !isBlankCanvas(src)) return { dataUrl: canvasToThumbnail(src), method: 'canvas' };
    attempts.push('canvas vacío');
  } catch (error) { attempts.push('canvas: ' + (error?.message || error)); }
  try {
    const w = THUMB_W * 2, h = THUMB_H * 2;
    const aspect = camera.aspect; const prevAspect = aspect;
    if (camera.isPerspectiveCamera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
    const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(prev);
    if (camera.isPerspectiveCamera) { camera.aspect = prevAspect; camera.updateProjectionMatrix(); }
    const pixels = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels); target.dispose();
    const flipped = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) flipped.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(flipped, w, h), 0, 0);
    if (!isBlankCanvas(c)) return { dataUrl: canvasToThumbnail(c), method: 'render-target' };
    attempts.push('render target vacío');
  } catch (error) { attempts.push('render target: ' + (error?.message || error)); }
  throw new Error('No se pudo capturar la vista (' + attempts.join('; ') + '). Sube una imagen personalizada.');
}

/** Re-frames an already captured image (e.g. from an HTML game iframe) to 16:9 cover. */
export function reframeDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { try { resolve(canvasToThumbnail(img, img.naturalWidth, img.naturalHeight)); } catch (e) { reject(e); } };
    img.onerror = () => reject(new Error('No se pudo leer la captura.'));
    img.src = dataUrl;
  });
}
export async function thumbnailFromFile(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Usa una imagen PNG, JPG o WebP.');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('La imagen supera el límite de 8 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('No se pudo decodificar la imagen.')); i.src = url; });
    return canvasToThumbnail(img, img.naturalWidth, img.naturalHeight, 0.86);
  } finally { URL.revokeObjectURL(url); }
}

// ---- persistent store ---------------------------------------------------------------------------------------
const cache = new Map();
let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(null); req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
const tx = (db, mode, fn) => new Promise((resolve, reject) => { const t = db.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); t.oncomplete = () => resolve(r?.result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });

export async function putThumbnail(id, dataUrl, source = 'auto') {
  if (!id || !isSafeThumbnail(dataUrl)) throw new Error('Miniatura no válida.');
  const rec = { id: String(id), dataUrl, source, updatedAt: Date.now() };
  cache.set(rec.id, rec);
  const db = await openDb();
  if (db) { await tx(db, 'readwrite', (s) => s.put(rec)); return rec; }
  try { localStorage.setItem(LS_PREFIX + rec.id, JSON.stringify(rec)); } catch { throw new Error('No hay espacio local para guardar la miniatura.'); }
  return rec;
}
export async function getThumbnail(id) {
  id = String(id); if (cache.has(id)) return cache.get(id);
  const db = await openDb(); let rec = null;
  if (db) rec = await tx(db, 'readonly', (s) => s.get(id)).catch(() => null);
  else { try { rec = JSON.parse(localStorage.getItem(LS_PREFIX + id) || 'null'); } catch { rec = null; } }
  if (rec && isSafeThumbnail(rec.dataUrl)) { cache.set(id, rec); return rec; }
  return null;
}
export async function deleteThumbnail(id) {
  id = String(id); cache.delete(id); const db = await openDb();
  if (db) await tx(db, 'readwrite', (s) => s.delete(id)).catch(() => {}); else try { localStorage.removeItem(LS_PREFIX + id); } catch { /* ignore */ }
}
export function cachedThumbnail(id) { return cache.get(String(id)) || null; }
export async function copyThumbnail(fromId, toId) { const r = await getThumbnail(fromId); if (r) await putThumbnail(toId, r.dataUrl, r.source); return Boolean(r); }
export function resetThumbnailCacheForTests() { cache.clear(); dbPromise = null; }

/** Default cover when a project has no thumbnail yet: a designed SVG (no network, no external fonts). */
export function defaultCoverSvg(title = 'Proyecto', mode = '3d') {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let h = 0; for (const ch of String(title)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = 235 + (h % 70);
  const initial = esc((String(title).trim()[0] || 'G').toUpperCase());
  const shape = mode === '2d'
    ? '<rect x="150" y="196" width="340" height="14" rx="5" fill="#ffffff22"/><rect x="236" y="150" width="46" height="46" rx="6" fill="#ffffff55"/><rect x="330" y="170" width="46" height="26" rx="5" fill="#ffffff33"/>'
    : '<path d="M320 116 396 156 320 196 244 156Z" fill="#ffffff55"/><path d="M244 156 320 196V270L244 230Z" fill="#ffffff33"/><path d="M396 156 320 196V270L396 230Z" fill="#ffffff22"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 30%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 12%)"/></linearGradient><radialGradient id="r" cx=".8" cy=".1" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="640" height="360" fill="url(#g)"/><rect width="640" height="360" fill="url(#r)"/>${shape}<text x="24" y="338" fill="#ffffffb0" font-family="system-ui,sans-serif" font-size="22" font-weight="700">${initial}</text></svg>`;
}
export const defaultCoverUrl = (title, mode) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(defaultCoverSvg(title, mode));
