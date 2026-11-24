// voice-nlu.js: Simi entiende órdenes para el mapa ("simi, muéstrame edomex") con NLP.js (v4, desde el CDN, sin compilar).
//   1. Al primer uso se entrena en el navegador (~10 ms): las frases de voice-nlu-corpus.js por intención, y como entidades los
//      países y los estados / regiones / departamentos de México, Chile y Colombia (entidades.geojson) con sus nombres bien
//      escritos (voice-speech.js) y sus apodos (edomex, cdmx, nl…).
//   2. Solo dentro del mapa: el micrófono (menú de mantener presionado) escucha UNA frase en es-MX. El dictado se normaliza
//      (voice-speech.js normalizarDictado): "la unidad cuatro siete tres", "cuatrocientos setenta y tres" o "efe ce cero cuatro
//      uno uno" → 473 / fc0411.
//   3. Qué se pide, en este orden:
//        clave de unidad       → la unidad con esa clave, en el país activo
//        país nombrado         → ese país (si ya es el activo, vuelve a su vista general)
//        estado nombrado       → ese estado; si es de otro país, cambia de país (salvo que lo dicho exista en el país activo:
//                                "santiago" en México es Santiago Ixcuintla, no la Región Metropolitana)
//        lo demás              → los nombres del buscador del mapa (map-buscador.js catalogo), SOLO en el país activo,
//                                calificados por parecido escrito y por sonido (voice-fuzzy.js): se arma un top de
//                                candidatos y gana el mejor ("razón social si amo" → FARMACIAS SIHAMO)
//      y se ejecuta con las mismas acciones que el buscador (stage.js mapControl), con su vuelo suave.
//   4. Simi responde con frases armadas de trozos pregrabados ("Te muestro" + "el estado de" + "Morelos", voice-clips.js).
// Prueba en la consola: simiNlu('muéstrame jalisco') → lo que entendió, sin mover el mapa; con el mapa abierto,
// simiMapa('muéstrame jalisco') la ejecuta como si se dictara.
import { INTENTS, ESTADO_ALIAS, PAIS_ALIAS, FILLER } from './voice-nlu-corpus.js';
import { getJson } from './assets.js';
import { buscar, catalogo } from './map-buscador.js';
import { consulta, similitud } from './voice-fuzzy.js';
import { mapControl } from './stage.js';
import { unidadesDeGlobo } from './map-unidades.js';
import { sayWithClip, preloadClips, stopClip } from './voice-clips.js';
import {
  normalizarDictado, claveEnTexto, partesClave, entidadHablada, fraseEntidad, frasePais, fraseUnidad, nombreUnidad, nombreBonito,
  PAISES_HABLADOS,
} from './voice-speech.js';

const NLP_VERSION = '4.26.1';
const nlpModule = (name) => import(`https://cdn.jsdelivr.net/npm/@nlpjs/${name}@${NLP_VERSION}/+esm`);
const MIN_SCORE = 0.6;   // por debajo, no es una orden del mapa

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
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
  const estados = new Map();   // nombre del estado (datos) → iso de su país
  for (const f of ent.features) {
    const { nombre, iso } = f.properties;
    estados.set(nombre, iso);
    // como se escribe y como se dice: "IV DE COQUIMBO" también es "Coquimbo"; "QUERETARO", "Querétaro"
    const hablado = entidadHablada(nombre).nombre;
    const core = nombre.replace(/^[IVXL]+\s+(DE\s+|DEL\s+|LA\s+)?/, '');
    const texts = new Set([nombre, titleCase(nombre), norm(nombre), titleCase(core), norm(core), hablado, norm(hablado), ...(ESTADO_ALIAS[nombre] || [])]);
    nlp.addNerRuleOptionTexts('es', 'estado', nombre, [...texts].filter((t) => t.length > 1));
  }
  for (const p of paises) {
    const hablado = PAISES_HABLADOS[p.iso] || p.name;
    nlp.addNerRuleOptionTexts('es', 'pais', p.iso, [...new Set([p.name, norm(p.name), hablado, norm(hablado), ...(PAIS_ALIAS[p.iso] || [])])]);
  }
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
// "simi" seguido de más nombre es parte de él (razón social "simi kor" → SIMICOR); al principio o al final es hablarle a Simi
const NOMBRE_SIMI = new Set(['simi', 'doctor', 'dr']);
function slotText(dictado) {
  const w = dictado.split(' ').filter(Boolean);
  const propia = (y) => !FILLER_SET.has(y);
  return w.filter((x, i) => propia(x) || (NOMBRE_SIMI.has(x) && i > 0 && w.slice(i + 1).some(propia))).join(' ');
}
/** El slot sin las palabras de una entidad reconocida ("colombia" → ""; "jalisco centro" − "jalisco" → "centro"). */
const sinEntidad = (slot, e) => (e ? slot.split(' ').filter((w) => !norm(e.utteranceText || e.sourceText || '').split(' ').includes(w)).join(' ') : slot);

