// Capa municipal (geoBoundaries ADM2 de Digital Room, el que usan las consultas EXE) dentro del estado elegido.
// Aparece al acercar desde el encuadre del estado y se desvanece al llegar al nivel unidad.
// Clic en un municipio: el mapa lo encuadra y solo se ven las unidades que caen dentro de su contorno.
import { setUnidadesMunicipio, unidadesPointerLayers, unidadesDeGlobo, cumpColor, statsDeUnidades, normEnt, unidadesGrupoFijo } from './map-unidades.js';
import { getJson } from './assets.js';
import { overlayPaint, FILL_OPACITY } from './map-theme.js';

const FILE = '/map/municipios.geojson';
const SEL_FILL = FILL_OPACITY;       // relleno del municipio que se mira (el elegido o el del centro)
const CHORO_FILL = FILL_OPACITY;   // colorimetría de todos los municipios del estado (antes de quedarse solo con el del centro)
const FONT = ['DIN Pro Medium', 'Arial Unicode MS Regular'];

let data = null;
let byCve = null;   // clave CVEGEO → feature completo (con su geometría)
let selCve = '';    // municipio elegido ('' = todo el estado)
let hooks = { onSelect() {}, onClear() {} };   // la ficha muestra los totales del municipio elegido

/** La ficha se engancha aquí: onSelect(totales) al elegir un municipio y onClear() al quitarlo. */
export function bindMunicipioHooks(next) { Object.assign(hooks, next || {}); }

/** Totales del municipio: suma de las unidades que caen dentro de su contorno. El cumplimiento es Σ importe ÷ Σ meta
 *  (solo de unidades con meta), igual que los grupos del mapa. */
function statsOf(f) {
  const inside = unidadesDeGlobo().filter((u) => u.geometry && pointInGeom(u.geometry.coordinates, f.geometry));
  return { cve: f.properties.cve, name: f.properties.nombre || '', ...statsDeUnidades(inside) };
}

function loadData() {
  if (!data) {
    data = getJson(FILE)
      .then((geo) => { byCve = new Map(geo.features.map((f) => [f.properties.cve, f])); return geo; });
    data.catch(() => { data = null; });
  }
  return data;
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const polysOf = (geom) => (geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates);

/** Cuánto se ven los municipios con el zoom actual: 0 fuera del estado, 1 entre el estado y el nivel unidad. */
function municipioShown(map) {
  const sel = map.__entSelected;
  if (!sel || sel.frameZoom == null) return 0;
  const z = map.getZoom();
  const acerca = clamp((z - sel.frameZoom) / 0.5);
  const llegaUnidad = 1 - clamp((z - 14.5) / 1);
  return acerca * llegaUnidad;
}

// caja [minX, minY, maxX, maxY] de cada geometría, calculada una vez
const boxes = new WeakMap();
function boxOf(geom) {
  if (!boxes.has(geom)) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const poly of polysOf(geom)) {
      for (const [x, y] of poly[0]) {
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
    }
    boxes.set(geom, box);
  }
  return boxes.get(geom);
}

function inRing(pt, ring) {
  let inside = false;
  for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) {
    const [xj, yj] = ring[j];
    const [xk, yk] = ring[k];
    if ((yj > pt[1]) !== (yk > pt[1]) && pt[0] < ((xk - xj) * (pt[1] - yj)) / (yk - yj) + xj) inside = !inside;
  }
  return inside;
}

/** ¿El punto [lon, lat] cae dentro del municipio? Los huecos (islas, enclaves) no cuentan. */
function pointInGeom(pt, geom) {
  const [x0, y0, x1, y1] = boxOf(geom);
  if (pt[0] < x0 || pt[0] > x1 || pt[1] < y0 || pt[1] > y1) return false;
  return polysOf(geom).some((poly) => inRing(pt, poly[0]) && !poly.slice(1).some((hole) => inRing(pt, hole)));
}

/** Quita el municipio elegido y vuelven todas las unidades del estado. */
// geometría del estado que se oculta mientras hay un municipio elegido (el municipio la reemplaza)
const ENT_LAYERS = ['ent-fill', 'ent-line', 'ent-hi', 'ent-label', 'focus-fill', 'focus-line'];

