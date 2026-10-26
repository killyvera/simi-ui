/**
 * Pruebas de Sentiment (Node plano, sin dependencias): léxico, puntaje neto, serie de 14 días, deduplicación, tendencias, consulta
 * libre, caché y forma del contrato; y el pipeline de imágenes (metadatos og/twitter/JSON-LD, descarte, anti-SSRF, redirecciones, tope de
 * bytes, caché por nota, plazo, cortacircuitos). Con datos embebidos y sin red (el DNS y el transporte son falsos); con --live además
 * pide Google de verdad: valida la forma y resuelve+extrae unas pocas notas reales con tasa mínima.
 * Uso: node scripts/check-sentimiento.mjs [--live]      (sale con código 1 si algo falla)
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = await import(pathToFileURL(path.join(root, 'netlify', 'functions', 'lib', 'sentimiento-core.mjs')).href);
const { EMOTIONS, analyzeText, parseNewsRss, parseTrendsRss, buildTopic, getSentiment, sanitizeQuery, normalizeTitle,
  netScore, moodOf, trafficLabel, parseTraffic, lexiconStats, newsUrl, clearCache,
  extractImage, isPublicIp, urlProblem, safeGet, _net, resolveGoogleArticle, parseGartUrl, fetchPageHead, enrichImages,
  imageCacheSize, breakerState, safeHttps, hostOf } = core;

const LIVE = process.argv.includes('--live');

// ───────────────────────────── mini arnés ─────────────────────────────
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
let failures = 0, checks = 0;
const eq = (...a) => { checks++; assert.deepStrictEqual(...a); };
const ok = (...a) => { checks++; assert.ok(...a); };
const is = (...a) => { checks++; assert.strictEqual(...a); };

// ───────────────────────────── validador del contrato ─────────────────────────────
const EMO = ['alegria', 'confianza', 'sorpresa', 'tristeza', 'miedo', 'enojo', 'asco', 'neutral'];
const MOODS = ['muy_negativo', 'negativo', 'mixto', 'positivo', 'muy_positivo'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isInteger(v);
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v));
const isStr = (v) => typeof v === 'string';
const is2dec = (v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-9;
const IMG_STATES = ['ok', 'partial', 'error', 'skipped'];
const isHttps = (v) => typeof v === 'string' && v.length <= 2000 && /^https:\/\/[^\s/@]+(?:[/?#]\S*)?$/.test(v) && !/^https:\/\/[^/]*@/.test(v);
const isHost = (v) => typeof v === 'string' && v.length <= 100 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) && !v.startsWith('www.');

/** revisa todos los campos y tipos del spec; devuelve la lista de problemas (vacía si está bien) */
function validateContract(d, { custom = false } = {}) {
  const errs = [];
  const bad = (m) => errs.push(m);
  if (!isObj(d)) return ['la raíz no es un objeto'];
  if (d.version !== 1) bad('version debe ser 1');
  if (d.source !== 'live' && d.source !== 'demo') bad('source debe ser live o demo');
  if (!isIso(d.generatedAt)) bad('generatedAt no es ISO');
  if (d.source === 'demo' ? !isIso(d.capturedAt) : d.capturedAt !== undefined) bad('capturedAt va solo en demo y en ISO');
  if (d.stale !== undefined && d.stale !== true) bad('stale, si existe, es true');
  if (d.source === 'demo' && d.stale !== undefined) bad('el demo no lleva stale');
  if (d.geo !== 'MX') bad('geo debe ser MX');
  if (!isObj(d.sources) || !['ok', 'error'].includes(d.sources.news) || !['ok', 'error'].includes(d.sources.trends)) bad('sources mal formado');
  else if (!IMG_STATES.includes(d.sources.images)) bad('sources.images debe ser ok, partial, error o skipped');
  const im = d.imagesMeta;
  if (!isObj(im) || !isInt(im.enriched) || !isInt(im.total) || !isInt(im.ms) || im.enriched < 0 || im.total < im.enriched || im.ms < 0) bad('imagesMeta debe ser { enriched, total, ms } de enteros con enriched <= total');
  if (!Array.isArray(d.topics) || !d.topics.length) { bad('topics vacío'); return errs; }
  const ids = d.topics.map((t) => t && t.id);
  if (custom) { if (ids.length !== 1 || ids[0] !== 'custom') bad('con ?q los topics son [custom]'); }
  else if (ids.join() !== 'drsimi,similares,sector') bad('los topics van en el orden drsimi, similares, sector (hay: ' + ids.join() + ')');
  d.topics.forEach((t, i) => validateTopic(t, 'topics[' + i + ']', bad));
  if (custom) { if (d.trends !== null) bad('con ?q trends es null'); }
  else if (d.trends !== null) {
    if (!isObj(d.trends)) bad('trends mal formado');
    else {
      if (d.trends.geo !== 'MX') bad('trends.geo');
      if (!isIso(d.trends.fetchedAt)) bad('trends.fetchedAt');
      if (!Array.isArray(d.trends.items) || d.trends.items.length > 10) bad('trends.items debe ser una lista de máximo 10');
      else d.trends.items.forEach((x, i) => validateTrend(x, i, 'trends.items[' + i + ']', bad));
    }
  }
  return errs;
}

