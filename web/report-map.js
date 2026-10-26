// report-map.js: silueta del país para la portada de Resumen. Sin teselas de mapa: el mar es transparente
// y toma el color del fondo, así solo se ven el contorno del país, las entidades (estados, regiones o
// departamentos) y cada unidad como punto del color de su banda de cumplimiento.
// Contorno desde outline-<iso>.json; entidades desde entidades.geojson filtradas por país.
import { BANDS, bandOf } from './map-unidades.js';

const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletP) {
    leafletP = new Promise((resolve, reject) => {
      document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: LEAFLET + 'leaflet.min.css' }));
      const js = Object.assign(document.createElement('script'), { src: LEAFLET + 'leaflet.min.js' });
      js.onload = () => resolve(window.L);
      js.onerror = () => { leafletP = null; reject(new Error('leaflet')); };
      document.head.appendChild(js);
    });
  }
  return leafletP;
}

const cached = new Map();
const getJson = (url) => {
  if (!cached.has(url)) {
    cached.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }));
  }
  return cached.get(url);
};

let seq = 0;
let live = null;

/** Dibuja la silueta del país dentro de host. Cada llamada reemplaza a la anterior. */
export async function mountCountryMap(host, S) {
  const token = ++seq;
  live?.destroy();
  live = null;
  let L, outline, ents;
  try {
    [L, outline, ents] = await Promise.all([
      loadLeaflet(),
      getJson(`/map/outline-${S.iso.toLowerCase()}.json`),
      getJson('/map/entidades.geojson'),
    ]);
  } catch (err) {
    console.error('[simi] silueta del país', err);
    if (token === seq) host.innerHTML = '<p class="rm-msg">No se pudo cargar el mapa.</p>';
    return;
  }
  if (token !== seq || !host.isConnected) return;

  const map = L.map(host, {
    zoomControl: false, attributionControl: false, zoomSnap: 0.05, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false,
  });
  const canvas = L.canvas();   // miles de puntos: en canvas; contorno y entidades van en SVG para poder darles brillo por CSS

  const rings = outline.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]));
  const shape = L.polygon(rings, { className: 'rm-outline', color: '#8fe3ff', weight: 1.3, fillColor: '#2fa8ff', fillOpacity: 0.07, interactive: false }).addTo(map);

  const feats = ents.features.filter((f) => f.properties?.iso === S.iso);
  L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    interactive: false,
    style: () => ({ className: 'rm-ent', color: '#7fc8f0', weight: 0.6, fillColor: '#2fa8ff', fillOpacity: 0.03 }),
  }).addTo(map);

  const dots = [];
  for (const u of S.all) {
    if (u.lat == null || u.lon == null) continue;
    const color = BANDS[bandOf(u.cump)]?.color || '#8ea8d0';
    dots.push(L.circleMarker([u.lat, u.lon], { renderer: canvas, radius: 4.5, stroke: false, fillColor: color, fillOpacity: 0.07, interactive: false }));
    dots.push(L.circleMarker([u.lat, u.lon], { renderer: canvas, radius: 1.5, stroke: false, fillColor: color, fillOpacity: 0.95, interactive: false }));
  }
  L.layerGroup(dots).addTo(map);

  const fit = () => { map.invalidateSize(); map.fitBounds(shape.getBounds(), { padding: [16, 16], animate: false }); };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  fit();
  const settle = setTimeout(fit, 700);   // la carta entra con animación: encuadra otra vez ya quieta

  live = {
    destroy() { clearTimeout(settle); ro.disconnect(); map.remove(); },
  };
}
