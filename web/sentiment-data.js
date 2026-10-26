// sentiment-data.js: contrato de datos de Sentiment en el cliente. Aqui vive todo lo que NO es dibujo: las emociones (nombre, color,
// expresion de Simi, frases), la carga de /api/sentimiento con su respaldo demo, y el armado de la pasarela y de los totales.
// El JSON es el definido en docs/superpowers/specs/2026-10-26-sentiment-design.md; un dato ausente es null y se pinta "—".

const API = '/api/sentimiento';
const DEMO = '/map/sentimiento-demo.json';

/** Las 7 emociones con carga y la neutral. `expr` es la expresion de Simi que la actua (las 8 + neutro quedan usadas). */
export const EMOTIONS = {
  alegria:   { id: 'alegria',   name: 'Alegría',   color: '#ffd24a', expr: 'feliz',     icon: 'mood-happy',      fx: 'confetti',
    lines: ['¡Qué alegría! Esta noticia me saca una sonrisa.', '¡Buenas noticias! Se siente muy bien.', '¡Me encanta! La gente está contenta.'] },
  confianza: { id: 'confianza', name: 'Confianza', color: '#4ee6a1', expr: 'guino',     icon: 'mood-smile-beam', fx: 'ring',
    lines: ['Aquí se nota la confianza de la gente.', 'Esto da seguridad. ¡Sí señor!', 'Me da gusto: se siente respaldo.'] },
  sorpresa:  { id: 'sorpresa',  name: 'Sorpresa',  color: '#5ad7ff', expr: 'sorpresa',  icon: 'mood-surprised',  fx: 'spark',
    lines: ['¡Vaya! Eso sí no me lo esperaba.', '¡Oye, qué novedad!', '¡Wow! Eso llama la atención.'] },
  tristeza:  { id: 'tristeza',  name: 'Tristeza',  color: '#6c8cff', expr: 'triste',    icon: 'mood-sad',        fx: 'drop',
    lines: ['Uy, esta noticia me pone triste.', 'Qué pena, esto duele un poquito.', 'Me quedo pensando en esto con tristeza.'] },
  miedo:     { id: 'miedo',     name: 'Miedo',     color: '#b57cff', expr: 'miedo',     icon: 'mood-nervous',    fx: 'flicker',
    lines: ['Hmm… esto da un poco de miedo.', 'Hay que estar muy atentos con esto.', 'Ay, eso me preocupa bastante.'] },
  enojo:     { id: 'enojo',     name: 'Enojo',     color: '#ff5d6c', expr: 'enojado',   icon: 'mood-angry',      fx: 'ember',
    lines: ['¡Eso sí me enoja! Hay que atenderlo.', '¡No puede ser! Esto no está bien.', 'Me molesta esto. Hay que corregirlo.'] },
  asco:      { id: 'asco',      name: 'Asco',      color: '#b4d63c', expr: 'asco',      icon: 'mood-sick',       fx: 'bubble',
    lines: ['¡Puaj! Eso no debería pasar.', 'Qué asco, eso no se hace.', 'Uf, esto da repulsión.'] },
  neutral:   { id: 'neutral',   name: 'Neutral',   color: '#9fb3d1', expr: 'pensativo', icon: 'mood-neutral',    fx: 'dust',
    lines: ['Esta es más bien informativa.', 'Dato interesante, sin mucha emoción.', 'Lo anoto: es información tranquila.'] },
};
/** Orden de las columnas y de los satelites del orbe (la neutral no es una columna: se cuenta aparte). */
export const EMO_ORDER = ['alegria', 'confianza', 'sorpresa', 'tristeza', 'miedo', 'enojo', 'asco'];
/** Alterna caras para que la expresion de Simi cambie seguido en la pasarela. */
const RUNWAY_ORDER = ['alegria', 'tristeza', 'sorpresa', 'enojo', 'confianza', 'miedo', 'asco', 'neutral'];