function validateTopic(t, p, bad) {
  if (!isObj(t)) return bad(p + ' no es objeto');
  if (!['drsimi', 'similares', 'sector', 'custom'].includes(t.id)) bad(p + '.id');
  if (!isStr(t.label) || !t.label) bad(p + '.label');
  if (!isStr(t.query) || !t.query) bad(p + '.query');
  if (t.windowDays !== 30) bad(p + '.windowDays debe ser 30');
  if (!isInt(t.n) || t.n < 0) bad(p + '.n');
  const sc = (v, w) => { if (v !== null && !(isInt(v) && v >= -100 && v <= 100)) bad(w + ' debe ser entero -100..100 o null'); };
  sc(t.score, p + '.score');
  if ((t.n === 0) !== (t.score === null)) bad(p + '.score es null si y solo si n = 0');
  if (!MOODS.includes(t.mood)) bad(p + '.mood');
  else if (t.score !== null && t.mood !== moodOf(t.score)) bad(p + '.mood no corresponde al score ' + t.score);
  for (const k of ['recent', 'prev']) {
    const r = t[k];
    if (!isObj(r) || !isInt(r.n) || r.n < 0) { bad(p + '.' + k); continue; }
    sc(r.score, p + '.' + k + '.score');
    if ((r.n === 0) !== (r.score === null)) bad(p + '.' + k + '.score es null si y solo si n = 0');
  }
  if (isObj(t.recent) && isObj(t.prev)) {
    if (t.recent.n + t.prev.n !== t.n) bad(p + ': recent.n + prev.n debe ser n');
    const need = t.recent.score !== null && t.prev.score !== null && t.recent.n >= 3 && t.prev.n >= 3;
    if (need ? t.delta !== t.recent.score - t.prev.score : t.delta !== null) bad(p + '.delta incorrecto');
  }
  if (!EMO.includes(t.dominant)) bad(p + '.dominant');
  if (!isObj(t.emotions)) bad(p + '.emotions');
  else {
    if (Object.keys(t.emotions).join() !== EMO.join()) bad(p + '.emotions debe traer las 8 claves en orden');
    if (!EMO.every((k) => isInt(t.emotions[k]) && t.emotions[k] >= 0)) bad(p + '.emotions son conteos enteros');
    else {
      if (EMO.reduce((s, k) => s + t.emotions[k], 0) !== t.n) bad(p + '.emotions deben sumar n');
      const non = EMO.filter((k) => k !== 'neutral');
      const top = Math.max(...non.map((k) => t.emotions[k]));
      if (top === 0 ? t.dominant !== 'neutral' : t.emotions[t.dominant] !== top) bad(p + '.dominant no es la emoción con más titulares');
    }
  }
  if (!Array.isArray(t.series) || t.series.length !== 14) bad(p + '.series debe tener 14 días');
  else {
    t.series.forEach((s, i) => {
      if (!isObj(s) || !/^\d{4}-\d{2}-\d{2}$/.test(s.d) || !isInt(s.n) || s.n < 0) return bad(p + '.series[' + i + '] mal formado');
      sc(s.score, p + '.series[' + i + '].score');
      if ((s.n === 0) !== (s.score === null)) bad(p + '.series[' + i + '].score es null si y solo si n = 0');
      if (i && Date.parse(s.d) - Date.parse(t.series[i - 1].d) !== 864e5) bad(p + '.series no es de días consecutivos ascendentes');
    });
    if (t.series.reduce((a, s) => a + (isInt(s.n) ? s.n : 0), 0) > t.n) bad(p + '.series suma más que n');
  }
  if (!Array.isArray(t.headlines) || t.headlines.length > 30 || t.headlines.length > t.n) bad(p + '.headlines: máximo 30 y no más que n');
  else {
    const seen = new Set();
    t.headlines.forEach((h, i) => {
      const q = p + '.headlines[' + i + ']';
      if (!isObj(h)) return bad(q);
      if (!isStr(h.id) || !h.id || seen.has(h.id)) bad(q + '.id (vacío o repetido)');
      seen.add(h.id);
      if (!isStr(h.title) || !h.title.trim()) bad(q + '.title');
      if (!isStr(h.source) || !h.source) bad(q + '.source');
      if (!isStr(h.url)) bad(q + '.url');
      else if (h.url && !/^https?:\/\//.test(h.url)) bad(q + '.url debe ser http(s)');
      if (!isIso(h.ts)) bad(q + '.ts');
      if (!isNum(h.polarity) || h.polarity < -1 || h.polarity > 1 || !is2dec(h.polarity)) bad(q + '.polarity -1..1 con 2 decimales');
      if (!EMO.includes(h.emotion)) bad(q + '.emotion');
      if (!isNum(h.intensity) || h.intensity < 0 || h.intensity > 1) bad(q + '.intensity 0..1');
      validateImage(h.image, q + '.image', bad);
      if (h.host !== null && !isHost(h.host)) bad(q + '.host debe ser null o un dominio sin www');
      if (h.canonical !== null && !isHttps(h.canonical)) bad(q + '.canonical debe ser null o una URL https');
      if (i && isIso(h.ts) && isIso(t.headlines[i - 1].ts) && Date.parse(h.ts) > Date.parse(t.headlines[i - 1].ts)) bad(q + ' no va del más nuevo al más viejo');
    });
  }
}

/** Headline.image: null o { url https, width, height, source, credit }, sin campos de más */
function validateImage(v, p, bad) {
  if (v === null) return;
  if (!isObj(v)) return bad(p + ' debe ser null u objeto');
  if (Object.keys(v).sort().join() !== 'credit,height,source,url,width') bad(p + ' debe tener exactamente url, width, height, source y credit');
  if (!isHttps(v.url)) bad(p + '.url debe ser https');
  for (const k of ['width', 'height']) if (v[k] !== null && !(isInt(v[k]) && v[k] > 0)) bad(p + '.' + k + ' debe ser entero > 0 o null');
  if (!['og', 'twitter', 'ld', 'bing'].includes(v.source)) bad(p + '.source');
  if (v.credit !== null && !isStr(v.credit)) bad(p + '.credit');
}

function validateTrend(x, i, p, bad) {
  if (!isObj(x)) return bad(p);
  if (x.rank !== i + 1) bad(p + '.rank debe ser ' + (i + 1));
  if (!isStr(x.term) || !x.term) bad(p + '.term');
  if (x.traffic !== null && !(isInt(x.traffic) && x.traffic > 0)) bad(p + '.traffic');
  if (!isStr(x.trafficLabel) || !x.trafficLabel) bad(p + '.trafficLabel');
  else if (x.traffic !== null && x.trafficLabel !== trafficLabel(x.traffic)) bad(p + '.trafficLabel no corresponde a traffic');
  if (!isIso(x.ts)) bad(p + '.ts');
  for (const k of ['picture', 'pictureSource']) if (x[k] !== null && !isStr(x[k])) bad(p + '.' + k);
  if (x.picture && !/^https?:\/\//.test(x.picture)) bad(p + '.picture debe ser http(s)');
  if (!isNum(x.polarity) || x.polarity < -1 || x.polarity > 1 || !is2dec(x.polarity)) bad(p + '.polarity');
  if (!EMO.includes(x.emotion)) bad(p + '.emotion');
  if (!isNum(x.intensity) || x.intensity < 0 || x.intensity > 1) bad(p + '.intensity');
  if (typeof x.related !== 'boolean') bad(p + '.related');
  if (!Array.isArray(x.news) || x.news.length > 3) bad(p + '.news máximo 3');
  else x.news.forEach((n, j) => {
    if (!isObj(n) || !isStr(n.title) || !n.title || !isStr(n.source) || !isStr(n.url)) bad(p + '.news[' + j + ']');
    else if (n.url && !/^https?:\/\//.test(n.url)) bad(p + '.news[' + j + '].url debe ser http(s)');
    else {
      if (n.image !== null && !isHttps(n.image)) bad(p + '.news[' + j + '].image debe ser null o una URL https');
      if (n.host !== null && !isHost(n.host)) bad(p + '.news[' + j + '].host debe ser null o un dominio sin www');
    }
  });
}

// ───────────────────────────── fixtures ─────────────────────────────
// "ahora" fijo: 26 oct 2026, 12:00 en Ciudad de México (UTC-6, sin horario de verano)
const NOW = Date.parse('2026-10-26T18:00:00Z');
const H = 3600e3, D = 864e5;
const rfc = (ms) => new Date(ms).toUTCString();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function newsItem({ title, source, at, link = 'https://news.google.com/rss/articles/x' + Math.random().toString(36).slice(2), raw = false, cdata = false }) {
  const t = cdata ? '<![CDATA[' + title + ']]>' : raw ? title : esc(title);
  return '<item><title>' + t + '</title><link>' + link + '</link><guid isPermaLink="false">g</guid><pubDate>' + rfc(at) + '</pubDate>'
    + '<description>&lt;a href="x"&gt;' + esc(title) + '&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;' + esc(source || '') + '&lt;/font&gt;</description>'
    + (source ? '<source url="https://example.com">' + esc(source) + '</source>' : '') + '</item>';
}
const rss = (items) => '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>"x" - Google Noticias</title>' + items.join('') + '</channel></rss>';

const NEWS_XML = rss([
  newsItem({ title: 'Dr. Simi lanza peluches de Halloween - Eje Central', source: 'Eje Central', at: NOW - 1 * D }),
  newsItem({ title: 'Dr. Simi lanza peluches de Halloween - Infobae', source: 'Infobae', at: NOW - 2 * D }),                   // mismo titular, otro medio
  newsItem({ title: 'DR. SIMI LANZA PELUCHES DE HALLOWEEN - Excélsior', source: 'Excélsior', at: NOW - 3 * D }),              // mayúsculas: también duplicado
  newsItem({ title: 'Denuncian fraude en farmacia & venta de medicinas - El Universal', source: 'El Universal', at: NOW - 1 * H, cdata: true }),
  newsItem({ title: 'Farmacias Similares &quot;abre&quot; 20 sucursales &amp; amplía horario &#39;24 horas&#39; - Milenio', source: 'Milenio', at: NOW - 5 * D, raw: true }),
  newsItem({ title: 'Muere fundador de cadena de farmacias - La Jornada', source: '', at: NOW - 6 * D }),                       // sin <source>: el medio sale del sufijo
  newsItem({ title: 'Café- salud y bienestar animal: Tres conceptos - Prensa Animal -', source: 'Prensa Animal -', at: NOW - 8 * D }),
  newsItem({ title: 'Bebé celebra su cumpleaños disfrazado del Dr. Simi - Entre Líneas - Noticias de Chihuahua', source: 'Entre Líneas - Noticias de Chihuahua', at: NOW - 10 * D }),
  newsItem({ title: 'Titular muy viejo de hace mes y medio - Reforma', source: 'Reforma', at: NOW - 45 * D }),
  '<item><title>Sin fecha - Reforma</title><link>https://x.test/a</link><pubDate>no es fecha</pubDate></item>',
  '<item><link>https://x.test/b</link><pubDate>' + rfc(NOW) + '</pubDate></item>',                                              // sin título
  newsItem({ title: 'Titular con enlace raro - Medio X', source: 'Medio X', at: NOW - 2 * H, link: 'javascript:alert(1)' }),
  newsItem({ title: 'Pasan las Posadas &#x1F600; y Día de Muertos &amp;amp; fiesta - Medio Y', source: 'Medio Y', at: NOW - 3 * H, raw: true }),
]);

const TRENDS_XML = (() => {
  const nitem = (t, u, s) => '<ht:news_item><ht:news_item_title>' + t + '</ht:news_item_title><ht:news_item_snippet/><ht:news_item_url>' + u
    + '</ht:news_item_url><ht:news_item_picture>https://img.test/p.jpg</ht:news_item_picture><ht:news_item_source>' + s + '</ht:news_item_source></ht:news_item>';
  const titem = (term, traffic, pub, extra, news) => '<item><title>' + term + '</title>' + (traffic ? '<ht:approx_traffic>' + traffic + '</ht:approx_traffic>' : '')
    + '<description/><link>https://trends.google.com/trending/rss?geo=MX</link><pubDate>' + pub + '</pubDate>' + extra + news.join('') + '</item>';
  const pic = '<ht:picture>https://img.test/pic.jpg</ht:picture><ht:picture_source>Medio Z</ht:picture_source>';
  const items = [
    titem('dengue en veracruz', '2000+', 'Mon, 26 Oct 2026 10:10:00 -0700', pic, [
      nitem('Brote de dengue: alerta sanitaria en Veracruz', 'https://a.test/1', 'El Universal'),
      nitem('Hospital IMSS atiende casos de dengue', 'https://a.test/2', 'Milenio'),
      nitem('Piden evitar contagios', 'https://a.test/3', 'Excélsior'),
      nitem('Cuarta nota que no debe salir', 'https://a.test/4', 'Reforma')]),
    titem('<![CDATA[Tom & Jerry <3]]>', '20K+', 'Mon, 26 Oct 2026 09:00:00 -0700', '', [nitem('<![CDATA[Regresa Tom & Jerry al cine]]>', 'https://a.test/5', 'Cine &amp; TV')]),
    titem('balón de oro', '1M+', 'Mon, 26 Oct 2026 08:00:00 -0700', '', [nitem('Entrega del galardón en Londres', 'https://a.test/6', 'Récord')]),
    titem('liga mx', '100+', 'Mon, 26 Oct 2026 07:00:00 -0700', pic.replace('https://img.test/pic.jpg', 'ftp://img.test/pic.jpg'), []),
    titem('sin tráfico', '', 'Mon, 26 Oct 2026 06:00:00 -0700', '', []),
    titem('farmacias similares abre', '500+', 'Mon, 26 Oct 2026 05:00:00 -0700', '', []),
    titem('receta de pan', '1000+', 'Mon, 26 Oct 2026 04:00:00 -0700', '', []),
  ];
  for (let i = 8; i <= 12; i++) items.push(titem(i === 9 ? 'receta médica para niños' : 'tema ' + i, '100+', 'Mon, 26 Oct 2026 03:00:00 -0700', '', []));
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:ht="https://trends.google.com/trending/rss" version="2.0"><channel><title>Daily Search Trends</title>\n'
    + items.map((x) => '\t' + x).join('\n') + '</channel></rss>';
})();

// ───────────────────────────── léxico ─────────────────────────────
// [titular, emoción esperada, signo de la polaridad: + positivo, - negativo, 0 neutro]
const LEX_CASES = [
  ['Dr. Simi lanza peluches de Star Wars y celebra con sus fans', 'alegria', '+'],
  ['INAPAM y Farmacias Similares lanzan descuentos y alegran a millones de adultos mayores', 'alegria', '+'],
  ['Bebé celebra su primer cumpleaños disfrazado del Dr. Simi y se vuelve viral', 'alegria', '+'],
  ['Dr. Simi lanza nuevos llaveros de Halloween; son sorpresa, hay vampiro, momia y una calabaza para coleccionar', 'alegria', '+'],
  ['Ofertas y regalos en la inauguración de la nueva sucursal', 'alegria', '+'],
  ['Premio Nacional de Calidad para Farmacias Similares', 'alegria', '+'],
  ['Día de Muertos: así será el altar de Dr. Simi', 'alegria', '+'],
  ['Farmacias Similares recibe certificación de calidad y alianza con fundación', 'confianza', '+'],
  ['Pacientes eligen Farmacias Similares por servicio rápido y precios accesibles', 'confianza', '+'],
  ['Intervención de las farmacias privadas para combatir el desabasto', 'confianza', '+'],
  ['Sin desabasto de medicamentos en farmacias de la CDMX', 'confianza', '+'],
  ['No hay riesgo de contagio, aseguran autoridades', 'confianza', '+'],
  ['Nunca hubo escasez de medicamentos, dice Salud', 'confianza', '+'],
  ['Sin riesgos ni contagios en la jornada de vacunación', 'confianza', '+'],
  ['Estudio revela que las farmacias son las más confiables', 'confianza', '+'],
  ['Inesperado giro: revelan un secreto de la franquicia', 'sorpresa', '0'],
  ['¡Increíble! Dr. Simi sorprende a todos con su nueva figura', 'sorpresa', '+'],
  ['Muere fundador de cadena de farmacias; familia y empleados lloran su pérdida', 'tristeza', '-'],
  ['Cierra farmacia tras 40 años y despide a 20 trabajadores', 'tristeza', '-'],
  ['Crisis y quiebra de cadena de farmacias deja despidos masivos', 'tristeza', '-'],
  ['Brote de sarampión en la CDMX pone en alerta a hospitales', 'miedo', '-'],
  ['Hay desabasto de medicamentos y escasez de insulina', 'miedo', '-'],
  ['Dengue: emergencia sanitaria y riesgo de contagio en Veracruz', 'miedo', '-'],
  ['Denuncian fraude y corrupción en venta de medicinas', 'enojo', '-'],
  ['Profeco multa y clausura farmacia por abuso a clientes', 'enojo', '-'],
  ['Escándalo: acusan a empresa de robo y sobrecostos', 'enojo', '-'],
  ['Clausuran farmacia por vender medicamento caducado y contaminado', 'asco', '-'],
  ['Hallan ratas y cucarachas en bodega de medicinas, un asco', 'asco', '-'],
  ['Decomisan medicamentos falsificados y adulterados', 'asco', '-'],
  // marcas, datos y falsos positivos: no son sentimiento
  ['Dr. Simi y Farmacias Similares: cuántas sucursales tienen en México en 2026', 'neutral', '0'],
  ['Dr. Simi', 'neutral', '0'],
  ['Farmacias Similares', 'neutral', '0'],
  ['Similares', 'neutral', '0'],
  ['¿Quién gana más un médico general del IMSS o de Farmacias Similares?', 'neutral', '0'],
  ['Médicos de Farmacias Similares perciben salarios superiores a los del IMSS', 'neutral', '0'],
  ['Farmacias Similares cierra el año con 1,900 sucursales', 'neutral', '0'],
  ['Nuevo León anuncia calendario escolar', 'neutral', '0'],
  ['Farmacias del Bienestar: horario y ubicaciones', 'neutral', '0'],
  ['Licitaciones de Birmex 2026 para farmacias y logística', 'neutral', '0'],
  ['Aumenta la demanda de medicamentos', 'neutral', '0'],
  ['Simi Fest 2026: fecha, sede y cartel completo', 'neutral', '0'],
  ['Presentan demanda contra farmacia por venta ilegal', 'enojo', '-'],
  ['Muere Víctor González Torres, fundador de Farmacias Similares', 'tristeza', '-'],
  ['Dr. Simi dona despensas: donaron 10 mil familias', 'confianza', '+'],
  // titulares tranquilizadores: el negador fuerte (no, sin, libre) llega a 3 palabras atrás
  ['Sin casos de dengue en CDMX', 'confianza', '+'],
  ['No se registran contagios de sarampión', 'confianza', '+'],
  ['La vacuna no tiene efectos secundarios', 'confianza', '+'],
  ['Medicamento libre de efectos adversos', 'confianza', '+'],
  ['No hay riesgo de contagio por el virus', 'confianza', '+'],
  ['Frustran robo a Farmacias Similares', 'confianza', '+'],
  // palabras positivas que en una crisis significan lo contrario
  ['Claudia Sheinbaum reconoció problemas en el IMSS y admitió fallas en el abasto de medicamentos', 'tristeza', '-'],
  ['Crece inconformidad de pacientes en el sur de Tamaulipas', 'enojo', '-'],
  ['Crece la inflación en México', 'miedo', '-'],
  ['Farmacias Similares recibe reconocimiento por su calidad', 'confianza', '+'],
  // vocabulario negativo de salud y noticias que antes salía neutral
  ['Sin medicamentos en hospitales, pacientes de Veracruz pagan hasta 600 mil pesos para atenderse por su cuenta', 'tristeza', '-'],
  ['Laura Bozzo es hospitalizada en Ciudad de México con un pronóstico delicado', 'miedo', '-'],
  ['Sabotajes contra medicamentos', 'enojo', '-'],
  ['Sheinbaum admite problemas en el IMSS', 'tristeza', '-'],
  ['Temblor de 5.2 sacude la CDMX', 'miedo', '-'],
  ['Ataque armado en farmacia', 'miedo', '-'],
  ['Farmacias Similares se queda sin stock de vacunas', 'tristeza', '-'],
  ['Saqueo en tienda departamental', 'enojo', '-'],
  ['Hartazgo entre pacientes por la espera', 'enojo', '-'],
  // positivas que faltaban y "cierra" que no es cierre de negocio
  ['Víctor González Herrera dona más de 400 mil pesos a asociaciones civiles', 'confianza', '+'],
  ['Avances en el sistema de salud con 34 hospitales nuevos en dos años', 'confianza', '+'],
  ['Farmacias Similares cierra octubre con 9 mil sucursales', 'neutral', '0'],
  ['Farmacias Similares cierra 2026 con ventas récord', 'alegria', '+'],
  ['Dr. Simi cierra calles en CDMX para evento', 'neutral', '0'],
  // nombres propios que una raíz atrapaba por error
  ['Fundación CMR y Fundación Dr. Simi presentan la convocatoria del Día Mundial de la Alimentación', 'neutral', '0'],
  ['Mejoral, Tempra y Tafirol: los analgésicos más vendidos', 'neutral', '0'],
  ['Kevin Hart llega a México con su gira', 'neutral', '0'],
  ['Ciudad Victoria', 'neutral', '0'],
  ['Amigdalitis en niños', 'neutral', '0'],
  ['Trabajadores de la salud marchan en Hermosillo; exigen basificación y un nuevo hospital del ISSSTE', 'enojo', '-'],
  // inglés (las tendencias de México traen notas en inglés)
  ['Plane crash kills 12 in Colorado', 'miedo', '-'],
  ['Earthquake hits Mexico City', 'miedo', '-'],
  ['', 'neutral', '0'],
];

test('léxico: tamaño y sin duplicados', () => {
  const s = lexiconStats();
  ok(s.total >= 300, 'el léxico debe tener al menos 300 formas (tiene ' + s.total + ')');
  eq(s.duplicates, []);
  ok(s.phrases >= 20);
  eq(EMOTIONS, EMO);
});

test('léxico: ' + LEX_CASES.length + ' titulares con su emoción y polaridad', () => {
  const miss = [];
  for (const [text, emo, sign] of LEX_CASES) {
    const a = analyzeText(text);
    const s = a.polarity >= 0.15 ? '+' : a.polarity <= -0.15 ? '-' : '0';
    if (a.emotion !== emo || s !== sign) miss.push(`${JSON.stringify(text)} → ${a.emotion} ${a.polarity} (se esperaba ${emo} ${sign})`);
  }
  checks += LEX_CASES.length;
  assert.deepStrictEqual(miss, [], 'titulares mal leídos:\n' + miss.join('\n'));
});

test('léxico: forma de la lectura (rangos, 2 decimales, emoción válida)', () => {
  for (const [text] of LEX_CASES) {
    const a = analyzeText(text);
    ok(a.polarity >= -1 && a.polarity <= 1 && is2dec(a.polarity), 'polarity de ' + text);
    ok(a.intensity >= 0 && a.intensity <= 1 && is2dec(a.intensity), 'intensity de ' + text);
    ok(EMO.includes(a.emotion));
    ok(!Object.is(a.polarity, -0));
  }
  for (const bad of [null, undefined, 42, {}, [], '   ']) eq(analyzeText(bad), { polarity: 0, emotion: 'neutral', intensity: 0 });
});

test('léxico: negación invierte y baja a la mitad', () => {
  const dir = analyzeText('Hay desabasto de medicamentos');
  const neg = analyzeText('Sin desabasto de medicamentos');
  ok(dir.polarity < -0.15 && neg.polarity > 0.15);
  ok(Math.abs(neg.polarity) < Math.abs(dir.polarity), 'la negación pesa la mitad');
  for (const n of ['no', 'sin', 'nunca', 'ni', 'tampoco']) ok(analyzeText(n + ' hay escasez').polarity > 0, n);
  // la negación no cruza una coma: "alerta, no" sigue siendo alerta
  ok(analyzeText('No hubo cambios, alerta por brote').polarity < -0.15);
  // fuera de las 2 palabras previas no invierte
  ok(analyzeText('No pasa nada con los pacientes porque hay desabasto').polarity < -0.15);
  // "nadie" y "cero" niegan; "nadie murió en el accidente" ya no es tristeza fuerte (el accidente es el lugar, no lo negado)
  ok(analyzeText('Cero contagios en la jornada').polarity > 0.15);
  ok(analyzeText('Nadie murió en el accidente').polarity > -0.4);
  // la negación se arrastra con de/por y salta el artículo ("por el virus"), pero no tras "en"
  ok(analyzeText('No hay riesgo de contagio por el virus').polarity > 0.5);
  // negadores fuertes (no, sin, cero, libre) a 3 palabras; uno débil a 3 no invierte
  ok(analyzeText('Sin casos de dengue en CDMX').polarity > 0.15);
  ok(analyzeText('Libre de efectos adversos').polarity > 0.15);
  ok(analyzeText('Evita otros contagios').polarity > 0.15, 'evita a 2 palabras sí invierte');
  ok(analyzeText('Evita ya otros contagios').polarity < -0.15, 'un negador débil a 3 palabras no invierte');
});

test('léxico: "crece", "reconoce" y "apoyos" no suman si lo que sigue es un problema', () => {
  ok(analyzeText('Crece la inflación').polarity < -0.15);
  ok(analyzeText('Crece inconformidad').polarity < -0.15);
  ok(analyzeText('IMSS-Bienestar reconoce falta de enfermeras y medicamentos en hospitales de SLP').polarity < 0.15, 'reconoce + falta ya no es confianza');
  ok(analyzeText('Reconocen a Farmacias Similares como empresa del año').polarity > 0.15, 'reconocer a alguien sí es positivo');
  ok(analyzeText('Crecimiento de ventas en farmacias').polarity > 0.15);
  ok(analyzeText('IMSS ya es un sistema obsoleto, abuelitos gastan sus apoyos en medicinas').polarity < 0.15);
});

test('léxico: marcas y nombres propios no puntúan por una raíz', () => {
  for (const t of ['Fundación Dr. Simi', 'Fundación', 'Mejoral', 'Hermosillo', 'Kevin Hart', 'Jimmy Fallon', 'Exhibición de arte', 'Saque inicial', 'Enganche mínimo']) {
    eq(analyzeText(t), { polarity: 0, emotion: 'neutral', intensity: 0 });
  }
  ok(analyzeText('Saqueo en el mercado').polarity < -0.15, 'las raíces más largas siguen valiendo');
  ok(analyzeText('Hartazgo en la sala de espera').polarity < -0.15);
});

test('léxico: intensificadores y mayúsculas / signos', () => {
  ok(analyzeText('Muy grave brote').intensity > analyzeText('Grave brote').intensity);
  ok(analyzeText('Descuentos masivos').intensity > analyzeText('Descuentos').intensity);
  ok(analyzeText('¡Descuentos!').intensity > analyzeText('Descuentos').intensity);
  ok(analyzeText('Descuentos en TODAS las sucursales').intensity > analyzeText('Descuentos en todas las sucursales').intensity);
  // un titular entero en mayúsculas no es un grito
  is(analyzeText('DESCUENTOS EN TODAS LAS SUCURSALES').intensity, analyzeText('Descuentos en todas las sucursales').intensity);
  // las siglas tampoco
  is(analyzeText('IMSS anuncia descuentos').intensity, analyzeText('Imss anuncia descuentos').intensity);
});

test('léxico: marcas y "farmacia" no puntúan; acentos y mayúsculas da igual', () => {
  for (const t of ['Dr. Simi', 'DOCTOR SIMI', 'Farmacias Similares', 'farmacia similares', 'Las Similares', 'Simi', 'Farmacia del Ahorro']) {
    eq(analyzeText(t), { polarity: 0, emotion: 'neutral', intensity: 0 });
  }
  eq(analyzeText('ÉXITO TOTAL'), analyzeText('exito total'));
  eq(analyzeText('Cierra el año'), { polarity: 0, emotion: 'neutral', intensity: 0 });
  ok(analyzeText('Cierra farmacia').polarity < 0, 'cierra solo sí es negativo');
});

// ───────────────────────────── parseo ─────────────────────────────
test('parseNewsRss: título sin medio, medio, fecha ISO, enlace', () => {
  const it = parseNewsRss(NEWS_XML);
  // 13 elementos: se descartan el de fecha inválida y el que no tiene título
  is(it.length, 11);
  const by = (s) => it.find((x) => x.title.startsWith(s));
  eq(by('Dr. Simi lanza'), { title: 'Dr. Simi lanza peluches de Halloween', source: 'Eje Central', url: it[0].url, ts: new Date(NOW - D).toISOString(), host: 'example.com' });
  ok(it[0].url.startsWith('https://news.google.com/rss/articles/'));
  is(by('Muere fundador').title, 'Muere fundador de cadena de farmacias');
  is(by('Muere fundador').source, 'La Jornada', 'sin <source> el medio sale del sufijo');
  is(by('Café-').title, 'Café- salud y bienestar animal: Tres conceptos');
  is(by('Café-').source, 'Prensa Animal -');
  is(by('Bebé celebra').title, 'Bebé celebra su cumpleaños disfrazado del Dr. Simi');
  is(by('Bebé celebra').source, 'Entre Líneas - Noticias de Chihuahua');
  is(by('Titular con enlace raro').url, '', 'solo se aceptan enlaces http(s)');
  for (const x of it) ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.ts));
});

test('parseNewsRss: CDATA y entidades', () => {
  const it = parseNewsRss(NEWS_XML);
  const by = (s) => it.find((x) => x.title.includes(s));
  is(by('fraude').title, 'Denuncian fraude en farmacia & venta de medicinas');    // CDATA: el & va literal
  is(by('amplía horario').title, 'Farmacias Similares "abre" 20 sucursales & amplía horario \'24 horas\'');
  is(by('Posadas').title, 'Pasan las Posadas \u{1F600} y Día de Muertos &amp; fiesta', 'una sola pasada de entidades: &amp;amp; queda como &amp;');
  eq(parseNewsRss(''), []);
  eq(parseNewsRss(null), []);
  eq(parseNewsRss('<html><body>nada</body></html>'), []);
  eq(parseNewsRss(rss([])), []);
});

test('parseTrendsRss: campos, tráfico, notas, límite y related', () => {
  const tr = parseTrendsRss(TRENDS_XML, NOW);
  is(tr.length, 10, 'límite de 10');
  eq(tr.map((x) => x.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const d = tr[0];
  is(d.term, 'dengue en veracruz');
  is(d.traffic, 2000); is(d.trafficLabel, '2 mil+');
  is(d.ts, '2026-10-26T17:10:00.000Z', 'la hora con -0700 pasa a UTC');
  is(d.picture, 'https://img.test/pic.jpg'); is(d.pictureSource, 'Medio Z');
  is(d.news.length, 3, 'máximo 3 notas');
  eq(d.news[0], { title: 'Brote de dengue: alerta sanitaria en Veracruz', source: 'El Universal', url: 'https://a.test/1', image: 'https://img.test/p.jpg', host: 'a.test' });
  is(d.related, true);
  ok(d.polarity < -0.15 && d.emotion === 'miedo' && d.intensity > 0);
  const c = tr[1];
  is(c.term, 'Tom & Jerry <3', 'CDATA con & y <'); is(c.traffic, 20000); is(c.trafficLabel, '20 mil+');
  is(c.news[0].title, 'Regresa Tom & Jerry al cine'); is(c.news[0].source, 'Cine & TV');
  is(c.related, false);
  is(tr[2].traffic, 1000000); is(tr[2].trafficLabel, '1 M+');
  is(tr[3].traffic, 100); is(tr[3].picture, null, 'solo http(s)'); is(tr[3].pictureSource, 'Medio Z');
  is(tr[4].traffic, null); is(tr[4].trafficLabel, '—');
  is(tr[5].related, true, 'el término coincide con la marca');
  is(tr[6].related, false, 'una receta de cocina no es una receta médica');
  is(tr[7].related, false);
  is(tr[8].related, true, 'receta médica');
  is(tr[2].news.length, 1); is(tr[7].news.length, 0);
  eq(parseTrendsRss(''), []); eq(parseTrendsRss('<rss></rss>'), []);
});

test('parseo: XML roto, sin cerrar o gigante no se traba ni truena', () => {
  const t0 = Date.now();
  const rot = ['<item>'.repeat(50000), '<item><title>' + 'a'.repeat(2e6), '<item><title><![CDATA['.repeat(30000) + '</title></item>',
    '<item><title>' + '<a'.repeat(100000) + '</title></item>', '<item>' + '<title '.repeat(50000) + '</item>', '</item>'.repeat(1000), '<![CDATA[', '\u0000﻿<<<>>>'];
  for (const x of rot) { ok(Array.isArray(parseNewsRss(x))); ok(Array.isArray(parseTrendsRss(x))); }
  ok(Date.now() - t0 < 3000, 'el parseo de XML roto tardó ' + (Date.now() - t0) + ' ms');
  // un titular absurdamente largo se recorta
  const big = parseNewsRss(rss([newsItem({ title: 'x'.repeat(5000) + ' - Medio', source: 'Medio', at: NOW })]));
  ok(big.length === 1 && big[0].title.length <= 500);
  // la etiqueta <title> no se confunde con <titles> ni con <title/>
  const it = parseNewsRss('<item><titles>no</titles><title/><title>Sí - Medio</title><pubDate>' + rfc(NOW) + '</pubDate></item>');
  is(it.length, 1); is(it[0].title, 'Sí');
});

test('tráfico: números y etiquetas', () => {
  const rows = [['100+', 100, '100+'], ['200+', 200, '200+'], ['2000+', 2000, '2 mil+'], ['1000+', 1000, '1 mil+'], ['20K+', 20000, '20 mil+'],
    ['500K+', 500000, '500 mil+'], ['1M+', 1000000, '1 M+'], ['2M+', 2000000, '2 M+'], ['1.5K+', 1500, '1,5 mil+'], ['20,000+', 20000, '20 mil+'], ['5', 5, '5+']];
  for (const [raw, n, label] of rows) { is(parseTraffic(raw), n, raw); is(trafficLabel(n), label, raw); }
  for (const bad of ['', null, undefined, 'mucho', '+', 'K+', '1X+']) is(parseTraffic(bad), null, String(bad));
  for (const bad of [null, 0, -5, NaN, Infinity]) is(trafficLabel(bad), '—');
  is(trafficLabel(999), '999+'); is(trafficLabel(999999), '1 M+', 'no se escribe 1000 mil'); is(trafficLabel(999949), '999,9 mil+');
});

// ───────────────────────────── puntaje, mood, serie, dedup ─────────────────────────────
test('puntaje neto: umbrales de polaridad y redondeo', () => {
  const r = (...p) => p.map((polarity) => ({ polarity }));
  is(netScore([]), null);
  is(netScore(r(0.15)), 100); is(netScore(r(0.14)), 0); is(netScore(r(-0.15)), -100); is(netScore(r(-0.14)), 0);
  is(netScore(r(0.9, 0, 0)), 33); is(netScore(r(0.9, 0.9, 0)), 67); is(netScore(r(-0.9, 0, 0, 0, 0, 0)), -17);
  is(netScore(r(0.5, -0.5)), 0, 'positivos y negativos se compensan');
  is(netScore(r(0.5, -0.5, 0, 0)), 0);
  is(netScore(r(0.5, 0, 0, 0)), 25, 'los neutros cuentan en la base');
  ok(!Object.is(netScore(r(0.5, -0.5)), -0));
});

test('mood: umbrales exactos', () => {
  const t = [[100, 'muy_positivo'], [41, 'muy_positivo'], [40, 'muy_positivo'], [39, 'positivo'], [15, 'positivo'], [14, 'mixto'], [1, 'mixto'], [0, 'mixto'],
    [-1, 'mixto'], [-14, 'mixto'], [-15, 'negativo'], [-39, 'negativo'], [-40, 'muy_negativo'], [-100, 'muy_negativo'], [null, 'mixto']];
  for (const [s, m] of t) is(moodOf(s), m, 'score ' + s);
});

const POSITIVE = (i) => 'Celebran el éxito número ' + i;
const NEGATIVE = (i) => 'Denuncian fraude número ' + i;
const NEUTRAL = (i) => 'Reporte número ' + i + ' de sucursales';
const mk = (title, ageDays, extra = {}) => ({ title, source: 'Medio', url: 'https://x.test/' + encodeURIComponent(title), ts: new Date(NOW - ageDays * D).toISOString(), ...extra });

test('los titulares de prueba se leen como se espera', () => {
  ok(analyzeText(POSITIVE(1)).polarity >= 0.15); ok(analyzeText(NEGATIVE(1)).polarity <= -0.15); ok(Math.abs(analyzeText(NEUTRAL(1)).polarity) < 0.15);
});

test('buildTopic: puntaje y mood con una mezcla conocida', () => {
  // 10 titulares: 5 positivos, 1 negativo, 4 neutros → (5 - 1) / 10 = 40 → muy_positivo
  const items = [];
  for (let i = 0; i < 5; i++) items.push(mk(POSITIVE(i), i));
  items.push(mk(NEGATIVE(0), 5));
  for (let i = 0; i < 4; i++) items.push(mk(NEUTRAL(i), 6));
  const t = buildTopic({ id: 'drsimi', label: 'Dr. Simi', query: '"Dr. Simi"', items, now: NOW });
  is(t.n, 10); is(t.score, 40); is(t.mood, 'muy_positivo');
  const t2 = buildTopic({ id: 'sector', label: 'x', query: 'x', items: items.slice(0, 9), now: NOW });   // 5 pos, 1 neg, 3 neu → 4/9 = 44
  is(t2.score, 44);
  const neg = buildTopic({ id: 'sector', label: 'x', query: 'x', items: [mk(NEGATIVE(1), 1), mk(NEGATIVE(2), 1), mk(NEUTRAL(1), 1)], now: NOW });
  is(neg.score, -67); is(neg.mood, 'muy_negativo');
  const emp = buildTopic({ id: 'sector', label: 'x', query: 'x', items: [], now: NOW });
  is(emp.n, 0); is(emp.score, null); is(emp.delta, null); is(emp.recent.score, null); is(emp.prev.score, null); is(emp.dominant, 'neutral'); eq(emp.headlines, []);
  ok(emp.series.every((s) => s.n === 0 && s.score === null));
  eq(validateContractTopic(t), []);
});

test('buildTopic: recent (7 días), prev (días 8 a 30), delta y ventana', () => {
  const items = [];
  for (let i = 0; i < 4; i++) items.push(mk(POSITIVE(i), i));                 // edades 0..3, recientes y positivos
  items.push(mk(NEGATIVE(1), 6));                                              // edad 6: aún reciente
  items.push(mk(NEGATIVE(2), 7), mk(NEGATIVE(3), 15), mk(NEGATIVE(4), 29));   // edades 7, 15, 29: previos
  items.push(mk(POSITIVE(9), 20));
  items.push(mk(NEGATIVE(5), 30), mk(NEGATIVE(6), 44));                       // edad 30 y más: fuera de la ventana
  const t = buildTopic({ id: 'similares', label: 'x', query: 'x', items, now: NOW });
  is(t.n, 9);
  eq(t.recent, { n: 5, score: 60 });                                           // 4 pos, 1 neg → 3/5
  eq(t.prev, { n: 4, score: -50 });                                            // 1 pos, 3 neg → -2/4
  is(t.delta, 110);
  is(t.windowDays, 30);
  // con menos de 3 en una mitad no hay delta
  const few = buildTopic({ id: 'similares', label: 'x', query: 'x', items: [mk(POSITIVE(1), 1), mk(POSITIVE(2), 2), mk(NEGATIVE(1), 10), mk(NEGATIVE(2), 11), mk(NEGATIVE(3), 12)], now: NOW });
  is(few.recent.n, 2); is(few.delta, null);
  const nop = buildTopic({ id: 'similares', label: 'x', query: 'x', items: [mk(POSITIVE(1), 1), mk(POSITIVE(2), 2), mk(POSITIVE(3), 3)], now: NOW });
  is(nop.prev.n, 0); is(nop.prev.score, null); is(nop.delta, null);
  // fechas futuras: un poco adelante es de hoy; muy adelante se descarta
  const fut = buildTopic({ id: 'sector', label: 'x', query: 'x', items: [mk(POSITIVE(1), -0.3), mk(POSITIVE(2), -3)], now: NOW });
  is(fut.n, 1); is(fut.recent.n, 1);
});

test('buildTopic: serie de 14 días en zona México, días sin notas y suma', () => {
  const t = buildTopic({ id: 'sector', label: 'x', query: 'x', now: NOW, items: [
    mk(POSITIVE(1), 0), mk(NEGATIVE(1), 0), mk(POSITIVE(2), 0), mk(NEUTRAL(1), 2), mk(POSITIVE(3), 13), mk(POSITIVE(4), 14),
    { title: POSITIVE(5), source: 'M', url: '', ts: '2026-10-26T05:30:00.000Z' },
    { title: POSITIVE(6), source: 'M', url: '', ts: '2026-10-27T03:30:00.000Z' }] });
  const day = (d) => t.series.find((s) => s.d === d);
  is(t.series.length, 14); is(t.series[0].d, '2026-10-13'); is(t.series[13].d, '2026-10-26');
  for (let i = 1; i < 14; i++) is(Date.parse(t.series[i].d) - Date.parse(t.series[i - 1].d), D);
  eq(day('2026-10-26'), { d: '2026-10-26', n: 4, score: 50 });                  // POSITIVE 1, 2, 6 y NEGATIVE 1: (3 - 1) / 4
  eq(day('2026-10-25'), { d: '2026-10-25', n: 1, score: 100 });                  // la de las 23:30 hora de México
  eq(day('2026-10-24'), { d: '2026-10-24', n: 1, score: 0 });                    // el neutro: hay nota pero puntaje 0, no null
  eq(day('2026-10-23'), { d: '2026-10-23', n: 0, score: null });                 // sin notas: null, no 0
  eq(day('2026-10-13'), { d: '2026-10-13', n: 1, score: 100 });
  is(t.series.reduce((a, s) => a + s.n, 0), 7, 'el del día 14 (12 oct) queda fuera de la serie');
  is(t.n, 8);
});

test('buildTopic: deduplicación por título normalizado', () => {
  const t = buildTopic({ id: 'drsimi', label: 'x', query: 'x', now: NOW, items: parseNewsRss(NEWS_XML) });
  const titles = t.headlines.map((h) => h.title);
  is(titles.filter((x) => /peluches de Halloween/i.test(x)).length, 1, 'los tres titulares iguales (otro medio, mayúsculas) son uno');
  const kept = t.headlines.find((h) => /peluches de Halloween/i.test(h.title));
  is(kept.source, 'Eje Central', 'se queda el más nuevo');
  is(kept.title, 'Dr. Simi lanza peluches de Halloween');
  is(t.n, 8, '11 válidos, 3 de ellos repetidos (2 sobran) y uno fuera de los 30 días');
  ok(!titles.some((x) => /muy viejo/.test(x)), 'fuera de los 30 días');
  // el sufijo " - Medio" no cuenta para comparar
  is(normalizeTitle('Muere fundador - La Jornada', 'La Jornada'), normalizeTitle('Muere fundador', ''));
  is(normalizeTitle('Éxito  Total!!', ''), 'exito total');
  is(normalizeTitle('', ''), '');
  // los mismos sufijos sin <source> también se comparan sin el medio cuando ya vienen separados
  const two = buildTopic({ id: 'x', label: 'x', query: 'x', now: NOW, items: [mk('Hay desabasto - Reforma', 1, { source: 'Reforma' }), mk('Hay desabasto', 2, { source: 'Milenio' })] });
  is(two.n, 1);
});

test('buildTopic: máximo 30 titulares, más nuevos primero, emociones suman n', () => {
  const items = [];
  for (let i = 0; i < 45; i++) items.push(mk(i % 3 === 0 ? POSITIVE(i) : i % 3 === 1 ? NEGATIVE(i) : NEUTRAL(i), (i % 25) + i / 100));
  const t = buildTopic({ id: 'sector', label: 'x', query: 'x', now: NOW, items });
  is(t.n, 45); is(t.headlines.length, 30);
  for (let i = 1; i < 30; i++) ok(Date.parse(t.headlines[i - 1].ts) >= Date.parse(t.headlines[i].ts));
  is(Object.values(t.emotions).reduce((a, b) => a + b, 0), 45);
  eq(Object.keys(t.emotions), EMO);
  is(new Set(t.headlines.map((h) => h.id)).size, 30, 'ids únicos');
  const again = buildTopic({ id: 'sector', label: 'x', query: 'x', now: NOW, items: items.slice().reverse() });
  eq(again.headlines.map((h) => h.id), t.headlines.map((h) => h.id));                // ids estables y orden independiente del feed
  eq(validateContractTopic(t), []);
});

test('buildTopic: emoción dominante', () => {
  const mix = (...titles) => buildTopic({ id: 'sector', label: 'x', query: 'x', now: NOW, items: titles.map((x, i) => mk(x, i)) });
  is(mix('Hay desabasto 1', 'Hay desabasto 2', 'Denuncian fraude 1', 'Reporte neutro 1', 'Reporte neutro 2', 'Reporte neutro 3').dominant, 'miedo');
  is(mix('Reporte neutro 1', 'Reporte neutro 2').dominant, 'neutral', 'sin emociones: neutral');
  is(mix().dominant, 'neutral');
  is(mix('Celebran el éxito 1', 'Reporte neutro 1', 'Reporte neutro 2').dominant, 'alegria', 'la neutral no cuenta aunque sea más');
  const m = mix('Hay desabasto 1', 'Denuncian fraude 1', 'Hay desabasto 2');
  is(m.emotions.miedo, 2); is(m.emotions.enojo, 1);
});

// ───────────────────────────── consulta libre ─────────────────────────────
test('sanitizeQuery: válidas', () => {
  const good = [['Simipops', 'Simipops'], ['farmacias del ahorro', 'farmacias del ahorro'], ['Dr. Simi', 'Dr. Simi'], ['  Dr.   Simi  ', 'Dr. Simi'],
    ['L&M, S.A.', 'L&M, S.A.'], ["O'Brien", "O'Brien"], ['a-b', 'a-b'], ['Ñandú café 2026', 'Ñandú café 2026'], ['ab', 'ab'], ['42', '42'],
    ['x'.repeat(60), 'x'.repeat(60)], ['Cafe\u0301 México', 'Café México'], ['evil.com', 'evil.com']];
  for (const [raw, out] of good) is(sanitizeQuery(raw), out, JSON.stringify(raw));
});

test('sanitizeQuery: inválidas e inyecciones', () => {
  const bad = ['', ' ', 'a', ' a ', 'x'.repeat(61), null, undefined, 42, {}, [], ['Simi'], true,
    'http://x', 'https://evil.com/p', 'a://b', 'javascript:alert(1)', 'site:evil.com', 'when:1d',
    'x\ny', 'x\ry', 'x\ty', 'Simi\n', '\nSimi', 'x\u0000y', 'a\u202eb', 'a\u2028b',
    '"Simi"', "'; DROP TABLE x;--", 'a;b', 'a<b>', 'a<script>', 'a/b', 'a\\b', 'x?y=1', 'x#y', 'a%20b', 'a+b', 'a=b', '$(rm -rf)', '`x`', 'a|b', '(a)', '{a}', '[a]',
    '-dengue', 'farmacias -similares', '..', ',,', '-', '&&', "''", '😀😀', '中文字符', 'a\u00a0b'];
  for (const raw of bad) is(sanitizeQuery(raw), null, JSON.stringify(raw));
});

test('la consulta solo viaja codificada en el parámetro q de un host fijo', () => {
  for (const q of ['Simipops', 'a&hl', 'x&q', 'a & b', "O'Brien", 'Ñandú café', 'L&M, S.A.']) {
    ok(sanitizeQuery(q), q);
    const u = new URL(newsUrl(sanitizeQuery(q)));
    is(u.protocol, 'https:'); is(u.host, 'news.google.com'); is(u.pathname, '/rss/search');
    is(u.searchParams.get('q'), sanitizeQuery(q) + ' when:30d');
    is(u.searchParams.get('hl'), 'es-419'); is(u.searchParams.get('gl'), 'MX'); is(u.searchParams.get('ceid'), 'MX:es-419');
    eq([...u.searchParams.keys()], ['q', 'hl', 'gl', 'ceid']);
  }
  eq(new URL(newsUrl('"Dr. Simi"')).searchParams.get('q'), '"Dr. Simi" when:30d');
  is(newsUrl('"Farmacias Similares"'), 'https://news.google.com/rss/search?q=%22Farmacias+Similares%22+when:30d&hl=es-419&gl=MX&ceid=MX:es-419');
});

// ───────────────────────────── getSentiment con una red simulada ─────────────────────────────
/** fetch de mentira: responde según la URL, anota las llamadas y puede fallar por consulta */
function fakeFetch({ fail = () => false, delay = 0, news = NEWS_XML, trends = TRENDS_XML } = {}) {
  const f = async (url, init = {}) => {
    f.calls.push({ url: String(url), init });
    f.active++; f.maxActive = Math.max(f.maxActive, f.active);
    try {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      const why = fail(String(url));
      if (why === 'throw') throw new Error('red caída');
      if (why && why !== 'html') return { ok: false, status: Number(why) || 500, text: async () => '' };
      const isTrends = String(url).startsWith('https://trends.google.com/');
      const body = why === 'html' ? '<html>consentimiento</html>' : isTrends ? trends : news;
      return { ok: true, status: 200, text: async () => body };
    } finally { f.active--; }
  };
  f.calls = []; f.active = 0; f.maxActive = 0;
  return f;
}
const failQuery = (needle, how = 'throw') => (u) => (decodeURIComponent(u.replace(/\+/g, ' ')).includes(needle) ? how : false);
const MIN = 60e3;

test('getSentiment: contrato completo, hosts fijos, en paralelo y con timeout', async () => {
  clearCache();
  const f = fakeFetch({ delay: 15 });
  const d = await getSentiment({ now: NOW, fetchImpl: f, noCache: false });
  eq(validateContract(d), []);
  is(d.source, 'live'); is(d.generatedAt, new Date(NOW).toISOString()); is(d.stale, undefined);
  eq(d.sources, { news: 'ok', trends: 'ok', images: 'skipped' });
  eq(d.topics.map((t) => [t.id, t.label]), [['drsimi', 'Dr. Simi'], ['similares', 'Farmacias Similares'], ['sector', 'Farmacias en México']]);
  is(d.trends.items.length, 10); is(d.trends.fetchedAt, d.generatedAt); is(d.trends.geo, 'MX');
  is(f.calls.length, 4);
  is(f.maxActive, 4, 'las 4 consultas salen a la vez');
  const qs = f.calls.map((c) => { const u = new URL(c.url); return u.host + ' ' + (u.searchParams.get('q') || u.searchParams.get('geo')); });
  eq(qs.sort(), ['news.google.com "Dr. Simi" when:30d', 'news.google.com "Farmacias Similares" when:30d', 'news.google.com farmacias México when:30d', 'trends.google.com MX'].sort());
  for (const c of f.calls) {
    ok(c.init.signal instanceof AbortSignal, 'cada fetch lleva AbortSignal (timeout)');
    ok(/SimiSentiment/.test(c.init.headers['user-agent']));
    ok(['news.google.com', 'trends.google.com'].includes(new URL(c.url).host));
    is(c.init.redirect, 'manual', 'un redirect no se sigue: HOSTS solo vale para la URL inicial');
  }
});

test('getSentiment: consulta libre devuelve un solo tema custom', async () => {
  clearCache();
  const f = fakeFetch();
  const d = await getSentiment({ q: '  Simipops  ', now: NOW, fetchImpl: f });
  eq(validateContract(d, { custom: true }), []);
  is(f.calls.length, 1);
  eq(d.topics.map((t) => [t.id, t.label, t.query]), [['custom', 'Simipops', 'Simipops']]);
  is(d.trends, null);
  is(new URL(f.calls[0].url).searchParams.get('q'), 'Simipops when:30d');
  for (const bad of ['http://x', 'a\nb', '', 'x', '"x"']) {
    await assert.rejects(() => getSentiment({ q: bad, now: NOW, fetchImpl: f }), (e) => e.code === 'BAD_QUERY');
    checks++;
  }
  is(f.calls.length, 1, 'una consulta inválida no sale a la red');
  for (let i = 0; i < 2; i++) is((await getSentiment({ q: 'Simipops', now: NOW, fetchImpl: f })).topics[0].label, 'Simipops');
  is(f.calls.length, 1, 'la misma consulta sale de la caché');
});

test('getSentiment: caché de 15 minutos y copias independientes', async () => {
  clearCache();
  const f = fakeFetch();
  const a = await getSentiment({ now: NOW, fetchImpl: f });
  const b = await getSentiment({ now: NOW + 14 * MIN, fetchImpl: f });
  is(f.calls.length, 4);
  eq(b, a);
  b.topics[0].n = 999; b.topics.length = 0;                                       // mutar la respuesta no daña la caché
  eq(await getSentiment({ now: NOW + 14 * MIN, fetchImpl: f }), a);
  const c = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: f });
  is(f.calls.length, 8, 'a los 16 minutos pide de nuevo');
  is(c.generatedAt, new Date(NOW + 16 * MIN).toISOString());
  // noCache ni lee ni escribe la caché
  const g = fakeFetch();
  clearCache();
  await getSentiment({ now: NOW, fetchImpl: g, noCache: true });
  await getSentiment({ now: NOW, fetchImpl: g, noCache: true });
  is(g.calls.length, 8);
  await getSentiment({ now: NOW, fetchImpl: g });
  is(g.calls.length, 12, 'noCache no dejó nada en la caché');
});

test('getSentiment: una ráfaga de visitas pide a Google una sola vez', async () => {
  clearCache();
  const f = fakeFetch({ delay: 20 });
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => getSentiment({ now: NOW, fetchImpl: f })));
  is(f.calls.length, 4);
  for (const d of all) eq(d, all[0]);
});

