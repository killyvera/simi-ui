import { unidadIcon } from './map-unidades.js';
// map-core.js: piezas compartidas del mapa plano (report-map.js): constantes de tamaño y tiempo, carga de Leaflet,
// caché de datos y encuadre de la masa principal del país. Sin estado de vista: cada mapa guarda el suyo.
const BIG = 3.1;             // el mapa ocupa BIG veces la carta; la animación CSS lo muestra entre 2.3 y 3.1
const ENTITY_SHARE = 1.8;    // el estado elegido ocupa 1.8 veces la carta, centrado
const FLY_MS = 2400;         // vuelo lento entre niveles
const FADE_MS = 550;        // igual que la transición de opacidad del fondo (.5 s): el fondo anterior se desvanece antes de cambiar de nivel
const PIN_AT = [0.65, 0.44];   // el pin de la unidad cae arriba a la derecha de su caja (fracción de la caja), entre el texto
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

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

// caja de la masa principal del país: las islas lejanas (Pascua, Juan Fernández) no ensanchan el encuadre
function mainBounds(L, rings) {
  const box = (ring) => ring.reduce((b, [la, lo]) => [Math.min(b[0], la), Math.min(b[1], lo), Math.max(b[2], la), Math.max(b[3], lo)], [90, 180, -90, -180]);
  const main = box(rings.reduce((a, rg) => (rg.length > a.length ? rg : a), rings[0]));
  const pad = 3;
  const kept = rings.map(box).filter((b) => !(b[2] < main[0] - pad || b[0] > main[2] + pad || b[3] < main[1] - pad || b[1] > main[3] + pad));
  return L.latLngBounds(kept.flatMap((b) => [[b[0], b[1]], [b[2], b[3]]]));
}

const cached = new Map();
const getJson = (url) => {
  if (!cached.has(url)) {
    cached.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }));
  }
  return cached.get(url);
};

/** Estilo del país según el foco: visible solo sin estado ni unidad. */
const countryStyle = (ent, unit) => (ent || unit ? { opacity: 0, fillOpacity: 0 } : { opacity: 1, fillOpacity: 0.85 });

/** Estilo de un estado: solo el elegido se pinta, con su colorimetría; a nivel unidad se oculta. */
const entityStyle = (ft, ent, unit) => {
  const on = !unit && ent && ft.properties?.eid === ent.eid;
  const c = ft.properties?.color || '#7fc8f0';
  return { opacity: on ? 0.9 : 0, weight: 0.45, color: c, fillColor: c, fillOpacity: on ? 0.6 : 0 };
};

/** Pin de la unidad: icono SVG del globo por propiedad ind (triángulo incluido), 60 px con la punta en la posición. */
const pinIcon = (L, unit) => L.divIcon({
  className: 'rm-pin', html: `<img src="${unidadIcon(unit.ind)}" alt="">`, iconSize: [60, 60], iconAnchor: [30, 60],
});

export { BIG, ENTITY_SHARE, FLY_MS, FADE_MS, PIN_AT, LEAFLET, TILES, loadLeaflet, getJson, mainBounds, countryStyle, entityStyle, pinIcon };