// pistas fuertes por palabra clave: corrigen a NLP.js cuando la frase trae poco verbo ("razón social farmacias xyz")
function hintIntent(t, intent) {
  if (/\b(cierra|quita|limpia|borra|cancela)\b.*\b(buscador|busqueda|filtro|filtros)\b/.test(t)) return 'mapa.cerrar_buscador';
  if (/\brazon social\b|\bempresa\b/.test(t)) return 'mapa.agrupar_razon';
  if (/\bcontacto\b|\bfranquiciatario\b/.test(t)) return 'mapa.agrupar_contacto';
  if (/\b(unidad|sucursal|farmacia|drogueria)\b/.test(t) && intent?.startsWith('mapa.')) return 'mapa.unidad';
  return intent;
}

/**
 * Qué se pidió, sin ejecutar nada: { intent, score, estado, estadoIso, pais, clave, slot, resto }.
 * intent 'None' = no es para el mapa. clave: la de una unidad dicha ("fc0411", "473"). resto: el slot sin el país/estado nombrado.
 */
export async function understand(text) {
  const { nlp, estados } = await loadNlu();
  const clean = String(text).replace(/^\s*(oye\s+)?(dr\.?|doctor)?\s*simi[\s,.:]*/i, '').trim();
  const dictado = normalizarDictado(clean);
  const res = await nlp.process('es', clean);
  const { entities = [] } = await nlp.extractEntities('es', clean);
  const found = pruneOverlaps(entities.filter((e) => (e.entity === 'estado' || e.entity === 'pais') && e.accuracy >= 0.8));
  const eEstado = found.find((e) => e.entity === 'estado');
  const ePais = found.find((e) => e.entity === 'pais');
  let intent = res.score >= MIN_SCORE ? res.intent : 'None';
  const slot = slotText(dictado);
  // una clave cuenta si se pidió una unidad, o si es todo lo que se dijo ("muéstrame la 473")
  const k = claveEnTexto(slot);
  const pideUnidad = /\b(unidad|sucursal|farmacia|drogueria|tienda|numero|clave)\b/.test(dictado);
  const clave = k && (pideUnidad || slot === k || /[a-z]/.test(k)) ? k : '';
  // "muéstrame jalisco" con poca confianza: un lugar o una unidad tras un verbo de mostrar sigue siendo una orden
  if (intent === 'None' && (eEstado || ePais || clave) && /\b(muestra|ensena|lleva|ve|vamos|ver|abre|busca|pon|ubica|donde)/.test(dictado)) intent = 'mapa.mostrar';
  intent = hintIntent(dictado, intent);
  // NLP.js clasifica por verbos; con pocas palabras se confunde ("muéstrame la 473" ≈ "muéstrame el mapa"). Lo que se nombró
  // manda: una clave es una unidad; un estado o país nombrado no es "abrir el mapa" ni "volver al país"
  if (clave && ['mapa.mostrar', 'mapa.abrir', 'mapa.pais'].includes(intent)) intent = 'mapa.unidad';
  else if ((eEstado || ePais) && ['mapa.abrir', 'mapa.pais'].includes(intent) && slot) intent = 'mapa.mostrar';
  const resto = sinEntidad(sinEntidad(slot, ePais), eEstado);
  return {
    text: clean, dictado, intent, score: +res.score.toFixed(3),
    estado: eEstado?.option || '', estadoIso: eEstado ? estados.get(eEstado.option) : '', pais: ePais?.option || '',
    clave, slot, resto,
  };
}

