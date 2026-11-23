// exe-layers.js: capas del modo ExE sobre el globo. Fase 2: coropleta de estados por viralidad del diagnóstico elegido.
// Fuente propia (exe-ent) con los mismos polígonos de /map/entidades.geojson: la capa normal de estados no se toca.
import { getJson } from './assets.js';
import { labelsOf, entidadesHdNow } from './map-entidades.js';
import { normEnt } from './map-unidades.js';
import { overlayPaint } from './map-theme.js';
import { token, toneInk, onModeChange } from './theme-tokens.js';
import { heatRadiusStops } from './exe-points.js';
import { hitArea } from './map-touch.js';
import { FOLLOW_POINTER } from './ui-mode.js';

const SRC = 'exe-ent', SRC_LABELS = 'exe-ent-labels', SRC_MUN = 'exe-mun', SRC_MUN_LABELS = 'exe-mun-labels';
export const EXE_LAYERS = ['exe-ent-fill', 'exe-ent-line', 'exe-ent-hi', 'exe-ent-label', 'exe-mun-fill', 'exe-mun-line', 'exe-mun-hi', 'exe-mun-label',
  'exe-heat', 'exe-pts', 'exe-pts-sel'];
const SRC_PTS = 'exe-pts', SRC_HEAT = 'exe-heat';

// vista (fase 4): 'choro' polígonos coloreados; 'points' círculos por CP o unidad; 'heat' mapa de calor
let viz = 'choro';
let pts = { mode: null, features: [] };        // círculos: kind 'cp' | 'unidad'
let heat = { scope: 'estado', features: [] };
let ptSelected = null;                         // clave del punto elegido
const MUN_FILL = ['exe-mun-fill'];

// municipios del estado elegido (fase 3): polígonos de /map/municipios.geojson con su fila de la base
let munGeo = null;               // Promise del GeoJSON completo
let mun = { estado: null, features: [] };   // features del estado con risk/casos ya puestos
let munSelectedId = null, munHoverId = null;
const loadMunGeo = () => (munGeo ||= getJson('/map/municipios.geojson').catch((e) => { munGeo = null; throw e; }));
const cveId = (cve) => Number(String(cve).replace(/\D/g, '')) || 0;

function bboxOf(geometry) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  walk(geometry.coordinates);
  return [[w, s], [e, n]];
}

let base = null;            // FeatureCollection de los estados de México (sin datos ExE)
let byName = new Map();     // normEnt(nombre) → feature
let data = new Map();       // normEnt(nombre) → { casos, risk, v }
let selectedId = null, hoverId = null;
const hooks = { onPick() {}, onPickMunicipio() {}, onPickPoint() {}, onHeatClick() { return false; }, onEmpty() {} };

export function bindExeLayerHooks(next) { Object.assign(hooks, next || {}); }

async function loadBase() {
  if (base) return base;
  const geo = await getJson('/map/entidades.geojson');
  const hd = entidadesHdNow();   // contornos de detalle si warmup.js ya los trajo; si no, los reducidos
  const features = (geo.features || []).filter((f) => f.properties?.iso === 'MX').map((f, i) => ({
    type: 'Feature',
    id: i + 1,
    geometry: hd?.[f.properties.eid] || f.geometry,
    properties: { id: i + 1, nombre: f.properties.nombre, bw: f.properties.bw, bs: f.properties.bs, be: f.properties.be, bn: f.properties.bn },
  }));
  base = { type: 'FeatureCollection', features };
  byName = new Map(features.map((f) => [normEnt(f.properties.nombre), f]));
  return base;
}

/** Datos de la fuente: cada estado con su riesgo (-1 sin casos) para el color. */
function withData() {
  return {
    type: 'FeatureCollection',
    features: base.features.map((f) => {
      const d = data.get(normEnt(f.properties.nombre));
      return { ...f, properties: { ...f.properties, risk: d ? d.risk : -1, casos: d ? d.casos : 0 } };
    }),
  };
}

