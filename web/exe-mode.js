// exe-mode.js: modo ExE diagnósticos sobre el globo. Lo carga stage.js al primer clic en la pestaña ExE.
// Entrar: stage.js apaga las vistas normales (host.enter) y aquí se encienden las capas, la ficha y la leyenda de ExE.
// Salir: se quitan y stage.js restaura lo de antes (host.exit). Los datos vienen de /api/exe (exe-api.js).
import { exeQuery } from './exe-api.js';
import { getExe, setExe, onExe, exeFiltros } from './exe-state.js';
import { annotateEntities } from './exe-virality.js';
import { showExeLayers, hideExeLayers, setExeEstados, selectExeEstado, bindExeLayerHooks, exeEstadoNombre } from './exe-layers.js';
import { createExeCard } from './exe-card.js';
import { createExeLegend } from './exe-legend.js';

let host = null, card = null, legend = null;
let annotated = [];   // casos por estado del diagnóstico, anotados con viralidad
let seq = 0;          // la respuesta de una consulta vieja no pisa la de una nueva
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const padding = () => (innerWidth < 760 ? { top: 112, bottom: 160, left: 24, right: 24 } : { top: 72, bottom: 120, left: 340, right: 380 });
const tab = () => host?.globe?.querySelector('.exe-tab');

function errText(e) {
  if (e && e.status === 503) return 'ExE no está configurado en el servidor (N8N_EXE_URL).';
  if (e && e.status === 504) return 'La consulta tardó demasiado. Intenta de nuevo.';
  return 'No se pudieron cargar los datos de ExE.';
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
    onBack: () => setExe({ estado: null }),
    onZoom: (dir) => host.map[dir > 0 ? 'zoomIn' : 'zoomOut']({ duration: reducedMotion() ? 0 : 450 }),
    onFrame: () => frame(),
  });
  legend = createExeLegend();
  host.globe.append(card.el, legend.el);
  bindExeLayerHooks({
    onPick: (nombre) => setExe({ estado: nombre }),
    onEmpty: () => { if (getExe().estado) setExe({ estado: null }); },
  });
  onExe((s, changed) => {
    if (!host?.inExe()) return;
    if (changed.includes('periodo') || changed.includes('estado')) loadDiagnosticos();
    if (changed.some((k) => ['diagnostico', 'periodo', 'sexo', 'rangoEdad'].includes(k))) loadEstados();
    else if (changed.includes('estado')) { focusEstado(); paintCard(); }
    if (changed.includes('diagnostico')) card.setDiagnostico(s.diagnostico);
    if (changed.includes('sexo') || changed.includes('rangoEdad')) card.setFiltros(s);
  });
}

function frame() {
  const box = getExe().estado ? selectExeEstado(host.map, getExe().estado) : null;
  if (box) host.map.fitBounds(box, { padding: padding(), duration: reducedMotion() ? 0 : 1300, pitch: 0, bearing: 0, essential: true });
  else host.frameCountry();
}

function focusEstado() {
  selectExeEstado(host.map, getExe().estado);
  frame();
}

function paintCard() {
  const { estado, periodo } = getExe();
  if (!estado) { card.showPais({ periodo, annotated }); return; }
  const sorted = [...annotated].sort((a, b) => b._viralidad.casos - a._viralidad.casos);
  const i = sorted.findIndex((r) => r.estadoinegi === estado);
  card.showEstado({ periodo, nombre: exeEstadoNombre(estado), row: sorted[i], rank: i + 1, of: sorted.length });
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
    legend.setScale(annotated[0]?._viralidad.scale);
    card.status('');
    focusEstado();
    paintCard();
  } catch (e) {
    if (my !== seq) return;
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
  seq++;
  hideExeLayers(host.map);
  card?.show(false);
  legend?.show(false);
  tab()?.classList.remove('on');
  tab()?.setAttribute('aria-pressed', 'false');
  setExe({ estado: null, municipio: null });
  host.exit();
}

/** Pestaña ExE: entra o sale del modo. */
export async function toggleExeMode(h) {
  host = h;
  if (host.inExe()) exit(); else await enter();
}

/** Escape dentro de ExE: cierra el buscador de diagnósticos, sube del estado al país o sale del modo. */
export function exeEscape() {
  if (!host?.inExe()) return;
  const pop = card?.el.querySelector('.exe-diag-pop');
  if (pop && !pop.hidden) { pop.hidden = true; return; }
  if (getExe().estado) { setExe({ estado: null }); return; }
  exit();
}
