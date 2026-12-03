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
//                                candidatos y gana el mejor ("razón social si amo" → FARMACIAS SIHAMO). Con el país dicho junto
//                                al nombre ("san felipe 2 chile"), el nombre se busca en ese país, sin pasar a otros
//      y se ejecuta con las mismas acciones que el buscador (stage.js mapControl), con su vuelo suave.
//   4. Simi responde con frases armadas de trozos pregrabados ("Te muestro" + "el estado de" + "Morelos", voice-clips.js).
// Prueba en la consola: simiNlu('muéstrame jalisco') → lo que entendió, sin mover el mapa; con el mapa abierto,
// simiMapa('muéstrame jalisco') la ejecuta como si se dictara.
import { FILLER } from './voice-nlu-corpus.js';
import { NLP_VERSION, enseñar, huella, estadosDe } from './voice-nlu-train.js';
import { getJson } from './assets.js';
import { buscar, catalogo } from './map-buscador.js';
import { consulta, similitud } from './voice-fuzzy.js';
import { crearLexico, formasHabladas } from './voice-lexicon.js';
import { mapControl } from './stage.js';
import { unidadesDeGlobo } from './map-unidades.js';
import { sayWithClip, preloadClips, stopClip } from './voice-clips.js';
import {
  normalizarDictado, claveEnTexto, partesClave, entidadHablada, fraseEntidad, frasePais, fraseUnidad, nombreUnidad, nombreBonito,
  PAISES_HABLADOS,
} from './voice-speech.js';

const nlpModule = (name) => import(`https://cdn.jsdelivr.net/npm/@nlpjs/${name}@${NLP_VERSION}/+esm`);
const PREENTRENADO = true;   // false: entrena siempre en el navegador, como antes
const MIN_SCORE = 0.6;   // por debajo, no es una orden del mapa
// controles del mapa: si NLP.js los dice pero lo dicho es el nombre exacto de un lugar o una unidad, gana el nombre ("general
// escobedo 41", "centro", "ixtapan de la sal")
const CONTROL_MAPA = new Set(['mapa.pais', 'mapa.cerrar', 'mapa.encuadrar', 'mapa.abrir', 'mapa.acercar', 'mapa.alejar']);
// la palabra sin la que no se pidió el control: "sal" es parte de "ixtapan de la sal"; "centro" no es "centra"
const PALABRA_CONTROL = {
  'mapa.cerrar': /\b(mapa|globo|cierr\w*|esconde|oculta|quita|inicio)\b/,
  'mapa.encuadrar': /\b(centra|centrar|centrame|centrarme|recentra|recentrar|encuadra|encuadrar|reencuadra|acomoda|ajusta)\b/,
  // "quita la búsqueda", "cierra el buscador": sin esa palabra ("los mochis 25 sin") no se pidió; es un nombre
  'mapa.cerrar_buscador': /\b(busqueda|buscador|filtros?)\b/,
};
const LUGAR_O_UNIDAD = new Set(['UNIDADES', 'ESTADOS', 'MUNICIPIOS', 'CIUDADES']);
// lo dicho con "unidad" (o sucursal, farmacia) es una unidad; con "municipio", "ciudad", "estado" o "alcaldía", un lugar
const PALABRA_UNIDAD = /\b(unidad|unidades|sucursal|farmacia|drogueria)\b/;
const PALABRA_LUGAR = /\b(municipio|alcaldia|ciudad|estado|entidad)\b/;
// las unidades llevan su abreviatura de estado al final ("CELAYA 43, GTO", "ACACOYAGUA, CHS"): "celaya 43 gto" es esa unidad
/** "75520-CELAYA 43, GTO " → { base: 'celaya 43', suf: 'gto' } (normalizados); sin coma, suf ''. */
function partesUnidad(name) {
  const m = /^(?:[^-]*-)?(.*),([^,]*)$/.exec(String(name ?? ''));
  return m ? { base: norm(m[1]), suf: norm(m[2]) } : { base: norm(String(name ?? '')), suf: '' };
}
let indiceP = null;
/** Las unidades por "nombre|abreviatura" ('celaya 43|gto') y las abreviaturas que usan (de 2 a 4 letras). */
function indiceUnidades() {
  if (indiceP?.porBaseSuf.size) return indiceP;
  const porBaseSuf = new Map(), abrev = new Set();
  for (const u of unidadesDeGlobo()) {
    const { base, suf } = partesUnidad(u.properties?.name);
    if (!suf) continue;
    const k = `${base}|${suf}`;
    if (!porBaseSuf.has(k)) porBaseSuf.set(k, []);
    porBaseSuf.get(k).push(u);
    if (/^[a-z]{2,4}$/.test(suf)) abrev.add(suf);
  }
  indiceP = { porBaseSuf, abrev };
  return indiceP;
}
/** La unidad llamada `texto` con esa abreviatura al final, en el país `iso` ('' = cualquiera); null si no hay. */
function unidadPorSufijo(texto, abr, iso) {
  const u = (indiceUnidades().porBaseSuf.get(`${norm(texto)}|${norm(abr)}`) || []).find((x) => !iso || x.properties.pais === iso);
  if (!u) return null;
  const p = u.properties;
  return { section: 'UNIDADES', label: p.name, doc: { props: p, coords: u.geometry.coordinates, cve: p.cve }, field: 'unidad' };
}
/** Una unidad dicha con un sufijo de varias palabras: { texto: su nombre, abr: el sufijo } o null. Prueba cada corte del texto
 *  ("san felipe de jesus 3 g a madero" → "san felipe de jesus 3" + "g a madero"). */
function unidadConSufijo(ws) {
  const { porBaseSuf } = indiceUnidades();
  const w = norm(ws.join(' ')).split(' ').filter(Boolean);
  for (let i = 0; i < w.length - 1; i++) {
    for (let j = w.length - 1; j > i; j--) {
      const texto = w.slice(i, j).join(' '), abr = w.slice(j).join(' ');
      if (porBaseSuf.has(`${texto}|${abr}`)) return { texto, abr };
    }
  }
  return null;
}
/** Si lo dicho entero es el nombre exacto de algo del léxico (una unidad, un lugar, un contacto…). */
async function nombreEnLexico(texto) {
  const lex = await lexico();
  return (lex.exacto.get(consulta(texto).junto) || []).length > 0;
}
/** { intent, texto }: 'mapa.unidad' o 'mapa.mostrar' si una parte final de lo dicho es el nombre exacto de una unidad o de un lugar
 *  (texto: ese nombre); si no, null. */
