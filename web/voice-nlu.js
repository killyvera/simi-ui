// voice-nlu.js: Simi entiende órdenes para el mapa ("simi, muéstrame edomex") con NLP.js (v4, desde el CDN, sin compilar).
//   1. Al primer uso se entrena en el navegador (~10 ms): las frases de voice-nlu-corpus.js por intención, y como entidades los
//      estados y países de los datos del mapa con sus apodos (edomex, cdmx, nl…).
//   2. Solo dentro del mapa: su botón de micrófono (attachMapMic, abajo a la derecha junto a Simi) escucha UNA frase en es-MX y la
//      clasifica: intención + entidades. Fuera del mapa no se escucha ni se atiende nada (el chat y el modo Voz siguen igual).
//   3. Lo que se nombra se resuelve con el índice del buscador del mapa (map-buscador.js, tolera errores): estado, municipio,
//      ciudad, unidad, razón social o contacto, y se ejecuta con las mismas acciones que el buscador (stage.js mapControl),
//      con su vuelo suave. La ficha del resultado se muestra.
// Prueba en la consola: simiNlu('muéstrame jalisco') → lo que entendió, sin mover el mapa; con el mapa abierto,
// simiMapa('muéstrame jalisco') la ejecuta como si se dictara.
import { INTENTS, ESTADO_ALIAS, PAIS_ALIAS, FILLER } from './voice-nlu-corpus.js';
import { getJson } from './assets.js';
import { buscar } from './map-buscador.js';
import { mapControl } from './stage.js';
import { sayWithClip, preloadClips, stopClip } from './voice-clips.js';

const NLP_VERSION = '4.26.1';
const nlpModule = (name) => import(`https://cdn.jsdelivr.net/npm/@nlpjs/${name}@${NLP_VERSION}/+esm`);
const MIN_SCORE = 0.6;   // por debajo, no es una orden del mapa (va al chat)

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const FILLER_SET = new Set(FILLER.map(norm));

let modelP = null;
/** Carga NLP.js y entrena (una vez; las siguientes llamadas reutilizan el modelo). */
export function loadNlu() {
  if (!modelP) modelP = train().catch((e) => { modelP = null; throw e; });
  return modelP;
}

async function train() {
  const t0 = performance.now();
  const [{ containerBootstrap }, { Nlp }, { LangEs }, ent, paises] = await Promise.all([
    nlpModule('core'), nlpModule('nlp'), nlpModule('lang-es'),
    getJson('/map/entidades.geojson'), getJson('/map/paises.json'),
  ]);
  const container = await containerBootstrap();
  container.use(Nlp);
  container.use(LangEs);
  const nlp = container.get('nlp');
  nlp.settings.autoSave = false;
  nlp.addLanguage('es');
  // el nombre concreto no se entrena (%lugar% se quita): la intención la dan los verbos y las palabras clave
  for (const [intent, phrases] of Object.entries(INTENTS)) {
    for (const p of phrases) nlp.addDocument('es', p.replace(/%lugar%/g, ' ').replace(/\s+/g, ' ').trim(), intent);
  }
  const estados = new Map();   // nombre del estado → iso de su país
  for (const f of ent.features) {
    const { nombre, iso } = f.properties;
    estados.set(nombre, iso);
    // los de Chile traen su número romano ("IV DE COQUIMBO"): también se reconocen sin él ("coquimbo")
    const core = nombre.replace(/^[IVXL]+\s+(DE\s+|DEL\s+|LA\s+)?/, '');
    const texts = new Set([nombre, titleCase(nombre), norm(nombre), titleCase(core), norm(core), ...(ESTADO_ALIAS[nombre] || [])]);
    nlp.addNerRuleOptionTexts('es', 'estado', nombre, [...texts]);
  }
  for (const p of paises) nlp.addNerRuleOptionTexts('es', 'pais', p.iso, [p.name, norm(p.name), ...(PAIS_ALIAS[p.iso] || [])]);
  await nlp.train();
  console.info(`[simi-nlu] NLP.js ${NLP_VERSION} entrenado en ${(performance.now() - t0).toFixed(0)} ms (con descarga)`);
  return { nlp, estados };
}

