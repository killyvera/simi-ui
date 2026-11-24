// voice-speech.js: cómo se DICEN las cosas del mapa, en los dos sentidos. Sin DOM: lo usan el NLU del navegador (voice-nlu.js),
// la voz de Simi (voice-clips.js) y el script que graba los trozos de voz (scripts/tts-prerender.mjs).
//   escuchar  normalizarDictado: "unidad cuatro siete tres" / "cuatrocientos setenta y tres" / "efe ce cero cuatro uno uno"
//             → "unidad 473" / "unidad 473" / "unidad fc0411" (el reconocimiento de voz a veces escribe cifras y a veces palabras)
//   hablar    numeroAPalabras, claveAPalabras, textoAVoz: el TTS lee mal cifras y símbolos, así que todo se le da en palabras
//             ("siete", "un millón quinientos mil", "cincuenta y cuatro por ciento", "la unidad cuatrocientos setenta y tres")
//   nombres   ENTIDADES_HABLADAS: cada estado, región o departamento bien escrito y con su artículo ("el estado de Querétaro",
//             "la región del Maule", "la Ciudad de México")
//   trozos    las frases de Simi se arman concatenando trozos pregrabados: "Te muestro" + "el estado de" + "Morelos"
//             (inventarioTrozos lista todos los que hay que grabar; idTrozo da el nombre de su archivo)

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s) => sinAcentos(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- números → palabras
const BASICOS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés',
  'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = { 3: 'treinta', 4: 'cuarenta', 5: 'cincuenta', 6: 'sesenta', 7: 'setenta', 8: 'ochenta', 9: 'noventa' };
const CENTENAS = { 1: 'ciento', 2: 'doscientos', 3: 'trescientos', 4: 'cuatrocientos', 5: 'quinientos', 6: 'seiscientos',
  7: 'setecientos', 8: 'ochocientos', 9: 'novecientos' };

/** 0–999 en palabras. apocope: "uno" → "un" y "veintiuno" → "veintiún" (antes de mil o millones). */
function menorDeMil(n, apocope) {
  if (n === 0) return [];
  if (n === 100) return ['cien'];
  const out = [];
  const c = Math.floor(n / 100), r = n % 100;
  if (c) out.push(CENTENAS[c]);
  if (r) {
    if (r < 30) out.push(apocope && r === 1 ? 'un' : apocope && r === 21 ? 'veintiún' : BASICOS[r]);
    else {
      out.push(DECENAS[Math.floor(r / 10)]);
      const u = r % 10;
      if (u) out.push('y', apocope && u === 1 ? 'un' : BASICOS[u]);
    }
  }
  return out;
}
/** 0–999 999 en palabras. */
function menorDeMillon(n, apocope) {
  const miles = Math.floor(n / 1000), resto = n % 1000;
  const out = [];
  if (miles === 1) out.push('mil');
  else if (miles) out.push(...menorDeMil(miles, true), 'mil');
  out.push(...menorDeMil(resto, apocope));
  return out;
}

/** Entero ≥ 0 (hasta 999 999 999 999) en palabras, como lista: 1500000 → ['un', 'millón', 'quinientos', 'mil']. */
export function numeroAPalabras(n) {
  n = Math.floor(Math.abs(Number(n)));
  if (!Number.isFinite(n)) return [];
  if (n === 0) return ['cero'];
  const millones = Math.floor(n / 1e6), resto = n % 1e6;
  const out = [];
  if (millones === 1) out.push('un', 'millón');
  else if (millones) out.push(...menorDeMillon(millones, true), 'millones');
  out.push(...menorDeMillon(resto, false));
  return out;
}

/** Número (entero o con decimales) en texto: 3.8 → "tres punto ocho", 1500000 → "un millón quinientos mil". */
export function numeroATexto(x) {
  const s = String(x).replace(/,/g, '');
  const m = s.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) return String(x);
  const words = [];
  if (m[1]) words.push('menos');
  words.push(...numeroAPalabras(Number(m[2])));
  if (m[3]) {
    // decimales como se leen: "punto cero cinco" con ceros al frente, si no como número ("punto cuarenta y cinco")
    words.push('punto', ...(m[3].startsWith('0') ? [...m[3]].map((d) => BASICOS[+d]) : numeroAPalabras(Number(m[3]))));
  }
  return words.join(' ');
}