// ---- resolver lo dicho ----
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
  if (l.startsWith(q + ' ') || l.startsWith(q + '-')) return 3;
  if (words.includes(q)) return 2.5;
  if (l.includes(q)) return 2;
  const qs = q.split(' ');
  if (qs.every((w) => words.some((x) => x.startsWith(w)))) return 1.5;
  return 1;   // lo trajo el buscador con errores de escritura
}

/** País de una fila del buscador ('' si no se sabe). Los municipios son de México. */
function paisDeFila(title, doc) {
  if (title === 'ESTADOS' || title === 'PAÍSES') return doc?.iso || '';
  if (title === 'MUNICIPIOS') return 'MX';
  return doc?.props?.pais || '';
}

// Cómo se elige el nombre dicho entre los datos. true: top por parecido escrito y fonético (voice-fuzzy.js). false: como antes,
// el orden del buscador (Fuse + Levenshtein, map-buscador.js buscar) con matchScore; ahí todo lo aproximado empataba en 1 y
// ganaba el nombre más corto, por eso "shiamo" no llegaba a SIHAMO.
const BUSQUEDA_FONETICA = true;
const MIN_SIM = 0.72;          // parecido mínimo (0..1) para aceptar un candidato cuando se busca en varias secciones
const MIN_SIM_SECCION = 0.62;  // … cuando se pidió una sección concreta ("razón social …", "contacto …", "unidad …")
const TOP = 5;

/**
 * La mejor fila para lo dicho, solo del país `iso`, en las secciones dadas (en orden de preferencia). La fila trae
 * sim (0..1), score (= sim × 4, la escala de antes) y top: los mejores candidatos, para ver en la consola qué compitió.
 */
async function resolve(slot, sections, iso) {
  if (!BUSQUEDA_FONETICA) return resolveFuse(slot, sections, iso);
  if (!slot || slot.length < 2) return null;
  const cat = await catalogo();
  const q = consulta(slot);
  const top = [];
  sections.forEach((title, rank) => {
    for (const it of cat.get(title) || []) {
      const p = paisDeFila(title, it.doc);
      if (iso && p && p !== iso) continue;   // solo el país activo
      const sim = similitud(q, it.label);
      if (sim < 0.5) continue;
      const orden = sim - rank * 0.01;       // empate: gana la sección preferida
      if (top.length < TOP || orden > top[top.length - 1].orden) {
        top.push({ orden, sim, section: title, label: it.label, doc: it.doc, field: it.field });
        top.sort((a, b) => b.orden - a.orden || a.label.length - b.label.length);
        if (top.length > TOP) top.pop();
      }
    }
  });
  const best = top[0];
  console.info('[simi-nlu] candidatos para "' + slot + '":', top.map((c) => `${c.section} ${c.label} ${c.sim.toFixed(2)}`));
  if (!best || best.sim < (sections.length === 1 ? MIN_SIM_SECCION : MIN_SIM)) return null;
  return {
    section: best.section, label: best.label, doc: best.doc, field: best.field, sim: best.sim, score: best.sim * 4,
    top: top.map((c) => ({ section: c.section, label: c.label, sim: +c.sim.toFixed(3) })),
  };
}

/** Lo de antes: la mejor fila del buscador (orden de Fuse) para lo dicho, solo del país `iso`. */
async function resolveFuse(slot, sections, iso) {
  if (!slot || slot.length < 2) return null;
  const results = await buscar(slot);
  let best = null;
  for (const sec of results) {
    const rank = sections.indexOf(sec.title);
    if (rank < 0) continue;
    for (const it of sec.items) {
      const p = paisDeFila(sec.title, it.doc);
      if (iso && p && p !== iso) continue;   // solo el país activo
      const score = matchScore(it.label, slot) - rank * 0.1;   // empate: gana la sección preferida
      if (!best || score > best.score || (score === best.score && it.label.length < best.row.label.length)) {
        best = { score, row: { section: sec.title, label: it.label, doc: it.doc, field: it.field } };
      }
    }
  }
  if (!best) return null;
  best.row.score = best.score;
  return best.score >= 1.4 || sections.length === 1 ? best.row : null;
}

