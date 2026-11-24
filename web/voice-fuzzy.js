// voice-fuzzy.js: qué tan parecido es lo que se dijo a un nombre de los datos, pensando en cómo SUENA en español (dictado por
// voz). Puro, sin DOM: lo usa voice-nlu.js para ordenar los candidatos (top) del mapa y elegir el mejor.
//   "shiamo", "si amo", "ciamo" → FARMACIAS SIHAMO, S.A. DE C.V.
// Cómo se califica (0 a 1):
//   1. Se quitan del nombre las palabras genéricas que no lo distinguen (farmacias, S.A. de C.V., SPA, limitada, droguerías del
//      Dr. Simi…), pero si no queda nada se usa completo.
//   2. Lo dicho (con y sin espacios: "si amo" = "siamo") se compara con cada tramo de palabras seguidas del nombre, de dos formas:
//      letra por letra (distancia de Levenshtein con transposiciones) y por sonido (clave fonética: h muda, c/z/s, b/v, ll/y,
//      qu/k, ge/je…). Gana la mejor.
//   3. Empezar igual (lo dicho es el inicio de una palabra) cuenta casi como igual; las palabras de más en el nombre restan poco.

/** Minúsculas, sin acentos ni signos, espacios simples. */
export const normaliza = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

/** Palabras que no distinguen un nombre de otro (razón social, marca, artículos). */
const GENERICAS = new Set([
  'farmacia', 'farmacias', 'drogueria', 'droguerias', 'del', 'dr', 'doctor', 'simi', 'de', 'la', 'el', 'los', 'las', 'y',
  's', 'a', 'c', 'v', 'sa', 'cv', 'rl', 'spa', 'sas', 'ltda', 'limitada', 'eirl', 'e', 'i', 'r', 'l', 'cia', 'compania', 'sociedad',
]);

/** Clave fonética de una palabra en español de México (seseo y yeísmo): suena igual → misma clave. */
export function fonetica(palabra) {
  return normaliza(palabra).replace(/ /g, '')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/ck/g, 'k')   // grafías del inglés (pharma, martha, erick)
    .replace(/ch/g, 'X').replace(/sh/g, 's').replace(/ll/g, 'y')
    .replace(/qu(?=[ei])/g, 'k').replace(/q/g, 'k')
    .replace(/c(?=[ei])/g, 's').replace(/c/g, 'k').replace(/z/g, 's')
    .replace(/gu(?=[ei])/g, 'g').replace(/g(?=[ei])/g, 'j')
    .replace(/h/g, '')
    .replace(/v/g, 'b').replace(/w/g, 'u').replace(/x/g, 'ks')
    .replace(/y(?=[^aeiou]|$)/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

/** Distancia de edición (Levenshtein con transposiciones de letras vecinas). */
export function distancia(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** 0..1: 1 = iguales. */
const parecido = (a, b) => (a && b ? 1 - distancia(a, b) / Math.max(a.length, b.length) : 0);

/** Lo dicho, preparado una vez para compararlo con muchos nombres. */
export function consulta(texto) {
  const palabras = normaliza(texto).split(' ').filter(Boolean);
  const junto = palabras.join('');
  return { texto: palabras.join(' '), palabras, junto, fon: fonetica(junto) };
}

const cacheNombre = new Map();
/** Palabras del nombre que lo distinguen (sin las genéricas; todas si no queda ninguna). */
function palabrasDe(nombre) {
  let p = cacheNombre.get(nombre);
  if (!p) {
    const todas = normaliza(nombre).split(' ').filter(Boolean);
    const propias = todas.filter((w) => !GENERICAS.has(w));
    const usar = propias.length ? propias : todas;
    p = { todas, usar, fon: usar.map(fonetica) };
    if (cacheNombre.size > 50000) cacheNombre.clear();
    cacheNombre.set(nombre, p);
  }
  return p;
}

/**
 * 0..1: qué tan bien corresponde lo dicho (`q`, de consulta()) al nombre. 1 = igual (o igual sin las palabras genéricas).
 */
export function similitud(q, nombre) {
  if (!q.junto) return 0;
  const n = palabrasDe(nombre);
  if (normaliza(nombre) === q.texto || n.usar.join(' ') === q.texto) return 1;
  const k = q.palabras.length;
  let best = 0;
  // tramos de palabras seguidas del nombre, de 1 a (palabras dichas + 1)
  for (let len = 1; len <= Math.min(n.usar.length, k + 1); len++) {
    for (let i = 0; i + len <= n.usar.length; i++) {
      const txt = n.usar.slice(i, i + len).join('');
      const fon = n.fon.slice(i, i + len).join('');
      let s = Math.max(parecido(q.junto, txt), 0.97 * parecido(q.fon, fon));
      // lo dicho es el inicio del tramo ("indep" → "independencia"): casi igual si ya dijo bastante
      if (q.junto.length >= 4 && txt.startsWith(q.junto)) s = Math.max(s, 0.9 + 0.1 * (q.junto.length / txt.length));
      if (s > best) best = s;
    }
  }
  // palabras propias del nombre que no se dijeron restan un poco ("sihamo" vs "sihamo del norte")
  const sobran = Math.max(0, n.usar.length - k);
  return Math.max(0, best - 0.015 * sobran);
}

/**
 * Los `n` mejores candidatos para lo dicho: [{ ...candidato, sim }] de mayor a menor. `nombreDe(c)` da el nombre a comparar.
 * Con empate gana el de nombre más corto.
 */
export function mejores(texto, candidatos, nombreDe = (c) => c.label, n = 5) {
  const q = consulta(texto);
  const top = [];
  for (const c of candidatos) {
    const sim = similitud(q, nombreDe(c));
    if (sim <= 0) continue;
    if (top.length < n || sim > top[top.length - 1].sim) {
      top.push({ ...c, sim });
      top.sort((a, b) => b.sim - a.sim || nombreDe(a).length - nombreDe(b).length);
      if (top.length > n) top.pop();
    }
  }
  return top;
}
