// GE 3.4.0 — serves an in-memory export build (stored by the editor in Cache Storage) under ./gorbus-preview/ so the
// real output, with its real relative URLs and MIME types, can be previewed before exporting.
const CACHE = 'gorbus-export-preview-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.includes('/gorbus-preview/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let res = await cache.match(url.origin + url.pathname);
    if (!res && url.pathname.endsWith('/')) res = await cache.match(url.origin + url.pathname + 'index.html');
    return res || new Response('No existe en la vista previa: ' + url.pathname, { status: 404 });
  })());
});