/**
 * Texto listo para el TTS: cifras, porcentajes y dinero en palabras.
 * "$1,500,000" → "un millón quinientos mil pesos"; "54%" → "cincuenta y cuatro por ciento"; "7" → "siete".
 * Las claves de unidad (letras pegadas a cifras: FC0411) no se tocan aquí: van con claveAPalabras.
 */
export function textoAVoz(text) {
  return String(text)
    .replace(/\$\s?(\d[\d,]*(?:\.\d+)?)/g, (_, n) => numeroATexto(n) + ' pesos')
    .replace(/(\d[\d,]*(?:\.\d+)?)\s?%/g, (_, n) => numeroATexto(n) + ' por ciento')
    .replace(/(^|[^\w])(\d[\d,]*(?:\.\d+)?)(?![\w])/g, (_, pre, n) => pre + numeroATexto(n));
}

// ---------------------------------------------------------------- claves de unidad
// Formas en los datos: MX 1–78665 y FC/FH/FN + 4 cifras; CL F/CL + 4 cifras; CO F + 4 cifras y 4 cifras con ceros (0070)
const LETRA_HABLADA = { a: 'a', b: 'be', c: 'ce', d: 'de', e: 'e', f: 'efe', g: 'ge', h: 'hache', i: 'i', j: 'jota', k: 'ka', l: 'ele',
  m: 'eme', n: 'ene', o: 'o', p: 'pe', q: 'cu', r: 'erre', s: 'ese', t: 'te', u: 'u', v: 'uve', w: 'doble uve', x: 'equis', y: 'ye', z: 'zeta' };

/**
 * Cómo se dice una clave de unidad, según su forma:
 *   solo cifras y sin cero al frente → como número ("473" → cuatrocientos setenta y tres)
 *   con letras o ceros al frente     → letra por letra y cifra por cifra ("FC0411" → efe ce cero cuatro uno uno; "0070")
 */
export function claveAPalabras(cve) {
  const k = String(cve ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k) return [];
  if (/^[1-9]\d*$/.test(k)) return numeroAPalabras(Number(k));
  const out = [];
  for (const ch of k) out.push(/\d/.test(ch) ? BASICOS[+ch] : LETRA_HABLADA[ch]);
  return out;
}

// ---------------------------------------------------------------- palabras → números (dictado)
const VALOR = new Map();
BASICOS.forEach((w, i) => VALOR.set(sinAcentos(w), i));
for (const [d, w] of Object.entries(DECENAS)) VALOR.set(w, +d * 10);
for (const [c, w] of Object.entries(CENTENAS)) VALOR.set(w, +c * 100);
VALOR.set('cien', 100); VALOR.set('veintiun', 21);
const DIGITO = new Set(BASICOS.slice(0, 10).map(sinAcentos));
// letras que aparecen en las claves, como las dice la gente (y como a veces las escribe el reconocimiento de voz)
const LETRA_DICHA = { efe: 'f', ce: 'c', hache: 'h', ache: 'h', ene: 'n', ele: 'l' };

/** Convierte una corrida de palabras de número: dígitos sueltos se concatenan ("cuatro siete tres" → "473"); si no, se suman. */
function corridaANumero(words) {
  if (words.length > 1 && words.every((w) => DIGITO.has(w))) return words.map((w) => VALOR.get(w)).join('');
  let total = 0, actual = 0;
  for (const w of words) {
    if (w === 'y') continue;
    if (w === 'mil') { total += (actual || 1) * 1000; actual = 0; continue; }
    if (w === 'millon' || w === 'millones') { total = (total + actual || 1) * 1e6; actual = 0; continue; }
    if (w === 'un') { actual += 1; continue; }
    actual += VALOR.get(w);
  }
  return String(total + actual);
}

