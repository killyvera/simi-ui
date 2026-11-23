// exe-mode.js: modo ExE diagnósticos sobre el globo. Lo carga stage.js al primer clic en la pestaña ExE.
// Entrar: stage.js apaga las vistas normales (host.enter) y aquí se encienden las capas, la ficha y la leyenda de ExE.
// Salir: se quitan y stage.js restaura lo de antes (host.exit). Los datos vienen de /api/exe (exe-api.js).
// Niveles: país → estado → municipio. Vistas: en el país, estados o calor; en un estado o municipio, municipios, CP,
// unidad o calor (como los botones "Por municipios / Por CP / Por Unidad / Mapa de calor" de Digital Room).
import { exeQuery } from './exe-api.js';
import { getExe, setExe, onExe, exeFiltros } from './exe-state.js';
import { annotateEntities } from './exe-virality.js';
import { matchMunicipios, normalizeMunicipioKey } from './exe-muni-match.js';
import { buildUnidadIndex, unidadPoints, cpPoints, circleScale, circleSize, heatPoints, nearestPoint, pointInGeometry, HEAT_MAX_POINTS } from './exe-points.js';
import { getJson } from './assets.js';
import { showExeLayers, hideExeLayers, setExeEstados, selectExeEstado, bindExeLayerHooks, exeEstadoNombre,
  setExeMunicipios, selectExeMunicipio, exeMunFeatures, setExeViz, selectExePoint } from './exe-layers.js';
import { createExeCard } from './exe-card.js';
import { createExeLegend } from './exe-legend.js';

const VIZ_PAIS = [['estados', 'Estados', 'map-2'], ['calor', 'Calor', 'flame']];
const VIZ_ESTADO = [['municipios', 'Municipios', 'map-2'], ['cp', 'CP', 'mail'], ['unidad', 'Unidad', 'building-store'], ['calor', 'Calor', 'flame']];
const LEGEND = { estados: 'Casos por estado', municipios: 'Casos por municipio', cp: 'Casos por código postal', unidad: 'Casos por unidad', calor: 'Mapa de calor' };

let host = null, card = null, legend = null;
let annotated = [];   // casos por estado del diagnóstico, anotados con viralidad
let munis = { estado: null, rows: [], byCve: new Map(), cveOf: new Map(), status: '' };   // municipios del estado elegido
let points = { viz: null, list: [] };   // puntos de la vista actual (CP, unidad o calor)
let punto = null;                        // punto elegido (su ficha)
let unidadIdx = null;
let leaving = false;   // exit() en curso: los cambios de nivel que hace no repintan
let seq = 0, munSeq = 0, ptSeq = 0, detSeq = 0;   // la respuesta de una consulta vieja no pisa la de una nueva
const RANGOS_EDAD = ['0-17', '18-25', '26-35', '36-50', '50+'];
const SEXO_LABEL = { MUJER: 'Mujer', HOMBRE: 'Hombre', INTERSEXUAL: 'Intersexual' };
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// en celular la ficha es un panel abajo (hasta 48 % del alto, exe.css): el encuadre deja ese espacio libre
const padding = () => (innerWidth <= 760
  ? { top: 150, bottom: Math.round(Math.min(innerHeight * 0.48, 460)) + 24, left: 24, right: 24 }
  : { top: 72, bottom: 120, left: 340, right: 380 });
const tab = () => host?.globe?.querySelector('.exe-tab');
const byCasos = (a, b) => b._viralidad.casos - a._viralidad.casos;
const vizNow = (s = getExe()) => (s.estado ? s.geoViz : s.paisViz);
const isChoro = (v) => v === 'estados' || v === 'municipios';

function errText(e) {
  if (e && e.status === 503) return 'ExE no está configurado en el servidor (N8N_EXE_URL).';
  if (e && e.status === 504) return 'La consulta tardó demasiado. Intenta de nuevo.';
  return 'No se pudieron cargar los datos de ExE.';
}

