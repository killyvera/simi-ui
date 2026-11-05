// Capa municipal (geoBoundaries ADM2 de Digital Room, el que usan las consultas EXE) dentro del estado elegido.
// Aparece al acercar desde el encuadre del estado y se desvanece al llegar al nivel unidad.
const FILE = '/map/municipios.geojson';
const FONT = ['DIN Pro Medium', 'Arial Unicode MS Regular'];
const LAYERS = ['mun-fill', 'mun-line', 'mun-label'];

let data = null;
function loadData() {
  if (!data) {
    data = fetch(FILE).then((r) => { if (!r.ok) throw new Error('municipios ' + r.status); return r.json(); });
    data.catch(() => { data = null; });
  }
  return data;
}

const clamp = (v) => Math.max(0, Math.min(1, v));

/** Cuánto se ven los municipios con el zoom actual: 0 fuera del estado, 1 entre el estado y el nivel unidad. */
function municipioShown(map) {
  const sel = map.__entSelected;
  if (!sel || sel.frameZoom == null) return 0;
  const z = map.getZoom();
  const acerca = clamp((z - sel.frameZoom) / 0.5);
  const llegaUnidad = 1 - clamp((z - 14.5) / 1);
  return acerca * llegaUnidad;
}

/** Filtra los municipios al estado elegido ('' oculta todos). */
export function setMunicipiosEntity(map, ent) {
  map.__munEnt = ent || '';
  const filter = ['==', ['get', 'ent'], map.__munEnt];
  for (const id of LAYERS) if (map.getLayer(id)) map.setFilter(id, filter);
  applyMunicipios(map);
}

/** Agrega la fuente y las capas la primera vez que hace falta; luego solo se filtran. */
export async function ensureMunicipios(map) {
  if (map.getSource('municipios')) return;
  const geo = await loadData();
  if (!map.getStyle() || map.getSource('municipios')) return;
  map.addSource('municipios', { type: 'geojson', data: geo });
  const before = map.getLayer('unidades-cl-0-r2') ? 'unidades-cl-0-r2' : undefined;
  const filter = ['==', ['get', 'ent'], map.__munEnt || ''];
  map.addLayer({
    id: 'mun-fill',
    type: 'fill',
    source: 'municipios',
    filter,
    paint: { 'fill-color': '#ffffff', 'fill-opacity': 0 },
  }, before);
  map.addLayer({
    id: 'mun-line',
    type: 'line',
    source: 'municipios',
    filter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#cfe8ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 14, 1.6], 'line-opacity': 0 },
  }, before);
  map.addLayer({
    id: 'mun-label',
    type: 'symbol',
    source: 'municipios',
    filter,
    layout: {
      'text-field': ['get', 'nombre'],
      'text-font': FONT,
      'text-size': ['interpolate', ['linear'], ['zoom'], 7, 9, 12, 13],
      'text-max-width': 8,
    },
    paint: {
      'text-color': '#ffffff',
      'text-halo-color': 'rgba(8,14,26,0.85)',
      'text-halo-width': 1.2,
      'text-opacity': 0,
    },
  }, before);
  applyMunicipios(map);
}

/** Opacidad de los municipios según el zoom. Se llama en cada movimiento del mapa. */
export function applyMunicipios(map) {
  if (!map.getLayer('mun-fill')) return;
  const k = municipioShown(map);
  map.setPaintProperty('mun-fill', 'fill-opacity', Number((0.14 * k).toFixed(3)));
  map.setPaintProperty('mun-line', 'line-opacity', Number((0.85 * k).toFixed(3)));
  map.setPaintProperty('mun-label', 'text-opacity', Number(Math.min(1, k * 1.5).toFixed(3)));
}
