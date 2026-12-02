// GE 3.4.0 — real preview of an export build: files are written to Cache Storage and served by a Service Worker under ./gorbus-preview/.
import { guessMime } from '../html-runtime/vfs.js';
const CACHE = 'gorbus-export-preview-v1';
export const previewSupported = () => 'serviceWorker' in navigator && 'caches' in window && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');

export async function startPreview(dist) {
  if (!previewSupported()) throw new Error('La vista previa necesita HTTPS o localhost con Service Worker. Exporta el ZIP y pruébalo con «node serve.mjs».');
  const reg = await navigator.serviceWorker.register(new URL('./gorbus-preview-sw.js', document.baseURI).href, { scope: new URL('./gorbus-preview/', document.baseURI).pathname });
  // `serviceWorker.ready` only resolves for registrations whose scope covers THIS page; ours covers ./gorbus-preview/, so wait on the registration itself.
  const worker = reg.installing || reg.waiting || reg.active;
  if (worker && worker.state !== 'activated') await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('El Service Worker de la vista previa no se activó.')), 6000); worker.addEventListener('statechange', () => { if (worker.state === 'activated') { clearTimeout(t); ok(); } else if (worker.state === 'redundant') { clearTimeout(t); no(new Error('El Service Worker de la vista previa fue descartado.')); } }); });
  await caches.delete(CACHE); const cache = await caches.open(CACHE);
  const base = new URL('./gorbus-preview/', document.baseURI).href;
  for (const path of dist.paths()) { const f = dist.get(path); await cache.put(base + path.split('/').map(encodeURIComponent).join('/'), new Response(f.data, { headers: { 'content-type': f.mime || guessMime(path), 'cache-control': 'no-store' } })); }
  return base + 'index.html';
}
export async function stopPreview() { await caches.delete(CACHE).catch(() => {}); }