/** Sube un nivel: punto → municipio → estado → país. Devuelve false si ya está en el país. */
function up() {
  const s = getExe();
  if (punto) { setPunto(null); return true; }
  if (s.municipio) { setExe({ municipio: null }); return true; }
  if (s.estado) { setExe({ estado: null }); return true; }
  return false;
}

function setPunto(p) {
  punto = p;
  selectExePoint(host.map, p ? p.key : null);
  paintCard();
  loadDetalle();
}

/**
 * Perfil y medicamento del diagnóstico en el alcance (país o estado), como el panel del modal ExE: edades (cruzadas con el
 * sexo elegido), sexo (cruzado con la edad), tratamientos, unidades que atendieron y ventas nacionales del producto principal.
 * En municipio o punto no aplica (el legado lo calculaba por estado o país).
 */
async function loadDetalle() {
  const s = getExe();
  const my = ++detSeq;
  if (s.municipio || punto || !s.diagnostico) { card.setDetalle(null); return; }
  card.setDetalle({ loading: true });
  const base = { diagnostico: s.diagnostico, estado: s.estado, periodo: s.periodo };
  const filtrado = !!(s.sexo || s.rangoEdad);
  const safe = (p) => p.catch(() => null);
  const [edades, sexos, trats, unidades, filtrados] = await Promise.all([
    safe(exeQuery('edades', { ...base, sexo: s.sexo })),
    safe(exeQuery('sexo', { ...base, rango_edad: s.rangoEdad })),
    safe(exeQuery('tratamientos', base)),
    safe(exeQuery('detalleUnidades', base)),
    filtrado ? safe(exeQuery('casosFiltrados', { ...base, sexo: s.sexo, rango_edad: s.rangoEdad })) : Promise.resolve(null),
  ]);
  if (my !== detSeq) return;
  const byEdad = new Map((edades || []).map((r) => [r.rango_edad, Number(r.total) || 0]));
  const d = {
    periodo: s.periodo, sexo: s.sexo, rangoEdad: s.rangoEdad, filtrado,
    edades: edades ? RANGOS_EDAD.filter((k) => byEdad.has(k)).map((k) => ({ valor: k, label: k === '50+' ? '50 o más' : k.replace('-', ' a '), total: byEdad.get(k) })) : [],
    sexos: (sexos || []).map((r) => ({ valor: r.sexopaciente, label: SEXO_LABEL[r.sexopaciente] || r.sexopaciente, total: Number(r.total) || 0 })).filter((x) => x.valor),
    tratamientos: trats || [],
    unidades: unidades?.[0]?.total_unidades,
    casosFiltrados: filtrados?.[0]?.total_casos,
    error: !edades && !sexos && !trats ? 'No se pudo cargar el perfil del diagnóstico.' : '',
  };
  const principal = d.tratamientos[0]?.tratamiento;
  card.setDetalle({ ...d, ventas: principal ? undefined : null });
  if (!principal) return;
  let ventas;
  try { ventas = (await exeQuery('ventasProductoPrincipal', { tratamiento: principal, periodo: s.periodo, pais: 'MEXICO' }))[0] || {}; }
  catch (e) { ventas = { error: true }; }
  if (my === detSeq) card.setDetalle({ ...d, ventas });
}