export const emo = (id) => EMOTIONS[id] || EMOTIONS.neutral;

const MOODS = { muy_negativo: 'Muy negativo', negativo: 'Negativo', mixto: 'Mixto', positivo: 'Positivo', muy_positivo: 'Muy positivo' };
export const moodName = (m) => MOODS[m] || '—';

// color del sentimiento neto: rojo (-100) → gris azul (0) → menta → oro (+100)
const STOPS = [[-100, '#ff5d6c'], [-35, '#ff8a5c'], [0, '#9fb3d1'], [30, '#4ee6a1'], [100, '#ffd24a']].map(([v, c]) => [v, hex(c)]);
function hex(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
export function scoreColor(score) {
  if (score == null) return '#9fb3d1';
  const s = Math.max(-100, Math.min(100, score));
  for (let i = 1; i < STOPS.length; i++) {
    if (s <= STOPS[i][0]) {
      const [v0, c0] = STOPS[i - 1], [v1, c1] = STOPS[i], k = (s - v0) / (v1 - v0);
      return toHex(c0.map((x, j) => x + (c1[j] - x) * k));
    }
  }
  return toHex(STOPS[STOPS.length - 1][1]);
}

/** +34 / −12 / 0 / —. El signo menos es el verdadero (U+2212) para que cuadre en cifras grandes. */
export const fmtScore = (s) => (s == null ? '—' : s > 0 ? '+' + s : s < 0 ? '−' + Math.abs(s) : '0');

export function timeAgo(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 2) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : d < 31 ? `hace ${d} d` : 'hace más de un mes';
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
/** Revisa lo minimo que el dibujo necesita; un JSON roto cae al respaldo en lugar de romper la sala. */
function valid(d) {
  return isObj(d) && Array.isArray(d.topics) && d.topics.length > 0
    && d.topics.every((t) => isObj(t) && typeof t.id === 'string' && Array.isArray(t.headlines) && isObj(t.emotions) && Array.isArray(t.series));
}
// los enlaces vienen de fuera: solo https
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch (e) { return ''; } };
function clean(d) {
  for (const t of d.topics) for (const h of t.headlines) h.url = safeUrl(h.url);
  if (d.trends && Array.isArray(d.trends.items)) {
    for (const x of d.trends.items) {
      x.picture = safeUrl(x.picture) || null;
      if (Array.isArray(x.news)) for (const n of x.news) n.url = safeUrl(n.url);
    }
  }
  return d;
}

/**
 * Pide los datos al servidor; si no hay (sin red, Google caido, sin funcion) usa la foto guardada. Con una consulta libre (q)
 * no hay respaldo: si falla, falla.
 * @returns {Promise<{ data: object, live: boolean }>}
 */
export async function loadSentiment({ q = '' } = {}) {
  const get = async (url) => {
    const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!valid(d)) throw new Error('JSON sin la forma del contrato');
    return clean(d);
  };
  try {
    return { data: await get(q ? `${API}?q=${encodeURIComponent(q)}` : API), live: true };
  } catch (e) {
    if (q) throw e;
    console.warn('[simi] sentiment: sin datos en vivo, uso el respaldo (' + e.message + ')');
    return { data: await get(DEMO), live: false };
  }
}

/** Temas que entran en el foco: 'all' = los tres fijos; si no, uno. */
export function focusTopics(data, focus) {
  const fixed = data.topics.filter((t) => t.id !== 'custom');
  const list = focus === 'all' ? fixed : fixed.filter((t) => t.id === focus);
  return list.length ? list : fixed;
}