// ink: para contornos; en claro el color se oscurece sin cambiar el tono (el amarillo de la matriz no se veia sobre el mapa claro)
const riskColorExpr = (ink = false) => {
  const maxL = ink ? parseFloat(token('--tone-icon-l')) : 1;
  const c = (name) => (maxL < 1 ? toneInk(token(name), maxL) : token(name));
  return ['match', ['get', 'risk'],
    0, c('--data-exe-risk-0'), 1, c('--data-exe-risk-1'), 2, c('--data-exe-risk-2'), 3, c('--data-exe-risk-3'),
    c('--data-band-none')];
};

function paint(map) {
  if (!map.getLayer('exe-ent-fill')) return;
  const color = riskColorExpr();
  const dim = selectedId != null;
  map.setPaintProperty('exe-ent-fill', 'fill-color', color);
  // con los municipios encima, el estado elegido deja su relleno: solo queda su contorno resaltado. Con círculos o calor el
  // relleno se vuelve neutro y tenue (como el país en modo calor del legado, 0.08): el dato lo cuentan los puntos
  const munOn = mun.features.length > 0;
  const choro = viz === 'choro';
  map.setPaintProperty('exe-ent-fill', 'fill-color', choro ? color : token('--data-band-none'));
  map.setPaintProperty('exe-ent-fill', 'fill-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], munOn || !choro ? 0 : 0.82,
    ['boolean', ['feature-state', 'hover'], false], choro ? 0.78 : 0.14,
    !choro ? 0.08 : dim ? 0.22 : 0.62]);
  map.setPaintProperty('exe-ent-line', 'line-color', choro ? riskColorExpr(true) : token('--map-mun-line'));
  map.setPaintProperty('exe-ent-hi', 'line-color', token('--map-label'));
  map.setPaintProperty('exe-ent-hi', 'line-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], 1,
    ['boolean', ['feature-state', 'hover'], false], 0.7, 0]);
  for (const [k, v] of Object.entries(overlayPaint()['ent-label'] || {})) map.setPaintProperty('exe-ent-label', k, v);
  if (map.getLayer('exe-ent-label')) map.setLayoutProperty('exe-ent-label', 'visibility', munOn ? 'none' : 'visible');
  paintPoints(map, color);
  if (!map.getLayer('exe-mun-fill')) return;
  const dimMun = munSelectedId != null;
  map.setPaintProperty('exe-mun-fill', 'fill-color', color);
  map.setPaintProperty('exe-mun-fill', 'fill-opacity', !choro
    ? ['case', ['boolean', ['feature-state', 'selected'], false], 0.12, 0]   // con puntos o calor quedan solo los contornos
    : ['case',
      ['boolean', ['feature-state', 'selected'], false], 0.85,
      ['boolean', ['feature-state', 'hover'], false], 0.8,
      ['==', ['get', 'risk'], -1], dimMun ? 0.08 : 0.22,
      dimMun ? 0.25 : 0.66]);
  map.setPaintProperty('exe-mun-line', 'line-color', token('--map-mun-line'));
  map.setPaintProperty('exe-mun-hi', 'line-color', token('--map-label'));
  map.setPaintProperty('exe-mun-hi', 'line-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], 1,
    ['boolean', ['feature-state', 'hover'], false], 0.7, 0]);
  for (const [k, v] of Object.entries(overlayPaint()['mun-label'] || {})) map.setPaintProperty('exe-mun-label', k, v);
}

// ---- círculos por CP / unidad y mapa de calor ----

/** Radio en px por zoom, como incidenciaRadiusForCasos: 5-14 px lejos, 6-20 a media distancia, 7-26 cerca (+2 el CP). */
function radiusExpr(extra, plus = 0) {   // Mapbox solo acepta ['zoom'] en el step de arriba: el anillo (plus) va dentro
  const r = (min, max) => ['+', min + plus, ['*', ['get', 's'], max + extra - min]];
  return ['step', ['zoom'], r(5, 14), 8.5, r(6, 20), 11.5, r(7, 26)];
}

/** Color de un token con opacidad como expresión de Mapbox (no acepta #rrggbbaa). */
function tokenRgba(name, alpha) {
  const hex = /^#([0-9a-f]{6})$/i.exec(token(name));
  if (!hex) return token(name);
  return ['rgba', ...[0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)), alpha];
}

