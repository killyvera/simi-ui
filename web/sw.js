// Service worker de la PWA. Código propio: red primero (siempre la versión nueva) con copia offline.
// Librerías de CDN, modelo e íconos: caché primero. Datos de unidades: caché y se refresca en segundo plano.
// /api/* y los tiles de Mapbox no se guardan (token y condiciones de uso de Mapbox).
const VERSION = 'simi-v93';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;

const PRECACHE = [
  '/', '/home.html', '/manifest.webmanifest',
  '/ui.css', '/ui2.css', '/deck.css', '/summary.css', '/viz.css', '/glass.css', '/themes.css', '/home-assistant.css', '/sentiment.css', '/sentiment-phone.css', '/sentiment-feed.css',
  '/home-assistant.js', '/home-layouts.js', '/icon3d.js', '/sentiment.js', '/sentiment-phone.js', '/sentiment-feed.js', '/sentiment-data.js', '/sentiment-fx.js', '/simi-gaze.js', '/radial-menu.js', '/stage.js', '/simi-lite.js', '/simi-springs.js', '/helmet.js', '/chat.js', '/deck.js', '/kpi.js', '/kpi-data.js',
  '/summary.js', '/strategies.js', '/report-data.js', '/report-panel.js', '/report-sections.js', '/viz.js', '/voice.js', '/settings.js', '/themes.js', '/ui-mode.js', '/simi-input.js', '/simi-interaction-log.js', '/simi-scale.js',
  '/map-unidades.js', '/map-glow.js', '/map-countries.js', '/report-map.js', '/map-core.js','/map-entidades.js', '/map-municipios.js', '/map-proteccion.js', '/map-buscador.js', '/map-touch.js', '/vendor/fuse/fuse.mjs', '/pwa.js', '/map/manifest.json', '/map/paises.json', '/map/paises-data.json', '/map/entidades.geojson',
  '/map/outline-mx.json', '/map/outline-cl.json', '/map/outline-co.json', '/map/sentimiento-demo.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg',
];

const CDN = /^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|flagcdn\.com)\//;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (!key.startsWith(VERSION)) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') return (await cache.match('/home.html')) || Response.error();
    throw err;
  }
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
    if (url.pathname === '/map/unidades.geojson' || url.pathname.startsWith('/model/')) return e.respondWith(staleWhileRevalidate(req, e));
    if (/^\/(icons|map\/icons)\//.test(url.pathname)) return e.respondWith(cacheFirst(req));
    return e.respondWith(networkFirst(req));
  }
  if (CDN.test(req.url)) e.respondWith(cacheFirst(req));
});
