// Capa de competencia del globo: farmacias de otras cadenas (web/map/competencia.geojson), cada una con el logo de su cadena.
// Solo visual: ninguna capa entra en las listas de clic de unidades y el modulo no registra clic ni cursor.
// Todo lo que toca Mapbox, el DOM o matchMedia va dentro de funciones, para poder importar el modulo en Node (scripts/check-competencia.mjs).
// El estado pedido (boton, foco, vuelo) se guarda aunque aun no existan el mapa, las capas o los datos, y se aplica al llegar.

import { getJson } from './assets.js';

export const BEAT_MS = 1800; // duracion del latido = duracion del pulso del radio de proteccion
export const SLUGS = ['guadalajara', 'ahorro', 'benavides', 'femsa', 'sanpablo', 'cruzverde', 'salcobrand', 'ahumada', 'f'];

const EARTH_R = 6371008.8; // metros
const M_PER_DEG = (Math.PI / 180) * EARTH_R; // metros por grado de latitud

/** Farmacias a mostrar segun el foco. `grupo` (filtro del buscador) las apaga; `mun` (predicado sobre la feature) manda sobre `ent`. */
export function focusFilter(features, { ent, mun, grupo } = {}) {
  if (grupo) return [];
  if (mun) return features.filter((f) => mun(f));
  if (ent) return features.filter((f) => f.properties.ent === ent);
  return features;
}

/** Farmacias a `metres` o menos de [lon, lat]: caja en grados para descartar rapido y haversine para confirmar. */
export function inRadius(features, [lon, lat], metres) {
  if (!(metres > 0)) return [];
  const dLat = metres / M_PER_DEG;
  const cos = Math.cos(lat * Math.PI / 180);
  const dLon = cos > 1e-6 ? metres / (M_PER_DEG * cos) : 360;
  const rad = Math.PI / 180;
  return features.filter((f) => {
    const [x, y] = f.geometry.coordinates;
    if (Math.abs(y - lat) > dLat || Math.abs(x - lon) > dLon) return false;
    const a = Math.sin((y - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(y * rad) * Math.sin((x - lon) * rad / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a))) <= metres;
  });
}

const easeOutCubic = (k) => 1 - (1 - k) ** 3;

/** Forma del latido a `ms` desde su inicio: dos golpes (0-700 ms pico 0.9; 800-1800 ms pico 0.5). null fuera de [0, BEAT_MS). */
export function beatAt(ms) {
  if (!(ms >= 0 && ms < BEAT_MS)) return null;
  let k, peak;
  if (ms < 700) { k = ms / 700; peak = 0.9; }
  else if (ms < 800) return { radius: 6, opacity: 0 };
  else { k = (ms - 800) / 1000; peak = 0.5; }
  return { radius: 6 + 20 * easeOutCubic(k), opacity: peak * (1 - k) };
}

// ── Pines: una imagen por cadena (comp-<slug>), etiqueta blanca con el logo y una punta abajo ──

const PIN_H = 38;      // alto total, punta incluida (pixeles logicos)
const TIP_H = 8;       // punta triangular bajo la etiqueta
const PIN_SCALE = 2;   // el canvas mide el doble: se registra con pixelRatio 2

/** Medidas del pin para un logo de logoW x logoH: el logo entra en modo "contain" (como mucho 60 x 22, sin pasar de 1.5x) y la
 *  etiqueta mide el logo mas 10 px, con minimo 30. Pixeles logicos. */
export function pinSize(logoW, logoH) {
  const s = Math.min(60 / logoW, 22 / logoH, 1.5);
  const lw = logoW * s, lh = logoH * s;
  return { w: Math.max(30, lw + 10), h: PIN_H, logoW: lw, logoH: lh };
}

/** Logo ya decodificado, o null si no cargo. */
async function loadLogo(slug) {
  try {
    const img = new Image();
    img.src = '/map/icons/comp-' + slug + '.png';
    await img.decode();
    return img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null;
  } catch (e) {
    return null;
  }
}

/** Imagen del pin de una cadena: etiqueta blanca de esquinas redondeadas con borde oscuro, punta abajo al centro y el logo
 *  encima (o la inicial de la cadena si el logo no cargo). */
async function pinImage(slug) {
  const logo = await loadLogo(slug);
  const { w, h, logoW, logoH } = logo ? pinSize(logo.naturalWidth, logo.naturalHeight) : pinSize(22, 22);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * PIN_SCALE);
  canvas.height = h * PIN_SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(PIN_SCALE, PIN_SCALE);
  const lw = 1.5, i = lw / 2;   // el borde entero cae dentro del canvas
  const bodyH = h - TIP_H, r = 6, cx = w / 2;
  ctx.beginPath();
  ctx.moveTo(i + r, i);
  ctx.arcTo(w - i, i, w - i, bodyH, r);
  ctx.arcTo(w - i, bodyH, i, bodyH, r);
  ctx.lineTo(cx + 6, bodyH);
  ctx.lineTo(cx, h - i);
  ctx.lineTo(cx - 6, bodyH);
  ctx.arcTo(i, bodyH, i, i, r);
  ctx.arcTo(i, i, w - i, i, r);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.strokeStyle = '#1b2433';
  ctx.stroke();
  if (logo) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo, cx - logoW / 2, (bodyH - logoH) / 2, logoW, logoH);
  } else {
    ctx.fillStyle = '#1b2433';
    ctx.font = '700 16px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(slug[0].toUpperCase(), cx, bodyH / 2 + 1);
  }
  return { image: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: PIN_SCALE };
}

