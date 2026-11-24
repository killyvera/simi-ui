// voice-lexicon.js: léxico hablado del mapa. De cada nombre de los datos (razón social, contacto, unidad, ciudad, municipio,
// estado, país) arma las formas en que se DICE, para encontrarlo por voz con una búsqueda directa antes de recurrir al parecido
// (voice-fuzzy.js). Puro, sin DOM; los diccionarios están en voice-nlu-corpus.js.
//   "FARMACIAS SIHAMO, S.A. DE C.V."      → farmacias sihamo · sihamo · si amo
//   "BCC SALUD, S.A. DE C.V."             → bcc salud · be ce ce salud
//   "74229-MERIDA 81, YUC"                → merida 81 · merida 81 yucatan
//   "F0318-MALL ARAUCO ESTACION 2"        → mall arauco estacion 2 · mol arauco estacion 2
//   "MA. LUISA VALLEJO RAMIREZ" (contacto) → maria luisa vallejo ramirez · maria vallejo · vallejo ramirez · …
//   "GUSTAVO A. MADERO" (municipio)       → gustavo a madero
// Índices: forma exacta (sin espacios: "si amo" = "siamo") y clave fonética (suena igual) → filas.
import { ESTADO_ABREV, ABREVIATURAS, EXTRANJERAS, ALIAS_NOMBRES } from './voice-nlu-corpus.js';
import { normaliza, fonetica } from './voice-fuzzy.js';

/** Palabras que no distinguen un nombre: se quitan para la forma corta ("farmacias sihamo s a de c v" → "sihamo"). */
const GENERICAS = new Set([
  'farmacia', 'farmacias', 'drogueria', 'droguerias', 'del', 'dr', 'doctor', 'simi', 'de', 'la', 'el', 'los', 'las', 'y',
  's', 'a', 'c', 'v', 'sa', 'cv', 'rl', 'spa', 'sas', 'api', 'ltda', 'limitada', 'eirl', 'cia', 'compania', 'sociedad', 'e', 'i', 'r', 'l', 'p',
]);
/** Tipo de empresa al inicio de una razón social: se dice a veces y a veces no. */
const TIPO_EMPRESA = new Set([
  'grupo', 'inversiones', 'comercial', 'comercializadora', 'distribuidora', 'corporativo', 'corporacion', 'farmaceutica',
  'servicios', 'operadora', 'empresa', 'empresas', 'negocios', 'administradora', 'importadora', 'sociedad', 'salud',
]);
const LEGALES =/\b(s\.?\s?a\.?\s?p\.?\s?i\.?|s\.?\s?a\.?|s\.?\s?de\s?r\.?\s?l\.?|de\s+c\.?\s?v\.?|c\.?\s?v\.?|spa|ltda\.?|limitada|e\.?\s?i\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?s\.?)(?=[\s,]|$)/gi;

const LETRAS = {
  a: 'a', b: 'be', c: 'ce', d: 'de', e: 'e', f: 'efe', g: 'ge', h: 'hache', i: 'i', j: 'jota', k: 'ka', l: 'ele', m: 'eme', n: 'ene',
  o: 'o', p: 'pe', q: 'cu', r: 'erre', s: 'ese', t: 'te', u: 'u', v: 've', w: 'doble u', x: 'equis', y: 'ye', z: 'zeta',
};
/** Sigla dicha letra por letra: "bcc" → "be ce ce". */
export const deletrea = (w) => [...w].map((c) => LETRAS[c] || c).join(' ');
/** ¿Se dice letra por letra? Sin vocales (BCC, SCMR, JV, CTM) o vocal + dos consonantes (ISC). */
const esSigla = (w) => /^[a-z]{2,5}$/.test(w) && (!/[aeiou]/.test(w) || /^[aeiou][^aeiou]{2}$/.test(w));

// todas las abreviaturas en una sola expresión (la más larga primero: "g.a.m." antes que "a. obregon")
const ABR_RE = new RegExp('(^|[\\s,(-])(' + Object.keys(ABREVIATURAS).sort((x, y) => y.length - x.length)
  .map((abr) => abr.replace(/[.&]/g, (c) => '\\' + c)).join('|') + ')(?=[\\s,)]|$)', 'g');
