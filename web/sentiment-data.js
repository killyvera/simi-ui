// sentiment-data.js: contrato de datos de Sentiment en el cliente. Aqui vive todo lo que NO es dibujo: las emociones (nombre, color,
// expresion de Simi, frases), la carga de /api/sentimiento con su respaldo demo, la validacion de URLs e imagenes (todo lo que llega de
// fuera es opcional y puede ser null) y el modelo del feed de la red social ficticia (publicaciones, top, pulso, emociones, arte de respaldo).
// El JSON es el de docs/superpowers/specs/2026-10-26-sentiment-design.md, ampliado en 2026-10-26-sentiment-phone-design.md (seccion 7).
// Un dato ausente es null y se pinta "—". Nada de este archivo toca el DOM: lo prueba scripts/check-sentiment-feed.mjs.

const API = '/api/sentimiento';
import { getJson } from './assets.js';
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
// ---------------------------------------------------------------- URLs de fuera (enlaces e imagenes): solo https
const IP_V4 = /^\d{1,3}(\.\d{1,3}){3}$|^\d+$|^0x/i;
const PRIVATE_NAME = /\.(local|localhost|internal|lan|home|corp|intranet)$/i;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const MAX_URL = 2000;

/**
 * Deja pasar solo URLs https de un medio publico: sin credenciales, sin puerto, sin IP literal ni nombres internos, de largo razonable.
 * El servidor ya las filtra, pero el cliente no se fia: un enlace o una imagen mala nunca llega al DOM. Devuelve '' si no pasa.
 */