function paintPoints(map, color = riskColorExpr()) {
  if (map.getLayer('exe-pts')) {
    const cp = pts.mode === 'cp';
    map.setPaintProperty('exe-pts', 'circle-color', color);
    map.setPaintProperty('exe-pts', 'circle-radius', radiusExpr(cp ? 2 : 0));
    map.setPaintProperty('exe-pts', 'circle-stroke-color', token(cp ? '--data-exe-stroke-cp' : '--data-exe-stroke-unidad'));
    map.setPaintProperty('exe-pts', 'circle-stroke-width', cp ? 2 : 1.5);
    map.setPaintProperty('exe-pts', 'circle-opacity', ptSelected ? ['case', ['==', ['get', 'key'], ptSelected], 0.95, 0.45] : 0.78);
    map.setPaintProperty('exe-pts-sel', 'circle-radius', radiusExpr(cp ? 2 : 0, 5));
    map.setPaintProperty('exe-pts-sel', 'circle-stroke-color', token('--map-label'));
    map.setFilter('exe-pts-sel', ['==', ['get', 'key'], ptSelected || '']);
  }
  if (map.getLayer('exe-heat')) {
    // rampa verde → amarillo → naranja → rojo de la matriz (HEATMAP_GRADIENT_VIRALITY del legado), transparente en el borde
    map.setPaintProperty('exe-heat', 'heatmap-color', ['interpolate', ['linear'], ['heatmap-density'],
      0, tokenRgba('--data-exe-risk-0', 0), 0.12, tokenRgba('--data-exe-risk-0', 0.55), 0.35, token('--data-exe-risk-1'),
      0.6, token('--data-exe-risk-2'), 0.85, token('--data-exe-risk-3'), 1, token('--data-exe-risk-3')]);
  }
}

function addPointLayers(map) {
  const ptsData = { type: 'FeatureCollection', features: pts.features };
  const heatData = { type: 'FeatureCollection', features: heat.features };
  if (map.getSource(SRC_PTS)) { map.getSource(SRC_PTS).setData(ptsData); map.getSource(SRC_HEAT).setData(heatData); }
  else {
    map.addSource(SRC_PTS, { type: 'geojson', data: ptsData });
    map.addSource(SRC_HEAT, { type: 'geojson', data: heatData });
    map.addLayer({ id: 'exe-heat', type: 'heatmap', source: SRC_HEAT, paint: { 'heatmap-opacity': 0.9 } }, 'exe-ent-line');
    map.addLayer({ id: 'exe-pts-sel', type: 'circle', source: SRC_PTS, paint: { 'circle-opacity': 0, 'circle-stroke-width': 2.5 } });
    map.addLayer({ id: 'exe-pts', type: 'circle', source: SRC_PTS, layout: { 'circle-sort-key': ['get', 'total'] }, paint: {} });
  }
  // huella del calor en metros (getDiagHeatmapConfig): 5.6 km en el país, 4.2 km en un estado
  const country = heat.scope === 'pais';
  map.setPaintProperty('exe-heat', 'heatmap-radius', ['interpolate', ['linear'], ['zoom'], ...heatRadiusStops(country ? 5600 : 4200, country ? 10 : 12, country ? 98 : 96)]);
  const maxW = Math.max(1, ...heat.features.map((f) => f.properties.weight));
  map.setPaintProperty('exe-heat', 'heatmap-weight', ['/', ['get', 'weight'], maxW]);
  map.setPaintProperty('exe-heat', 'heatmap-intensity', ['interpolate', ['linear'], ['zoom'], 4, 1, 9, 1.6]);
  map.setLayoutProperty('exe-heat', 'visibility', viz === 'heat' ? 'visible' : 'none');
  map.setLayoutProperty('exe-pts', 'visibility', viz === 'points' ? 'visible' : 'none');
  map.setLayoutProperty('exe-pts-sel', 'visibility', viz === 'points' ? 'visible' : 'none');
  paint(map);
}

const toFeature = (p, extra) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { key: p.key, kind: p.kind, total: p.total, ...extra } });