function build() {
  if (card) return;
  card = createExeCard({
    onDiag: (d) => setExe({ diagnostico: d }),
    onDiagStep(step) {
      const { diagnosticos, diagnostico } = getExe();
      if (!diagnosticos.length) return;
      const i = diagnosticos.findIndex((d) => d.diagnostico === diagnostico);
      const next = diagnosticos[(Math.max(0, i) + step + diagnosticos.length) % diagnosticos.length];
      setExe({ diagnostico: next.diagnostico });
    },
    onSearch: (term) => exeQuery('diagnosticosSearch', { term, estado: getExe().estado, periodo: getExe().periodo }),
    onFiltro: (patch) => setExe(patch),
    onEstado: (nombre) => setExe({ estado: nombre }),
    onMunicipio: (cve) => pickMunicipio(cve),
    onViz: (v) => setExe(getExe().estado ? { geoViz: v } : { paisViz: v }),
    onBack: () => up(),
    onGo(level) {
      if (level === 'pais') { punto = null; setExe({ estado: null }); }
      else if (level === 'estado') { punto = null; if (getExe().municipio) setExe({ municipio: null }); else setPunto(null); }
      else setPunto(null);
    },
    onZoom: (dir) => host.map[dir > 0 ? 'zoomIn' : 'zoomOut']({ duration: reducedMotion() ? 0 : 450 }),
    onFrame: () => frame(),
  });
  legend = createExeLegend();
  host.globe.append(card.el, legend.el);
  bindExeLayerHooks({
    onPick: (nombre) => {
      const s = getExe();
      if (punto) { setPunto(null); return; }
      if (s.estado && s.estado === nombre) { if (s.municipio) setExe({ municipio: null }); return; }
      setExe({ estado: nombre });
    },
    onPickMunicipio: (cve) => { if (punto) { setPunto(null); return; } pickMunicipio(cve); },
    onPickPoint: (key) => { const p = points.list.find((x) => x.key === key); if (p) setPunto(p); },
    onHeatClick: (lngLat) => {
      const p = nearestPoint(points.list, lngLat.lng, lngLat.lat);
      if (p) setPunto(p);
      return !!p;
    },
    onEmpty: () => up(),
  });
  onExe((s, changed) => {
    if (!host?.inExe() || leaving) return;
    const datos = changed.some((k) => ['diagnostico', 'periodo', 'sexo', 'rangoEdad'].includes(k));
    const nivel = changed.includes('estado') || changed.includes('municipio');
    const vizCambio = changed.includes(s.estado ? 'geoViz' : 'paisViz');
    if (datos || nivel || vizCambio) punto = null;
    if (changed.includes('estado') && s.municipio) { setExe({ municipio: null }); }   // otro estado: el municipio se suelta
    if (changed.includes('periodo') || changed.includes('estado')) loadDiagnosticos();
    if (datos) loadEstados();
    else if (nivel) { focus(); paintCard(); }
    if (changed.includes('estado') || (datos && s.estado)) loadMunicipios();
    if (datos || nivel || vizCambio) loadPoints();
    if (datos || nivel) loadDetalle();
    if (changed.includes('diagnostico')) card.setDiagnostico(s.diagnostico);
    if (changed.includes('sexo') || changed.includes('rangoEdad')) card.setFiltros(s);
    if (nivel || vizCambio) paintViz();
  });
}

function paintViz() {
  const s = getExe();
  const v = vizNow(s);
  card.setViz(s.estado ? VIZ_ESTADO : VIZ_PAIS, v);
  legend.setTitle(LEGEND[v]);
  legend.setMode(v === 'calor' ? 'calor' : 'matriz');
}

function pickMunicipio(cve) {
  const f = exeMunFeatures().find((x) => x.properties.cve === cve);
  if (!f) return;
  const r = munis.byCve.get(cve);
  setExe({ municipio: { cve, nombre: f.properties.nombre, sql: r?.municipioinegi || f.properties.nombre } });
}

function frame() {
  const s = getExe();
  const box = (s.municipio && selectExeMunicipio(host.map, s.municipio.cve)) || (s.estado ? selectExeEstado(host.map, s.estado) : null);
  if (box) host.map.fitBounds(box, { padding: padding(), maxZoom: 10.5, duration: reducedMotion() ? 0 : 1300, pitch: 0, bearing: 0, essential: true });
  else host.frameCountry();
}

function focus() {
  const s = getExe();
  selectExeEstado(host.map, s.estado);
  selectExeMunicipio(host.map, s.municipio?.cve || null);
  frame();
}