// ── Estado del modulo ──

const SRC = 'competencia';               // lo que muestra el boton
const RADIO_SRC = 'competencia-radio';   // farmacias dentro del radio de la unidad elegida
const PINS = 'competencia-pins';
const HALO = 'competencia-halo';
const RADIO_PINS = 'competencia-radio-pins';
const COLOR = '#ff5d73';

let view = false;                                           // boton "Competencia"
let live = false;                                           // el pais ya llego (falso durante los vuelos)
let focus = { iso: 'MX', ent: '', mun: null, grupo: false };
let data = null;                                            // { byCountry, pins } cuando prefetchCompetencia resuelve
let compMap = null;
let pending = null;                                         // promesa de prefetchCompetencia
let shownKey = null;                                        // lo ultimo que se puso en la fuente: no se repite un setData igual

const collection = (features) => ({ type: 'FeatureCollection', features });
const hasSource = (map) => { try { return !!map?.getSource(SRC); } catch (e) { return false; } };   // el mapa pudo cerrarse

/** Datos y pines de la competencia, una sola vez (el archivo lo comparte la pantalla de carga). Si falla, se reintenta despues. */
export function prefetchCompetencia() {
  if (pending) return pending;
  pending = Promise.all([getJson('/map/competencia.geojson'), Promise.all(SLUGS.map(pinImage))]).then(([geo, imgs]) => {
    const byCountry = {};
    for (const f of geo.features || []) (byCountry[f.properties?.pais] ||= []).push(f);
    const pins = {};
    SLUGS.forEach((slug, k) => { pins[slug] = imgs[k]; });
    return { byCountry, pins };
  });
  pending.catch((e) => { pending = null; console.warn('[simi] competencia', e); });
  return pending;
}

function registerPins(map) {
  if (!data) return;
  for (const slug of SLUGS) {
    const { image, pixelRatio } = data.pins[slug];
    if (!map.hasImage('comp-' + slug)) map.addImage('comp-' + slug, image, { pixelRatio });
  }
}

/** Aplica boton, vuelo y foco a la capa del boton. Seguro sin mapa, sin capas o sin datos. */
function apply() {
  const map = compMap;
  if (!hasSource(map)) return;
  map.setLayoutProperty(PINS, 'visibility', view && live ? 'visible' : 'none');
  const on = view && !!data;
  const key = on ? [data, focus.iso, focus.ent, focus.mun, focus.grupo] : ['off'];
  if (shownKey && shownKey.length === key.length && key.every((v, k) => v === shownKey[k])) return;
  shownKey = key;
  map.getSource(SRC).setData(collection(on ? focusFilter(data.byCountry[focus.iso] || [], focus) : []));
}

const pinLayout = () => ({
  visibility: 'none',
  'icon-image': ['match', ['get', 'cad'], ...SLUGS.filter((s) => s !== 'f').flatMap((s) => [s, 'comp-' + s]), 'comp-f'],
  'icon-anchor': 'bottom',
  'icon-allow-overlap': true,
  'icon-ignore-placement': true,
  'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.35, 6, 0.5, 10, 0.75, 14, 1],
});

/** Fuentes y capas de competencia (encima de estados y municipios, debajo de las unidades). Sincrona e idempotente: los datos
 *  llegan despues y se aplican solos si la fuente sigue en ese mapa. */
export function addCompetenciaLayers(map) {
  compMap = map;
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: collection([]) });
    map.addSource(RADIO_SRC, { type: 'geojson', data: collection([]) });
    map.addLayer({ id: PINS, type: 'symbol', source: SRC, layout: pinLayout() });
    map.addLayer({
      id: HALO,
      type: 'circle',
      source: RADIO_SRC,
      minzoom: 10,
      layout: { visibility: 'none' },
      paint: {
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': COLOR,
        'circle-stroke-width': 2,
        'circle-stroke-opacity': 0,
        'circle-radius': 6,
        'circle-pitch-alignment': 'map',
        'circle-radius-transition': { duration: 0 },
        'circle-stroke-opacity-transition': { duration: 0 },
      },
    });
    map.addLayer({ id: RADIO_PINS, type: 'symbol', source: RADIO_SRC, minzoom: 10, layout: pinLayout() });
    shownKey = null;   // fuente nueva y vacia: el siguiente apply la llena
  }
  registerPins(map);
  apply();
  prefetchCompetencia().then((d) => {
    data = d;
    if (!hasSource(map)) return;
    registerPins(map);
    apply();
  }, () => {});
}

/** Foco del pais: iso, estado elegido ('' si ninguno), predicado de municipio (o null) y si hay un filtro de grupo del buscador. */
export function setCompetenciaFocus(map, { iso, ent, mun, grupo }) {
  if (map) compMap = map;
  focus = { iso: iso || 'MX', ent: ent || '', mun: mun || null, grupo: !!grupo };
  apply();
}

/** Falso durante los vuelos entre paises; verdadero al llegar. */
export function setCompetenciaLive(map, on) {
  if (map) compMap = map;
  live = !!on;
  apply();
}

/** Boton "Competencia" del selector de vistas. */
export function setCompetenciaView(map, on) {
  if (map) compMap = map;
  view = !!on;
  apply();
}