test('getSentiment: la caché no crece sin límite con consultas libres', async () => {
  clearCache();
  const f = fakeFetch();
  const at = (i) => NOW + i * 15e3;                                // una consulta nueva cada 15 s: dentro del límite por minuto
  for (let i = 0; i < 60; i++) await getSentiment({ q: 'tema ' + i, now: at(i), fetchImpl: f });
  is(f.calls.length, 60);
  await getSentiment({ q: 'tema 59', now: at(59), fetchImpl: f }); is(f.calls.length, 60, 'las recientes siguen en caché');
  await getSentiment({ q: 'tema 0', now: at(59), fetchImpl: f }); is(f.calls.length, 61, 'las más viejas se soltaron (caben 10 consultas)');
  await getSentiment({ q: 'tema 55', now: at(59), fetchImpl: f }); is(f.calls.length, 61, 'las últimas 10 siguen');
});

test('getSentiment: si Google falla sirve la copia vieja con stale:true', async () => {
  clearCache();
  const good = fakeFetch();
  const a = await getSentiment({ now: NOW, fetchImpl: good });
  const dead = fakeFetch({ fail: () => 'throw' });
  const s = await getSentiment({ now: NOW + 20 * MIN, fetchImpl: dead });
  is(dead.calls.length, 4);
  is(s.stale, true);
  eq(s.topics, a.topics); eq(s.trends, a.trends);
  eq(s.sources, { news: 'error', trends: 'error', images: 'skipped' }, 'avisa que Google falló');
  is(s.generatedAt, a.generatedAt, 'conserva la fecha en que se armó');
  eq(validateContract(s), []);
  // no se golpea a un Google caído en cada visita: 2 minutos se sirve la copia sin salir a la red
  is((await getSentiment({ now: NOW + 21 * MIN, fetchImpl: dead })).stale, true); is(dead.calls.length, 4);
  is((await getSentiment({ now: NOW + 23 * MIN, fetchImpl: dead })).stale, true); is(dead.calls.length, 8);
  // con 429, con HTML (página de consentimiento) y con una respuesta enorme también
  const f429 = fakeFetch({ fail: () => '429' });
  is((await getSentiment({ now: NOW + 30 * MIN, fetchImpl: f429 })).stale, true); is(f429.calls.length, 4);
  const html = fakeFetch({ fail: () => 'html' });
  is((await getSentiment({ now: NOW + 40 * MIN, fetchImpl: html })).stale, true); is(html.calls.length, 4);
  const huge = fakeFetch({ news: '<rss>' + 'x'.repeat(4e6) + '</rss>', trends: '<rss>' + 'x'.repeat(4e6) + '</rss>' });
  is((await getSentiment({ now: NOW + 50 * MIN, fetchImpl: huge })).stale, true, 'una respuesta de más de 3 MB se descarta'); is(huge.calls.length, 4);
  // cuando Google vuelve, todo se renueva y deja de ser stale
  const back = await getSentiment({ now: NOW + 60 * MIN, fetchImpl: good });
  is(back.stale, undefined); eq(back.sources, { news: 'ok', trends: 'ok', images: 'skipped' }); is(back.generatedAt, new Date(NOW + 60 * MIN).toISOString());
  clearCache();
  await getSentiment({ now: NOW, fetchImpl: good });
  is((await getSentiment({ now: NOW + 20 * MIN, fetchImpl: dead })).stale, true);
  is((await getSentiment({ now: NOW + 23 * H, fetchImpl: dead })).stale, true);
  is((await getSentiment({ now: NOW + 23.9 * H, fetchImpl: dead })).stale, true, 'la copia vieja sigue valiendo hasta las 24 h de haberse bajado');
  // la copia de más de 24 horas ya no sirve
  is(await getSentiment({ now: NOW + 25 * 60 * MIN, fetchImpl: dead }), null);
  // sin caché y sin Google: null (la función responde 502)
  clearCache();
  is(await getSentiment({ now: NOW, fetchImpl: dead }), null);
  is(await getSentiment({ q: 'Simipops', now: NOW, fetchImpl: dead }), null);
  // noCache no sirve copias viejas
  await getSentiment({ now: NOW, fetchImpl: good });
  is(await getSentiment({ now: NOW + 20 * MIN, fetchImpl: dead, noCache: true }), null);
});