/**
 * Cambia la vista: 'choro' (polígonos), 'points' con círculos (puntos ya anotados con _viralidad y _s = tamaño 0-1) o
 * 'heat' con el calor (puntos con weight). scope del calor: 'pais' | 'estado'.
 */
export function setExeViz(map, next, { points = [], mode = null, scope = 'estado' } = {}) {
  viz = next;
  ptSelected = null;
  pts = next === 'points'
    ? { mode, features: points.map((p) => toFeature(p, { s: p._s ?? 0.5, risk: p._viralidad ? p._viralidad.risk : -1 })) }
    : { mode: null, features: [] };
  heat = next === 'heat' ? { scope, features: points.map((p) => toFeature(p, { weight: p.weight })) } : { scope, features: [] };
  if (!map.__exeOn || !map.getLayer('exe-ent-fill')) return;
  addPointLayers(map);
}

/** Punto elegido (clave) o null: se resalta con un anillo y los demás se atenúan. */
export function selectExePoint(map, key) {
  ptSelected = key || null;
  paintPoints(map);
}

const munData = () => ({ type: 'FeatureCollection', features: mun.features });

function addMun(map) {
  if (map.getSource(SRC_MUN)) {
    map.getSource(SRC_MUN).setData(munData());
    map.getSource(SRC_MUN_LABELS).setData(labelsOf(munData()));
    return;
  }
  map.addSource(SRC_MUN, { type: 'geojson', data: munData(), promoteId: 'id' });
  map.addSource(SRC_MUN_LABELS, { type: 'geojson', data: labelsOf(munData()) });
  // bajo el contorno y la etiqueta del estado, encima de su relleno
  map.addLayer({ id: 'exe-mun-fill', type: 'fill', source: SRC_MUN, paint: { 'fill-opacity-transition': { duration: 400 } } }, 'exe-ent-line');
  map.addLayer({ id: 'exe-mun-line', type: 'line', source: SRC_MUN, layout: { 'line-join': 'round' }, paint: { 'line-width': 0.7, 'line-opacity': 0.8 } }, 'exe-ent-line');
  map.addLayer({ id: 'exe-mun-hi', type: 'line', source: SRC_MUN, layout: { 'line-join': 'round' }, paint: { 'line-width': 2.6, 'line-blur': 0.4 } }, 'exe-ent-line');
  map.addLayer({
    id: 'exe-mun-label', type: 'symbol', source: SRC_MUN_LABELS,
    layout: {
      'text-field': ['get', 'nombre'], 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 6, 9, 10, 12], 'text-max-width': 6,
    },
    paint: { 'text-halo-width': 1.2, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 6.4, 0, 7.2, 1] },
  });
  if (munSelectedId != null) map.setFeatureState({ source: SRC_MUN, id: munSelectedId }, { selected: true });
}

/**
 * Municipios del estado con su fila (Map cve → fila anotada, de exe-muni-match.js). Sin estado, los quita.
 * Devuelve las features del estado (para listas y encuadres).
 */
export async function setExeMunicipios(map, estado, byCve) {
  munSelectedId = null; munHoverId = null;
  if (!estado) { mun = { estado: null, features: [] }; if (map.getSource(SRC_MUN)) addMun(map); paint(map); return []; }
  const geo = await loadMunGeo();
  const key = normEnt(estado);
  mun = {
    estado,
    features: geo.features.filter((f) => normEnt(f.properties.ent) === key).map((f) => {
      const r = byCve?.get(f.properties.cve);
      const v = r?._viralidad;
      return { type: 'Feature', id: cveId(f.properties.cve), geometry: f.geometry,
        properties: { id: cveId(f.properties.cve), cve: f.properties.cve, nombre: f.properties.nombre, risk: v ? v.risk : -1, casos: v ? v.casos : 0 } };
    }),
  };
  if (!map.__exeOn || !map.getStyle()) return mun.features;
  addMun(map);
  paint(map);
  return mun.features;
}

/** Polígonos de municipio del estado actual (los usa la ficha para nombres y encuadres). */
export const exeMunFeatures = () => mun.features;