/**
 * Texto dictado → texto con cifras y claves juntas, para entender qué unidad se pide.
 * "abre la unidad cuatrocientos setenta y tres" → "abre la unidad 473"
 * "la unidad efe ce cero cuatro uno uno" → "la unidad fc0411";  "unidad 4 7 3" → "unidad 473";  "coyoacan uno" → "coyoacan 1"
 * Devuelve el texto normalizado (minúsculas, sin acentos).
 */
export function normalizarDictado(text) {
  const t = norm(text).split(' ').filter(Boolean);
  const MULT = /^(mil|millon|millones)$/;
  // ¿la palabra j sigue (o empieza) un número? "un" solo antes de mil/millón; "y" solo entre decena y unidad ("setenta y tres")
  const esNumero = (j, prev) => {
    const x = t[j];
    if (VALOR.has(x) || MULT.test(x)) return true;
    if (x === 'un') return MULT.test(t[j + 1] || '');
    if (x === 'y') return prev != null && VALOR.get(prev) >= 30 && VALOR.get(prev) % 10 === 0 && VALOR.get(t[j + 1]) > 0 && VALOR.get(t[j + 1]) < 10;
    return false;
  };
  const out = [];
  for (let i = 0; i < t.length; i++) {
    if (!esNumero(i, null)) { out.push(t[i]); continue; }
    const run = [t[i]];
    let j = i + 1;
    while (j < t.length && esNumero(j, run[run.length - 1])) run.push(t[j++]);
    out.push(corridaANumero(run));
    i = j - 1;
  }
  // cifras sueltas seguidas ("4 7 3") y letras de clave pegadas a cifras ("efe ce 0411", "f c 0411", "fc 0411") se juntan
  const merged = [];
  for (let i = 0; i < out.length; i++) {
    let w = out[i];
    if (/^\d$/.test(w)) {
      while (/^\d$/.test(out[i + 1] || '')) w += out[++i];
      merged.push(w); continue;
    }
    // letras de clave (dichas o escritas) seguidas de cifras
    const letra = (x) => LETRA_DICHA[x] || (/^[a-z]{1,2}$/.test(x) && /^(f|fc|fh|fn|cl|c|h|n|l)$/.test(x) ? x : null);
    if (letra(w)) {
      let pre = '', k = i;
      while (k < out.length && letra(out[k]) && pre.length < 2) pre += letra(out[k++]);
      if (/^\d+$/.test(out[k] || '') && /^(f|fc|fh|fn|cl)$/.test(pre)) {
        let digits = out[k];
        while (/^\d+$/.test(out[k + 1] || '') && digits.length < 4) digits += out[++k];
        merged.push(pre + digits);
        i = k; continue;
      }
    }
    merged.push(w);
  }
  return merged.join(' ');
}

/** Clave de unidad en un texto ya normalizado: "fc0411", "f317", "473"… o '' si no hay. */
export function claveEnTexto(text) {
  const m = String(text).match(/\b([a-z]{0,2}\d{1,5})\b/);
  return m ? m[1] : '';
}

