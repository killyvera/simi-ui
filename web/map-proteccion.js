/** Capa de protección (radios), migrada de Digital Room: un círculo centrado en cada unidad con prot > 0.
 *  El radio es la misma cifra que la ficha ("Radio de protección: X m", unidades.geojson de JSON_BD), así el círculo nunca
 *  contradice la ficha. Sale solo de unidades.geojson, que se regenera desde el JSON_BD más reciente de Digital Room
 *  (scripts/build-unidades-geojson.mjs). No hay archivo de radios aparte.
 *  Los círculos no tienen botón: aparecen solo al entrar al zoom de unidad (RADIUS_ZOOM) y se ocultan al salir.
 *  La unidad elegida crece de 0 a 100 % al llegar a ella (growProteccion) y después pulsa cada PULSE_EVERY ms. */

/** Zoom al que el globo centra una unidad al hacer clic en su pin. */
export const UNIT_ZOOM = 16;
/** Desde este zoom se ven los radios de todas las unidades (el zoom de unidad); por debajo se ocultan. */
export const RADIUS_ZOOM = 15;
/** Desde este zoom se ve el radio de la unidad elegida: puede ser menor que RADIUS_ZOOM, porque el zoom de unidad se ajusta
 *  para que su radio entero quepa en pantalla (unidades con 1000 m). */
export const SEL_RING_ZOOM = 10;

const SRC = 'proteccion';
const BASE = 'proteccion-circulos';   // radios de las unidades no elegidas (al 70 %)
const HI = 'proteccion-sel';          // radio de la unidad elegida: crece al llegar
const PULSE = 'proteccion-pulso';     // anillo discreto que se abre cada cierto tiempo
export const M_PER_PX = 78271.51696; // metros por píxel en el ecuador a zoom 0: 40075016.686 m / 512 px (tiles de 512 px en Mapbox GL 3)
const DEG = Math.PI / 180;
const FILL = '#5ecbff';
const STROKE = '#9fdcff';
const HI_COLOR = '#ffd166';
const OFF_FILL = 0.07;                // unidades no elegidas: 70 % de la opacidad de relleno (0.1)
const OFF_STROKE = 0.6;               // y 70 % del trazo (0.85)
const PULSE_EVERY = 10000;            // ms entre pulsos del radio elegido (entre 7 y 12 s)
const PULSE_MS = 1800;                // duración de un pulso
const GROW_MS = 1100;                 // crecimiento del radio elegido, de 0 a 100 %
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

let current = [];                // círculos de la vista actual (país o estado enfocado)
let live = false;                // unidades visibles (el país ya llegó y no está en vuelo)
let selectedCve = '';            // unidad elegida: su radio es el que crece y pulsa
let scale = 1;                   // escala del radio elegido: 0 al elegir, 1 al llegar
let atUnitZoom = null;           // último estado de zoom aplicado: evita repintar en cada movimiento
let atSelZoom = null;            // y el del radio elegido (su umbral es SEL_RING_ZOOM)
let proteccionMap = null;
let growToken = 0;               // cada elección o salida cancela el crecimiento en curso
let pulseToken = 0;
const observers = [];            // quien quiera saber de la unidad elegida, su radio crecido y su pulso (onProteccion)

/** Observador: cb(tipo, datos) con 'sel' ({ cve, c, metres, grown } o null), 'grown' y 'pulse' (sin datos). */
export function onProteccion(cb) { observers.push(cb); }
const emit = (tipo, datos) => {
  for (const cb of observers) {
    try { cb(tipo, datos); } catch (e) { console.warn('[simi] proteccion', e); }   // un observador roto no frena a los demás ni a la unidad
  }
};

/** Radio en píxeles = metros × 2^zoom / (78271.51696 × cos(lat)) × escala. Stops de zoom 2 a 22, interpolación exponencial base 2. */
function radiusExpr(s = 1) {
  const expr = ['interpolate', ['exponential', 2], ['zoom']];
  for (let z = 2; z <= 22; z++) {
    expr.push(z, ['/', ['*', ['get', 'metres'], 2 ** z * s], ['*', M_PER_PX, ['cos', ['*', ['get', 'lat'], DEG]]]]);
  }
  return expr;
}

const selFilter = () => ['all', ['>', ['get', 'metres'], 0], ['==', ['get', 'cve'], selectedCve || '']];
const offFilter = () => ['all', ['>', ['get', 'metres'], 0], ['!=', ['get', 'cve'], selectedCve || '']];
const collection = (features) => ({ type: 'FeatureCollection', features });

/** Un círculo por unidad de la vista con prot > 0, centrado en el punto de la unidad. */
function circlesFor(units) {
  const out = [];
  const seen = new Set();          // hay cve repetidos en unidades.geojson: un solo círculo por unidad
  for (const f of units) {
    const p = f.properties || {};
    const metres = Number(p.prot);
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!(metres > 0) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const id = String(p.cve ?? '');
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { cve: id, metres, lat },
    });
  }
  return out;
}

/** Escala del radio elegido: crece con la opacidad, sin pasar de 100 %. */
function setScale(map, s) {
  scale = Math.max(0, Math.min(1, s));
  if (!map?.getLayer?.(HI)) return;
  const fade = Math.min(1, scale * 1.5);
  map.setPaintProperty(HI, 'circle-radius', radiusExpr(scale));
  map.setPaintProperty(HI, 'circle-opacity', 0.16 * fade);
  map.setPaintProperty(HI, 'circle-stroke-opacity', fade);
}