/** Entidades sin traslapes: si "estado de méxico" (estado) contiene "méxico" (país), gana la más larga. */
function pruneOverlaps(entities) {
  const sorted = [...entities].sort((a, b) => (b.end - b.start) - (a.end - a.start) || b.accuracy - a.accuracy);
  const kept = [];
  for (const e of sorted) if (!kept.some((k) => e.start <= k.end && e.end >= k.start)) kept.push(e);
  return kept;
}

/** Lo que se nombra, sin el nombre de Simi, los verbos ni las palabras de relleno ("la unidad 206" → "206"). */
function slotText(text) {
  return norm(text).split(' ').filter((w) => w && !FILLER_SET.has(w)).join(' ');
}

// pistas fuertes por palabra clave: corrigen a NLP.js cuando la frase trae poco verbo ("razón social farmacias xyz")
function hintIntent(t, intent) {
  if (/\b(cierra|quita|limpia|borra|cancela)\b.*\b(buscador|busqueda|filtro|filtros)\b/.test(t)) return 'mapa.cerrar_buscador';
  if (/\brazon social\b|\bempresa\b/.test(t)) return 'mapa.agrupar_razon';
  if (/\bcontacto\b|\bfranquiciatario\b/.test(t)) return 'mapa.agrupar_contacto';
  if (/\b(unidad|sucursal|farmacia)\b/.test(t) && intent?.startsWith('mapa.')) return 'mapa.unidad';
  return intent;
}

/**
 * Qué se pidió, sin ejecutar nada: { intent, score, estado?, pais?, slot }.
 * intent 'None' = no es para el mapa.
 */
export async function understand(text) {
  const { nlp, estados } = await loadNlu();
  const clean = String(text).replace(/^\s*(oye\s+)?(dr\.?|doctor)?\s*simi[\s,.:]*/i, '').trim();
  const res = await nlp.process('es', clean);
  const { entities = [] } = await nlp.extractEntities('es', clean);
  const found = pruneOverlaps(entities.filter((e) => (e.entity === 'estado' || e.entity === 'pais') && e.accuracy >= 0.8));
  const estado = found.find((e) => e.entity === 'estado')?.option || '';
  const pais = found.find((e) => e.entity === 'pais')?.option || '';
  let intent = res.score >= MIN_SCORE ? res.intent : 'None';
  // "muéstrame jalisco" con poca confianza: un estado o país nombrado tras un verbo de mostrar sigue siendo una orden
  if (intent === 'None' && (estado || pais) && /\b(muestra|ensena|lleva|ve|vamos|ver|abre|busca|pon|ubica|donde)/.test(norm(clean))) intent = 'mapa.mostrar';
  intent = hintIntent(norm(clean), intent);
  return { text: clean, intent, score: +res.score.toFixed(3), estado, estadoIso: estado ? estados.get(estado) : '', pais, slot: slotText(clean) };
}

// ---- resolver el nombre con el índice del buscador ----
const SECTION_FOR = {
  'mapa.unidad': ['UNIDADES'],
  'mapa.agrupar_razon': ['RAZON SOCIAL'],
  'mapa.agrupar_contacto': ['CONTACTOS'],
  // un lugar: primero lo que se navega (municipio), luego ciudad, unidad y los filtros
  'mapa.mostrar': ['ESTADOS', 'MUNICIPIOS', 'CIUDADES', 'UNIDADES', 'CONTACTOS', 'RAZON SOCIAL', 'DIRECCIONES'],
};

/** Qué tan bien coincide una etiqueta con lo dicho (0 = nada). */
function matchScore(label, q) {
  const l = norm(label);
  if (!q) return 0;
  if (l === q) return 4;
  const words = l.split(/[\s-]+/);
  if (words[0] === q || words[0].replace(/^[a-z]*0*/, '') === q) return 3.5;   // clave de unidad: "206" o "F0206"
  if (l.startsWith(q)) return 3;
  if (words.includes(q)) return 2.5;
  if (l.includes(q)) return 2;
  const qs = q.split(' ');
  if (qs.every((w) => words.some((x) => x.startsWith(w)))) return 1.5;
  return 1;   // lo trajo el buscador con errores de escritura
}