function paintCard() {
  const s = getExe();
  const { estado, municipio, periodo } = s;
  const v = vizNow(s);
  const estadoNombre = estado ? exeEstadoNombre(estado) : '';
  if (punto) {
    const sorted = [...points.list].sort((a, b) => b.total - a.total);
    const path = [{ go: 'pais', label: 'México' }];
    if (estado) path.push({ go: 'estado', label: estadoNombre });
    if (municipio) path.push({ go: 'municipio', label: municipio.nombre });
    card.showPunto({ periodo, punto, path, rank: sorted.indexOf(punto) + 1, of: sorted.length, diagnostico: s.diagnostico });
    return;
  }
  if (!estado) {
    card.showPais({ periodo, annotated });
    if (isChoro(v)) legend.setScale(annotated[0]?._viralidad.scale);
    return;
  }
  const sorted = [...annotated].sort(byCasos);
  const i = sorted.findIndex((r) => r.estadoinegi === estado);
  const ready = munis.estado === estado;
  const munRows = ready ? [...munis.rows].sort(byCasos) : [];
  if (ready && munRows.length && isChoro(v)) legend.setScale(munRows[0]._viralidad.scale);
  if (municipio) {
    const r = munis.byCve.get(municipio.cve);
    const k = r ? munRows.indexOf(r) : -1;
    card.showMunicipio({ periodo, nombre: municipio.nombre, estadoNombre, row: r, rank: k + 1, of: munRows.length, estadoCasos: sorted[i]?._viralidad.casos });
    return;
  }
  card.showEstado({
    periodo, nombre: estadoNombre, row: sorted[i], rank: i + 1, of: sorted.length,
    munis: munRows.slice(0, 8).map((r) => ({ cve: munis.cveOf.get(r) || null, nombre: r.municipioinegi, casos: r._viralidad.casos, risk: r._viralidad.risk })),
    munisStatus: ready ? munis.status : 'Cargando municipios…',
  });
}

/**
 * Precalienta ExE en segundo plano (warmup.js, tras la carga inicial): pide las mismas consultas con que abre la pestaña
 * (periodos, top de diagnósticos y casos por estado) para que queden en la caché de exe-api.js. No toca la pantalla ni el estado.
 */
export async function prewarmExe() {
  const [max, cat] = await Promise.all([
    exeQuery('periodosMvMax').catch(() => []),
    exeQuery('periodosCatalogo').catch(() => []),
  ]);
  const periodos = [...new Set([...max, ...cat].map((r) => Number(r.periodo)).filter((p) => p > 0))].sort((a, b) => b - a);
  const periodo = getExe().periodo || Number(max[0]?.periodo) || periodos[0] || null;
  if (!periodo) return;
  const rows = await exeQuery('diagnosticosList', { estado: getExe().estado, periodo }).catch(() => []);
  const diagnostico = getExe().diagnostico || rows[0]?.diagnostico;
  if (!diagnostico) return;
  // mismos parámetros que loadEstados con el periodo ya fijado (exeFiltros lee el periodo del estado de ExE)
  await exeQuery('estadosVirality', { diagnostico, ...exeFiltros(), periodo }).catch(() => {});
}

/** Periodos del selector y el último con datos (el que se usa al entrar). */
async function loadPeriodos() {
  const [max, cat] = await Promise.all([
    exeQuery('periodosMvMax').catch(() => []),
    exeQuery('periodosCatalogo').catch(() => []),
  ]);
  const periodos = [...new Set([...max, ...cat].map((r) => Number(r.periodo)).filter((p) => p > 0))].sort((a, b) => b - a);
  const periodo = getExe().periodo || Number(max[0]?.periodo) || periodos[0] || null;
  setExe({ periodos });
  card.setPeriodos(periodos, periodo);
  return periodo;
}

/** Top de diagnósticos del alcance (país o estado): lista del buscador y anterior / siguiente. */
async function loadDiagnosticos() {
  const { estado, periodo } = getExe();
  try {
    const rows = await exeQuery('diagnosticosList', { estado, periodo });
    if (getExe().estado !== estado || getExe().periodo !== periodo) return;
    setExe({ diagnosticos: rows });
    card.setTop(rows);
    if (!getExe().diagnostico && rows[0]) setExe({ diagnostico: rows[0].diagnostico });
  } catch (e) {
    card.status(errText(e), 'error');
  }
}

