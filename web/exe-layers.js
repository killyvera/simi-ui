// exe-layers.js: capas del modo ExE sobre el globo. Fase 2: coropleta de estados por viralidad del diagnóstico elegido.
// Fuente propia (exe-ent) con los mismos polígonos de /map/entidades.geojson: la capa normal de estados no se toca.
import { getJson } from './assets.js';
import { labelsOf } from './map-entidades.js';
import { normEnt } from './map-unidades.js';
import { overlayPaint } from './map-theme.js';
import { token, onModeChange } from './theme-tokens.js';
import { hitArea } from './map-touch.js';

const SRC = 'exe-ent', SRC_LABELS = 'exe-ent-labels';
export const EXE_LAYERS = ['exe-ent-fill', 'exe-ent-line', 'exe-ent-hi', 'exe-ent-label'];

let base = null;            // FeatureCollection de los estados de México (sin datos ExE)
let byName = new Map();     // normEnt(nombre) → feature
let data = new Map();       // normEnt(nombre) → { casos, risk, v }
let selectedId = null, hoverId = null;
const hooks = { onPick() {}, onEmpty() {} };

export function bindExeLayerHooks(next) { Object.assign(hooks, next || {}); }

async function loadBase() {
  if (base) return base;
  const geo = await getJson('/map/entidades.geojson');
  const features = (geo.features || []).filter((f) => f.properties?.iso === 'MX').map((f, i) => ({
    type: 'Feature',
    id: i + 1,
    geometry: f.geometry,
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

const riskColorExpr = () => ['match', ['get', 'risk'],
  0, token('--data-exe-risk-0'), 1, token('--data-exe-risk-1'), 2, token('--data-exe-risk-2'), 3, token('--data-exe-risk-3'),
  token('--data-band-none')];

function paint(map) {
  if (!map.getLayer('exe-ent-fill')) return;
  const color = riskColorExpr();
  const dim = selectedId != null;
  map.setPaintProperty('exe-ent-fill', 'fill-color', color);
  map.setPaintProperty('exe-ent-fill', 'fill-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], 0.82,
    ['boolean', ['feature-state', 'hover'], false], 0.78,
    dim ? 0.22 : 0.62]);
  map.setPaintProperty('exe-ent-line', 'line-color', color);
  map.setPaintProperty('exe-ent-hi', 'line-color', token('--map-label'));
  map.setPaintProperty('exe-ent-hi', 'line-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], 1,
    ['boolean', ['feature-state', 'hover'], false], 0.7, 0]);
  for (const [k, v] of Object.entries(overlayPaint()['ent-label'] || {})) map.setPaintProperty('exe-ent-label', k, v);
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
  map.on('mousemove', 'exe-ent-fill', (e) => {
    const id = e.features?.[0]?.id;
    if (id == null) return;
    if (hoverId !== id) {
      if (hoverId != null) map.setFeatureState({ source: SRC, id: hoverId }, { hover: false });
      hoverId = id;
      map.setFeatureState({ source: SRC, id }, { hover: true });
    }
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', 'exe-ent-fill', () => {
    if (hoverId != null && map.getSource(SRC)) map.setFeatureState({ source: SRC, id: hoverId }, { hover: false });
    hoverId = null;
    map.getCanvas().style.cursor = '';
  });
  map.on('click', (e) => {
    if (!map.getLayer('exe-ent-fill')) return;
    const hit = map.queryRenderedFeatures(hitArea(e.point), { layers: ['exe-ent-fill'] })[0];
    e.simiHandled = true;
    if (hit) hooks.onPick(hit.properties.nombre); else hooks.onEmpty();
  });
  map.on('style.load', () => { if (map.__exeOn && base) { add(map); } });
  onModeChange(() => { if (map.__exeOn) paint(map); });
}

/** Enciende las capas ExE (estados en gris hasta que llegan los casos). */
export async function showExeLayers(map) {
  map.__exeOn = true;
  await loadBase();
  if (!map.__exeOn || !map.getStyle()) return;
  add(map);
  bind(map);
}

/** Quita las capas ExE del mapa (al salir del modo). */
export function hideExeLayers(map) {
  map.__exeOn = false;
  for (const id of EXE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of [SRC, SRC_LABELS]) if (map.getSource(id)) map.removeSource(id);
  selectedId = null; hoverId = null;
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