/**
 * La unidad con esa clave en el país `iso`. Acepta la clave exacta ("fc0411"), sin ceros ("f317" → F0317) o solo el número
 * ("473"); con varias posibles prefiere la que no tiene letras (si no se dijeron) y la clave más corta.
 */
function unidadPorClave(clave, iso) {
  const want = partesClave(clave);
  if (!want) return null;
  let best = null;
  for (const u of unidadesDeGlobo()) {
    const p = u.properties;
    if (iso && p.pais !== iso) continue;
    const have = partesClave(p.cve);
    if (!have || have.num !== want.num) continue;
    let score;
    if (String(p.cve).toLowerCase() === clave) score = 3;
    else if (have.letras === want.letras) score = 2;
    else if (!want.letras) score = have.letras ? 1 : 1.5;
    else continue;
    if (!best || score > best.score) best = { score, u };
  }
  if (!best) return null;
  const p = best.u.properties;
  return { section: 'UNIDADES', label: p.name, doc: { props: p, coords: best.u.geometry.coordinates, cve: p.cve }, field: 'unidad' };
}

const R = (reply, extra) => ({ reply, ...extra });

/**
 * Ejecuta una orden del mapa. Devuelve { reply, clip | voz } para que Simi lo diga, o null si no es una orden del mapa.
 *   clip  id de una frase pregrabada completa (web/voice/frases, voice-clips.js)
 *   voz   trozos a concatenar ("Te muestro", "el estado de", "Morelos")
 * host: { closeMap() } cierra el mapa ("cierra el mapa"). Con el mapa cerrado no hace nada (null).
 */
export async function mapCommand(text, host = {}) {
  if (!mapControl.isOpen()) return null;   // solo en la sección del mapa
  let u;
  try { u = await understand(text); } catch (e) { console.warn('[simi-nlu] sin NLP.js', e); return null; }
  if (!u.intent.startsWith('mapa.')) return null;
  console.info('[simi-nlu]', u);
  if (u.intent === 'mapa.cerrar') { host.closeMap?.(); return R('[feliz] Listo, cerré el mapa.', { clip: 'mapa_cerrado' }); }
  if (u.intent === 'mapa.abrir') return R('[feliz] Ya estamos en el mapa. Pídeme un estado, un municipio o una unidad.', { clip: 'ya_en_mapa' });
  if (!(await mapControl.ready())) return R('[triste] El mapa no terminó de cargar. Intenta otra vez.', { clip: 'no_cargo' });
  switch (u.intent) {
    case 'mapa.pais': mapControl.home(); return R('[feliz] De vuelta a todo el país.', { clip: 'pais' });
    case 'mapa.acercar': mapControl.zoom(1); return R('[neutro] Me acerco.', { clip: 'acercar' });
    case 'mapa.alejar': mapControl.zoom(-1); return R('[neutro] Me alejo.', { clip: 'alejar' });
    case 'mapa.encuadrar': mapControl.frame(); return R('[neutro] Listo, centrado.', { clip: 'centrar' });
    case 'mapa.cerrar_buscador':
      return mapControl.closeSearch() ? R('[feliz] Listo, quité la búsqueda.', { clip: 'busqueda_quitada' }) : R('[neutro] No hay ninguna búsqueda abierta.', { clip: 'sin_busqueda' });
    default: break;
  }
  const iso = mapControl.focusIso();
  const row = await elegir(u, iso);
  if (!row) {
    const dicho = u.clave ? 'la unidad ' + u.clave.toUpperCase() : (u.slot || u.text);
    return R(`[pensativo] No encontré ${dicho} en ${PAISES_HABLADOS[iso] || 'el mapa'}. ¿Me lo dices de otra forma?`, { clip: 'no_encontre' });
  }
  const ok = await mapControl.pick(row);
  if (!ok) return R('[triste] No pude llevarte ahí.', { clip: 'no_pude' });
  return respuesta(row);
}