/** Oculta o devuelve la geometría del estado. Guarda la visibilidad previa para no encender lo que ya estaba apagado. */
function setStateGeom(map, hidden) {
  if (hidden) {
    map.__munPrevVis ||= {};
    for (const id of ENT_LAYERS) {
      if (!map.getLayer(id)) continue;
      map.__munPrevVis[id] ||= map.getLayoutProperty(id, 'visibility') || 'visible';
      map.setLayoutProperty(id, 'visibility', 'none');
    }
    return;
  }
  for (const id of ENT_LAYERS) {
    if (map.getLayer(id) && map.__munPrevVis?.[id]) map.setLayoutProperty(id, 'visibility', map.__munPrevVis[id]);
  }
  map.__munPrevVis = null;
}

/** Elige un municipio por su clave (lo usa el buscador). El estado debe estar elegido. */
export function selectMunicipioCve(map, cve) {
  if (!byCve?.has(cve)) return false;
  selectMunicipio(map, cve);
  return true;
}

/** Datos de municipios (geometría y propiedades), cargados una sola vez. */
export function municipiosData() { return loadData(); }

/** Encuadra el municipio elegido (como el estado). Devuelve false si no hay municipio elegido. */
export function frameMunicipio(map) {
  const f = selCve && byCve?.get(selCve);
  if (!f) return false;
  const [x0, y0, x1, y1] = boxOf(f.geometry);
  map.fitBounds([[x0, y0], [x1, y1]], { padding: 80, maxZoom: 15, duration: reducedMotion() ? 0 : 1200, pitch: 0, bearing: 0, essential: true });
  return true;
}

export function clearMunicipio(map) {
  const had = !!selCve;
  selCve = '';
  selFrame = null;
  setUnidadesMunicipio(null);
  if (map.getLayer('mun-hi')) map.setFilter('mun-hi', ['==', ['get', 'cve'], '']);
  if (map.getLayer('mun-sel')) { map.setFilter('mun-sel', ['==', ['get', 'cve'], '']); map.setPaintProperty('mun-sel', 'fill-opacity', 0); }
  if (had) {
    // vuelven todos los municipios del estado y la geometría del estado
    const filter = ['==', ['get', 'ent'], map.__munEnt || ''];
    for (const id of ['mun-fill', 'mun-line', 'mun-label']) if (map.getLayer(id)) map.setFilter(id, filter);
    setStateGeom(map, false);
    applyMunicipios(map);
    hooks.onClear();
  }
}

function selectMunicipio(map, cve, { fly = true } = {}) {
  const f = byCve?.get(cve);
  if (!f) return;
  selCve = cve;
  selFrame = frameZoomOf(map, f);
  const stats = statsOf(f);
  const color = cumpColor(stats.cump);
  hooks.onSelect(stats);
  setUnidadesMunicipio((u) => pointInGeom(u.geometry.coordinates, f.geometry));
  // el municipio elegido se colorea por el cumplimiento de sus unidades; los demás del estado siguen a la vista y se pueden
  // tocar para cambiar de municipio sin volver antes al estado (el polígono del estado se oculta: los municipios lo cubren)
  if (map.getLayer('mun-sel')) {
    map.setFilter('mun-sel', ['==', ['get', 'cve'], cve]);
    map.setPaintProperty('mun-sel', 'fill-color', color);
    map.setPaintProperty('mun-sel', 'fill-opacity', SEL_FILL * (1 - 0.85 * (map.__entStreet || 0)));
  }
  if (map.getLayer('mun-hi')) {
    map.setFilter('mun-hi', ['==', ['get', 'cve'], cve]);
    map.setPaintProperty('mun-hi', 'line-color', color);
  }
  setStateGeom(map, true);
  applyMunicipios(map);
  if (fly) frameMunicipio(map);
}

// Navegación con el zoom (pellizco, rueda o botones): se entra a un municipio al acercarse a medio nivel de su encuadre y se
// sale al alejarse un nivel por debajo de él. La diferencia entre los dos umbrales evita que un gesto pequeño entre y salga
const ENTER_BELOW = 0.5;
const LEAVE_BELOW = 1;
let selFrame = null;   // zoom del encuadre del municipio elegido

/** Zoom al que fitBounds encuadra el municipio (el mismo encuadre que frameMunicipio). */
function frameZoomOf(map, f) {
  const [x0, y0, x1, y1] = boxOf(f.geometry);
  return map.cameraForBounds([[x0, y0], [x1, y1]], { padding: 80, maxZoom: 15 })?.zoom ?? 15;
}

/** Municipio del estado elegido que contiene el punto [lng, lat] ('' si ninguno). */
function municipioAt(map, pt) {
  if (!byCve || !map.__munEnt) return '';
  for (const [cve, f] of byCve) {
    if (f.properties.ent === map.__munEnt && pointInGeom(pt, f.geometry)) return cve;
  }
  return '';
}

