// exe-mode.js: modo ExE diagnósticos sobre el globo. Lo carga stage.js al primer clic en la pestaña ExE.
// Entrar: stage.js apaga las vistas normales (host.enter) y aquí se encienden las capas, la ficha y la leyenda de ExE.
// Salir: se quitan y stage.js restaura lo de antes (host.exit). Los datos vienen de /api/exe (exe-api.js).
// Niveles: país (coropleta de estados) → estado (sus municipios coloreados) → municipio.
import { exeQuery } from './exe-api.js';
import { getExe, setExe, onExe, exeFiltros } from './exe-state.js';
import { annotateEntities } from './exe-virality.js';
import { matchMunicipios } from './exe-muni-match.js';
import { showExeLayers, hideExeLayers, setExeEstados, selectExeEstado, bindExeLayerHooks, exeEstadoNombre,
  setExeMunicipios, selectExeMunicipio, exeMunFeatures } from './exe-layers.js';
import { createExeCard } from './exe-card.js';
import { createExeLegend } from './exe-legend.js';

let host = null, card = null, legend = null;
let annotated = [];   // casos por estado del diagnóstico, anotados con viralidad
let munis = { estado: null, rows: [], byCve: new Map(), cveOf: new Map(), status: '' };   // municipios del estado elegido
let seq = 0, munSeq = 0;   // la respuesta de una consulta vieja no pisa la de una nueva
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const padding = () => (innerWidth < 760 ? { top: 112, bottom: 160, left: 24, right: 24 } : { top: 72, bottom: 120, left: 340, right: 380 });
const tab = () => host?.globe?.querySelector('.exe-tab');
const byCasos = (a, b) => b._viralidad.casos - a._viralidad.casos;

function errText(e) {
  if (e && e.status === 503) return 'ExE no está configurado en el servidor (N8N_EXE_URL).';
  if (e && e.status === 504) return 'La consulta tardó demasiado. Intenta de nuevo.';
  return 'No se pudieron cargar los datos de ExE.';
}

/** Sube un nivel: municipio → estado → país. Devuelve false si ya está en el país. */
function up() {
  const s = getExe();
  if (s.municipio) { setExe({ municipio: null }); return true; }
  if (s.estado) { setExe({ estado: null }); return true; }
  return false;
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
    onBack: () => up(),
    onGo: (level) => { if (level === 'pais') setExe({ estado: null }); else setExe({ municipio: null }); },
    onZoom: (dir) => host.map[dir > 0 ? 'zoomIn' : 'zoomOut']({ duration: reducedMotion() ? 0 : 450 }),
    onFrame: () => frame(),
  });
  legend = createExeLegend();
  host.globe.append(card.el, legend.el);
  bindExeLayerHooks({
    onPick: (nombre) => {
      const s = getExe();
      if (s.estado && s.estado === nombre) { if (s.municipio) setExe({ municipio: null }); return; }
      setExe({ estado: nombre });
    },
    onPickMunicipio: (cve) => pickMunicipio(cve),
    onEmpty: () => up(),
  });
  onExe((s, changed) => {
    if (!host?.inExe()) return;
    const datos = changed.some((k) => ['diagnostico', 'periodo', 'sexo', 'rangoEdad'].includes(k));
    if (changed.includes('estado') && s.municipio) { setExe({ municipio: null }); }   // otro estado: el municipio se suelta
    if (changed.includes('periodo') || changed.includes('estado')) loadDiagnosticos();
    if (datos) loadEstados();
    else if (changed.includes('estado')) { focus(); paintCard(); }
    if (changed.includes('estado') || (datos && s.estado)) loadMunicipios();
    if (changed.includes('municipio') && !changed.includes('estado')) { focus(); paintCard(); }
    if (changed.includes('diagnostico')) card.setDiagnostico(s.diagnostico);
    if (changed.includes('sexo') || changed.includes('rangoEdad')) card.setFiltros(s);
    legend.setTitle(s.estado ? 'Casos por municipio' : 'Casos por estado');
  });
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
  const { estado, municipio, periodo } = getExe();
  if (!estado) { card.showPais({ periodo, annotated }); legend.setScale(annotated[0]?._viralidad.scale); return; }
  const sorted = [...annotated].sort(byCasos);
  const i = sorted.findIndex((r) => r.estadoinegi === estado);
  const estadoNombre = exeEstadoNombre(estado);
  const ready = munis.estado === estado;
  const munRows = ready ? [...munis.rows].sort(byCasos) : [];
  if (ready && munRows.length) legend.setScale(munRows[0]._viralidad.scale);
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
    paintCard();
  } catch (e) {
    if (my !== munSeq) return;
    munis = { estado: s.estado, rows: [], byCve: new Map(), cveOf: new Map(), status: errText(e) };
    paintCard();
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
  card.status('Cargando ExE…', 'busy');
  await showExeLayers(host.map);
  try {
    const periodo = await loadPeriodos();
    // la primera vez, fijar el periodo dispara la carga (onExe); al volver a entrar se repinta con lo que ya había (caché)
    if (getExe().periodo !== periodo) setExe({ periodo });
    else { await loadDiagnosticos(); await loadEstados(); }
  } catch (e) {
    card.status(errText(e), 'error');
  }
}

function exit() {
  seq++; munSeq++;
  hideExeLayers(host.map);
  card?.show(false);
  legend?.show(false);
  tab()?.classList.remove('on');
  tab()?.setAttribute('aria-pressed', 'false');
  munis = { estado: null, rows: [], byCve: new Map(), cveOf: new Map(), status: '' };
  setExe({ estado: null, municipio: null });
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