test('getSentiment: una parte que falla queda vacía y el resto sigue', async () => {
  clearCache();
  const f = fakeFetch({ fail: failQuery('"Farmacias Similares"') });
  const d = await getSentiment({ now: NOW, fetchImpl: f });
  eq(validateContract(d), []);
  eq(d.sources, { news: 'error', trends: 'ok', images: 'skipped' });
  is(d.topics[1].id, 'similares'); is(d.topics[1].n, 0); is(d.topics[1].score, null);
  ok(d.topics[0].n > 0 && d.topics[2].n > 0); is(d.stale, undefined);
  ok(d.trends.items.length > 0);
  // y se reintenta pronto (lo incompleto vive 2 minutos, no 15)
  const ok2 = fakeFetch();
  const d2 = await getSentiment({ now: NOW + 3 * MIN, fetchImpl: ok2 });
  is(ok2.calls.length, 4); eq(d2.sources, { news: 'ok', trends: 'ok', images: 'skipped' }); ok(d2.topics[1].n > 0);

  clearCache();
  const t = fakeFetch({ fail: (u) => u.startsWith('https://trends.google.com/') && 'throw' });
  const d3 = await getSentiment({ now: NOW, fetchImpl: t });
  eq(validateContract(d3), []);
  is(d3.trends, null); eq(d3.sources, { news: 'ok', trends: 'error', images: 'skipped' });
  ok(d3.topics.every((x) => x.n > 0));

  // las noticias caídas pero las tendencias bien: sin caché va lo que hay
  clearCache();
  const n = fakeFetch({ fail: (u) => u.startsWith('https://news.google.com/') && '503' });
  const d4 = await getSentiment({ now: NOW, fetchImpl: n });
  eq(d4.sources, { news: 'error', trends: 'ok', images: 'skipped' }); ok(d4.topics.every((x) => x.n === 0)); ok(d4.trends.items.length > 0);
  eq(validateContract(d4), []);
});