/** Municipio elegido (por cve) o null: se resalta, los demás se atenúan. Devuelve su caja o null. */
export function selectExeMunicipio(map, cve) {
  if (munSelectedId != null && map.getSource(SRC_MUN)) map.setFeatureState({ source: SRC_MUN, id: munSelectedId }, { selected: false });
  const f = cve ? mun.features.find((x) => x.properties.cve === cve) : null;
  munSelectedId = f ? f.id : null;
  if (f && map.getSource(SRC_MUN)) map.setFeatureState({ source: SRC_MUN, id: f.id }, { selected: true });
  paint(map);
  return f ? bboxOf(f.geometry) : null;
}

function add(map) {
  if (map.getSource(SRC)) { map.getSource(SRC).setData(withData()); return; }
  map.addSource(SRC, { type: 'geojson', data: withData(), promoteId: 'id' });
  map.addSource(SRC_LABELS, { type: 'geojson', data: labelsOf(base) });
  map.addLayer({ id: 'exe-ent-fill', type: 'fill', source: SRC, paint: { 'fill-opacity-transition': { duration: 400 } } });
  map.addLayer({ id: 'exe-ent-line', type: 'line', source: SRC, layout: { 'line-join': 'round' }, paint: { 'line-width': 1.1, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'exe-ent-hi', type: 'line', source: SRC, layout: { 'line-join': 'round' }, paint: { 'line-width': 3, 'line-blur': 0.5 } });
  map.addLayer({
    id: 'exe-ent-label', type: 'symbol', source: SRC_LABELS,
    layout: {
      'text-field': ['get', 'nombre'], 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 7, 13], 'text-max-width': 7,
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: { 'text-halo-width': 1.4, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 3.6, 0, 4.4, 1] },
  });
  paint(map);
  restoreStates(map);
}

function restoreStates(map) {
  if (selectedId != null) map.setFeatureState({ source: SRC, id: selectedId }, { selected: true });
}

function bind(map) {
  if (map.__exeBound) return;
  map.__exeBound = true;
  // resaltar bajo el ratón: solo con FOLLOW_POINTER (ui-mode.js); la interfaz es táctil
  if (FOLLOW_POINTER) map.on('mousemove', 'exe-ent-fill', (e) => {
    const id = e.features?.[0]?.id;
    if (id == null) return;
    if (hoverId !== id) {
      if (hoverId != null) map.setFeatureState({ source: SRC, id: hoverId }, { hover: false });
      hoverId = id;
      map.setFeatureState({ source: SRC, id }, { hover: true });
    }
    map.getCanvas().style.cursor = 'pointer';
  });
  if (FOLLOW_POINTER) map.on('mouseleave', 'exe-ent-fill', () => {
    if (hoverId != null && map.getSource(SRC)) map.setFeatureState({ source: SRC, id: hoverId }, { hover: false });
    hoverId = null;
    map.getCanvas().style.cursor = '';
  });
  if (FOLLOW_POINTER) map.on('mousemove', 'exe-mun-fill', (e) => {
    const id = e.features?.[0]?.id;
    if (id == null) return;
    if (munHoverId !== id) {
      if (munHoverId != null) map.setFeatureState({ source: SRC_MUN, id: munHoverId }, { hover: false });
      munHoverId = id;
      map.setFeatureState({ source: SRC_MUN, id }, { hover: true });
    }
  });
  if (FOLLOW_POINTER) map.on('mouseleave', 'exe-mun-fill', () => {
    if (munHoverId != null && map.getSource(SRC_MUN)) map.setFeatureState({ source: SRC_MUN, id: munHoverId }, { hover: false });
    munHoverId = null;
  });
  // un clic: primero el municipio (si hay estado elegido), luego el estado; fuera de todo, se sube un nivel
  map.on('click', (e) => {
    if (!map.getLayer('exe-ent-fill')) return;
    e.simiHandled = true;
    const box = hitArea(e.point);
    if (viz === 'points' && map.getLayer('exe-pts')) {
      const p = map.queryRenderedFeatures(box, { layers: ['exe-pts'] })[0];
      if (p) { hooks.onPickPoint(p.properties.key); return; }
    }
    if (viz === 'heat' && hooks.onHeatClick(e.lngLat)) return;   // el punto de calor más cercano (≤ 4.2 km)
    const m =map.getLayer('exe-mun-fill') && mun.features.length ? map.queryRenderedFeatures(box, { layers: MUN_FILL })[0] : null;
    if (m) { hooks.onPickMunicipio(m.properties.cve); return; }
    const hit = map.queryRenderedFeatures(box, { layers: ['exe-ent-fill'] })[0];
    if (hit) hooks.onPick(hit.properties.nombre); else hooks.onEmpty();
  });
  map.on('style.load', () => { if (map.__exeOn && base) { add(map); if (mun.features.length) addMun(map); if (viz !== 'choro') addPointLayers(map); paint(map); } });
  onModeChange(() => { if (map.__exeOn) paint(map); });
}