/** Partes de una clave: "FC0411" → { letras: 'fc', num: 411 }; "0070" → { letras: '', num: 70 }. */
export function partesClave(cve) {
  const m = String(cve ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').match(/^([a-z]*)(\d+)$/);
  return m ? { letras: m[1], num: Number(m[2]) } : null;
}

// palabras que se escriben pero no se dicen al nombrar una sucursal
const MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'el', 'en']);
const ACENTOS = { mexico: 'México', leon: 'León', potosi: 'Potosí', queretaro: 'Querétaro', michoacan: 'Michoacán', yucatan: 'Yucatán',
  coyoacan: 'Coyoacán', bogota: 'Bogotá', valparaiso: 'Valparaíso', araucania: 'Araucanía', biobio: 'Biobío', obregon: 'Obregón',
  alvaro: 'Álvaro', tlahuac: 'Tláhuac', cuauhtemoc: 'Cuauhtémoc', juarez: 'Juárez', merida: 'Mérida', cancun: 'Cancún',
  concepcion: 'Concepción', maria: 'María', jose: 'José', ramon: 'Ramón', martin: 'Martín', andres: 'Andrés', ines: 'Inés',
  sebastian: 'Sebastián', tarapaca: 'Tarapacá', nunoa: 'Ñuñoa', penalolen: 'Peñalolén', boyaca: 'Boyacá', cajica: 'Cajicá',
  medellin: 'Medellín', ibague: 'Ibagué' };
/** Texto en mayúsculas de los datos → como se escribe: "SAN MATEO 1, COYOACAN" → "San Mateo 1, Coyoacán". */
// siglas de sociedades: como en el registro ("S.A. de C.V.", "SpA", "Ltda.")
const SIGLAS = { 's.a.': 'S.A.', 'c.v.': 'C.V.', 's.': 'S.', 'r.l.': 'R.L.', spa: 'SpA', ltda: 'Ltda', 'ltda.': 'Ltda.',
  'e.i.r.l.': 'E.I.R.L.', 'e.i.r.l': 'E.I.R.L.', eirl: 'E.I.R.L.', sas: 'S.A.S.', 's.a.s.': 'S.A.S.', sa: 'S.A.', cv: 'C.V.',
  'g.a.m.': 'G.A.M.', gam: 'GAM', cdmx: 'CDMX', ctm: 'CTM' };
export function nombreBonito(s) {
  return String(s ?? '').trim().toLowerCase().split(/(\s+)/).map((w, i) => {
    if (/^\s+$/.test(w)) return w;
    const sigla = SIGLAS[w.replace(/,$/, '')];
    if (sigla && i) return sigla + (w.endsWith(',') ? ',' : '');
    const bare = w.replace(/[^a-zñ]/g, '');
    if (ACENTOS[bare]) return w.replace(bare, ACENTOS[bare]);
    if (i && MINUSCULAS.has(w)) return w;
    return w.replace(/\p{L}/u, (c) => c.toUpperCase());   // la primera letra, aunque empiece con "("
  }).join('');
}
/** Nombre de una sucursal sin su clave ni la marca repetida: "F0052 - DROGUERIAS DEL DR SIMI F0052 CHAPINERO 2" → "Chapinero 2". */
export function nombreUnidad(name, cve) {
  let s = String(name ?? '');
  const k = String(cve ?? '').trim();
  if (k) s = s.split(k).join(' ');
  s = s.replace(/DROGUER[IÍ]AS? DEL? DR\.? SIMI/gi, ' ').replace(/^[\s\-,]+|[\s\-,]+$/g, '').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  return nombreBonito(s).replace(/[.,s]+$/, '');
}

// ---------------------------------------------------------------- nombres hablados
/** País → nombre (bien escrito) y forma de ir a él. */
export const PAISES_HABLADOS = { MX: 'México', CL: 'Chile', CO: 'Colombia' };