/** Casos por estado del diagnóstico (con los filtros): colorea la coropleta y pinta la ficha. */
async function loadEstados() {
  const s = getExe();
  if (!s.diagnostico) return;
  const my = ++seq;
  card.status('Cargando casos…', 'busy');
  legend.setStatus('Cargando…');
  try {
    const rows = await exeQuery('estadosVirality', { diagnostico: s.diagnostico, ...exeFiltros() });
    if (my !== seq) return;
    annotated = annotateEntities(rows.map((r) => ({ ...r, nombre: exeEstadoNombre(r.estadoinegi) })), 'casos', 'nombre');
    setExeEstados(host.map, annotated);
    card.status('');
    focus();
    paintCard();
  } catch (e) {
    if (my !== seq) return;
    card.status(errText(e), 'error');
    legend.setStatus('Sin datos');
  }
}

/** Municipios del estado elegido: casos por municipio, viralidad entre ellos y unión con sus polígonos. */
async function loadMunicipios() {
  const s = getExe();
  const my = ++munSeq;
  if (!s.estado || !s.diagnostico) {
    munis = { estado: null, rows: [], byCve: new Map(), cveOf: new Map(), status: '' };
    await setExeMunicipios(host.map, null);
    return;
  }
  const features = await setExeMunicipios(host.map, s.estado, null);   // polígonos en gris mientras llegan los casos
  try {
    const rows = await exeQuery('municipiosMap', { estado: s.estado, diagnostico: s.diagnostico, ...exeFiltros() });
    if (my !== munSeq) return;
    const ann = annotateEntities(rows.map((r) => ({ ...r, casos: Number(r.total) || 0 })).filter((r) => r.casos > 0 && r.municipioinegi), 'casos', 'municipioinegi');
    const byCve = matchMunicipios(features, ann, s.estado);
    const cveOf = new Map([...byCve].map(([cve, r]) => [r, cve]));
    const sinPoligono = ann.filter((r) => !cveOf.has(r)).length;
    munis = { estado: s.estado, rows: ann, byCve, cveOf,
      status: sinPoligono ? `${sinPoligono} municipio${sinPoligono > 1 ? 's' : ''} de la base sin polígono en el mapa.` : '' };
    await setExeMunicipios(host.map, s.estado, byCve);
    if (getExe().municipio) selectExeMunicipio(host.map, getExe().municipio.cve);
    if (!punto) paintCard();
  } catch (e) {
    if (my !== munSeq) return;
    munis = { estado: s.estado, rows: [], byCve: new Map(), cveOf: new Map(), status: errText(e) };
    if (!punto) paintCard();
  }
}

async function unidades() {
  if (!unidadIdx) unidadIdx = buildUnidadIndex((await getJson('/map/unidades.geojson')).features);
  return unidadIdx;
}

/**
 * Puntos de la vista: por CP o por unidad (círculos con la matriz de viralidad entre los puntos) o calor (CP ubicados por sus
 * farmacias). Con municipio elegido el servidor filtra por municipio; si el municipio se llama como su estado, el filtro SQL no
 * aplica y los puntos se recortan aquí con su polígono (como el legado).
 */