function refresh(map, force = false) {
  if (!map?.getLayer?.(BASE) || !map.getLayer(HI)) return;
  const zoomOk = map.getZoom() >= RADIUS_ZOOM;
  const selOk = map.getZoom() >= SEL_RING_ZOOM;
  if (!force && zoomOk === atUnitZoom && selOk === atSelZoom) return;
  atUnitZoom = zoomOk;
  atSelZoom = selOk;
  const showBase = live && zoomOk;
  const showSel = live && selOk && !!selectedCve;
  map.setFilter(BASE, offFilter());
  map.setLayoutProperty(BASE, 'visibility', showBase ? 'visible' : 'none');
  map.setFilter(HI, selFilter());
  map.setFilter(PULSE, selFilter());
  map.setLayoutProperty(HI, 'visibility', showSel ? 'visible' : 'none');
  map.setLayoutProperty(PULSE, 'visibility', showSel ? 'visible' : 'none');
  if (force) {
    const sel = live && selectedCve ? current.find((f) => f.properties.cve === selectedCve) : null;
    emit('sel', sel ? { cve: selectedCve, c: sel.geometry.coordinates, metres: sel.properties.metres, grown: scale >= 1 } : null);
  }
}

/** Anillo que se abre desde el radio elegido y se desvanece: discreto, un pulso de PULSE_MS. */
function pulse(map) {
  if (!map?.getLayer?.(PULSE) || reduceMotion()) return;
  if (map.getLayoutProperty(PULSE, 'visibility') !== 'visible') return;
  emit('pulse');
  const token = ++pulseToken;
  const t0 = performance.now();
  const frame = (now) => {
    if (token !== pulseToken || !map.getLayer(PULSE)) return;
    const k = Math.min(1, (now - t0) / PULSE_MS);
    const e = easeOutCubic(k);
    map.setPaintProperty(PULSE, 'circle-radius', radiusExpr(1 + 0.35 * e));
    map.setPaintProperty(PULSE, 'circle-stroke-opacity', 0.7 * (1 - k));
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Al llegar a la unidad (fin del autozoom): el radio elegido crece de 0 a 100 % y luego empiezan los pulsos. */
export function growProteccion(map) {
  if (!map?.getLayer?.(HI) || !selectedCve) return;
  const token = ++growToken;
  if (reduceMotion()) { setScale(map, 1); emit('grown'); return; }
  const t0 = performance.now();
  const frame = (now) => {
    if (token !== growToken || !map.getLayer(HI)) return;
    const k = Math.min(1, (now - t0) / GROW_MS);
    setScale(map, easeOutCubic(k));
    if (k < 1) requestAnimationFrame(frame);
    else emit('grown');
  };
  requestAnimationFrame(frame);
}

/** Fuente y tres capas bajo los grupos y pines de unidades: radios, radio elegido y su anillo de pulso. */
export function addProteccionLayers(map) {
  if (map.getSource(SRC)) return;
  map.addSource(SRC, { type: 'geojson', data: collection(current) });
  map.addLayer({
    id: BASE,
    type: 'circle',
    source: SRC,
    filter: offFilter(),
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': radiusExpr(),
      'circle-color': FILL,
      'circle-opacity': OFF_FILL,
      'circle-stroke-color': STROKE,
      'circle-stroke-width': 1,
      'circle-stroke-opacity': OFF_STROKE,
      'circle-pitch-alignment': 'map',
      'circle-pitch-scale': 'map',
    },
  });
  map.addLayer({
    id: HI,
    type: 'circle',
    source: SRC,
    filter: selFilter(),
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': radiusExpr(scale),
      'circle-color': HI_COLOR,
      'circle-opacity': 0.16,
      'circle-stroke-color': HI_COLOR,
      'circle-stroke-width': 2.5,
      'circle-stroke-opacity': 1,
      'circle-pitch-alignment': 'map',
      'circle-pitch-scale': 'map',
    },
  });
  map.addLayer({
    id: PULSE,
    type: 'circle',
    source: SRC,
    filter: selFilter(),
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': radiusExpr(1),
      'circle-color': 'rgba(0, 0, 0, 0)',
      'circle-stroke-color': HI_COLOR,
      'circle-stroke-width': 1.5,
      'circle-stroke-opacity': 0,
      'circle-pitch-alignment': 'map',
      'circle-pitch-scale': 'map',
    },
  });
  proteccionMap = map;
  // los radios siguen al zoom: aparecen al entrar al zoom de unidad y se ocultan al salir
  if (!map.__proteccionZoom) { map.__proteccionZoom = true; map.on('zoom', () => refresh(map)); }
  // pulso cada PULSE_EVERY ms: solo con una unidad elegida, ya crecida y con sus radios visibles
  if (!map.__proteccionPulse) {
    map.__proteccionPulse = setInterval(() => {
      if (proteccionMap && selectedCve && scale >= 1) pulse(proteccionMap);
    }, PULSE_EVERY);
  }
  refresh(map, true);
  setScale(map, scale);
}

/** Vista de unidades (país o estado): los círculos siguen el mismo filtro que los pines. */
export function setProteccionFocus(map, units) {
  current = circlesFor(units);
  map.getSource(SRC)?.setData(collection(current));
  refresh(map, true);
}

/** Al volar entre países las unidades se ocultan: también se quita la selección. */
export function setProteccionLive(map, on) {
  live = !!on;
  if (!live) { selectedCve = ''; growToken++; setScale(map, 0); }
  refresh(map, true);
}

/** Unidad elegida (clic en su pin): su radio empieza en 0 y crece al llegar (growProteccion); sin cve, se quita. */
export function setProteccionSelected(map, cve) {
  selectedCve = cve ? String(cve) : '';
  growToken++;
  setScale(map, 0);
  refresh(map, true);
}