/**
 * Al terminar un gesto del usuario con un estado elegido (map-entidades.js): el municipio sigue al zoom y al centro de la vista.
 * Alejarse suelta el municipio; acercarse sobre otro lo elige, sin volar (el usuario ya puso la cámara donde quiere).
 * enter: false al alejar (solo se sale de niveles); fromBelow: se viene de una unidad, así que se entra con el umbral de salida
 * (de la unidad se pasa a su municipio, no directo al estado).
 */
export function followMunicipioZoom(map, pt, { enter = true, fromBelow = false } = {}) {
  if (!byCve || !map.__munEnt || unidadesGrupoFijo()) return;   // pausado con un filtro del buscador abierto
  const z = map.getZoom();
  const stateFrame = map.__entSelected?.frameZoom;
  const leaveAt = Math.max(selFrame != null ? selFrame - LEAVE_BELOW : -Infinity, stateFrame != null ? stateFrame + 0.25 : -Infinity);
  if (selCve && z < leaveAt) { clearMunicipio(map); return; }
  if (!enter && !fromBelow) return;
  const cve = municipioAt(map, pt);
  if (!cve || cve === selCve) return;
  if (z >= frameZoomOf(map, byCve.get(cve)) - (fromBelow ? LEAVE_BELOW : ENTER_BELOW)) selectMunicipio(map, cve, { fly: false });
}

// Contornos de detalle completo por estado (los originales sin simplificar, scripts/build-geometry-hd.mjs): al entrar a un
// estado se piden los suyos y reemplazan a los reducidos de municipios.geojson. Si no llegan, se quedan los reducidos.
const hdLoaded = new Set();   // CVE_ENT ya con detalle (o pidiéndose)

/** Pide el detalle de los municipios del estado y, al llegar, lo pone en la fuente y en la búsqueda por punto. */
function upgradeEntityToHd(map, ent) {
  if (!ent || !byCve) return;
  let cveEnt = '';
  for (const [cve, f] of byCve) if (f.properties.ent === ent) { cveEnt = cve.slice(0, 2); break; }
  if (!cveEnt || hdLoaded.has(cveEnt)) return;
  hdLoaded.add(cveEnt);
  getJson(`/map/municipios-hd/${cveEnt}.json`).then(async (hd) => {
    const geo = await loadData();
    let n = 0;
    // cada feature se reemplaza por uno con la geometría de detalle (byCve y la fuente del mapa apuntan al nuevo)
    geo.features = geo.features.map((f) => {
      const g = hd[f.properties.cve];
      if (!g) return f;
      n++;
      const next = { ...f, geometry: g };
      byCve.set(f.properties.cve, next);
      return next;
    });
    if (n && map.getSource('municipios')) map.getSource('municipios').setData(geo);
  }).catch((e) => {
    hdLoaded.delete(cveEnt);
    console.warn('[simi] contornos de detalle de los municipios: se usan los reducidos', e);
  });
}

/** Filtra los municipios al estado elegido ('' oculta todos) y quita cualquier municipio elegido. */
export function setMunicipiosEntity(map, ent) {
  map.__munEnt = ent || '';
  if (ent) loadData().then(() => upgradeEntityToHd(map, ent), () => {});
  if (ent) ensureMunicipios(map).then(() => scheduleChoropleth(map, ent), () => {});
  const filter = ['==', ['get', 'ent'], map.__munEnt];
  for (const id of ['mun-fill', 'mun-line', 'mun-label']) if (map.getLayer(id)) map.setFilter(id, filter);
  clearMunicipio(map);
  applyMunicipios(map);
}