test('getSentiment: la parte caída se completa con su copia vieja (stale)', async () => {
  clearCache();
  const good = fakeFetch();
  const a = await getSentiment({ now: NOW, fetchImpl: good });
  const f = fakeFetch({ fail: failQuery('"Dr. Simi"') });
  const d = await getSentiment({ now: NOW + 20 * MIN, fetchImpl: f });
  is(d.stale, true); eq(d.sources, { news: 'error', trends: 'ok', images: 'skipped' });
  eq(d.topics[0], a.topics[0], 'el tema caído viene de la caché');
  is(d.generatedAt, new Date(NOW + 20 * MIN).toISOString());
  eq(validateContract(d), []);
});

// ───────────────────────────── caché, límite de consultas y robustez del proxy ─────────────────────────────
test('getSentiment: 40 consultas libres no expulsan la copia principal (sigue sirviendo stale si Google cae)', async () => {
  clearCache();
  const good = fakeFetch();
  const a = await getSentiment({ now: NOW, fetchImpl: good });
  for (let i = 0; i < 45; i++) await getSentiment({ q: 'tema libre ' + i, now: NOW + i * 15e3, fetchImpl: good });   // 11 min en total
  is(good.calls.length, 4 + 45);
  is((await getSentiment({ now: NOW + 14 * MIN, fetchImpl: good })).generatedAt, a.generatedAt, 'la principal sigue en caché');
  is(good.calls.length, 4 + 45, 'pedir la principal otra vez no cuesta peticiones a Google');
  const dead = fakeFetch({ fail: () => 'throw' });
  const s = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: dead });
  ok(s, 'sin la copia principal esto sería null (502)');
  is(s.stale, true); eq(s.topics, a.topics);
});