/** Abreviaturas con punto → palabras, sobre el texto en minúsculas (antes de quitar signos). */
function expande(texto) {
  const t = String(texto ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return t.replace(ABR_RE, (_, pre, abr) => pre + ABREVIATURAS[abr]).trim();
}
const palabras = (s) => normaliza(s).split(' ').filter(Boolean);
const extranjeras = (ws) => ws.map((w) => EXTRANJERAS[w] || w);

/**
 * Formas habladas (normalizadas, sin acentos) de un nombre de los datos. seccion: el título del buscador (RAZON SOCIAL,
 * CONTACTOS, UNIDADES, CIUDADES, MUNICIPIOS, ESTADOS, PAÍSES, DIRECCIONES). La primera es el nombre completo.
 */
export function formasHabladas(seccion, label, cve = '') {
  const formas = new Set();
  const add = (ws) => { const f = (Array.isArray(ws) ? ws : palabras(ws)).join(' ').trim(); if (f.length > 1) formas.add(f); };
  let base = String(label ?? '');
  let sufijo = '';
  if (seccion === 'UNIDADES') {
    // "74229-MERIDA 81, YUC" → "MERIDA 81" + estado; "F0052 - DROGUERIAS DEL DR SIMI F0052 CHAPINERO 2" → "CHAPINERO 2"
    const k = String(cve || '').trim();
    if (k) base = base.split(k).join(' ');
    base = base.replace(/DROGUER[IÍ]AS? DEL? DR\.? SIMI/gi, ' ').replace(/^[\s\-,]+/, '');
    const coma = base.lastIndexOf(',');
    if (coma > 0) {
      const tail = base.slice(coma + 1).trim();
      sufijo = ESTADO_ABREV[tail] || ESTADO_ABREV[tail.replace(/\.$/, '')] || expande(tail);
      base = base.slice(0, coma);
    }
  }
  if (seccion === 'RAZON SOCIAL') base = base.replace(LEGALES, ' ');
  // "CAJEME (CD. OBREGON)": también cada parte por separado
  const paren = base.match(/^(.*?)\(([^)]*)\)(.*)$/);
  if (paren) { add(palabras(expande(paren[1] + paren[3]))); add(palabras(expande(paren[2]))); }
  const ws = palabras(expande(base));
  add(ws);
  const propias = ws.filter((w) => !GENERICAS.has(w));
  if (propias.length && propias.length < ws.length) add(propias);
  if (sufijo) add([...ws, ...palabras(sufijo)]);
  // razón social sin el tipo de empresa: "GRUPO LUJOSA" también es "lujosa"
  if (seccion === 'RAZON SOCIAL') {
    const nucleo = propias.filter((w) => !TIPO_EMPRESA.has(w));
    if (nucleo.length && nucleo.length < propias.length) add(nucleo);
  }
  // inglés como se dicta en español; siglas letra por letra
  for (const v of [ws, propias]) {
    const ext = extranjeras(v);
    if (ext.join(' ') !== v.join(' ')) add(ext);
    if (v.some(esSigla)) add(v.map((w) => (esSigla(w) ? deletrea(w) : w)));
  }
  if (seccion === 'CONTACTOS' && ws.length >= 3) {
    // personas: nombre + primer apellido, los dos apellidos, nombre + apellidos (los apellidos son las dos últimas palabras)
    // iniciales sueltas ("J. JESUS TAPIA") fuera: nadie dice "jota tapia"
    const p = ws.filter((w) => w.length > 1);
    const n = p.length;
    if (n < ws.length && n >= 2) add(p);
    if (n >= 3) {
      add([p[0], p[n - 2]]);
      add([p[n - 2], p[n - 1]]);
      add([p[0], p[n - 2], p[n - 1]]);
      if (n >= 4) add([p[0], p[1], p[n - 2]]);
    }
  }
  if (seccion === 'MUNICIPIOS' || seccion === 'CIUDADES' || seccion === 'UNIDADES') {
    // grafías indígenas: la x se dicta como j o s; tz como s ("Xalapa" / "Jalapa", "Xochimilco" / "Sochimilco")
    const t = ws.join(' ');
    if (/x/.test(t)) { add(t.replace(/x/g, 'j')); add(t.replace(/x/g, 's')); }
    if (/tz/.test(t)) add(t.replace(/tz/g, 's'));
  }
  for (const a of ALIAS_NOMBRES[label] || []) add(a);
  return [...formas];
}

/**
 * Léxico de un catálogo de filas del buscador ({ section, label, doc, field }, map-buscador.js catalogo). Devuelve
 * { filas: [{ row, formas }], exacto: Map(forma sin espacios → filas), fon: Map(clave fonética → filas) }.
 */
export function crearLexico(filasPorSeccion) {
  const filas = [];
  const exacto = new Map();
  const fon = new Map();
  const put = (m, k, f) => { if (!k) return; let a = m.get(k); if (!a) m.set(k, (a = [])); if (!a.includes(f)) a.push(f); };
  for (const [section, rows] of filasPorSeccion) {
    for (const row of rows) {
      const formas = formasHabladas(section, row.label, row.doc?.cve || row.doc?.props?.cve);
      const f = { row: { ...row, section }, formas };
      filas.push(f);
      for (const forma of formas) {
        const junto = forma.replace(/ /g, '');
        put(exacto, junto, f);
        put(fon, fonetica(junto), f);
      }
    }
  }
  return { filas, exacto, fon };
}