const E = (nombre, lead) => ({ nombre, lead });
/** Cada entidad de entidades.geojson (por su nombre en los datos) como se dice: { nombre, lead } → "el estado de" + "Morelos". */
export const ENTIDADES_HABLADAS = {
  // México: estados
  AGUASCALIENTES: E('Aguascalientes', 'el estado de'), 'BAJA CALIFORNIA': E('Baja California', 'el estado de'),
  'BAJA CALIFORNIA SUR': E('Baja California Sur', 'el estado de'), CAMPECHE: E('Campeche', 'el estado de'),
  CHIAPAS: E('Chiapas', 'el estado de'), CHIHUAHUA: E('Chihuahua', 'el estado de'), 'CIUDAD DE MEXICO': E('Ciudad de México', 'la'),
  COAHUILA: E('Coahuila', 'el estado de'), COLIMA: E('Colima', 'el estado de'), DURANGO: E('Durango', 'el estado de'),
  'ESTADO DE MEXICO': E('Estado de México', 'el'), GUANAJUATO: E('Guanajuato', 'el estado de'), GUERRERO: E('Guerrero', 'el estado de'),
  HIDALGO: E('Hidalgo', 'el estado de'), JALISCO: E('Jalisco', 'el estado de'), MICHOACAN: E('Michoacán', 'el estado de'),
  MORELOS: E('Morelos', 'el estado de'), NAYARIT: E('Nayarit', 'el estado de'), 'NUEVO LEON': E('Nuevo León', 'el estado de'),
  OAXACA: E('Oaxaca', 'el estado de'), PUEBLA: E('Puebla', 'el estado de'), QUERETARO: E('Querétaro', 'el estado de'),
  'QUINTANA ROO': E('Quintana Roo', 'el estado de'), 'SAN LUIS POTOSI': E('San Luis Potosí', 'el estado de'),
  SINALOA: E('Sinaloa', 'el estado de'), SONORA: E('Sonora', 'el estado de'), TABASCO: E('Tabasco', 'el estado de'),
  TAMAULIPAS: E('Tamaulipas', 'el estado de'), TLAXCALA: E('Tlaxcala', 'el estado de'), VERACRUZ: E('Veracruz', 'el estado de'),
  YUCATAN: E('Yucatán', 'el estado de'), ZACATECAS: E('Zacatecas', 'el estado de'),
  // Chile: regiones (el número romano de los datos no se dice)
  'I DE TARAPACA': E('Tarapacá', 'la región de'), 'II DE ANTOFAGASTA': E('Antofagasta', 'la región de'),
  'III DE ATACAMA': E('Atacama', 'la región de'), 'IV DE COQUIMBO': E('Coquimbo', 'la región de'),
  'IX LA ARAUCANIA': E('La Araucanía', 'la región de'), 'RM SANTIAGO': E('Región Metropolitana', 'la'),
  'V DE VALPARAISO': E('Valparaíso', 'la región de'), 'VI DE OHIGGINS': E("O'Higgins", 'la región de'),
  'VII DEL MAULE': E('Maule', 'la región del'), 'VIII BIOBIO': E('Biobío', 'la región del'),
  'X DE LOS LAGOS': E('Los Lagos', 'la región de'), 'XI AISEN': E('Aysén', 'la región de'),
  'XII DE MAGALLANES': E('Magallanes', 'la región de'), 'XIV DE LOS RIOS': E('Los Ríos', 'la región de'),
  'XV ARICA Y P': E('Arica y Parinacota', 'la región de'), 'XVI DE ÑUBLE': E('Ñuble', 'la región de'),
  // Colombia: departamentos (Bogotá es distrito capital: sin "departamento")
  ANTIOQUIA: E('Antioquia', 'el departamento de'), BOGOTA: E('Bogotá', ''), 'BOYACÁ': E('Boyacá', 'el departamento de'),
  CALDAS: E('Caldas', 'el departamento de'), CUNDINAMARCA: E('Cundinamarca', 'el departamento de'),
  'VALLE DEL CAUCA': E('Valle del Cauca', 'el'), RISARALDA: E('Risaralda', 'el departamento de'),
};
/** Forma hablada de una entidad por su nombre en los datos (con o sin acentos); desconocida: su nombre con mayúscula inicial. */
export function entidadHablada(nombreDato) {
  const key = String(nombreDato ?? '').trim().toUpperCase();
  const hit = ENTIDADES_HABLADAS[key] || Object.entries(ENTIDADES_HABLADAS).find(([k]) => norm(k) === norm(key))?.[1];
  if (hit) return hit;
  const nombre = String(nombreDato).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return { nombre, lead: '' };
}

