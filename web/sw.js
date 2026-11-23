// Service worker de la PWA. Código propio: red primero con TOPE de espera (si la red tarda más de NET_TIMEOUT y hay copia, se sirve
// la copia y la red sigue actualizando en segundo plano); sin copia se espera a la red. Librerías de CDN, modelo e íconos: caché
// primero. Datos del mapa (/map/*) y modelo (/model/*): caché y se refresca en segundo plano; se guardan ya al instalar.
// /api/* y los tiles de Mapbox no se guardan (token y condiciones de uso de Mapbox).
// Qué se precarga lo dice web/app-files.js (la misma lista que usa la pantalla de carga, boot.js).
importScripts('/app-files.js');
const VERSION = 'simi-v162';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const NET_TIMEOUT = 3500;   // ms que se espera a la red antes de servir la copia guardada

const F = self.SIMI_FILES;
// código: caché SHELL (red primero con tope)
const PRECACHE = ['/', '/home.html', '/manifest.webmanifest', ...F.styles, ...F.modules];
// datos, modelo e íconos: caché ASSETS (la que consultan staleWhileRevalidate y cacheFirst) también al instalar, para que la app
// abra completa sin servidor desde la primera actualización, no desde la segunda visita. Los grandes salen de la caché HTTP si
// el servidor da validadores (Netlify: 304); en local se vuelven a bajar, que es instantáneo.
const PRECACHE_DATA = [...F.data.map((d) => d.url), ...F.mapIcons, ...F.compIcons, ...F.icons];

const CDN = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|flagcdn\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // sin { cache: 'reload' }: lo que la página acaba de descargar se toma de la caché HTTP en vez de bajarlo otra vez
    // (la instalación corre después de la pantalla de carga, ver pwa.js, y no debe competir con ella por la red)
    await Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => {})));
    const assets = await caches.open(ASSETS);
    await Promise.all(PRECACHE_DATA.map((url) => assets.add(url).catch(() => {})));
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
  // una copia opaca (guardada de un <script>/<link> sin CORS) no sirve a fetch() en modo cors: el navegador la rechaza
  // ("an opaque response was used for a request whose type is not no-cors"). Se pide de nuevo y se guarda la legible.
  if (hit && !(hit.type === 'opaque' && req.mode !== 'no-cors')) return hit;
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
    if (/^\/(icons|map\/icons)\//.test(url.pathname)) return e.respondWith(cacheFirst(req));
    // todos los datos del mapa y el modelo: la copia sale al instante y se refresca por detrás (misma caché que la precarga)
    if (url.pathname.startsWith('/map/') || url.pathname.startsWith('/model/')) return e.respondWith(staleWhileRevalidate(req, e));
    return e.respondWith(networkFirst(req, e));
  }
  if (CDN.test(req.url)) e.respondWith(cacheFirst(req));
});