async function resolve(slot, sections) {
  if (!slot || slot.length < 2) return null;
  const results = await buscar(slot);
  let best = null;
  for (const sec of results) {
    const rank = sections.indexOf(sec.title);
    if (rank < 0) continue;
    for (const it of sec.items) {
      const score = matchScore(it.label, slot) - rank * 0.1;   // empate: gana la sección preferida
      if (!best || score > best.score || (score === best.score && it.label.length < best.row.label.length)) {
        best = { score, row: { section: sec.title, label: it.label, doc: it.doc, field: it.field } };
      }
    }
  }
  return best && best.score >= 1.4 ? best.row : (best && sections.length === 1 ? best.row : null);
}

// nombres como Simi los dice: "ESTADO DE MEXICO" → "Estado de México", "206-COYOACAN 1" → "206, Coyoacán 1"
const ACCENTS = { mexico: 'México', leon: 'León', potosi: 'Potosí', queretaro: 'Querétaro', michoacan: 'Michoacán', yucatan: 'Yucatán', coyoacan: 'Coyoacán', bogota: 'Bogotá', valparaiso: 'Valparaíso', araucania: 'Araucanía', biobio: 'Biobío', aisen: 'Aysén' };
const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'el']);
function nice(s) {
  const words = String(s).trim().toLowerCase().split(/\s+/);
  return words.map((w, i) => ACCENTS[w] || (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}
const niceUnit = (label) => { const [key, ...rest] = String(label).split('-'); return rest.length ? `${key}, ${nice(rest.join('-'))}` : nice(label); };

/**
 * Ejecuta una orden del mapa. Devuelve { reply, clip } para que Simi lo diga (clip: id de su frase pregrabada en
 * web/voice/frases, voice-clips.js; el texto puede traer el nombre exacto y el audio la versión general), o null si no es
 * una orden del mapa.
 * host: { closeMap() } cierra el mapa ("cierra el mapa"). Con el mapa cerrado no hace nada (null).
 */
export async function mapCommand(text, host = {}) {
  if (!mapControl.isOpen()) return null;   // solo en la sección del mapa
  let u;
  try { u = await understand(text); } catch (e) { console.warn('[simi-nlu] sin NLP.js', e); return null; }
  if (!u.intent.startsWith('mapa.')) return null;
  console.info('[simi-nlu]', u);
  if (u.intent === 'mapa.cerrar') { host.closeMap?.(); return { reply: '[feliz] Listo, cerré el mapa.', clip: 'mapa_cerrado' }; }
  if (u.intent === 'mapa.abrir') return { reply: '[feliz] Ya estamos en el mapa. Pídeme un estado, un municipio o una unidad.', clip: 'ya_en_mapa' };
  if (!(await mapControl.ready())) return { reply: '[triste] El mapa no terminó de cargar. Intenta otra vez.', clip: 'no_cargo' };
  switch (u.intent) {
    case 'mapa.pais': mapControl.home(); return { reply: '[feliz] De vuelta a todo el país.', clip: 'pais' };
    case 'mapa.acercar': mapControl.zoom(1); return { reply: '[neutro] Me acerco.', clip: 'acercar' };
    case 'mapa.alejar': mapControl.zoom(-1); return { reply: '[neutro] Me alejo.', clip: 'alejar' };
    case 'mapa.encuadrar': mapControl.frame(); return { reply: '[neutro] Listo, centrado.', clip: 'centrar' };
    case 'mapa.cerrar_buscador':
      return mapControl.closeSearch() ? { reply: '[feliz] Listo, quité la búsqueda.', clip: 'busqueda_quitada' } : { reply: '[neutro] No hay ninguna búsqueda abierta.', clip: 'sin_busqueda' };
    default: break;
  }
  // un lugar: el estado o país reconocido manda en "mostrar"; si no, se busca lo dicho en el índice del mapa
  let row = null;
  if (u.intent === 'mapa.mostrar' && u.estado) row = { section: 'ESTADOS', label: u.estado, doc: { iso: u.estadoIso }, field: 'estado' };
  else if (u.intent === 'mapa.mostrar' && u.pais && !u.slot.replace(norm(u.pais), '').trim()) row = { section: 'PAÍSES', label: u.pais, doc: { iso: u.pais }, field: 'pais' };
  else {
    let sections = SECTION_FOR[u.intent] || SECTION_FOR['mapa.mostrar'];
    // "el municipio de…" / "la ciudad de…": esa sección primero
    const said = norm(u.text);
    const first = /\bmunicipio\b/.test(said) ? 'MUNICIPIOS' : /\bciudad\b/.test(said) ? 'CIUDADES' : '';
    if (first && u.intent === 'mapa.mostrar') sections = [first, ...sections.filter((s) => s !== first)];
    row = await resolve(u.slot, sections);
  }
  if (!row) return { reply: `[pensativo] No encontré "${u.slot || u.text}" en el mapa. ¿Me lo dices de otra forma?`, clip: 'no_encontre' };
  const ok = await mapControl.pick(row);
  if (!ok) return { reply: '[triste] No pude llevarte ahí.', clip: 'no_pude' };
  const name = row.section === 'PAÍSES' ? ({ MX: 'México', CL: 'Chile', CO: 'Colombia' }[row.label] || row.label)
    : row.section === 'UNIDADES' ? niceUnit(row.label) : nice(row.label);
  const what = {
    ESTADOS: `Te muestro ${name}.`, MUNICIPIOS: `Te muestro el municipio de ${name}.`, CIUDADES: `Estas son las unidades de ${name}.`,
    UNIDADES: `Aquí está la unidad ${name}.`, CONTACTOS: `Estas son las unidades de ${name}.`, 'RAZON SOCIAL': `Estas son las unidades de ${name}.`,
    'PAÍSES': `Vamos a ${name}.`, DIRECCIONES: `Aquí está ${name}.`,
  }[row.section] || `Te muestro ${name}.`;
  return { reply: '[feliz] ' + what, clip: clipFor(row) };
}

/** Frase pregrabada para un resultado: el estado por su nombre ("Te muestro Jalisco.") o la general de su tipo. */
function clipFor(row) {
  if (row.section === 'ESTADOS') return 'estado_' + norm(row.label).replace(/ /g, '_');   // sin clip propio (Chile, Colombia): sayWithClip cae a la boca sola
  if (row.section === 'PAÍSES') return 'pais_' + String(row.label).toLowerCase();
  return { MUNICIPIOS: 'te_muestro_municipio', UNIDADES: 'te_muestro_unidad', CIUDADES: 'grupo', CONTACTOS: 'grupo', 'RAZON SOCIAL': 'grupo', DIRECCIONES: 'aqui_esta' }[row.section] || 'listo';
}

// ---- micrófono del mapa ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let mic = null;

// El micrófono se abre desde el menú de mantener presionado del mapa (map-hold-menu.js, "Hablar con Simi"). El botón flotante
// de antes (abajo a la derecha, junto a Simi) queda apagado: con true vuelve tal cual.
const MIC_BUTTON = false;

/**
 * Micrófono del mapa dentro del globo (#globe): solo existe con el mapa abierto. listenMapCommand() escucha una frase; lo que se
 * oye aparece en una burbuja (tocarla mientras escucha cancela); al terminar se ejecuta la orden y Simi la confirma (simi.say).
 * host: { simi, closeMap }. Se puede llamar cada vez que se abre el mapa: monta la burbuja una sola vez.
 */
export function attachMapMic(host) {
  const globe = document.getElementById('globe');
  if (!globe) return;
  if (mic) { mic.host = host; if (!globe.contains(mic.el)) globe.appendChild(mic.el); return; }
  const el = document.createElement('div');
  el.className = 'map-mic';
  if (!MIC_BUTTON) el.dataset.nobutton = '';
  el.innerHTML = '<span class="map-mic-said" aria-live="polite"><i class="ti ti-microphone map-mic-live" aria-hidden="true"></i><span></span></span>'
    + '<button type="button" class="map-mic-btn" aria-label="Darle una orden al mapa por voz" title="Pídele a Simi: «muéstrame Jalisco»"><i class="ti ti-microphone" aria-hidden="true"></i></button>';
  globe.appendChild(el);
  preloadClips(['listo', 'pais', 'acercar', 'alejar', 'no_encontre', 'solo_mapa', 'te_muestro_municipio', 'te_muestro_unidad', 'grupo']);
  const said = el.querySelector('.map-mic-said');
  const btn = el.querySelector('.map-mic-btn');
  mic = { el, host, rec: null };
  let hideT = 0;
  const show = (text, ms = 0) => {
    clearTimeout(hideT);
    said.lastChild.textContent = text;
    el.classList.toggle('has-text', !!text);
    if (ms) hideT = setTimeout(() => show(''), ms);
  };
  const setState = (st) => { if (st) el.dataset.state = st; else delete el.dataset.state; };
  const speak = (reply, clip) => {
    show(reply.replace(/\[[^\]]*\]/g, '').trim(), 4500);   // sin la expresión ([feliz]…), que es para Simi
    sayWithClip(mic.host.simi, clip, reply, () => mic.host.simi?.expr?.('neutro'));
  };
  async function run(text) {
    setState('thinking');
    show('«' + text + '»');
    let res = null;
    try { res = await mapCommand(text, { closeMap: mic.host.closeMap }); } catch (e) { console.warn('[simi-nlu]', e); }
    setState('');
    speak(res ? res.reply : '[pensativo] Aquí en el mapa solo entiendo órdenes como «muéstrame Jalisco» o «regresa al país».', res ? res.clip : 'solo_mapa');
    return res;
  }
  function stop() {
    const r = mic.rec; mic.rec = null;
    if (r) { r.onresult = r.onend = r.onerror = null; try { r.abort(); } catch (e) { /* ya parado */ } }
    if (el.dataset.state === 'listening') setState('');
  }
  function listen() {
    if (!SR) { show('Tu navegador no tiene reconocimiento de voz (usa Chrome o Edge).', 4000); return; }
    loadNlu().catch(() => {});   // por si aún no terminaba de entrenar
    mic.host.simi?.stop?.();
    stopClip();
    const rec = new SR();
    mic.rec = rec;
    rec.lang = 'es-MX'; rec.interimResults = true; rec.maxAlternatives = 1;
    setState('listening');
    show('Te escucho…');
    rec.onresult = (e) => {
      const t = [...e.results].map((r) => r[0].transcript).join(' ').trim();
      show(t);
      if (e.results[e.results.length - 1].isFinal && t) { stop(); run(t); }
    };
    rec.onerror = (e) => {
      stop();
      const denied = e.error === 'not-allowed' || e.error === 'service-not-allowed';
      show(denied ? 'Permiso de micrófono denegado.' : e.error === 'no-speech' ? 'No escuché nada.' : '', 3000);
      if (e.error === 'no-speech') sayWithClip(mic.host.simi, 'no_escuche', '[pensativo] No escuché nada. ¿Me lo repites?');
    };
    rec.onend = () => { if (mic.rec === rec) { stop(); show(''); } };
    try { rec.start(); } catch (e) { stop(); }
  }
  const toggle = () => { if (mic.rec) { stop(); show(''); } else if (el.dataset.state !== 'thinking') listen(); };
  btn.addEventListener('click', toggle);
  said.addEventListener('click', () => { if (mic.rec) { stop(); show(''); } });   // tocar "Te escucho…" cancela
  mic.toggle = toggle;
  // consola: simiMapa('muéstrame jalisco') ejecuta la orden como si se dictara (con el mapa abierto)
  window.simiMapa = (t) => run(t);
}

/** Empieza (o cancela) a escuchar una orden para el mapa. Requiere attachMapMic (el mapa abierto). */
export function listenMapCommand() { mic?.toggle(); }

// consola: simiNlu('muéstrame edomex') → lo entendido (sin mover el mapa)
window.simiNlu = (t) => understand(t);