// ---------------------------------------------------------------- frases por trozos
// Una frase = { texto (lo que se muestra y se dice), trozos (los audios a concatenar, en orden) }
const T_MUESTRO = 'Te muestro', T_VAMOS = 'Vamos a', T_UNIDAD = 'Aquí está la unidad';
const junta = (partes) => partes.filter(Boolean).join(' ');

// Las palabras cortas sueltas suenan raro grabadas solas: el artículo va pegado al nombre ("la Ciudad de México") y la "y" de los
// números a la cifra que sigue ("setenta" + "y tres")
const ARTICULO = new Set(['la', 'el']);
const trozoEntidad = ({ nombre, lead }) => (ARTICULO.has(lead) ? [`${lead} ${nombre}`] : [lead, nombre].filter(Boolean));
function trozosNumero(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) out.push(words[i] === 'y' && words[i + 1] ? `y ${words[++i]}` : words[i]);
  return out;
}

/** "Te muestro el estado de Morelos." */
export function fraseEntidad(nombreDato) {
  const trozos = [T_MUESTRO, ...trozoEntidad(entidadHablada(nombreDato))];
  return { texto: junta(trozos) + '.', trozos };
}
/** "Vamos a Colombia." */
export function frasePais(iso) {
  const nombre = PAISES_HABLADOS[iso] || iso;
  return { texto: `${T_VAMOS} ${nombre}.`, trozos: [T_VAMOS, nombre] };
}
/** "Aquí está la unidad cuatrocientos setenta y tres." (la clave como se dice según su forma; el nombre de la sucursal no tiene
 *  audio, va solo en el texto: "…, Coyoacán 1") */
export function fraseUnidad(cve, nombre = '') {
  const palabras = claveAPalabras(cve);
  const texto = `${T_UNIDAD} ${palabras.join(' ')}${nombre ? ', ' + nombre : ''}.`;
  return { texto, trozos: [T_UNIDAD, ...trozosNumero(palabras)] };
}
/** Una cantidad como trozos ("un millón quinientos mil", "cincuenta y cuatro por ciento"), para frases con cifras. */
export function trozosCantidad(n, unidad = '') {
  const words = numeroATexto(n).split(' ');
  return [...trozosNumero(words), unidad].filter(Boolean);
}

/** Nombre de archivo (sin extensión) del trozo de voz de un texto: "Te muestro" → "t_te_muestro", "Ñuble" → "t_nuble". */
export function idTrozo(texto) {
  return 't_' + norm(texto).replace(/ /g, '_');
}

/** Todos los trozos que hay que tener grabados: conectores, artículos, nombres de entidades y países, números y letras. */
export function inventarioTrozos() {
  const set = new Set([T_MUESTRO, T_VAMOS, T_UNIDAD]);
  for (const e of Object.values(ENTIDADES_HABLADAS)) for (const t of trozoEntidad(e)) set.add(t);
  for (const nombre of Object.values(PAISES_HABLADOS)) set.add(nombre);
  // números: bastan estas palabras para cualquier clave o cantidad (numeroAPalabras solo usa estas)
  for (const w of BASICOS) set.add(w);
  for (const w of Object.values(DECENAS)) set.add(w);
  for (const w of Object.values(CENTENAS)) set.add(w);
  for (const w of ['un', 'veintiún', 'cien', 'mil', 'millón', 'millones', 'punto', 'por ciento', 'pesos', 'menos']) set.add(w);
  for (const u of ['un', ...BASICOS.slice(1, 10)]) set.add(`y ${u}`);   // "setenta" + "y tres"
  // letras de las claves de unidad (F, FC, FH, FN, CL)
  for (const l of ['f', 'c', 'h', 'n', 'l']) set.add(LETRA_HABLADA[l]);
  return [...set];
}