function bindMunicipios(map) {
  if (map.__munBound) return;
  map.__munBound = true;
  const unitLayers = () => unidadesPointerLayers().filter((id) => map.getLayer(id));
  map.on('click', 'mun-fill', (e) => {
    if (municipioShown(map) < 0.5 || unidadesGrupoFijo()) return;
    if (map.queryRenderedFeatures(e.point, { layers: unitLayers() }).length) return;   // un pin gana al municipio
    const cve = e.features?.[0]?.properties?.cve;
    if (!cve) return;
    // tocar el municipio ya elegido no lo suelta: el toque alterna la ficha (map-entidades.js). Se sale de él tocando fuera,
    // alejando o con la flecha de la ficha. Antes: if (cve === selCve) clearMunicipio(map);
    if (cve !== selCve) selectMunicipio(map, cve);
  });
  // clic fuera de todos los municipios (sobre el estado o el mapa): se quita el municipio elegido y se vuelve al estado.
  // Si ese clic ya cerró una unidad (simiHandled, ficha de map-entidades.js), se sube un solo nivel: el municipio se queda
  map.on('click', (e) => {
    if (!selCve || e.simiHandled) return;
    if (map.queryRenderedFeatures(e.point, { layers: ['mun-fill'] }).length) return;
    e.simiHandled = true;
    clearMunicipio(map);
  });
  // alejar a mano hasta el nivel del estado suelta el municipio: lo decide followMunicipioZoom al terminar el gesto (no en
  // pleno pellizco: soltar el municipio refiltra las unidades y trababa el zoom)
  map.on('mouseenter', 'mun-fill', () => { if (municipioShown(map) >= 0.5) map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'mun-fill', () => { map.getCanvas().style.cursor = ''; });
}

/** Agrega la fuente y las capas la primera vez que hace falta; luego solo se filtran. */
export async function ensureMunicipios(map) {
  if (map.getSource('municipios')) return;
  const geo = await loadData();
  if (!map.getStyle() || map.getSource('municipios')) return;
  map.addSource('municipios', { type: 'geojson', data: geo, promoteId: 'cve' });   // id = cve: el color va por feature-state
  // bajo los pines de competencia (si ya existen) y, si no, bajo las unidades
  const before = map.getLayer('competencia-pins') ? 'competencia-pins'
    : map.getLayer('unidades-cl-0-r2') ? 'unidades-cl-0-r2' : undefined;
  const filter = ['==', ['get', 'ent'], map.__munEnt || ''];
  map.addLayer({
    id: 'mun-fill',
    type: 'fill',
    source: 'municipios',
    filter,
    paint: { ...overlayPaint()['mun-fill'], 'fill-opacity': 0 },
  }, before);
  map.addLayer({
    id: 'mun-line',
    type: 'line',
    source: 'municipios',
    filter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { ...overlayPaint()['mun-line'], 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 14, 1.6], 'line-opacity': 0 },
  }, before);
  map.addLayer({
    id: 'mun-sel',   // relleno del municipio elegido, coloreado por el cumplimiento de sus unidades
    type: 'fill',
    source: 'municipios',
    filter: ['==', ['get', 'cve'], selCve],
    paint: { 'fill-color': cumpColor(), 'fill-opacity': 0 },   // color al elegir: el del cumplimiento
  }, before);
  map.addLayer({
    id: 'mun-hi',
    type: 'line',
    source: 'municipios',
    filter: ['==', ['get', 'cve'], selCve],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': cumpColor(), 'line-width': 2.6, 'line-opacity': 0 },   // idem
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
      ...overlayPaint()['mun-label'],   // color y halo del modo (map-theme.js)
      'text-halo-width': 1.2,
      'text-opacity': 0,
    },
  }, before);
  bindMunicipios(map);
  applyMunicipios(map);
}

/** Opacidad de los municipios según el zoom. Se llama en cada movimiento del mapa. */
/** Cuánto se desvanecen relleno y contorno de los municipios: según el encuadre del municipio elegido o, sin él, del que
 *  queda al centro de la vista (map.__viewCenterPt lo deja map-entidades.js en cada cuadro). */
const munFrames = new Map();
function municipioFade(map) {
  let frame = selFrame;
  let cve = selCve;
  if (frame == null && map.__munEnt && map.__viewCenterPt) {
    cve = municipioAt(map, map.__viewCenterPt);
    if (cve) {
      if (!munFrames.has(cve)) munFrames.set(cve, frameZoomOf(map, byCve.get(cve)));
      frame = munFrames.get(cve);
    }
  }
  if (frame == null) return { cve: '', frame: null, fade: 0, lineFade: 0, othersFade: 0 };
  const z = map.getZoom();
  return {
    cve, frame,
    fade: clamp((z - frame) / 1.5),
    lineFade: clamp((z - frame - 1) / 1.5),
    othersFade: clamp(z - (frame - 1)),   // los demás municipios se van en el nivel antes de que el del centro llene la pantalla
  };
}

// ---- colorimetría por municipio ----
// Al entrar a un estado, cada municipio toma el color de cumplimiento de sus unidades (Σ importe ÷ Σ meta, como la ficha).
// Se calcula una vez por estado, en un momento libre (asigna cada unidad del estado a su municipio).
let choroEnt = '';                 // estado con colores ya puestos
const choroCves = new Set();       // municipios con feature-state de color
let choroTimer = 0;