test('getSentiment: la caché de consultas libres es LRU (lo que se pide seguido no se expulsa)', async () => {
  clearCache();
  const f = fakeFetch();
  const at = (i) => NOW + i * 15e3;
  for (let i = 0; i < 10; i++) await getSentiment({ q: 'q' + i, now: at(i), fetchImpl: f });
  is(f.calls.length, 10);
  await getSentiment({ q: 'q0', now: at(10), fetchImpl: f });                      // la más vieja se vuelve la más reciente
  await getSentiment({ q: 'q10', now: at(11), fetchImpl: f });                      // entra una nueva: sale q1, no q0
  is(f.calls.length, 11);
  await getSentiment({ q: 'q0', now: at(12), fetchImpl: f }); is(f.calls.length, 11, 'q0 sigue');
  await getSentiment({ q: 'q1', now: at(12), fetchImpl: f }); is(f.calls.length, 12, 'q1 se soltó');
});

test('getSentiment: las consultas libres nuevas a Google tienen límite por minuto', async () => {
  clearCache();
  const f = fakeFetch();
  for (let i = 0; i < 5; i++) await getSentiment({ q: 'consulta ' + i, now: NOW + i * 1000, fetchImpl: f });
  is(f.calls.length, 5);
  await assert.rejects(() => getSentiment({ q: 'consulta 5', now: NOW + 5000, fetchImpl: f }),
    (e) => e.code === 'RATE_LIMIT' && e.retryAfter === 55);
  checks++;
  is(f.calls.length, 5, 'la rechazada no sale a Google');
  await getSentiment({ q: 'consulta 0', now: NOW + 6000, fetchImpl: f }); is(f.calls.length, 5, 'lo que está en caché no gasta turno');
  await getSentiment({ now: NOW + 6000, fetchImpl: f }); is(f.calls.length, 9, 'la consulta principal no está limitada');
  await getSentiment({ q: 'consulta 5', noCache: true, now: NOW + 6000, fetchImpl: f }); is(f.calls.length, 10, 'noCache (el script del demo) no está limitado');
  await getSentiment({ q: 'consulta 5', now: NOW + 61 * 1000, fetchImpl: f }); is(f.calls.length, 11, 'pasado el minuto vuelve a salir');
  // una ráfaga: 8 consultas distintas a la vez, 5 pasan; la misma consulta 8 veces gasta un solo turno
  clearCache();
  const g = fakeFetch({ delay: 10 });
  const burst = await Promise.allSettled([...Array(8)].map((_, i) => getSentiment({ q: 'ráfaga ' + i, now: NOW, fetchImpl: g })));
  is(burst.filter((r) => r.status === 'fulfilled').length, 5);
  is(burst.filter((r) => r.status === 'rejected' && r.reason.code === 'RATE_LIMIT').length, 3);
  is(g.calls.length, 5);
  clearCache();
  const h = fakeFetch({ delay: 10 });
  const same = await Promise.all([...Array(8)].map(() => getSentiment({ q: 'misma consulta', now: NOW, fetchImpl: h })));
  is(h.calls.length, 1); is(same.length, 8);
});