async function nombreExacto(ws) {
  const lex = await lexico();
  for (let i = Math.max(0, ws.length - 6); i < ws.length; i++) {   // la frase más larga que sea un nombre: "muestra ixtapan de la sal" → "ixtapan de la sal"
    const texto = ws.slice(i).join(' ');
    const secs = (lex.exacto.get(consulta(texto).junto) || []).map((f) => f.row.section).filter((s) => LUGAR_O_UNIDAD.has(s));
    if (secs.length) return { intent: secs.every((s) => s === 'UNIDADES') ? 'mapa.unidad' : 'mapa.mostrar', texto, unidad: secs.includes('UNIDADES') };
  }
  return null;
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const FILLER_SET = new Set(FILLER.map(norm));
// Palabras de consulta de datos ("venta", "cuota", "top", "diagnóstico"…). Dichas fuera del nombre, la frase es una pregunta de datos y
// el nombre no manda (ver understand). Sin lugares, unidades ni verbos del mapa: ni "general" ni "real" ni "ver", y "va" solo en
// "cómo va" / "qué tal va" (DATOS_CONSULTA_FRASE): "va a chiapas" es ir.
const DATOS_CONSULTA = new Set(`venta ventas vende vendio vendimos venden vendido vendidos vender vendieron llevamos facturo facturacion
  proyeccion proyectada proyectado estimada cuanto cuanta cuantos cuantas crecimiento crecimos crecio crecen crecemos creciendo
  incremento rentabilidad rentable rentables margen ganancia ganancias utilidad diagnostico diagnosticos promedio meta metas cuota
  cuotas cumplimiento cumplio cumplieron cumplido alcanzada alcanzadas alcanzamos alcanzo nivel falta top ranking mejores primeros
  desglosa desglosalo resumen reporte tendencia comparativo compara comparalo comparala comparado comparar comparacion versus vs contra
  diferencia variacion ayer semana dia dias diaria diarias pasado anterior periodo actual ultimos mes ano anio anual activas
  activos clientes cliente consultas casos ticket tickets piezas pieza producto productos linea familia franquicias precio pesos
  dolares existencias inventario paracetamol amoxicilina ibuprofeno losartan faringitis covid diarrea`.split(/\s+/).filter(Boolean));
const DATOS_CONSULTA_FRASE = /\b(como|tal) va\b/;
// palabras de conexión que sobran al quitar el país de un nombre: "san felipe 2 de chile" → "san felipe 2"
const CONECTORES = new Set(['de', 'del', 'en', 'a', 'al', 'la', 'el', 'y', 'los', 'las']);
function sinConectores(ws) {
  let i = 0, j = ws.length;
  while (i < j && CONECTORES.has(ws[i])) i++;
  while (j > i && CONECTORES.has(ws[j - 1])) j--;
  return ws.slice(i, j);
}
/** El nombre dicho en las palabras `ws` (con su abreviatura de estado, si la trae): { nombre, abrev }. Ver understand. */
async function nombreDicho(ws, dictado) {
  let nombre = null, abrev = '';
  const con = unidadConSufijo(ws);
  if (con && (!PALABRA_LUGAR.test(dictado) || PALABRA_LUGAR.test(con.texto))) { nombre = { intent: 'mapa.unidad', texto: con.texto, unidad: true }; abrev = con.abr; }
  // si no, lo dicho como nombre exacto de un lugar o una unidad (la frase más larga que sea un nombre)
  nombre ||= await nombreExacto(ws);
  // sin la abreviatura de estado del final, si la trae: "celaya 43 gto" es la unidad "celaya 43" (se llama "CELAYA 43, GTO");
  // con un tipo de lugar dicho ("el municipio de general enrique estrada zac") la abreviatura solo se quita; si esa palabra es parte
  // del nombre de la unidad ("ciudad del maiz 1 slp", "heroica ciudad de tlaxiaco 2 oax") la abreviatura cuenta
  if (!nombre && ws.length > 1 && indiceUnidades().abrev.has(ws[ws.length - 1])) {
    nombre = await nombreExacto(ws.slice(0, -1));
    if (nombre && (!PALABRA_LUGAR.test(dictado) || PALABRA_LUGAR.test(nombre.texto))) abrev = ws[ws.length - 1];
  }
  return { nombre, abrev };
}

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
  const estados = estadosDe(ent);   // nombre del estado (datos) → iso de su país
  // modelo pre-entrenado en Node (scripts/nlu-train.mjs): si corresponde a este corpus y estos datos, solo se carga
  let pre = null;
  if (PREENTRENADO) pre = await fetch('/voice/nlu-model.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (pre && pre.version === NLP_VERSION && pre.huella === huella(ent, paises)) {
    nlp.import(JSON.stringify(pre.model));
    console.info(`[simi-nlu] NLP.js ${NLP_VERSION} pre-entrenado, cargado en ${(performance.now() - t0).toFixed(0)} ms (con descarga)`);
  } else {
    if (pre) console.info('[simi-nlu] el modelo pre-entrenado no corresponde al corpus actual: entreno aquí (node scripts/nlu-train.mjs lo actualiza)');
    enseñar(nlp, ent, paises);
    await nlp.train();
    console.info(`[simi-nlu] NLP.js ${NLP_VERSION} entrenado en ${(performance.now() - t0).toFixed(0)} ms (con descarga)`);
  }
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

// Alias que NLP.js no conoce. "vende a X" / "vende en X" es "cuánto vende X" (vende = ventas; si no, NLP.js la toma por "ve a X",
// el mapa, con 0,50). Y no hay clientes, solo contactos: en una orden de mostrar sin palabras de datos, "cliente" es "contacto" ("muéstrame el cliente X").
const ORDEN_MOSTRAR = /^(muestra|muestrame|ensena|ensename|lleva|llevame|ve|vete|vamos|ubica|busca|pon|ponme)\b/;
const alias = (t) => { const r = t.replace(/^vende\s+(a|en|de)\s+/i, 'cuánto vende '); const sinDatos = norm(r).split(' ').every((w) => !DATOS_CONSULTA.has(w) || /^clientes?$/.test(w)); return ORDEN_MOSTRAR.test(norm(r)) && sinDatos ? r.replace(/\bclientes?\b/gi, 'contacto') : r; };
const PIEZAS_DATOS = ['negocio', 'desglose', 'periodo', 'canal', 'medida'];
/** Entidades de una consulta de datos → { negocio, desglose, periodo, canal, medida } (la primera de cada una; medida: todas). */
export function piezasDatos(entities) {
  const out = {};
  for (const e of entities) {
    if (!PIEZAS_DATOS.includes(e.entity) || e.accuracy < 0.8) continue;
    if (e.entity === 'medida') (out.medida ||= []).includes(e.option) || out.medida.push(e.option);
    else out[e.entity] ||= e.option;
  }
  return out;
}

/**
 * Qué se pidió, sin ejecutar nada: { intent, score, estado, estadoIso, pais, clave, slot, resto }.
 * intent 'None' = no es para el mapa. clave: la de una unidad dicha ("fc0411", "473"). resto: el slot sin el país/estado nombrado.
 */
export async function understand(text) {
  const { nlp, estados } = await loadNlu();
  const clean = alias(String(text).replace(/^\s*(oye\s+)?(dr\.?|doctor)?\s*simi[\s,.:]*/i, '').trim());
  const dictado = normalizarDictado(clean);
  const res = await nlp.process('es', clean);
  const { entities = [] } = await nlp.extractEntities('es', clean);
  // con "ciudad", "municipio", "alcaldía" o "estado" dichos, un estado solo cuenta si el nombre es exacto: "la ciudad de mérida"
  // no es "la ciudad de méxico" (el NER lo daba con 0,81)
  const geo = /\b(ciudad|municipio|alcaldia|estado|entidad)\b/.test(dictado);
  const found = pruneOverlaps(entities.filter((e) => (e.entity === 'estado' || e.entity === 'pais') && (e.accuracy >= 0.95 || (e.accuracy >= 0.8 && !geo))));
  const eEstado = found.find((e) => e.entity === 'estado');
  const ePais = found.find((e) => e.entity === 'pais');
  let intent = res.score >= MIN_SCORE ? res.intent : 'None';
  const slot = slotText(dictado);
  // una clave cuenta si es todo lo que se nombró ("muéstrame la 473", "la unidad número 473") o si lleva letras y cifras
  // ("fc0411"). Con más nombre alrededor ("la unidad mérida 81") el número es parte del nombre: queda como claveSuelta, que
  // solo se usa si el nombre no se encuentra.
  const k = claveEnTexto(slot);
  const clave = k && (slot === k || (/[a-z]/.test(k) && /\d/.test(k))) ? k : '';
  // lo nombrado SIN quitar "ciudad" ni artículos internos: "ciudad obregón", "ciudad del carmen" son nombres completos
  const ws = dictado.split(' ').filter(Boolean);
  let i0 = 0;
  while (i0 < ws.length && FILLER_SET.has(ws[i0]) && ws[i0] !== 'ciudad') i0++;
  let slotLargo = ws.slice(i0).join(' ');
  // un control del mapa sin su palabra no se pidió. Y un nombre exacto del mapa dicho sin verbo, o con una intención dudosa, es ese
  // lugar o esa unidad y no "ninguno" ni un dato ("apodaca 56", "chihuahua 83", "acatlán de juárez"). Un datos.* confiable (≥ 0,9) no se toca.
  if (PALABRA_CONTROL[intent] && !PALABRA_CONTROL[intent].test(dictado)) intent = 'None';
  // una unidad dicha con su sufijo al final ("celaya 43 gto", "san felipe de jesus 3 g a madero", "estado de mexico nezahualcoyotl"),
  // antes que un nombre más corto que cabe en ella ("madero", "ayutla 2"); con un tipo de lugar dicho, solo si esa palabra es su nombre
  // (nombreDicho). Si no hay nombre y se nombró un país, se busca sin él: "san felipe 2 chile" es "san felipe 2", y el país va en pais
  let { nombre, abrev } = await nombreDicho(ws, dictado);
  // sin el país, tal cual ("la serena": el artículo es del nombre); y si no, sin las palabras de conexión que sobran ("san felipe 2 de chile")
  const sinPaisTal = ePais ? ws.filter((w) => !norm(ePais.utteranceText || ePais.sourceText || '').split(' ').includes(w)) : [];
  const sinPais = sinConectores(sinPaisTal);
  if (!nombre && sinPaisTal.length && sinPaisTal.length < ws.length) ({ nombre, abrev } = await nombreDicho(sinPaisTal, dictado));
  if (!nombre && sinPais.length && sinPais.length < sinPaisTal.length) ({ nombre, abrev } = await nombreDicho(sinPais, dictado));
  // una unidad: su nombre, o su nombre con la abreviatura que lleva ("acacoyagua chs", aunque también haya un municipio así)
  const lugarDicho = PALABRA_LUGAR.test(dictado);
  // con un tipo de lugar dicho, es unidad solo si esa palabra es parte de su nombre y el nombre lleva número o sufijo ("ciudad del
  // maiz 1" sí; "ciudad insurgentes", que es una ciudad, no)
  const lugarEnNombre = !!nombre && PALABRA_LUGAR.test(nombre.texto) && (/\b\d+\b/.test(nombre.texto) || !!abrev);
  const esUnidad = !!nombre && (PALABRA_UNIDAD.test(dictado) ? nombre.unidad : (!lugarDicho || lugarEnNombre) && (nombre.intent === 'mapa.unidad' || (!!abrev && !!unidadPorSufijo(nombre.texto, abrev, ''))));
  // y todo lo dicho es ese nombre, sin verbo ni otra palabra: NLP.js a veces lo toma por un dato ("atoyac de alvarez 4")
  // y todo lo dicho es ese nombre, con palabras de relleno antes ("la unidad estado de mexico", "muéstrame atoyac de alvarez 4")
  const cola = nombre ? (nombre.texto + (abrev ? ' ' + abrev : '')).split(' ') : [];
  const soloNombre = cola.length > 0 && cola.length <= ws.length && ws.slice(-cola.length).join(' ') === cola.join(' ') && ws.slice(0, ws.length - cola.length).every((w) => FILLER_SET.has(w) || w === clave);
  // una orden de mostrar: "muéstrame el municipio de X" no es un dato aunque NLP.js lo crea así
  const orden = /^(muestra|muestrame|ensena|ensename|lleva|llevame|ve|vete|vamos|ubica|busca|pon|ponme)\b/.test(dictado);
  // el nombre dicho entero (o con su abreviatura) se busca primero, exacto, al resolver; un tramo final no basta ("… g a madero")
  // el nombre dicho entero (o con su abreviatura) se busca primero, exacto, al resolver; un tramo final no basta ("… g a madero").
  // Una unidad dicha al final con otras palabras delante ("cuánto vendió temuco 7") también, salvo que lo dicho entero ya sea un
  // nombre ("san pedro y san pablo ayutla 2", más de seis palabras: no lo recorta "ayutla 2")
  if (nombre && (soloNombre || abrev)) slotLargo = nombre.texto;
  else if (nombre?.unidad && !lugarDicho && /[a-z]/.test(nombre.texto) && !(await nombreEnLexico(slotLargo))) slotLargo = nombre.texto;
  // una pregunta de datos con el nombre de un lugar o una unidad ("cuota de antioquia", "diagnóstico de merida 100"): si trae una
  // palabra de consulta fuera del nombre, no es una orden del mapa, aunque el nombre exista y NLP.js dude. Una frase que nombra el
  // mapa, el buscador o la razón social ("abre el mapa de ventas", "quita la búsqueda de cuotas") es del mapa aunque traiga esa palabra
  const nombreTok = new Set(nombre ? norm(nombre.texto + ' ' + abrev).split(' ') : []);
  const datoEnTexto = !/\b(mapa|buscador|busqueda|razon social)\b/.test(dictado) && (DATOS_CONSULTA_FRASE.test(dictado) || ws.some((w) => DATOS_CONSULTA.has(w) && !nombreTok.has(w)));
  const datoDudoso = intent.startsWith('datos.') && !datoEnTexto && (res.score < 0.9 || (soloNombre && (esUnidad || orden)));
  // una unidad con nombre de lugar manda sobre un "mostrar" genérico ("muéstrame acula ver" → ACULA, VER)
  if (nombre && !datoEnTexto && (intent === 'None' || datoDudoso || CONTROL_MAPA.has(intent) || (esUnidad && intent === 'mapa.mostrar'))) intent = esUnidad ? 'mapa.unidad' : nombre.intent === 'mapa.unidad' ? 'mapa.mostrar' : nombre.intent;
  // lo que NLP.js toma por un mapa con poca seguridad, con una palabra de datos ("cuánto facturó la farmacia merida 100", 0,83), es
  // una pregunta de datos: no se contesta en el mapa (el atajo de datos o el chat la responden)
  if (datoEnTexto && intent.startsWith('mapa.') && res.score < 0.9) intent = 'None';
  // una pregunta de ventas por semana ("ventas de caldas la semana pasada") el modelo no la conoce (no tiene semanas): es de datos.
  // El atajo no la contesta ("semana" no está en su vocabulario) y va a n8n.
  if (intent === 'None' && datoEnTexto && /\bsemana\b/.test(dictado) && /\b(ventas?|vende|vendio|vendimos|vendido)\b/.test(dictado)) intent = 'datos.venta';
  // un país dicho solo ("chile", "méxico"): NLP.js lo toma por un dato o por nada; el país es la orden
  if (ePais && !sinEntidad(slot, ePais).trim() && (intent === 'None' || datoDudoso)) intent = 'mapa.mostrar';
  // "muéstrame jalisco" con poca confianza: un lugar o una unidad tras un verbo de mostrar sigue siendo una orden
  if (intent === 'None' && !datoEnTexto && (eEstado || ePais || clave) && /\b(muestra|ensena|lleva|ve|vamos|ver|abre|busca|pon|ubica|donde)/.test(dictado)) intent = 'mapa.mostrar';
  // y una orden que empieza con verbo de mostrar y trae un nombre que el modelo no conoce ("muéstrame playa del carmen")
  if (intent === 'None' && !datoEnTexto && slot && /^(muestra|muestrame|ensena|ensename|lleva|llevame|ve|vete|vamos|ubica|busca|pon|ponme)\b/.test(dictado)) intent = 'mapa.mostrar';
  // (las pistas de palabra clave —cerrar buscador, razón social, contacto, unidad— tampoco mandan sobre una pregunta de datos)
  intent = datoEnTexto ? intent : hintIntent(dictado, intent);
  // NLP.js clasifica por verbos; con pocas palabras se confunde ("muéstrame la 473" ≈ "muéstrame el mapa"). Lo que se nombró
  // manda: una clave es una unidad; un estado o país nombrado no es "abrir el mapa" ni "volver al país"
  if (clave && ['mapa.mostrar', 'mapa.abrir', 'mapa.pais'].includes(intent)) intent = 'mapa.unidad';
  else if ((eEstado || ePais) && ['mapa.abrir', 'mapa.pais'].includes(intent) && slot) intent = 'mapa.mostrar';
  const resto = sinEntidad(sinEntidad(slot, ePais), eEstado);
  return {
    text: clean, dictado, intent, score: +res.score.toFixed(3),
    estado: eEstado?.option || '', estadoIso: eEstado ? estados.get(eEstado.option) : '', pais: ePais?.option || '',
    clave, claveSuelta: clave ? '' : k, slot, slotLargo, abrev, resto,
    // lo dicho sin el país nombrado ("san felipe 2 chile" → "san felipe 2"); sin país, lo mismo que slot y slotLargo
    slotSinPais: ePais ? sinEntidad(slot, ePais) : slot, slotLargoSinPais: ePais ? sinEntidad(slotLargo, ePais) : slotLargo,
    // consultas de datos (voice-nlu-datos.js): { negocio, desglose, periodo, canal, medida } con lo que se nombró
    datos: intent.startsWith('datos.') ? piezasDatos(entities) : null,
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

const LUGARES = ['ESTADOS', 'MUNICIPIOS', 'CIUDADES'];
/**
 * Dónde buscar un "mostrar", según lo dicho (dictado normalizado). Un nombre con número es una unidad ("insurgentes 1",
 * "ciudad obregón 5"): unidades primero. "ciudad", "municipio", "alcaldía" o "estado" dichos: solo lugares de ese tipo, aunque el
 * nombre también sea de una unidad. Sin nada de eso: todo, en el orden de siempre.
 */
function seccionesDeLugar(dictado) {
  const d = dictado.trim();
  if (/\b\d+\b/.test(d)) return ['UNIDADES', ...SECTION_FOR['mapa.mostrar'].filter((s) => s !== 'UNIDADES')];
  const tipo = /\b(municipio|alcaldia)\b/.test(d) ? 'MUNICIPIOS' : /\bciudad\b/.test(d) ? 'CIUDADES' : /\b(estado|entidad)\b/.test(d) ? 'ESTADOS' : '';
  if (tipo) return [tipo, ...LUGARES.filter((s) => s !== tipo)];
  return SECTION_FOR['mapa.mostrar'];
}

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

// Cómo se elige el nombre dicho entre los datos. true: léxico hablado (voice-lexicon.js) y top por parecido escrito y fonético
// (voice-fuzzy.js). false: como antes, el orden del buscador (Fuse + Levenshtein, map-buscador.js buscar) con matchScore; ahí todo
// lo aproximado empataba en 1 y ganaba el nombre más corto, por eso "shiamo" no llegaba a SIHAMO.
const BUSQUEDA_FONETICA = true;
const MIN_SIM = 0.72;          // parecido mínimo (0..1) para aceptar un candidato cuando se busca en varias secciones
const MIN_SIM_SECCION = 0.7;   // … cuando se pidió una sección concreta ("razón social …", "contacto …", "unidad …"); 0,62 aceptaba "zorro 7" = TORRE 7
const EMPATE = 0.02;           // candidatos de la misma sección a menos de esto del mejor: se pregunta cuál
const TOP = 5;

let lexicoP = null;
/** Léxico hablado de todo lo que se puede pedir (se arma una vez, ~0.2 s, al abrir el micrófono del mapa). */
export function lexico() {
  if (!lexicoP) lexicoP = catalogo().then(crearLexico).catch((e) => { lexicoP = null; throw e; });
  return lexicoP;
}

/**
 * La mejor fila para lo dicho, solo del país `iso`, en las secciones dadas (en orden de preferencia). En este orden:
 *   1. una forma hablada idéntica del léxico ("si amo" → FARMACIAS SIHAMO; "maria vallejo" → MA. LUISA VALLEJO RAMIREZ)
 *   2. una forma que suena igual ("lujoza" → GRUPO LUJOSA)
 *   3. el parecido escrito y fonético con todas las formas (voice-fuzzy.js)
 * La fila trae sim (0..1), score (= sim × 4, la escala de antes), como (exacto | sonido | parecido), top (los mejores
 * candidatos, para la consola) y, si varios de la misma sección empatan, opciones: todas las filas empatadas (Benito Juárez
 * está en 7 estados). Con un estado abierto en el mapa (ent) gana el de ese estado sin preguntar.
 * sinOtros: el país se dijo junto al nombre ("san felipe 2 chile"): no se busca en otros países aunque el activo no tenga nada.
 */
async function resolve(slot, sections, iso, ent = '', largo = '', { sinOtros = false } = {}) {
  if (!BUSQUEDA_FONETICA) return resolveFuse(slot, sections, iso);
  if (!slot || slot.length < 2) return null;
  const lex = await lexico();
  const q = consulta(slot);
  let cands = buscarCands(lex, q, slot, sections, iso, largo);
  const minSim = sections.length === 1 ? MIN_SIM_SECCION : MIN_SIM;
  // nada en el país activo: se busca en los demás ("razón social líderes" estando en Chile → México); pick cambia de país.
  // Y un parecido de este país no gana a un nombre exacto de otro ("armenia" dicho en México es la ciudad de Colombia, no ARMERIA)
  if (OTROS_PAISES && iso && !sinOtros) {
    const aqui = cands[0];
    if (!(aqui?.sim >= minSim) || aqui.como === 'parecido') {
      const fuera = buscarCands(lex, q, slot, sections, '', largo);
      if (fuera[0]?.sim >= minSim && (!(aqui?.sim >= minSim) || fuera[0].como === 'exacto')) cands = fuera;
    }
  }
  const best = cands[0];
  console.info(`[simi-nlu] candidatos para "${slot}" (${best?.como || 'nada'}):`, cands.slice(0, TOP).map((c) => `${c.f.row.section} ${c.f.row.label} ${paisDeFila(c.f.row.section, c.f.row.doc)} ${c.sim.toFixed(2)}`));
  if (!best || best.sim < minSim) return null;
  let empatados = cands.filter((c) => c.rank === best.rank && best.sim - c.sim <= EMPATE).map((c) => c.f.row);
  // el estado abierto desempata solo lugares (un contacto o una razón social tiene unidades en varios estados)
  if (empatados.length > 1 && ent && ['MUNICIPIOS', 'CIUDADES'].includes(empatados[0].section)) {
    const delEstado = empatados.filter((r) => norm(r.doc?.ent || r.doc?.props?.estado || '') === norm(ent));
    if (delEstado.length === 1) empatados = delEstado;
  }
  const fila = empatados.length > 1 ? empatados[0] : best.f.row;
  return {
    section: fila.section, label: fila.label, doc: fila.doc, field: fila.field, sim: best.sim, score: best.sim * 4, como: best.como,
    top: cands.slice(0, TOP).map((c) => ({ section: c.f.row.section, label: c.f.row.label, sim: +c.sim.toFixed(3) })),
    ...(empatados.length > 1 ? { opciones: empatados } : {}),
  };
}

// false: como antes, la voz solo busca en el país activo
const OTROS_PAISES = true;

const numCache = new Map();
/** Los números de un texto o de una fila, sin ceros a la izquierda y sin el código de la unidad ("F0268-TEMUCO 7" → "7"). */
function numerosDe(texto) {
  let n = numCache.get(texto);
  if (n === undefined) {
    n = norm(String(texto ?? '').replace(/^\s*[A-Za-z]{0,3}\d+\s*-\s*/, '')).split(' ')
      .filter((w) => /^\d+$/.test(w)).map((w) => w.replace(/^0+(?=\d)/, '')).join(' ');
    if (numCache.size > 50000) numCache.clear();
    numCache.set(texto, n);
  }
  return n;
}

/** Candidatos ordenados (mejor primero) para lo dicho en las secciones dadas; iso '' = todos los países. */
function buscarCands(lex, q, slot, sections, iso, largo) {
  const rankDe = (f) => {
    const rank = sections.indexOf(f.row.section);
    if (rank < 0) return -1;
    const p = paisDeFila(f.row.section, f.row.doc);
    return iso && p && p !== iso ? -1 : rank;   // solo el país pedido
  };
  // si el nombre trae números, tienen que ser los dichos: "el oro 3" no es EL ORO 2 (el sonido y el parecido los dejaban pasar).
  // Un lugar sin números no se descarta ("top 10 de cartagena" sigue siendo CARTAGENA; "el oro 3" → el municipio EL ORO), pero una
  // unidad sin número no es la que se dijo con número ("el oro 3" no es EL ORO, DURANGO)
  const numeros = numerosDe(q.texto);
  const numerosOk = (f) => { if (!numeros) return true; const nf = numerosDe(f.row.label); return nf ? nf === numeros : f.row.section !== 'UNIDADES'; };
  let cands = [];
  const de = (lista, sim, como) => { for (const f of lista || []) { if (!numerosOk(f)) continue; const rank = rankDe(f); if (rank >= 0) cands.push({ f, rank, sim, como }); } };
  // el nombre completo como se dijo primero ("ciudad obregon"), luego sin palabras de relleno
  if (largo && largo !== slot) de(lex.exacto.get(consulta(largo).junto), 1, 'exacto');
  if (!cands.length) de(lex.exacto.get(q.junto), 1, 'exacto');
  if (!cands.length) de(lex.fon.get(q.fon), 0.97, 'sonido');
  if (!cands.length) {
    for (const f of lex.filas) {
      const rank = rankDe(f);
      if (rank < 0 || !numerosOk(f)) continue;
      let sim = 0;
      for (const forma of f.formas) { const s = similitud(q, forma); if (s > sim) sim = s; }
      if (sim >= 0.5) cands.push({ f, rank, sim, como: 'parecido' });
    }
  }
  const orden = (c) => c.sim - c.rank * 0.01;   // empate entre secciones: gana la preferida
  cands.sort((a, b) => orden(b) - orden(a) || a.f.row.label.length - b.f.row.label.length);
  return cands.filter((c, i) => cands.findIndex((d) => d.f === c.f) === i);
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
 * Ejecuta una orden del mapa. Devuelve { reply, clip | voz, pregunta? } para que Simi lo diga, o null si no es una orden del
 * mapa. `input`: lo dictado, o la lista de interpretaciones del dictado (hasta 5, la más probable primero): se ejecuta la que
 * mejor corresponde a algo de los datos ("si amo" gana a "sí, amo" si es la que encuentra una razón social).
 *   clip      id de una frase pregrabada completa (web/voice/frases, voice-clips.js)
 *   voz       trozos a concatenar ("Te muestro", "el estado de", "Morelos")
 *   pregunta  true: Simi preguntó cuál de varios (empate); la siguiente frase puede ser solo la respuesta ("la segunda",
 *             "Quintana Roo", "Vallejo").
 * host: { closeMap() } cierra el mapa ("cierra el mapa"). Con el mapa cerrado no hace nada (null).
 */
export async function mapCommand(input, host = {}) {
  if (!mapControl.isOpen()) return null;   // solo en la sección del mapa
  const alts = (Array.isArray(input) ? input : [input]).map((t) => String(t ?? '').trim()).filter(Boolean).slice(0, 5);
  if (!alts.length) return null;
  const iso = mapControl.focusIso();
  // ¿responde a la pregunta de antes?
  if (pendiente && Date.now() - pendiente.t < PENDIENTE_MS) {
    const row = respuestaAPendiente(alts);
    if (row?.aclarar) return preguntar(row.aclarar);   // la respuesta no basta: se pregunta de nuevo, entre menos opciones
    if (row) { pendiente = null; return irA(row); }
  }
  let best = null;
  for (const [i, text] of alts.entries()) {
    let u;
    try { u = await understand(text); } catch (e) { console.warn('[simi-nlu] sin NLP.js', e); return null; }
    if (!u.intent.startsWith('mapa.')) continue;
    const row = FILA_INTENTS.has(u.intent) ? await elegir(u, iso) : null;
    const conf = (FILA_INTENTS.has(u.intent) ? (row ? row.sim ?? 1 : 0) : 1) - i * 0.005;   // empate: la más probable del dictado
    if (!best || conf > best.conf) best = { u, row, conf };
    if (conf >= 0.97) break;
  }
  if (!best) return null;
  pendiente = null;
  const { u, row } = best;
  console.info('[simi-nlu]', u, row);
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
  if (!row) {
    const conPais = !!u.pais && u.slotSinPais !== u.slot;   // el país dicho junto al nombre: se buscó en ese país
    // lo buscado sin ese país; si lo que queda es solo un número, el país era parte del nombre ("mexico 1")
    const buscado = conPais && /[a-z]/.test(u.slotSinPais) ? u.slotSinPais : u.slot;
    const dicho = u.clave ? 'la unidad ' + u.clave.toUpperCase() : buscado || u.text;
    return R(`[pensativo] No encontré ${dicho} en ${PAISES_HABLADOS[isoDelNombre(u, iso)] || 'el mapa'}. ¿Me lo dices de otra forma?`, { clip: 'no_encontre' });
  }
  if (row.opciones) return preguntar(row.opciones);
  return irA(row);
}
const FILA_INTENTS = new Set(['mapa.mostrar', 'mapa.unidad', 'mapa.agrupar_razon', 'mapa.agrupar_contacto']);

async function irA(row) {
  if (!(await mapControl.ready())) return R('[triste] El mapa no terminó de cargar. Intenta otra vez.', { clip: 'no_cargo' });
  const ok = await mapControl.pick(row);
  if (!ok) return R('[triste] No pude llevarte ahí.', { clip: 'no_pude' });
  return respuesta(row);
}

// ---- empates: Simi pregunta cuál ----
const PENDIENTE_MS = 45000;   // la pregunta vale este tiempo
let pendiente = null;         // { opciones: [fila], t }
const PLURAL = { MUNICIPIOS: 'municipios', CIUDADES: 'ciudades', UNIDADES: 'unidades', CONTACTOS: 'contactos', 'RAZON SOCIAL': 'razones sociales', DIRECCIONES: 'direcciones', ESTADOS: 'estados' };
/** Cómo se distingue una opción al decirla: el nombre y, si es municipio, su estado. Una unidad lleva su estado ("San Felipe 2
 *  (Baja California)") y, si las opciones son de varios países, el suyo ("San Felipe 2 (Valparaíso, Chile)"). conClave: además
 *  su clave, para dos opciones que dirían lo mismo ("Colima 5 (Colima, clave 1450)"). */
const textoOpcion = (r, variosPaises = false, conClave = false) => {
  if (r.section === 'UNIDADES') {
    const nombre = nombreUnidad(r.label, r.doc?.props?.cve);
    const cve = r.doc?.props?.cve;
    const lugar = [r.doc?.props?.estado ? entidadHablada(r.doc.props.estado).nombre : '', variosPaises ? PAISES_HABLADOS[r.doc?.props?.pais] || '' : '', conClave && cve ? `clave ${cve}` : '']
      .filter(Boolean).join(', ');
    // sin la abreviatura de estado del nombre, con o sin su código entre paréntesis ("…, BC", "…, Bc (Fp)")
    return lugar ? `${nombre.replace(/,\s*[^,(]{2,4}(\s*\([^)]*\))?\s*$/, '')} (${lugar})` : nombre;
  }
  const n = nombreBonito(r.label).replace(/[.,\s]+$/, '');
  return r.section === 'MUNICIPIOS' && r.doc?.ent ? `${n}, ${entidadHablada(r.doc.ent).nombre}` : n;
};
// con comas dentro de una opción ("Granjas México 1, Iztacalco (Ciudad de México)") las opciones se separan con punto y coma
const listaY = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(xs.some((x) => x.includes(',')) ? '; ' : ', ') + ' o ' + xs[xs.length - 1] : xs[0] || '');

/** Varias filas empatan: Simi pregunta y guarda las opciones para la siguiente frase. */
function preguntar(opciones) {
  pendiente = { opciones, t: Date.now() };
  const sec = opciones[0].section;
  const mismoNombre = opciones.every((r) => norm(r.label) === norm(opciones[0].label));
  if (sec === 'MUNICIPIOS' && mismoNombre) {
    const estados = opciones.map((r) => entidadHablada(r.doc?.ent || '').nombre).filter(Boolean);
    const lista = estados.length <= 4 ? ` ${listaY(estados)}.` : '';
    return R(`[pensativo] Hay ${opciones.length} municipios que se llaman ${nombreBonito(opciones[0].label)}. ¿De qué estado?${lista}`, { clip: 'de_que_estado', pregunta: true });
  }
  if (opciones.length <= 3) {
    const variosPaises = new Set(opciones.map((r) => paisDeFila(r.section, r.doc))).size > 1;
    const textos = opciones.map((r) => textoOpcion(r, variosPaises));
    // dos opciones que dirían lo mismo (la misma unidad en el mismo estado) se distinguen con su clave
    const finales = textos.map((t, i) => (textos.some((x, j) => j !== i && norm(x) === norm(t)) ? textoOpcion(opciones[i], variosPaises, true) : t));
    return R(`[pensativo] Encontré ${listaY(finales)}. ¿Cuál quieres?`, { clip: 'cual_quieres', pregunta: true });
  }
  const pista = sec === 'CONTACTOS' ? ', por ejemplo el apellido' : sec === 'UNIDADES' ? ', por ejemplo el número o la colonia' : '';
  return R(`[pensativo] Encontré ${opciones.length} ${PLURAL[sec] || 'resultados'} con ese nombre. Dime un poco más${pista}.`, { clip: 'dime_mas', pregunta: true });
}

const ORDINAL = [/\b(primer[oa]?|uno|una|1)\b/, /\b(segund[oa]|dos|2)\b/, /\b(tercer[oa]?|tres|3)\b/, /\b(cuart[oa]|cuatro|4)\b/];
/** La abreviatura de estado que lleva el nombre de una unidad ("San Felipe 2, GTO" → "gto"), o ''. */
const abreviaturaDe = (r) => norm(r.label?.match(/,\s*([^,]{2,4})\s*$/)?.[1] || '');
/** Palabras que pueden ir junto a la respuesta sin cambiar la opción: "la segunda opción", "la segunda, por favor". */
const RELLENO_RESPUESTA = new Set(['opcion', 'opciones', 'favor', 'porfa', 'porfavor']);
/** Lo que una opción puede decir de sí misma al responder, además de su nombre: su abreviatura de estado, su estado y su país
 *  ("gto", "guanajuato", "chile"). Sin su nombre: "san felipe" repetido no es una respuesta. */
function pistasDe(r) {
  const p = r.doc?.props || {};
  const partes = [abreviaturaDe(r), p.estado, p.estado && entidadHablada(p.estado).nombre, r.doc?.ent, r.doc?.ent && entidadHablada(r.doc.ent).nombre, PAISES_HABLADOS[paisDeFila(r.section, r.doc)]];
  return new Set(partes.filter(Boolean).flatMap((x) => norm(x).split(' ')));
}
/** Las palabras que dicen de sí todas las opciones (el país de un pendiente entre municipios de México): no separan a ninguna. */
function pistasComunes(opciones) {
  if (opciones.length < 2) return [];
  const [primera, ...otras] = opciones.map((r) => pistasDe(r));
  return [...primera].filter((w) => otras.every((p) => p.has(w)));
}
/** Si lo que queda de la respuesta (`resto`, sin el ordinal) no dice más que la opción `r`: nada, relleno o lo que solo ella dice de
 *  sí. Las palabras `comunes` (ver pistasComunes) no cuentan: no separan la opción de las demás. */
function restoDeRespuesta(resto, r, comunes = []) {
  if (!resto) return true;
  const pistas = pistasDe(r);
  for (const w of comunes) pistas.delete(w);
  return resto.split(' ').every((w) => RELLENO_RESPUESTA.has(w) || pistas.has(w));
}
/** La opción que eligió la respuesta ("la segunda", "la de Quintana Roo", "Vallejo"); { aclarar } si dice un número que no basta
 *  para elegir ("el número 2" con dos ACAPULCO 2); o null si no responde a la pregunta. */
function respuestaAPendiente(alts) {
  const { opciones } = pendiente;
  for (const t of alts) {
    const d = normalizarDictado(t);
    // "la última", o "la última de chile" si lo que sigue no dice otra opción
    if (/\bultim[oa]\b/.test(d) && restoDeRespuesta(slotText(d.replace(/\bultim[oa]\b/, ' ')), opciones[opciones.length - 1])) return opciones[opciones.length - 1];
    // "el número 2" es el número de la unidad ("ACAPULCO 2"), no la segunda opción: la que lo lleve, si hay una sola
    if (/\bnumero\b/.test(d) && /\b\d+\b/.test(d)) {
      const n = String(Number(d.match(/\b(\d+)\b/)[1]));
      const conNumero = opciones.filter((r) => numerosDe(r.label) === n);
      if (conNumero.length === 1) return conNumero[0];
      // dos con ese número, o ninguna: no se elige en silencio (ni se toma como clave); se pregunta de nuevo
      return { aclarar: conNumero.length > 1 ? conNumero : opciones };
    }
    const k = ORDINAL.findIndex((re) => re.test(d));
    // el ordinal solo, o con palabras que no cambian la opción ("la segunda opción", "la primera de chile"; "dos", "1 bc"). Un
    // número dentro de un nombre no cuenta: "san felipe 2" no elige la segunda opción. Un número suelto es poca prueba: en "la unidad
    // mexico 1" pregunta por otra unidad, no por la primera opción de un pendiente de México, así que lo que dicen todas no cuenta
    const resto = k >= 0 ? slotText(d.replace(ORDINAL[k], ' ')) : '';
    const numeroSuelto = k >= 0 && /\d/.test(d.match(ORDINAL[k])[0]);
    if (k >= 0 && k < opciones.length && d.split(' ').length <= 4 && restoDeRespuesta(resto, opciones[k], numeroSuelto ? pistasComunes(opciones) : [])) return opciones[k];
    // la clave de la unidad: "la clave 1450", "fc0392", "863"
    const clave = partesClave(claveEnTexto(slotText(d)));
    const porClave = clave ? opciones.filter((r) => { const p = partesClave(r.doc?.props?.cve || r.doc?.cve); return !!p && p.num === clave.num && p.letras === clave.letras; }) : [];
    if (porClave.length === 1) return porClave[0];
    const slot = slotText(d);
    if (!slot) continue;
    // un número que ninguna opción lleva no responde a la pregunta: "la unidad mexico 1" con dos La Paz es otra orden
    if (!slot.split(' ').filter((w) => /^\d+$/.test(w)).every((w) => opciones.some((r) => numerosDe(r.label).split(' ').includes(String(Number(w)))))) continue;
    const q = consulta(slot);
    const sims = opciones.map((r) => {
      const formas = [...formasHabladas(r.section, r.label, r.doc?.props?.cve || r.doc?.cve), textoOpcion(r), textoOpcion(r, true), abreviaturaDe(r)];
      if (r.doc?.ent) formas.push(r.doc.ent, entidadHablada(r.doc.ent).nombre);
      if (r.doc?.props?.estado) formas.push(r.doc.props.estado, entidadHablada(r.doc.props.estado).nombre);
      if (r.doc?.props?.pais) formas.push(PAISES_HABLADOS[r.doc.props.pais]);   // "la de Chile"
      return Math.max(...formas.filter(Boolean).map((f) => similitud(q, f)));
    });
    const max = Math.max(...sims);
    const cuantos = sims.filter((s) => s >= max - 0.03).length;
    if (max >= 0.75 && cuantos === 1) return opciones[sims.indexOf(max)];
  }
  return null;
}

/** Qué fila del mapa corresponde a lo entendido (ver el orden arriba). */
/** El país en el que se busca el nombre: el que se dijo junto a él ("san felipe 2 chile"), o el activo. */
const isoDelNombre = (u, iso) => (u.pais && u.slotSinPais !== u.slot ? u.pais : iso);

async function elegir(u, iso) {
  const isoNombre = isoDelNombre(u, iso);
  // una unidad con esa abreviatura de estado: "acacoyagua chs" es ACACOYAGUA, CHS, no el municipio del mismo nombre
  if (u.abrev && (u.intent === 'mapa.unidad' || u.intent === 'mapa.mostrar')) {
    const porSufijo = unidadPorSufijo(u.slotLargo, u.abrev, isoNombre);
    if (porSufijo) return { ...porSufijo, sim: 1 };
  }
  if (u.clave && (u.intent === 'mapa.unidad' || u.intent === 'mapa.mostrar')) {
    const byKey = unidadPorClave(u.clave, isoNombre);
    if (byKey) return { ...byKey, sim: 1 };
  }
  if (u.intent === 'mapa.mostrar' || u.intent === 'mapa.unidad') {
    // país nombrado y nada más ("muéstrame colombia"): ese país; el activo vuelve a su vista general
    if (u.pais && !u.estado && !u.resto) return { section: 'PAÍSES', label: u.pais, doc: { iso: u.pais }, field: 'pais', sim: 1 };
    // el estado dicho no manda si la orden trae número (una unidad: "chihuahua 83", "ensenada 39 bc") o si el tipo es municipio o
    // ciudad ("el municipio de aguascalientes"); con "estado" o "entidad" dichos, sí
    const conNumero = /\b\d+\b/.test(u.dictado);
    const municipioOCiudad = /\b(municipio|alcaldia|ciudad)\b/.test(u.dictado) && !/\b(estado|entidad)\b/.test(u.dictado);
    if (u.estado && u.intent === 'mapa.mostrar' && !conNumero && !municipioOCiudad && (!u.pais || u.pais === u.estadoIso)) {
      const estadoRow = { section: 'ESTADOS', label: u.estado, doc: { iso: u.estadoIso }, field: 'estado', sim: 1 };
      // con el país dicho ("valparaiso chile"), ese estado, no un municipio del país activo con el mismo nombre
      if (u.estadoIso === iso || u.pais) return estadoRow;
      // estado de otro país: antes, ¿lo dicho existe en el país activo? ("santiago" en México)
      // con "estado" dicho, solo otro estado de este país con ese nombre cuenta, no un municipio o una ciudad ("el estado de los lagos")
      const local = await resolve(u.slot, /\b(estado|entidad)\b/.test(u.dictado) ? ['ESTADOS'] : ['MUNICIPIOS', 'CIUDADES', 'ESTADOS'], iso, mapControl.focusEnt?.(), u.slotLargo);
      return local && (local.sim ?? local.score / 4) >= 0.95 ? local : estadoRow;
    }
    // "el estado de X" sin un estado de este país que se llame X: el estado de otro país antes que un municipio o una ciudad con
    // ese nombre ("el estado de los lagos" es la región de Chile, no Lagos de Moreno)
    if (u.intent === 'mapa.mostrar' && /\b(estado|entidad)\b/.test(u.dictado) && !conNumero) {
      const deEstado = await resolve(u.slot, ['ESTADOS'], iso, '', u.slotLargo);
      if (deEstado) return deEstado;
    }
  }
  const sections = u.intent === 'mapa.mostrar' ? seccionesDeLugar(u.dictado) : SECTION_FOR[u.intent] || SECTION_FOR['mapa.mostrar'];
  let row;
  if (u.pais && u.slotSinPais !== u.slot) {
    // el país dicho junto al nombre: lo dicho entero si es un nombre exacto; o si el país es parte del nombre ("mexico 1" es
    // AV. MEXICO 1: lo que queda sin el país es solo un número); o si no queda nada más ("razón social farmacias chile"). Si no,
    // el nombre sin el país, en ese país y no en otros
    const entero = await resolve(u.slot, sections, u.pais, mapControl.focusEnt?.(), '');
    const palabraPais = norm(PAISES_HABLADOS[u.pais] || '');
    const paisEnNombre = !!palabraPais && entero?.section === 'UNIDADES' && /^\d+$/.test(u.slotSinPais) && norm(entero.label).includes(palabraPais);
    row = !u.slotSinPais || entero?.como === 'exacto' || paisEnNombre ? entero : await resolve(u.slotSinPais, sections, u.pais, '', u.slotLargoSinPais, { sinOtros: true });
  } else {
    row = await resolve(u.slot, sections, iso, mapControl.focusEnt?.(), u.slotLargo);
  }
  // "la unidad mérida 81" no se encontró como nombre: el número como clave, por si acaso. Pero "el oro 3" no es la unidad 03: sin
  // una palabra de unidad, un nombre dicho no se descarta por un número
  const hayNombre = u.dictado.split(' ').some((w) => !/\d/.test(w) && !FILLER_SET.has(w));
  if (!row && u.claveSuelta && (u.intent === 'mapa.unidad' || u.intent === 'mapa.mostrar') && (PALABRA_UNIDAD.test(u.dictado) || !hayNombre)) {
    const byKey = unidadPorClave(u.claveSuelta, isoNombre);
    if (byKey) return { ...byKey, sim: 0.8 };
  }
  return row;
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
const ALTERNATIVAS = 5;              // interpretaciones que se piden al dictado (1 = solo la más probable, como antes)
const LISTEN_AFTER_QUESTION = true;  // tras "¿cuál quieres?" el micrófono se abre solo para la respuesta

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
  const speak = (reply, clip, then) => {
    const texto = reply.replace(/\[[^\]]*\]/g, '').trim();   // sin la expresión ([feliz]…), que es para Simi
    show(texto, Math.max(then ? 9000 : 4500, texto.length * 75));   // las respuestas de datos son largas: que alcance a leerse
    sayWithClip(mic.host.simi, clip, reply, () => { mic.host.simi?.expr?.('neutro'); then?.(); });
  };
  /** text: lo dictado o sus interpretaciones (la más probable primero; ver mapCommand).
   *  opts.remoto: la consulta viene del celular; su tarjeta no se monta en la pantalla, va a opts.onCargando(pregunta, {lento})
   *  y opts.onTarjeta(tarjeta) (remote-bridge.js la manda al celular). Lo demás (voz, estado) no cambia. */
  async function run(text, opts = {}) {
    const alts = Array.isArray(text) ? text : [text];
    setState('thinking');
    show('«' + alts[0] + '»');
    let res = null;
    // una pregunta de ventas ("dame la venta de Jalisco") va a datos aunque nombre un lugar: si no, el mapa vuela a Jalisco y no
    // contesta. Lo decide la interpretación más probable; las demás solo cuentan si el mapa no entendió nada.
    let u0 = null;
    try { u0 = await understand(alts[0]); } catch (e) { /* sin NLP.js: mapCommand lo dirá */ }
    const deDatos = !!u0?.intent?.startsWith('datos.');
    if (!deDatos) { try { res = await mapCommand(alts, { closeMap: mic.host.closeMap }); } catch (e) { console.warn('[simi-nlu]', e); } }
    // consulta de ventas: el atajo SQL (rápido) o n8n SIMIBOT-UI; la respuesta va en la tarjeta del mapa (map-datos-card.js)
    if (!res) {
      try {
        const [{ datosCommand }, card] = await Promise.all([import('./voice-datos.js'), import('./map-datos-card.js')]);
        let turnoCard = 0;
        res = await datosCommand(alts, understand, {
          espera: (pregunta, { lento }) => {
            if (opts.remoto) opts.onCargando?.(pregunta, { lento });
            else turnoCard = card.cargando(pregunta, { lento });
            if (lento) speak('[pensativo] Déjame revisar…', null);   // n8n tarda: que se note que sí escuchó
          },
        });
        if (res?.tarjeta) { if (opts.remoto) opts.onTarjeta?.(res.tarjeta); else card.mostrar(res.tarjeta, turnoCard); }
      } catch (e) { console.warn('[simi-datos]', e); }
    }
    setState('');
    // si Simi preguntó cuál ("¿de qué estado?"), vuelve a escuchar al terminar de decirlo
    const reescucha = res?.pregunta && LISTEN_AFTER_QUESTION ? () => { if (!mic.rec) listen(); } : null;
    speak(res ? res.reply : '[pensativo] Aquí en el mapa solo entiendo órdenes como «muéstrame Jalisco» o «regresa al país».', res ? (res.voz || res.clip) : 'solo_mapa', reescucha);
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
    // el español del país activo; varias interpretaciones: mapCommand se queda con la que encuentra algo en los datos
    rec.lang = { CL: 'es-CL', CO: 'es-CO' }[mapControl.focusIso()] || 'es-MX';
    rec.interimResults = true; rec.maxAlternatives = ALTERNATIVAS;
    setState('listening');
    show('Te escucho…');
    rec.onresult = (e) => {
      const t = [...e.results].map((r) => r[0].transcript).join(' ').trim();
      show(t);
      const last = e.results[e.results.length - 1];
      if (last.isFinal && t) {
        const antes = [...e.results].slice(0, -1).map((r) => r[0].transcript).join(' ');
        const alts = [...last].map((a) => (antes + ' ' + a.transcript).trim()).filter(Boolean);
        console.info('[simi-nlu] dictado:', alts);
        stop(); run(alts.length ? alts : [t]);
      }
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
  window.simiMapa = (t, opts) => run(t, opts);   // también una lista: simiMapa(['razón social sí, amo', 'razón social si amo'])
  lexico().catch(() => {});          // el léxico hablado se arma mientras tanto (~0.2 s), no en la primera orden
}

/** Empieza (o cancela) a escuchar una orden para el mapa. Requiere attachMapMic (el mapa abierto). */
export function listenMapCommand() { mic?.toggle(); }

// consola: simiNlu('muéstrame edomex') → lo entendido (sin mover el mapa)
window.simiNlu = (t) => understand(t);
// consola: el top de candidatos para un nombre, sin mover el mapa. simiTop('si amo', 'RAZON SOCIAL') · simiTop('coyoacan')
window.simiTop = async (t, seccion) => (await resolve(slotText(normalizarDictado(t)), seccion ? [seccion] : SECTION_FOR['mapa.mostrar'], mapControl.focusIso()))?.top || [];
// consola: adónde iría la orden, sin mover el mapa. simiDestino('muéstrame la ciudad de jalisco') → intención, sección y fila
window.simiDestino = async (t) => {
  const u = await understand(t);
  const row = FILA_INTENTS.has(u.intent) ? await elegir(u, mapControl.focusIso()) : null;
  return { intent: u.intent, estado: u.estado, pais: u.pais, clave: u.clave, slot: u.slot, seccion: row?.section ?? null, etiqueta: row?.label ?? null, sim: row ? +(row.sim ?? 0).toFixed(2) : null, empates: row?.opciones?.length ?? 0, opciones: (row?.opciones || []).map((o) => o.label) };
};
