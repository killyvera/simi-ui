// report-map.js: silueta del país para la portada de Resumen. Sin teselas de mapa: el mar es transparente
// y toma el color del fondo, así solo se ven el contorno del país, las entidades (estados, regiones o
// departamentos) y cada unidad como punto del color de su banda de cumplimiento.
// Contorno desde outline-<iso>.json; entidades desde entidades.geojson filtradas por país.
import { BANDS, bandOf, cumpColor } from './map-unidades.js';

// Brillo del mismo color que el relleno: sombra de dos radios, como en la ficha del globo.
const glow = (el, color) => { if (el) el.style.filter = `drop-shadow(0 0 3px ${color}) drop-shadow(0 0 9px ${color}aa)`; };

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

/** Unidades de un país (lat, lon, cumplimiento) para sus puntos. Usa la misma descarga cacheada que el resto. */
export function countryUnits(iso) {
  return getJson('/map/unidades.geojson').then((u) => u.features
    .filter((f) => f.properties?.pais === iso)
    .map((f) => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], cump: f.properties.cump })));
}

const CELL = 20;        // px: unidades de una misma banda más cerca que esto se agrupan, como los clústeres del globo
const CLUSTER_MIN = 5;  // mismo mínimo de puntos que el clúster del globo

/** Unidades por banda: clúster con su conteo si son varias juntas; punto suelto si está sola. */
function drawUnits(L, map, group, units) {
  group.clearLayers();
  const cells = new Map();
  for (const u of units) {
    const p = map.latLngToContainerPoint([u.lat, u.lon]);
    const b = bandOf(u.cump);
    const key = b + ':' + Math.floor(p.x / CELL) + ':' + Math.floor(p.y / CELL);
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { b, n: 0, x: 0, y: 0, m: [] }));
    c.n++; c.x += p.x; c.y += p.y; c.m.push(u);
  }
  for (const c of cells.values()) {
    const color = BANDS[c.b]?.color || '#8ea8d0';
    if (c.n >= CLUSTER_MIN) {
      const r = Math.min(12, 6 + Math.sqrt(c.n) * 0.9);
      const at = map.containerPointToLatLng([c.x / c.n, c.y / c.n]);
      const html = `<span style="--c:${color};width:${r * 2}px;height:${r * 2}px;font-size:${r < 9 ? 7 : 8}px">${c.n}</span>`;
      L.marker(at, { interactive: false, icon: L.divIcon({ className: 'rm-cl', html, iconSize: [r * 2, r * 2] }) }).addTo(group);
    } else {
      for (const u of c.m) {
        L.circleMarker([u.lat, u.lon], { radius: 3.5, stroke: false, fillColor: color, fillOpacity: 0.12, interactive: false }).addTo(group);
        L.circleMarker([u.lat, u.lon], { radius: 1.6, stroke: false, fillColor: color, fillOpacity: 0.95, interactive: false }).addTo(group);
      }
    }
  }
}

/** Dibuja la silueta del país dentro de host. Cada llamada reemplaza a la anterior. */
export async function mountCountryMap(host, S) {
  const token = host.__mapToken = (host.__mapToken || 0) + 1;
  host.__mapLive?.destroy();
  host.__mapLive = null;
  let L, outline, ents;
  try {
    [L, outline, ents] = await Promise.all([
      loadLeaflet(),
      getJson(`/map/outline-${S.iso.toLowerCase()}.json`),
      getJson('/map/entidades.geojson'),
    ]);
  } catch (err) {
    console.error('[simi] silueta del país', err);
    if (token === host.__mapToken) host.innerHTML = '<p class="rm-msg">No se pudo cargar el mapa.</p>';
    return;
  }
  if (token !== host.__mapToken || !host.isConnected) return;

  const map = L.map(host, {
    zoomControl: false, attributionControl: false, zoomSnap: 0.05, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false,
  });

  // contorno y brillo del país: color de colorimetría de su cumplimiento, igual que sus entidades rellenas
  const paisColor = cumpColor(S.official.cumpl);
  const rings = outline.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]));
  const shape = L.polygon(rings, { className: 'rm-outline', color: paisColor, weight: 1.3, fillColor: paisColor, fillOpacity: 0.2, interactive: false }).addTo(map);
  glow(shape.getElement(), paisColor);

  // entidades: relleno y contorno con su color de colorimetría (propiedad color del corte)
  const feats = ents.features.filter((f) => f.properties?.iso === S.iso);
  const entLayer = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    interactive: false,
    style: (f) => {
      const c = f.properties?.color || '#7fc8f0';
      return { className: 'rm-ent', color: c, weight: 0.7, fillColor: c, fillOpacity: 0.32 };
    },
  }).addTo(map);
  entLayer.eachLayer((l) => glow(l.getElement(), l.options.color));

  const units = S.all.filter((u) => u.lat != null && u.lon != null);
  const unitGroup = L.layerGroup().addTo(map);

  // sin tamaño (la carta aún no se pinta) Leaflet calcula zoom NaN y el mapa queda roto: se espera al ResizeObserver
  const fit = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    map.invalidateSize();
    map.fitBounds(shape.getBounds(), { padding: [16, 16], animate: false });
    drawUnits(L, map, unitGroup, units);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  fit();
  const settle = setTimeout(fit, 700);   // la carta entra con animación: encuadra otra vez ya quieta

  host.__mapLive = {
    destroy() { clearTimeout(settle); ro.disconnect(); map.remove(); },
  };
}