/** Suma de emociones (conteos) y de titulares del foco. `n` es la base de los porcentajes. */
export function focusTotals(data, focus) {
  const tops = focusTopics(data, focus);
  const counts = Object.fromEntries(Object.keys(EMOTIONS).map((k) => [k, 0]));
  let n = 0;
  for (const t of tops) {
    n += t.n || 0;
    for (const k of Object.keys(counts)) counts[k] += Number(t.emotions[k]) || 0;
  }
  const loaded = EMO_ORDER.map((k) => counts[k]);
  const top = Math.max(...loaded);
  return { n, counts, dominant: top > 0 ? EMO_ORDER[loaded.indexOf(top)] : 'neutral' };
}

/**
 * Cartas de la pasarela: los titulares mas intensos y recientes de los temas del foco, intercalando emociones (alegria, tristeza,
 * sorpresa, enojo…) para que la cara de Simi cambie en cada carta.
 */
export function buildRunway(data, focus, { limit = 14, now = Date.now() } = {}) {
  const pool = [], seen = new Set();   // una nota puede salir en dos temas con el mismo id: queda la del primero (marca mas especifica)
  for (const t of focusTopics(data, focus)) {
    for (const h of t.headlines) {
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      const ts = Date.parse(h.ts);
      const age = Number.isFinite(ts) ? Math.max(0, (now - ts) / 864e5) : 30;
      const key = (h.emotion === 'neutral' ? 0.15 : 0.35) + 0.45 * (Number(h.intensity) || 0) + 0.2 * Math.max(0, 1 - age / 30);
      pool.push({ ...h, topic: t.id, brand: t.label, key });
    }
  }
  const by = Object.fromEntries(RUNWAY_ORDER.map((k) => [k, []]));
  for (const h of pool) (by[h.emotion] || by.neutral).push(h);
  for (const k of RUNWAY_ORDER) by[k].sort((a, b) => b.key - a.key);
  const cap = { neutral: 2 };
  const taken = Object.fromEntries(RUNWAY_ORDER.map((k) => [k, 0]));
  const out = [];
  let progressed = true;
  while (out.length < limit && progressed) {
    progressed = false;
    for (const k of RUNWAY_ORDER) {
      const c = cap[k] ?? 3;
      if (out.length < limit && taken[k] < by[k].length && taken[k] < c) { out.push(by[k][taken[k]++]); progressed = true; }
    }
  }
  return out;
}

/** Linea con la que Simi abre la sala, segun el sentimiento neto de las dos marcas. */
export function greeting(data) {
  const marcas = data.topics.filter((t) => (t.id === 'drsimi' || t.id === 'similares') && t.n > 0 && t.score != null);
  if (!marcas.length) return { emotion: 'neutral', line: 'Hoy no encontré suficientes noticias para leer el ánimo.' };
  const n = marcas.reduce((s, t) => s + t.n, 0);
  const score = Math.round(marcas.reduce((s, t) => s + t.score * t.n, 0) / n);
  if (score >= 15) return { emotion: 'alegria', line: '¡Hola! Hoy el ánimo está bonito. Te cuento qué se dice de nosotros.' };
  if (score <= -15) return { emotion: 'tristeza', line: 'Hola… hoy el ánimo anda bajo. Veamos qué se dice y por qué.' };
  return { emotion: 'confianza', line: '¡Hola! El ánimo está parejo hoy. Te cuento qué se dice de nosotros.' };
}

/** Escala la serie de 14 días a un polilinea SVG (viewBox w x h). Devuelve null si no hay al menos 2 puntos con dato. */
export function sparkPath(series, w = 120, h = 36, pad = 4) {
  const pts = series.map((p, i) => ({ i, v: p.score })).filter((p) => p.v != null);
  if (pts.length < 2) return null;
  const x = (i) => pad + (i / Math.max(1, series.length - 1)) * (w - pad * 2);
  const y = (v) => pad + (1 - (v + 100) / 200) * (h - pad * 2);
  const line = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  return { line, area: `${line}L${x(last.i).toFixed(1)} ${h - pad}L${x(pts[0].i).toFixed(1)} ${h - pad}Z`, last: { x: x(last.i), y: y(last.v) }, zero: y(0) };
}