async function loadPoints() {
  const s = getExe();
  const v = vizNow(s);
  const my = ++ptSeq;
  if (isChoro(v) || !s.diagnostico) { points = { viz: v, list: [] }; setExeViz(host.map, 'choro'); return; }
  legend.setStatus('Cargando…');
  try {
    const idx = await unidades();
    const base = { estado: s.estado, diagnostico: s.diagnostico, municipio: s.municipio?.sql, ...exeFiltros() };
    const rows = v === 'unidad'
      ? await exeQuery('incidenciasUnidad', base)
      : await exeQuery('incidenciasCpUnidad', v === 'calor' ? { ...base, modo: 'heatmap' } : base);
    if (my !== ptSeq) return;
    let list = v === 'unidad' ? unidadPoints(rows, idx) : cpPoints(rows, idx);
    const homonimo = s.municipio && normalizeMunicipioKey(s.municipio.sql) === normalizeMunicipioKey(s.estado);
    if (homonimo) {
      const f = exeMunFeatures().find((x) => x.properties.cve === s.municipio.cve);
      if (f) list = list.filter((p) => pointInGeometry(p.lng, p.lat, f.geometry));
    }
    if (v === 'calor') {
      list = heatPoints(list, s.estado ? HEAT_MAX_POINTS.estado : HEAT_MAX_POINTS.pais);
      // los puntos del calor también se anotan: su ficha muestra la escala igual que un CP
      list = annotateEntities(list.map((p) => ({ ...p, casos: p.total })), 'casos', 'label');
      setExeViz(host.map, 'heat', { points: list, scope: s.estado ? 'estado' : 'pais' });
      legend.setStatus(`${list.length.toLocaleString('es-MX')} CP con casos`);
    } else {
      const ann = annotateEntities(list.map((p) => ({ ...p, casos: p.total })), 'casos', 'label');
      const sc = circleScale(ann);
      list = ann.map((p) => ({ ...p, _s: circleSize(p.total, sc) }));
      setExeViz(host.map, 'points', { points: list, mode: v });
      legend.setScale(list[0]?._viralidad.scale);
    }
    points = { viz: v, list };
    if (!list.length) card.status(v === 'unidad' ? 'Sin unidades con casos en esta vista.' : 'Sin códigos postales con casos en esta vista.');
    else if (!punto) paintCard();
  } catch (e) {
    if (my !== ptSeq) return;
    points = { viz: v, list: [] };
    setExeViz(host.map, 'choro');
    card.status(errText(e), 'error');
    legend.setStatus('Sin datos');
  }
}

async function enter() {
  host.enter();
  build();
  tab()?.classList.add('on');
  tab()?.setAttribute('aria-pressed', 'true');
  card.show(true);
  legend.show(true);
  card.setDiagnostico(getExe().diagnostico);
  card.setFiltros(getExe());
  paintViz();
  card.status('Cargando ExE…', 'busy');
  try {
    await showExeLayers(host.map);
    const periodo = await loadPeriodos();
    // la primera vez, fijar el periodo dispara la carga (onExe); al volver a entrar se repinta con lo que ya había (caché)
    if (getExe().periodo !== periodo) setExe({ periodo });
    else { await loadDiagnosticos(); await loadEstados(); loadPoints(); loadDetalle(); }
  } catch (e) {
    card.status(errText(e), 'error');
  }
}

function exit() {
  seq++; munSeq++; ptSeq++; detSeq++;
  hideExeLayers(host.map);
  card?.show(false);
  legend?.show(false);
  tab()?.classList.remove('on');
  tab()?.setAttribute('aria-pressed', 'false');
  munis = { estado: null, rows: [], byCve: new Map(), cveOf: new Map(), status: '' };
  points = { viz: null, list: [] };
  punto = null;
  // al salir desde un estado, soltar el nivel no debe repintar (ni volver a mostrar) la ficha ExE encima de la de ventas
  leaving = true;
  try { setExe({ estado: null, municipio: null }); } finally { leaving = false; }
  selectExeEstado(host.map, null);
  selectExeMunicipio(host.map, null);
  setExeMunicipios(host.map, null);   // lo que hacia el repintado al soltar el estado: fuera los municipios del estado
  host.exit();
}

/** Pestaña ExE: entra o sale del modo. */
export async function toggleExeMode(h) {
  host = h;
  if (host.inExe()) exit(); else await enter();
}

/** Escape dentro de ExE: cierra el buscador de diagnósticos, sube un nivel o sale del modo. */
export function exeEscape() {
  if (!host?.inExe()) return;
  const pop = card?.el.querySelector('.exe-diag-pop');
  if (pop && !pop.hidden) { pop.hidden = true; return; }
  if (!up()) exit();
}