function scheduleChoropleth(map, ent) {
  if (choroEnt === ent) return;
  if (window.cancelIdleCallback) cancelIdleCallback(choroTimer); else clearTimeout(choroTimer);
  const run = () => paintChoropleth(map, ent);
  choroTimer = window.requestIdleCallback ? requestIdleCallback(run, { timeout: 800 }) : setTimeout(run, 50);
}

function paintChoropleth(map, ent) {
  if (map.__munEnt !== ent || !byCve || !map.getSource('municipios')) return;
  if (!unidadesDeGlobo().length) { choroTimer = setTimeout(() => paintChoropleth(map, ent), 1000); return; }   // unidades aún cargando
  for (const cve of choroCves) { try { map.removeFeatureState({ source: 'municipios', id: cve }); } catch (e) { /* ya no está */ } }
  choroCves.clear();
  const muns = [...byCve.values()].filter((f) => f.properties.ent === ent);
  const key = normEnt(ent);
  const groups = new Map();
  for (const u of unidadesDeGlobo()) {
    if (!u.geometry || u.properties?.ent !== key) continue;
    const pt = u.geometry.coordinates;
    const f = muns.find((m) => pointInGeom(pt, m.geometry));
    if (!f) continue;
    const cve = f.properties.cve;
    if (!groups.has(cve)) groups.set(cve, []);
    groups.get(cve).push(u);
  }
  for (const [cve, list] of groups) {
    const st = statsDeUnidades(list);
    map.setFeatureState({ source: 'municipios', id: cve }, { color: cumpColor(st.cump), has: true });
    choroCves.add(cve);
  }
  choroEnt = ent;
  applyMunicipios(map);
}

let focusCve = '';   // municipio con feature-state mfocus (el elegido o el del centro)
let lastMunPaint = '';

export function applyMunicipios(map) {
  if (!map.getLayer('mun-fill')) return;
  const k = municipioShown(map);
  // Narrativa al acercar dentro de un estado (su relleno se desvanece en map-entidades.js, map.__entFade):
  //   1. conforme se va el color del estado, aparece la colorimetría de TODOS sus municipios
  //   2. un nivel antes de que el municipio del centro (o el elegido) llene la pantalla, los demás se apagan: solo él queda
  //      con su color
  //   3. al llenar la pantalla también él se desvanece (1.5 niveles) y el contorno un nivel después: el pin queda limpio
  // Al alejar, el mismo camino al revés.
  const m = municipioFade(map);
  const stateFade = map.__entFade || 0;
  if (m.cve !== focusCve) {
    if (focusCve) { try { map.setFeatureState({ source: 'municipios', id: focusCve }, { mfocus: false }); } catch (e) { /* */ } }
    if (m.cve) map.setFeatureState({ source: 'municipios', id: m.cve }, { mfocus: true });
    focusCve = m.cve;
  }
  const others = CHORO_FILL * k * stateFade * (1 - m.othersFade);
  const focus = SEL_FILL * k * Math.max(stateFade, selCve ? 1 : 0) * (1 - m.fade);
  const fillKey = others.toFixed(3) + '|' + focus.toFixed(3);
  if (fillKey !== lastMunPaint) {
    lastMunPaint = fillKey;
    map.setPaintProperty('mun-fill', 'fill-opacity', ['case',
      ['boolean', ['feature-state', 'mfocus'], false], Number(focus.toFixed(3)),
      ['boolean', ['feature-state', 'has'], false], Number(others.toFixed(3)),
      Number((others * 0.2).toFixed(3)),   // sin unidades: apenas una pista
    ]);
  }
  const { lineFade } = m;
  map.setPaintProperty('mun-sel', 'fill-opacity', 0);   // el color del elegido ya va en mun-fill (mfocus)
  // el municipio elegido se queda con su contorno a cualquier zoom (también al volver de la unidad al estado)
  map.setPaintProperty('mun-hi', 'line-opacity', Number((0.95 * (selCve ? 1 : k) * (1 - lineFade)).toFixed(3)));
  map.setPaintProperty('mun-line', 'line-opacity', Number((0.85 * k * (1 - lineFade)).toFixed(3)));
  map.setPaintProperty('mun-label', 'text-opacity', Number(Math.min(1, k * 1.5).toFixed(3)));
}