test('getSentiment: la clave de caché distingue acentos y ñ (año ≠ ano) pero no mayúsculas', async () => {
  clearCache();
  const f = fakeFetch();
  const label = async (q) => (await getSentiment({ q, now: NOW, fetchImpl: f })).topics[0].label;
  is(await label('año'), 'año'); is(await label('ano'), 'ano'); is(f.calls.length, 2, 'cada una pidió lo suyo');
  is(await label('Peña Nieto'), 'Peña Nieto'); is(await label('pena nieto'), 'pena nieto'); is(f.calls.length, 4);
  is(await label('Simipops'), 'Simipops'); is(await label('SIMIPOPS'), 'Simipops', 'mayúsculas: misma consulta, misma entrada'); is(f.calls.length, 5);
});

test('getSentiment: un RSS válido pero vacío no pisa la copia buena y se reintenta pronto', async () => {
  const EMPTY_TRENDS = '<?xml version="1.0"?><rss xmlns:ht="https://trends.google.com/trending/rss" version="2.0"><channel><title>Daily Search Trends</title></channel></rss>';
  clearCache();
  const good = fakeFetch();
  const a = await getSentiment({ now: NOW, fetchImpl: good });
  const empty = fakeFetch({ news: rss([]), trends: EMPTY_TRENDS });
  const s = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: empty });
  is(empty.calls.length, 4);
  is(s.stale, true); eq(s.topics, a.topics); eq(s.trends, a.trends);
  eq(s.sources, { news: 'error', trends: 'error', images: 'skipped' });
  eq(validateContract(s), []);
  const back = await getSentiment({ now: NOW + 19 * MIN, fetchImpl: good });      // lo recordado dura 2 minutos, no 15
  is(back.stale, undefined); ok(back.topics.every((t) => t.n > 0)); is(good.calls.length, 8);
  // sin copia previa y con los tres temas vacíos a la vez: no hay lectura (la API responde 502 y el cliente usa el demo)
  clearCache();
  is(await getSentiment({ now: NOW, fetchImpl: empty }), null);
  // un solo tema vacío y con copia buena de ese tema: se usa su copia
  clearCache();
  const a2 = await getSentiment({ now: NOW, fetchImpl: good });
  const base = fakeFetch();
  const oneEmpty = async (url, init) => (String(url).includes('Farmacias+Similares') ? { ok: true, status: 200, text: async () => rss([]) } : base(url, init));
  const d = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: oneEmpty });
  is(d.stale, true); eq(d.sources, { news: 'error', trends: 'ok', images: 'skipped' }); eq(d.topics[1], a2.topics[1]); eq(validateContract(d), []);
  // una consulta libre que de verdad no tiene notas (sin copia previa) es n = 0, sin error, y se reintenta a los 2 minutos
  clearCache();
  const q1 = await getSentiment({ q: 'tema sin notas', now: NOW, fetchImpl: fakeFetch({ news: rss([]) }) });
  is(q1.topics[0].n, 0); is(q1.topics[0].score, null); eq(q1.sources, { news: 'ok', trends: 'ok', images: 'skipped' }); eq(validateContract(q1, { custom: true }), []);
  const f2 = fakeFetch();
  const q2 = await getSentiment({ q: 'tema sin notas', now: NOW + 3 * MIN, fetchImpl: f2 });
  is(f2.calls.length, 1); ok(q2.topics[0].n > 0);
});

// servidores HTTP de verdad en 127.0.0.1: el fetch es el de Node y solo se cambia el host de Google por el local
const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve(s)); });
const shut = (s) => new Promise((resolve) => { s.closeAllConnections(); s.close(() => resolve()); });
const toLocal = (port) => (url, init) => fetch(String(url).replace(/^https:\/\/(news|trends)\.google\.com/, 'http://127.0.0.1:' + port), init);

test('red: un redirect hacia otro host no se sigue', async () => {
  clearCache();
  let hits = 0;
  const other = await listen((q, r) => { hits++; r.end(rss([newsItem({ title: 'CONTENIDO DEL OTRO HOST gratis - X', source: 'X', at: NOW })])); });
  const up = await listen((q, r) => { r.writeHead(302, { location: 'http://127.0.0.1:' + other.address().port + '/internal/secret' }); r.end(); });
  try {
    is(await getSentiment({ q: 'redireccion', now: NOW, fetchImpl: toLocal(up.address().port) }), null, 'un 3xx es un fallo de la fuente');
    is(hits, 0, 'el otro host no recibió ninguna petición');
  } finally { await shut(up); await shut(other); }
});

test('red: el cuerpo se corta al pasar el tope, no se baja entero a memoria', async () => {
  const chunk = Buffer.alloc(64 * 1024, 120), TOTAL = 600;                          // 600 x 64 KB = 39 MB ofrecidos; el tope es 3 MB
  for (const withLength of [false, true]) {
    clearCache();
    const st = { sent: 0 };
    const up = await listen((q, r) => {
      r.on('error', () => {});
      r.writeHead(200, withLength ? { 'content-type': 'application/rss+xml', 'content-length': String(chunk.length * TOTAL) } : { 'content-type': 'application/rss+xml' });
      let n = 0;
      const pump = () => {
        while (n < TOTAL && !r.destroyed) { n++; st.sent += chunk.length; if (!r.write(chunk)) return void r.once('drain', pump); }
        r.end();
      };
      pump();
    });
    try {
      is(await getSentiment({ q: 'enorme', now: NOW, fetchImpl: toLocal(up.address().port) }), null, 'una respuesta de más de 3 MB se descarta');
      await new Promise((r) => setTimeout(r, 150));
      ok(st.sent < 15e6, (withLength ? 'con content-length' : 'en streaming') + ': el servidor llegó a enviar ' + (st.sent / 1e6).toFixed(1) + ' MB de 39');
    } finally { await shut(up); }
  }
  // content-length declarado de más: ni se lee el cuerpo
  let read = false;
  const lie = async () => ({ ok: true, status: 200, headers: { get: (k) => (k === 'content-length' ? '5000000' : null) }, text: async () => { read = true; return '<rss></rss>'; } });
  clearCache();
  is(await getSentiment({ q: 'mentira', now: NOW, fetchImpl: lie }), null); is(read, false);
});

