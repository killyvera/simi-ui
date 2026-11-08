// Service worker de la PWA. Código propio: red primero con TOPE de espera (si la red tarda más de NET_TIMEOUT y hay copia, se sirve
// la copia y la red sigue actualizando en segundo plano); sin copia se espera a la red. Librerías de CDN, modelo e íconos: caché
// primero. Datos del mapa (geojson) y modelo: caché y se refresca en segundo plano.
// /api/* y los tiles de Mapbox no se guardan (token y condiciones de uso de Mapbox).
// Qué se precarga lo dice web/app-files.js (la misma lista que usa la pantalla de carga, boot.js).
importScripts('/app-files.js');
const VERSION = 'simi-v94';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const NET_TIMEOUT = 3500;   // ms que se espera a la red antes de servir la copia guardada

const F = self.SIMI_FILES;
const PRECACHE = [
  '/', '/home.html', '/manifest.webmanifest',
  ...F.styles, ...F.modules, ...F.icons,
  // datos pequeños del mapa: listos sin conexión. Los grandes (unidades, municipios, modelo) se guardan al pedirlos (staleWhileRevalidate)
  ...F.data.map((d) => d.url).filter((u) => !/unidades|municipios|head_rigged/.test(u)),
];

const CDN = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|flagcdn\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // sin { cache: 'reload' }: lo que la página acaba de descargar se toma de la caché HTTP en vez de bajarlo otra vez
    // (la instalación corre después de la pantalla de carga, ver pwa.js, y no debe competir con ella por la red)
    await Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (!key.startsWith(VERSION)) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(req, event) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
  if (!hit) {
    try { return await net; } catch (err) {
      if (req.mode === 'navigate') return (await cache.match('/home.html')) || Response.error();
      throw err;
    }
  }
  // con copia: la red tiene NET_TIMEOUT para contestar; si no llega, la copia sale ya y la red termina de refrescarla por detrás
  const timeout = new Promise((ok) => setTimeout(() => ok(null), NET_TIMEOUT));
  const res = await Promise.race([net.catch(() => null), timeout]);
  if (res) return res;
  event.waitUntil(net.catch(() => {}));
  return hit;
}

async function cacheFirst(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  const update = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
  if (hit) { event.waitUntil(update.catch(() => {})); return hit; }
  return update;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/')) return;
    if (/\.geojson$/.test(url.pathname) || url.pathname.startsWith('/model/')) return e.respondWith(staleWhileRevalidate(req, e));
    if (/^\/(icons|map\/icons)\//.test(url.pathname)) return e.respondWith(cacheFirst(req));
    return e.respondWith(networkFirst(req, e));
  }
  if (CDN.test(req.url)) e.respondWith(cacheFirst(req));
});