/** Enciende las capas ExE (estados en gris hasta que llegan los casos). */
export async function showExeLayers(map) {
  map.__exeOn = true;
  await loadBase();
  await styleReady(map);   // recién abierto el globo el estilo aún carga y addSource lanzaría "Style is not done loading"
  if (!map.__exeOn || !map.getStyle()) return;
  add(map);
  bind(map);
}

/**
 * Espera a que el estilo se pueda editar (style._loaded, como map-theme.js). Llega con 'style.load' o 'idle', y además se revisa
 * cada 250 ms (con la pestaña en segundo plano Mapbox no dibuja y 'idle' tarda). A los 15 s sigue de todos modos: si addSource
 * falla, exe-mode.js muestra el error en la ficha en vez de quedarse cargando.
 */
function styleReady(map, maxMs = 15000) {
  const ready = () => map.style?._loaded === true || map.isStyleLoaded();
  if (ready()) return Promise.resolve();
  return new Promise((ok) => {
    const t0 = Date.now();
    const done = () => { clearInterval(timer); map.off('style.load', done); map.off('idle', done); ok(); };
    const timer = setInterval(() => { if (ready() || Date.now() - t0 > maxMs) done(); }, 250);
    map.on('style.load', done);
    map.on('idle', done);
  });
}

/** Quita las capas ExE del mapa (al salir del modo). */
export function hideExeLayers(map) {
  map.__exeOn = false;
  for (const id of EXE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of [SRC, SRC_LABELS, SRC_MUN, SRC_MUN_LABELS, SRC_PTS, SRC_HEAT]) if (map.getSource(id)) map.removeSource(id);
  viz = 'choro'; pts = { mode: null, features: [] }; heat = { scope: 'estado', features: [] }; ptSelected = null;
  selectedId = null; hoverId = null;
  mun = { estado: null, features: [] }; munSelectedId = null; munHoverId = null;
  map.getCanvas().style.cursor = '';
}

/** Casos por estado ya anotados con viralidad (exe-virality.js): colorea la coropleta. */
export function setExeEstados(map, annotated) {
  data = new Map(annotated.map((r) => [normEnt(r.estadoinegi), { casos: r._viralidad.casos, risk: r._viralidad.risk, v: r._viralidad }]));
  if (map.getSource(SRC)) map.getSource(SRC).setData(withData());
}

/** Estado elegido (o null): se resalta y los demás se atenúan. Devuelve su caja [[w,s],[e,n]] o null. */
export function selectExeEstado(map, nombre) {
  if (selectedId != null && map.getSource(SRC)) map.setFeatureState({ source: SRC, id: selectedId }, { selected: false });
  const f = nombre ? byName.get(normEnt(nombre)) : null;
  selectedId = f ? f.id : null;
  if (f && map.getSource(SRC)) map.setFeatureState({ source: SRC, id: f.id }, { selected: true });
  paint(map);
  if (!f) return null;
  const p = f.properties;
  return [[p.bw, p.bs], [p.be, p.bn]];
}

/** Nombre del polígono tal como lo tiene el mapa (para mostrarlo): 'PUEBLA' → 'Puebla'. */
export const exeEstadoNombre = (nombre) => byName.get(normEnt(nombre))?.properties.nombre || nombre;