/** Qué fila del mapa corresponde a lo entendido (ver el orden arriba). */
async function elegir(u, iso) {
  if (u.clave && (u.intent === 'mapa.unidad' || u.intent === 'mapa.mostrar')) {
    const byKey = unidadPorClave(u.clave, iso);
    if (byKey) return byKey;
  }
  if (u.intent === 'mapa.mostrar' || u.intent === 'mapa.unidad') {
    // país nombrado y nada más ("muéstrame colombia"): ese país; el activo vuelve a su vista general
    if (u.pais && !u.estado && !u.resto) return { section: 'PAÍSES', label: u.pais, doc: { iso: u.pais }, field: 'pais' };
    if (u.estado && u.intent === 'mapa.mostrar') {
      const estadoRow = { section: 'ESTADOS', label: u.estado, doc: { iso: u.estadoIso }, field: 'estado' };
      if (u.estadoIso === iso) return estadoRow;
      // estado de otro país: antes, ¿lo dicho existe en el país activo? ("santiago" en México)
      const local = await resolve(u.slot, ['MUNICIPIOS', 'CIUDADES', 'ESTADOS'], iso);
      return local && (local.sim ?? local.score / 4) >= 0.95 ? local : estadoRow;
    }
  }
  let sections = SECTION_FOR[u.intent] || SECTION_FOR['mapa.mostrar'];
  // "el municipio de…" / "la ciudad de…": esa sección primero
  const first = /\bmunicipio\b/.test(u.dictado) ? 'MUNICIPIOS' : /\bciudad\b/.test(u.dictado) ? 'CIUDADES' : '';
  if (first && u.intent === 'mapa.mostrar') sections = [first, ...sections.filter((s) => s !== first)];
  return resolve(u.slot, sections, iso);
}

/** Lo que Simi dice al llegar: texto con el nombre exacto y, cuando se puede, la voz armada de trozos. */
function respuesta(row) {
  if (row.section === 'ESTADOS') { const f = fraseEntidad(row.label); return R('[feliz] ' + f.texto, { voz: f.trozos }); }
  if (row.section === 'PAÍSES') { const f = frasePais(row.label); return R('[feliz] ' + f.texto, { voz: f.trozos }); }
  if (row.section === 'UNIDADES') {
    const p = row.doc?.props || {};
    const f = fraseUnidad(p.cve || '', nombreUnidad(p.name || row.label, p.cve));
    return R('[feliz] ' + f.texto, { voz: f.trozos });
  }
  const name = nombreBonito(row.label).replace(/[.,\s]+$/, '');
  const texto = {
    MUNICIPIOS: `Te muestro el municipio de ${name}.`, CIUDADES: `Estas son las unidades de ${name}.`,
    CONTACTOS: `Estas son las unidades de ${name}.`, 'RAZON SOCIAL': `Estas son las unidades de ${name}.`, DIRECCIONES: `Aquí está ${name}.`,
  }[row.section] || `Te muestro ${name}.`;
  const clip = { MUNICIPIOS: 'te_muestro_municipio', CIUDADES: 'grupo', CONTACTOS: 'grupo', 'RAZON SOCIAL': 'grupo', DIRECCIONES: 'aqui_esta' }[row.section] || 'listo';
  return R('[feliz] ' + texto, { clip });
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
  // frases y trozos más usados: decodificados antes de la primera respuesta
  preloadClips(['listo', 'pais', 'acercar', 'alejar', 'no_encontre', 'solo_mapa', 'te_muestro_municipio', 'grupo', ['Te muestro', 'el estado de', 'Vamos a', 'Aquí está la unidad']]);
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
    speak(res ? res.reply : '[pensativo] Aquí en el mapa solo entiendo órdenes como «muéstrame Jalisco» o «regresa al país».', res ? (res.voz || res.clip) : 'solo_mapa');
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
// consola: el top de candidatos para un nombre, sin mover el mapa. simiTop('si amo', 'RAZON SOCIAL') · simiTop('coyoacan')
window.simiTop = async (t, seccion) => (await resolve(slotText(normalizarDictado(t)), seccion ? [seccion] : SECTION_FOR['mapa.mostrar'], mapControl.focusIso()))?.top || [];