export function safeUrl(u, max = MAX_URL) {
  if (typeof u !== 'string' || !u || u.length > max) return '';
  let x;
  try { x = new URL(u); } catch (e) { return ''; }
  if (x.protocol !== 'https:' || x.username || x.password || x.port) return '';
  const h = x.hostname;
  if (!h || h.startsWith('[') || h.endsWith('.') || !h.includes('.') || IP_V4.test(h) || PRIVATE_NAME.test(h)) return '';
  return x.href;
}
/** Dominio de un medio, en minusculas y sin "www.", o '' si no es un nombre de dominio valido. */
export function cleanHost(h) {
  if (typeof h !== 'string') return '';
  const s = h.trim().toLowerCase().replace(/^www\./, '');
  return s.length <= 253 && HOST_RE.test(s) && !IP_V4.test(s) && !PRIVATE_NAME.test(s) ? s : '';
}
export const hostOf = (u) => { const s = safeUrl(u); return s ? cleanHost(new URL(s).hostname) : ''; };
/** Logo del medio (favicon de Google a 128 px) a partir de su dominio; '' si no hay dominio valido. */
export const faviconUrl = (host) => { const h = cleanHost(host); return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128` : ''; };

const posInt = (v) => (Number.isFinite(v) && v > 0 && v < 20000 ? Math.round(v) : null);
/** Headline.image llega como { url, width, height, source, credit } (o, por tolerancia, como texto); null si no hay una URL valida. */
export function cleanImage(im) {
  const o = typeof im === 'string' ? { url: im } : im;
  const url = o && typeof o === 'object' ? safeUrl(o.url) : '';
  if (!url) return null;
  return { url, width: posInt(o.width), height: posInt(o.height), source: typeof o.source === 'string' ? o.source.slice(0, 12) : null, credit: typeof o.credit === 'string' && o.credit ? o.credit.slice(0, 120) : null };
}

function clean(d) {
  for (const t of d.topics) {
    for (const h of t.headlines) {
      h.url = safeUrl(h.url);
      h.image = cleanImage(h.image);
      h.host = cleanHost(h.host) || null;
      h.canonical = safeUrl(h.canonical) || null;
    }
  }
  if (d.trends && Array.isArray(d.trends.items)) {
    for (const x of d.trends.items) {
      x.picture = safeUrl(x.picture) || null;
      if (Array.isArray(x.news)) {
        for (const n of x.news) {
          n.url = safeUrl(n.url);
          n.image = safeUrl(n.image) || null;
          n.host = cleanHost(n.host) || hostOf(n.url) || null;
        }
      }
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
    const d = await getJson(DEMO);   // la foto guardada ya la trajo la pantalla de carga
    if (!valid(d)) throw new Error('respaldo sin la forma del contrato');
    return { data: clean(d), live: false };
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

// ---------------------------------------------------------------- modelo del feed (red social ficticia): todo puro, sin DOM
/** Chips de filtro de "Lo que se dice". El id coincide con el de los temas del servidor. */
export const FILTERS = [['all', 'Todo'], ['drsimi', 'Dr. Simi'], ['similares', 'Similares'], ['sector', 'Sector']];
export const normFilter = (f) => (FILTERS.some(([id]) => id === f) ? f : 'all');
/** Nombres cortos para historias y chips: caben en una fila. */
const SHORT = { drsimi: 'Dr. Simi', similares: 'Similares', sector: 'Sector' };
export const POST_LIMIT = 30;

const clamp01 = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0; };
const POS = 0.15;   // el mismo umbral del servidor: positivo si polarity >= 0.15, negativo si <= -0.15
/** Pastilla de sentimiento de una publicacion. */
export function sentimentPill(polarity) {
  const p = Number(polarity) || 0;
  return p >= POS ? { id: 'pos', label: 'Tono positivo' } : p <= -POS ? { id: 'neg', label: 'Tono negativo' } : { id: 'neu', label: 'Tono neutro' };
}

/** Emocion con mas titulares de un tema, sin contar la neutral; 'neutral' si ninguna tiene carga. */
export function dominantEmotion(t) {
  if (t && EMOTIONS[t.dominant] && t.dominant !== 'neutral') return t.dominant;
  const counts = t && isObj(t.emotions) ? t.emotions : {};
  let best = 'neutral', top = 0;
  for (const k of EMO_ORDER) { const c = Number(counts[k]) || 0; if (c > top) { top = c; best = k; } }
  return best;
}
/** Emocion mas repetida entre las busquedas del dia (sin la neutral, que casi siempre gana por lejos). */
export function trendDominant(items) {
  const c = {};
  for (const x of Array.isArray(items) ? items : []) if (x && EMOTIONS[x.emotion] && x.emotion !== 'neutral') c[x.emotion] = (c[x.emotion] || 0) + 1;
  let best = 'neutral', top = 0;
  for (const k of EMO_ORDER) if ((c[k] || 0) > top) { top = c[k]; best = k; }
  return best;
}

/** "1 titular" / "2 titulares": la base de cada cifra se escribe bien aunque sea 1. */
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const str = (v, max = 600) => (typeof v === 'string' ? v.slice(0, max) : '');
const cap1 = (s) => (s ? s.charAt(0).toLocaleUpperCase('es-MX') + s.slice(1) : s);
/** Inicial del medio para su avatar cuando no hay logo. */
export function outletInitial(name) { const m = /[\p{L}\p{N}]/u.exec(String(name || '')); return m ? m[0].toLocaleUpperCase('es-MX') : '•'; }

/**
 * Publicaciones de "Lo que se dice": los titulares del filtro, sin repetir (una nota puede salir en dos temas con el mismo id: queda la del
 * primero, la marca mas especifica), las mas nuevas primero. Cada una trae su imagen (null si no hay), su logo y el enlace preferido
 * (la URL real de la nota si el servidor la entrego; si no, la de Google Noticias).
 */
export function buildPosts(data, filter = 'all', { limit = POST_LIMIT, now = Date.now() } = {}) {
  if (!data || !Array.isArray(data.topics)) return [];
  const seen = new Set(), out = [];
  for (const t of focusTopics(data, normFilter(filter))) {
    for (const h of Array.isArray(t.headlines) ? t.headlines : []) {
      if (!isObj(h) || h.id == null || seen.has(h.id)) continue;
      seen.add(h.id);
      const ts = Date.parse(h.ts), E = emo(h.emotion), canonical = safeUrl(h.canonical);
      const host = cleanHost(h.host) || hostOf(canonical);
      const image = cleanImage(h.image);
      out.push({
        id: String(h.id), topic: t.id, brand: str(t.label, 60), brandShort: SHORT[t.id] || str(t.label, 60),
        title: str(h.title), source: str(h.source, 80), host, logo: faviconUrl(host),
        ts: h.ts, time: Number.isFinite(ts) ? ts : 0, ago: timeAgo(h.ts, now),
        emotion: E.id, intensity: clamp01(h.intensity), polarity: Number(h.polarity) || 0, pill: sentimentPill(h.polarity),
        image: image ? image.url : null, credit: image ? image.credit : null,
        link: canonical || safeUrl(h.url), canonical: !!canonical,
      });
    }
  }
  out.sort((a, b) => b.time - a.time);   // el orden es estable: a igual hora queda el del tema mas especifico
  return out.slice(0, limit);
}

/** Filas del Top de busquedas, con sus notas (hasta 3), la imagen principal (nota > miniatura de la tendencia) y la barra de volumen. */
export function buildTrendRows(data, { now = Date.now() } = {}) {
  const items = data && data.trends && Array.isArray(data.trends.items) ? data.trends.items.filter(isObj) : [];
  const top = Math.log10(Math.max(10, ...items.map((x) => Number(x.traffic) || 10)));
  return items.map((x, i) => {
    const rank = Number.isFinite(x.rank) ? x.rank : i + 1;
    const notes = (Array.isArray(x.news) ? x.news : []).filter(isObj).slice(0, 3).map((n) => {
      const host = cleanHost(n.host) || hostOf(n.url);
      return { title: str(n.title), source: str(n.source, 80), host, logo: faviconUrl(host), image: safeUrl(n.image) || null, link: safeUrl(n.url) };
    });
    const picture = safeUrl(x.picture) || null;
    return {
      id: 'trend:' + rank, rank, term: str(x.term, 120), label: cap1(str(x.term, 120)), trafficLabel: str(x.trafficLabel, 20),
      w: Math.max(0.1, Math.log10(Math.max(10, Number(x.traffic) || 10)) / top),
      emotion: emo(x.emotion).id, intensity: clamp01(x.intensity), related: !!x.related,
      picture, pictureSource: str(x.pictureSource, 80), ago: timeAgo(x.ts, now), notes,
      image: (notes[0] && notes[0].image) || picture || (notes.find((n) => n.image) || {}).image || null,
    };
  });
}

/** Un slide de Pulso por tema fijo: neto, animo, variacion, minigrafica de 14 dias, emocion dominante y la frase con que Simi lo comenta. */
export function buildPulseSlides(data) {
  const fixed = (data && Array.isArray(data.topics) ? data.topics : []).filter((t) => isObj(t) && t.id !== 'custom');
  return fixed.map((t) => {
    const n = Number(t.n) || 0, score = n && Number.isFinite(t.score) ? t.score : null, d = Number.isFinite(t.delta) ? t.delta : null;
    const series = Array.isArray(t.series) ? t.series.filter(isObj) : [], win = Number(t.windowDays) || 30, label = str(t.label, 60) || t.id;
    const mood = n ? moodName(t.mood) : 'Sin titulares';
    return {
      id: t.id, label, short: SHORT[t.id] || label, n, windowDays: win,
      score, scoreText: fmtScore(score), color: scoreColor(score), mood,
      delta: d, deltaDir: d == null ? 'none' : d > 0 ? 'up' : d < 0 ? 'down' : 'flat',
      deltaText: d == null ? 'sin comparación' : (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '= ') + Math.abs(d) + ' pts',
      base: isObj(t.recent) && isObj(t.prev)
        ? `Últimos 7 días (${plural(t.recent.n, 'titular', 'titulares')}) contra los ${win - 7} anteriores (${t.prev.n})` : `Últimos 7 días contra los ${win - 7} anteriores`,
      emotion: dominantEmotion(t), intensity: clamp01(0.25 + (Math.abs(score ?? 0) / 100) * 0.75),
      spark: sparkPath(series, 160, 48, 5), days: series.filter((p) => p.score != null).length,
      line: score == null ? 'De este tema no encontré titulares.' : `${label}: ánimo ${mood.toLowerCase()}, ${fmtScore(score)} de sentimiento neto.`,
    };
  });
}

const STORY_ICON = { drsimi: 'pill', similares: 'building-store', sector: 'chart-bar' };
const STORY_LABEL = { drsimi: 'Dr. Simi', similares: 'Farmacias Similares', sector: 'Sector' };
/** Historias de la cabecera: un anillo por tema (color de su emocion dominante) y uno para las tendencias. */
export function buildStories(data) {
  const out = buildPulseSlides(data).map((s) => ({
    id: s.id, kind: 'topic', label: STORY_LABEL[s.id] || s.short, full: s.label, icon: STORY_ICON[s.id] || 'mood-heart', emotion: s.emotion, color: emo(s.emotion).color,
  }));
  const items = data && data.trends && Array.isArray(data.trends.items) ? data.trends.items : [];
  if (items.length) { const e = trendDominant(items); out.push({ id: 'tendencias', kind: 'trends', label: 'Tendencias', full: 'Top de búsquedas', icon: 'flame', emotion: e, color: emo(e).color }); }
  return out;
}

/** Siete emociones como reacciones, sobre los titulares del filtro. Porcentajes sobre `n`; null si no hay base. */
export function buildEmotionPanel(data, filter = 'all') {
  const f = normFilter(filter), T = focusTotals(data, f), n = T.n;
  const max = Math.max(1, ...EMO_ORDER.map((k) => T.counts[k]));
  const rows = EMO_ORDER.map((k) => {
    const c = T.counts[k];
    return { id: k, name: EMOTIONS[k].name, color: EMOTIONS[k].color, icon: EMOTIONS[k].icon, count: c, pct: n ? Math.round((c / n) * 100) : null, w: c / max, dominant: k === T.dominant && c > 0 };
  });
  const dom = rows.find((r) => r.dominant) || null;
  const topic = f === 'all' ? null : data.topics.find((t) => t.id === f);
  return {
    scope: topic ? str(topic.label, 60) : 'Todo', n, rows, dominant: dom ? dom.id : 'neutral', dominantPct: dom ? dom.pct : null,
    neutralPct: n ? Math.round((T.counts.neutral / n) * 100) : null,
    phrase: dom ? `Lo que más se siente es ${dom.name.toLowerCase()}: ${dom.pct}% de los titulares.` : n ? 'Casi todo es informativo, sin una emoción que domine.' : 'Sin titulares para medir emociones.',
  };
}

/** Estado de los datos para la cabecera: En vivo / copia reciente / Datos de ejemplo. */
export function liveInfo(data, live, now = Date.now()) {
  if (!data) return { live: false, label: 'Sin datos', detail: '', title: '' };
  const t = data.generatedAt || data.capturedAt;
  const when = t && Number.isFinite(Date.parse(t)) ? new Date(t).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '';
  return {
    live: !!live, label: live ? (data.stale ? 'En vivo (copia reciente)' : 'En vivo') : 'Datos de ejemplo',
    detail: live ? timeAgo(data.generatedAt, now) : (data.capturedAt && when ? 'corte ' + when : ''),
    title: live ? 'Datos reales de Google Noticias y Google Tendencias' : 'Sin conexión con el servidor: se muestra una foto guardada' + (when ? ' del ' + when : ''),
  };
}

// ---------------------------------------------------------------- arte de respaldo (sin imagen, o si la imagen falla)
const mixHex = (a, b, k) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };
/**
 * Portada generativa de una publicacion sin foto: degradado de su emocion (con un angulo y un brillo que dependen del `seed`, para que
 * dos notas seguidas no sean identicas), el icono de la emocion y el logo del medio si hay dominio. Determinista.
 */
export function artFor(emotion, seed = '', host = '') {
  const E = emo(emotion);
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return {
    emotion: E.id, color: E.color, icon: E.icon,
    from: mixHex(E.color, '#ffffff', 0.16), to: mixHex(E.color, '#050a1c', 0.66),
    angle: 115 + (h % 70), gx: 18 + ((h >>> 8) % 60), gy: 8 + ((h >>> 16) % 50),
    host: cleanHost(host), logo: faviconUrl(host),
  };
}
