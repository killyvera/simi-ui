// report-map.js: mapa plano del país para la portada de Resumen y la ficha del globo. Sin teselas: el mar
// es transparente y toma el color del fondo. Muestra el país con su colorimetría y su contorno; al elegir
// un estado se encuadra y se ve su colorimetría, y al elegir una unidad aparece su punto.
// Contorno desde outline-<iso>.json; entidades desde entidades.geojson filtradas por país.
import { bandOf, cumpColor } from './map-unidades.js';

const ENTITY_SHARE = 0.45;   // la entidad elegida ocupa el 45% del mapa, centrada
const FLY_MS = 2400;         // vuelo lento: cámara en cámara lenta, como pidió el usuario

// Brillo del mismo color que el relleno: sombra de dos radios, como en la ficha del globo.
const glow = (el, color) => { if (el) el.style.filter = `drop-shadow(0 0 2px ${color})`; };

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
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

/**
 * Dibuja el país dentro de host. Cada llamada reemplaza a la anterior.
 * focus: { entity: { eid, bounds: [[s, w], [n, e]], color } | null, unit: { lat, lon, color } | null }
 */
export async function mountCountryMap(host, S, focus = null, opts = {}) {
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
    console.error('[simi] mapa del país', err);
    if (token === host.__mapToken) host.innerHTML = '<p class="rm-msg">No se pudo cargar el mapa.</p>';
    return;
  }
  if (token !== host.__mapToken || !host.isConnected) return;

  const map = L.map(host, {
    zoomControl: false, attributionControl: false, zoomSnap: 0.05, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, maxZoom: 18,
  });

  // país: contorno y relleno con su color de colorimetría de cumplimiento
  const paisColor = cumpColor(S.official.cumpl);
  const rings = outline.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]));
  const shape = L.polygon(rings, { className: 'rm-outline', color: paisColor, weight: 0.6, fillColor: paisColor, fillOpacity: 0.85, interactive: false }).addTo(map);
  glow(shape.getElement(), paisColor);

  // estados: ocultos hasta que se elige uno; ese se pinta con su colorimetría
  const feats = ents.features.filter((f) => f.properties?.iso === S.iso);
  const entLayer = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    interactive: false,
    style: () => ({ className: 'rm-ent', opacity: 0, fillOpacity: 0 }),
  }).addTo(map);

  // unidad elegida: un punto con su halo, del color de su banda
  const unitLayer = L.layerGroup().addTo(map);

  // respiración del fondo: el zoom del mapa sube BREATH_BASE niveles y oscila BREATH_AMP muy despacio.
  // Es zoom de Leaflet, no escala CSS: las formas se redibujan nítidas en cada nivel.
  const breathing = !!opts.breathe && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const BREATH_BASE = 1.2;   // niveles de zoom sobre el encuadre (≈ 2.3 veces)
  const BREATH_AMP = 0.43;   // amplitud de la oscilación (≈ de 2.3 a 3.1 veces)
  const BREATH_MS = 36000;   // un ciclo completo de ida y vuelta
  let busyUntil = 0, refZoom = null, t0 = 0, breathTimer = 0;
  const markBusy = (ms) => { busyUntil = performance.now() + ms; refZoom = null; };
  const breathFrame = (now) => {
    if (now < busyUntil || !host.clientWidth) return;
    if (refZoom == null) { refZoom = map.getZoom() + BREATH_BASE; t0 = now; }
    const k = (1 - Math.cos(2 * Math.PI * (now - t0) / BREATH_MS)) / 2;
    map.setZoom(refZoom + BREATH_AMP * k, { animate: false });
  };

  const frame = () => ({ padding: [16, 16], animate: false });
  const fit = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    map.invalidateSize();
    map.fitBounds(shape.getBounds(), frame());
    markBusy(0);   // tras cambiar el tamaño, la respiración vuelve a tomar su referencia
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  fit();
  const settle = setTimeout(fit, 700);   // la carta entra con animación: encuadra otra vez ya quieta

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fly = (fn) => (reduced ? fn(false) : fn(true));

  // calles de OpenStreetMap solo a nivel unidad, con su crédito; se quitan en los demás niveles
  const streets = L.tileLayer(TILES, { className: 'rm-tiles', maxZoom: 18 });
  const credit = L.control.attribution({ prefix: false });
  credit.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');

  /** Aplica el foco. País: solo su colorimetría. Estado: solo ese estado, sin el país. Unidad: calles y el icono. */
  const apply = (f) => {
    markBusy(FLY_MS + 300);   // mientras vuela no respira
    const ent = f?.entity || null;
    const unit = f?.unit || null;
    shape.setStyle(ent || unit ? { opacity: 0, fillOpacity: 0 } : { opacity: 1, fillOpacity: 0.85 });
    entLayer.setStyle((ft) => {
      const on = !unit && ent && ft.properties?.eid === ent.eid;
      const c = ft.properties?.color || '#7fc8f0';
      return { opacity: on ? 0.9 : 0, weight: 0.45, color: c, fillColor: c, fillOpacity: on ? 0.5 : 0 };
    });
    if (unit) { streets.addTo(map); credit.addTo(map); } else { streets.remove(); credit.remove(); }
    unitLayer.clearLayers();
    if (unit) {
      const c = unit.color || '#8ea8d0';
      L.marker([unit.lat, unit.lon], {
        interactive: false,
        icon: L.divIcon({ className: 'rm-pin', html: `<span style="--c:${c}"></span>`, iconSize: [16, 16], iconAnchor: [8, 8] }),
      }).addTo(unitLayer);
    }
    map.invalidateSize();
    if (unit) {
      fly((animate) => map.flyTo([unit.lat, unit.lon], 14.5, { duration: FLY_MS / 1000, animate }));
    } else if (ent) {
      const b = L.latLngBounds(ent.bounds);
      const w = host.clientWidth, h = host.clientHeight;
      const pad = [w * (1 - ENTITY_SHARE) / 2, h * (1 - ENTITY_SHARE) / 2];   // deja el 45% central
      fly((animate) => map.flyToBounds(b, { padding: pad, duration: FLY_MS / 1000, animate }));
    } else {
      fly((animate) => map.flyToBounds(shape.getBounds(), { ...frame(), duration: FLY_MS / 1000, animate }));
    }
  };

  host.__mapLive = {
    destroy() { clearInterval(breathTimer); clearTimeout(settle); ro.disconnect(); map.remove(); },
    focus: apply,
  };
  if (focus) apply(focus); else markBusy(900);
  // el zoom de la respiración se actualiza cada 250 ms: basta para moverse despacio y no re-proyectar a 60 fps
  if (breathing) breathTimer = setInterval(() => breathFrame(performance.now()), 250);
}