test('texto de fuera: sin etiquetas vivas, sin marcas bidi ni controles', () => {
  const title = (raw) => { const it = parseNewsRss('<rss><channel><item><title>' + raw + '</title><pubDate>' + rfc(NOW) + '</pubDate></item></channel></rss>'); return it.length ? it[0].title : ''; };
  const live = (t) => /<[a-z/!?]/i.test(t);
  const evil = ['&lt;img&lt;b&gt; src=x onerror=alert(1)&gt; hola', '&lt;a&lt;b&gt; href="javascript:alert(1)"&gt;clic&lt;/a&gt;', '&lt;img src=x onerror=alert(1) hola',
    '&lt;&#x200b;img src=x onerror=alert(1)&gt; hola', '&lt;i&lt;b&gt;mg src=x onerror=1&gt; hola', '&lt;!-- x --&gt;&lt;script&gt;alert(1)&lt;/script&gt; hola',
    '&lt;?php echo 1 ?&gt; hola', '&lt;scr&lt;script&gt;ipt&gt;alert(1)&lt;/script&gt;'];
  for (const raw of evil) { const t = title(raw); ok(t.length > 0 && !live(t), 'etiqueta viva en ' + JSON.stringify(t)); }
  is(title('abc &#x202e;txet&#x202c; def &#7;&#27;&#0;ghi'), 'abc txet def ghi');
  is(title('&#x2066;a&#x2069;&#x1;b&#x7f;c'), 'abc');
  // un "<3" o un "5 < 10" no abren etiqueta y se conservan
  is(title('<![CDATA[Te quiero <3 y 5 < 10 - Medio]]>'), 'Te quiero <3 y 5 < 10');
  // lo mismo en las tendencias
  const tr = parseTrendsRss('<rss><channel><item><title>&lt;img&lt;b&gt; src=x onerror=1&gt; dengue</title><ht:news_item><ht:news_item_title>&lt;a&lt;b&gt; href=x&gt;nota</ht:news_item_title></ht:news_item></item></channel></rss>', NOW)[0];
  ok(!live(tr.term) && !live(tr.news[0].title));
});

test('parseo: lo que llega de fuera tiene tope de tamaño y de cantidad', () => {
  const big = 'x'.repeat(5000);
  const it = parseNewsRss(rss(['<item><title>Hola mundo - Medio</title><link>https://a.test/' + big + '</link><pubDate>' + rfc(NOW) + '</pubDate><source url="x">' + big + '</source></item>']));
  is(it.length, 1); ok(it[0].source.length <= 80); is(it[0].url, '', 'un enlace de miles de caracteres se descarta');
  ok(JSON.stringify(it).length < 1000);
  const real = 'https://news.google.com/rss/articles/' + 'A'.repeat(780);                 // los enlaces reales de Google Noticias miden ~800
  is(parseNewsRss(rss([newsItem({ title: 'T - M', source: 'M', at: NOW, link: real })]))[0].url, real);
  const tx = '<rss><channel><item><title>termino</title><ht:picture>https://i.test/' + big + '</ht:picture><ht:picture_source>' + big + '</ht:picture_source>'
    + '<ht:news_item><ht:news_item_title>Nota</ht:news_item_title><ht:news_item_url>https://a.test/' + big + '</ht:news_item_url><ht:news_item_source>' + big + '</ht:news_item_source></ht:news_item></item></channel></rss>';
  const tr = parseTrendsRss(tx, NOW)[0];
  is(tr.picture, null); ok(tr.pictureSource.length <= 80); is(tr.news[0].url, ''); ok(tr.news[0].source.length <= 80);
  ok(JSON.stringify(tr).length < 1000);
  const many = parseNewsRss(rss(Array.from({ length: 1000 }, (_, i) => newsItem({ title: 'Titular número ' + i + ' - Medio', source: 'Medio', at: NOW - i * 1000 }))));
  is(many.length, 300, 'a lo más 300 titulares por consulta');
  const t = buildTopic({ id: 'x', label: 'x', query: 'x', now: NOW, items: many });
  ok(t.n <= 300 && t.headlines.length === 30);
});

test('parseTraffic: sin retroceso cúbico con rachas de espacios', () => {
  const t0 = Date.now();
  for (const n of [1000, 5000, 20000]) is(parseTraffic('1' + ' '.repeat(n) + 'x'), null);
  ok(Date.now() - t0 < 200, 'tardó ' + (Date.now() - t0) + ' ms');
  is(parseTraffic(' 2000+ '), 2000); is(parseTraffic('1 K+'), 1000); is(parseTraffic('9'.repeat(25)), null);
});

test('tendencias: "related" respeta bordes de palabra', () => {
  const rel = (term) => parseTrendsRss('<rss><channel><item><title>' + esc(term) + '</title></item></channel></rss>', NOW)[0].related;
  for (const t of ['receta de pozole', 'sheinbaum saludó a empresarios', 'doctor strange', 'resultados similares', 'asimilar cambios', 'simio en zoológico', 'ceremonia de saludo', 'hospitalidad']) {
    is(rel(t), false, t);
  }
  for (const t of ['dengue en veracruz', 'Farmacias Similares abre', 'Simipops 2026', 'Dr. Simi', 'doctor simi', 'receta médica', 'vacuna contra la influenza', 'salud pública',
    'IMSS', 'Hospital Ángeles', 'medicamentos genéricos', 'médico familiar', 'ISSSTE', 'Cofepris', 'desabasto de insulina']) is(rel(t), true, t);
});

test('el demo guardado (si existe) cumple el contrato', () => {
  const f = path.join(root, 'web', 'map', 'sentimiento-demo.json');
  if (!fs.existsSync(f)) return;
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  eq(validateContract(d), []);
  is(d.source, 'demo'); is(d.stale, undefined);
  ok(d.topics[0].n > 0 && d.topics[1].n > 0);
});

// el validador mismo: que de verdad atrape lo que debe
test('validador del contrato: detecta formas rotas', async () => {
  clearCache();
  const good = await getSentiment({ now: NOW, fetchImpl: fakeFetch() });
  const clone = () => structuredClone(good);
  const cases = [
    ['version', (d) => { d.version = 2; }], ['source', (d) => { d.source = 'x'; }], ['capturedAt en live', (d) => { d.capturedAt = d.generatedAt; }],
    ['generatedAt', (d) => { d.generatedAt = 'ayer'; }], ['geo', (d) => { d.geo = 'US'; }], ['stale falso', (d) => { d.stale = false; }],
    ['sources', (d) => { d.sources.news = 'ok?'; }], ['orden de topics', (d) => { d.topics.reverse(); }], ['sin topics', (d) => { d.topics = []; }],
    ['n negativo', (d) => { d.topics[0].n = -1; }], ['score fuera de rango', (d) => { d.topics[0].score = 101; }], ['score decimal', (d) => { d.topics[0].score = 1.5; }],
    ['score null con n', (d) => { d.topics[0].score = null; }], ['mood no corresponde', (d) => { d.topics[0].mood = d.topics[0].mood === 'mixto' ? 'positivo' : 'mixto'; }],
    ['windowDays', (d) => { d.topics[0].windowDays = 7; }], ['delta', (d) => { d.topics[0].delta = 12345; }], ['recent+prev', (d) => { d.topics[0].recent.n += 1; }],
    ['dominant', (d) => { d.topics[0].dominant = 'x'; }], ['dominant no es la mayor', (d) => { d.topics[0].dominant = 'asco'; d.topics[0].emotions.asco = 0; }],
    ['emotions suman', (d) => { d.topics[0].emotions.alegria += 1; }], ['falta una emoción', (d) => { delete d.topics[0].emotions.asco; }],
    ['serie corta', (d) => { d.topics[0].series.pop(); }], ['serie desordenada', (d) => { d.topics[0].series.reverse(); }], ['serie sin null', (d) => { const s = d.topics[0].series.find((x) => x.n === 0); if (s) s.score = 0; else throw new Error('sin día vacío'); }],
    ['headline sin id', (d) => { d.topics[0].headlines[0].id = ''; }], ['polarity fuera', (d) => { d.topics[0].headlines[0].polarity = 1.5; }],
    ['polarity 3 decimales', (d) => { d.topics[0].headlines[0].polarity = 0.123; }], ['emotion', (d) => { d.topics[0].headlines[0].emotion = 'feliz'; }],
    ['intensity', (d) => { d.topics[0].headlines[0].intensity = 2; }], ['url javascript', (d) => { d.topics[0].headlines[0].url = 'javascript:x'; }],
    ['ts', (d) => { d.topics[0].headlines[0].ts = 'hoy'; }], ['más de 30 titulares', (d) => { const h = d.topics[0].headlines; while (h.length < 31) h.push({ ...h[0], id: 'x' + h.length }); }],
    ['trends faltan', (d) => { d.trends = undefined; }], ['trends > 10', (d) => { d.trends.items.push({ ...d.trends.items[0] }); }],
    ['rank', (d) => { d.trends.items[1].rank = 5; }], ['trafficLabel', (d) => { d.trends.items[0].trafficLabel = '9 mil+'; }],
    ['related', (d) => { d.trends.items[0].related = 'si'; }], ['news > 3', (d) => { d.trends.items[0].news.push(d.trends.items[0].news[0]); }],
    ['trend emotion', (d) => { d.trends.items[0].emotion = 'x'; }],
  ];
  for (const [name, mutate] of cases) {
    const d = clone();
    try { mutate(d); } catch (e) { continue; }
    ok(validateContract(d).length > 0, 'el validador debe rechazar: ' + name);
  }
  eq(validateContract(clone()), []);
  ok(validateContract(null).length > 0 && validateContract([]).length > 0 && validateContract('x').length > 0);
});

// ── helper de topic suelto
function validateContractTopic(t) { const e = []; validateTopic(t, 'topic', (m) => e.push(m)); return e; }

// ───────────────────────────── en vivo (--live) ─────────────────────────────
if (LIVE) {
  test('EN VIVO: Google Noticias y Tendencias, forma del contrato', async () => {
    clearCache();
    const t0 = Date.now();
    const d = await getSentiment({ noCache: true });
    ok(d, 'Google no respondió (¿sin red?)');
    const errs = validateContract(d);
    eq(errs, []);
    eq(d.sources, { news: 'ok', trends: 'ok', images: 'skipped' });
    ok(d.topics[0].n > 0 && d.topics[1].n > 0, 'Dr. Simi y Farmacias Similares deben tener titulares');
    ok(d.trends.items.length > 0);
    const tops = d.topics.map((t) => `${t.id}: n=${t.n} score=${t.score} (${t.mood}) dominante=${t.dominant}`).join('\n    ');
    console.log(`    en vivo (${Date.now() - t0} ms)\n    ${tops}\n    tendencias: ${d.trends.items.length} (${d.trends.items.filter((x) => x.related).length} relacionadas)`);
  });
  test('EN VIVO: consulta libre', async () => {
    const d = await getSentiment({ q: 'Simipops', noCache: true });
    ok(d);
    eq(validateContract(d, { custom: true }), []);
    console.log(`    ?q=Simipops: n=${d.topics[0].n} score=${d.topics[0].score}`);
  });
}

// ───────────────────────────── ejecución ─────────────────────────────
for (const { name, fn } of tests) {
  try { await fn(); console.log('  ok   ' + name); }
  catch (e) {
    failures++;
    console.log('  FALLA ' + name + '\n' + String(e && e.stack ? e.message : e).split('\n').map((l) => '        ' + l).join('\n'));
  }
}
const s = lexiconStats();
console.log(`\n${tests.length - failures}/${tests.length} grupos bien, ${checks} comprobaciones, léxico de ${s.total} formas (${s.exact} palabras, ${s.prefixes} raíces, ${s.phrases} frases)` + (LIVE ? ', con red' : ', sin red (usa --live para probar Google)'));
if (failures) { console.log(failures + ' grupo(s) con fallas'); process.exit(1); }
console.log('todo bien');
