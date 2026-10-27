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
  imageCacheSize, breakerState, safeHttps, hostOf, clearDnsCache } = core;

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
    // campos de imágenes
    ['sources.images falta', (d) => { delete d.sources.images; }], ['sources.images desconocido', (d) => { d.sources.images = 'casi'; }],
    ['imagesMeta falta', (d) => { delete d.imagesMeta; }], ['imagesMeta enriched > total', (d) => { d.imagesMeta.enriched = d.imagesMeta.total + 1; }],
    ['imagesMeta ms decimal', (d) => { d.imagesMeta.ms = 1.5; }],
    ['headline sin image', (d) => { delete d.topics[0].headlines[0].image; }], ['headline sin host', (d) => { delete d.topics[0].headlines[0].host; }],
    ['headline sin canonical', (d) => { delete d.topics[0].headlines[0].canonical; }],
    ['image http', (d) => { d.topics[0].headlines[0].image = { url: 'http://x.com/a.jpg', width: null, height: null, source: 'og', credit: null }; }],
    ['image sin width', (d) => { d.topics[0].headlines[0].image = { url: 'https://x.com/a.jpg', height: null, source: 'og', credit: null }; }],
    ['image width 0', (d) => { d.topics[0].headlines[0].image = { url: 'https://x.com/a.jpg', width: 0, height: null, source: 'og', credit: null }; }],
    ['image source', (d) => { d.topics[0].headlines[0].image = { url: 'https://x.com/a.jpg', width: null, height: null, source: 'facebook', credit: null }; }],
    ['image con campo de más', (d) => { d.topics[0].headlines[0].image = { url: 'https://x.com/a.jpg', width: null, height: null, source: 'og', credit: null, extra: 1 }; }],
    ['image cadena vacía', (d) => { d.topics[0].headlines[0].image = ''; }],
    ['host con www', (d) => { d.topics[0].headlines[0].host = 'www.x.com'; }], ['host cadena vacía', (d) => { d.topics[0].headlines[0].host = ''; }],
    ['canonical http', (d) => { d.topics[0].headlines[0].canonical = 'http://x.com/n'; }],
    ['canonical javascript', (d) => { d.topics[0].headlines[0].canonical = 'javascript:alert(1)'; }],
    ['news.image http', (d) => { d.trends.items[0].news[0].image = 'http://x.com/a.jpg'; }], ['news.image falta', (d) => { delete d.trends.items[0].news[0].image; }],
    ['news.host con www', (d) => { d.trends.items[0].news[0].host = 'www.a.test'; }], ['news.host falta', (d) => { delete d.trends.items[0].news[0].host; }],
  ];
  for (const [name, mutate] of cases) {
    const d = clone();
    try { mutate(d); } catch (e) { continue; }
    ok(validateContract(d).length > 0, 'el validador debe rechazar: ' + name);
  }
  eq(validateContract(clone()), []);
  ok(validateContract(null).length > 0 && validateContract([]).length > 0 && validateContract('x').length > 0);
});

// ───────────────────────────── imágenes: extracción de metadatos ─────────────────────────────
const PAGE = (head) => '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Nota</title>' + head + '</head><body><h1>Hola</h1><img src="https://body.example.com/no-cuenta.jpg"></body></html>';
const PURL = 'https://noticias.example.com/2026/nota.html';
const ogOnly = (url, w, h) => PAGE('<meta property="og:image" content="' + url + '">' + (w ? '<meta property="og:image:width" content="' + w + '">' : '') + (h ? '<meta property="og:image:height" content="' + h + '">' : ''));
const ld = (obj) => '<script type="application/ld+json">' + JSON.stringify(obj) + '</script>';

test('imágenes: og:image con medidas, y el orden og > twitter > image_src > JSON-LD', () => {
  eq(extractImage(PAGE('<meta property="og:image" content="https://cdn.example.com/a.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'), PURL),
    { url: 'https://cdn.example.com/a.jpg', width: 1200, height: 630, source: 'og', credit: null });
  const all = PAGE('<meta name="twitter:image" content="https://cdn.example.com/tw.jpg"><link rel="image_src" href="https://cdn.example.com/rel.jpg">'
    + ld({ '@type': 'NewsArticle', image: 'https://cdn.example.com/ld.jpg' }) + '<meta property="og:image" content="https://cdn.example.com/og.jpg">');
  is(extractImage(all, PURL).url, 'https://cdn.example.com/og.jpg'); is(extractImage(all, PURL).source, 'og');
  const noOg = all.replace('og:image', 'x:image');
  is(extractImage(noOg, PURL).url, 'https://cdn.example.com/tw.jpg'); is(extractImage(noOg, PURL).source, 'twitter');
  const noTw = noOg.replace('twitter:image', 'x:image');
  is(extractImage(noTw, PURL).url, 'https://cdn.example.com/rel.jpg');
  const noRel = noTw.replace('image_src', 'x');
  is(extractImage(noRel, PURL).url, 'https://cdn.example.com/ld.jpg'); is(extractImage(noRel, PURL).source, 'ld');
  is(extractImage(noRel.replace('ld+json', 'x'), PURL), null, 'sin ninguna etiqueta no hay imagen (la <img> del cuerpo no cuenta)');
  is(extractImage(PAGE('<meta name="twitter:image:src" content="https://cdn.example.com/src.jpg">'), PURL).url, 'https://cdn.example.com/src.jpg');
});

test('imágenes: variantes de escritura de las etiquetas', () => {
  const url = (head) => { const r = extractImage(PAGE(head), PURL); return r && r.url; };
  is(url('<meta content="https://cdn.example.com/b.jpg" property="og:image"/>'), 'https://cdn.example.com/b.jpg', 'atributos en otro orden');
  is(url("<META PROPERTY='OG:IMAGE' CONTENT='https://cdn.example.com/c.jpg'>"), 'https://cdn.example.com/c.jpg', 'mayúsculas y comillas simples');
  is(url('<meta name="og:image" content="https://cdn.example.com/n.jpg">'), 'https://cdn.example.com/n.jpg', 'name en vez de property');
  is(url('<meta property="og:image:url" content="https://cdn.example.com/u.jpg">'), 'https://cdn.example.com/u.jpg');
  is(url('<meta property="og:image" content="https://cdn.example.com/d.jpg?a=1&amp;b=2">'), 'https://cdn.example.com/d.jpg?a=1&b=2', 'entidades en la URL');
  is(url('<meta property="og:image" content=https://cdn.example.com/q.jpg>'), 'https://cdn.example.com/q.jpg', 'sin comillas');
  is(url('<meta\n  property="og:image"\n  content="https://cdn.example.com/m.jpg"\n>'), 'https://cdn.example.com/m.jpg', 'en varias líneas');
  is(url('<meta property="og:image" content="  https://cdn.example.com/s.jpg  ">'), 'https://cdn.example.com/s.jpg', 'con espacios');
  is(url('<meta property="og:image" content="">'), null, 'content vacío');
  is(url('<meta property="og:image">'), null, 'sin content');
  // og:image:secure_url cuando og:image se descarta (o es lo único que hay)
  is(url('<meta property="og:image" content="https://cdn.example.com/x.svg"><meta property="og:image:secure_url" content="https://cdn.example.com/s2.jpg">'), 'https://cdn.example.com/s2.jpg');
  is(url('<meta property="og:image:secure_url" content="https://cdn.example.com/solo.jpg">'), 'https://cdn.example.com/solo.jpg');
  // el primer grupo no sirve (200 x 200) y el segundo sí: gana el segundo con SUS medidas
  const two = extractImage(PAGE('<meta property="og:image" content="https://cdn.example.com/chica.jpg"><meta property="og:image:width" content="200"><meta property="og:image:height" content="200">'
    + '<meta property="og:image" content="https://cdn.example.com/grande.jpg"><meta property="og:image:width" content="800"><meta property="og:image:height" content="600">'), PURL);
  eq(two, { url: 'https://cdn.example.com/grande.jpg', width: 800, height: 600, source: 'og', credit: null });
  eq(extractImage(ogOnly('https://cdn.example.com/w.jpg', '1200px'), PURL).width, 1200, '"1200px" es 1200');
  is(extractImage(ogOnly('https://cdn.example.com/w.jpg', 'ancho'), PURL).width, null, 'una medida que no es número se ignora');
  for (const bad of [null, undefined, '', 42, {}, '<html></html>']) is(extractImage(bad, PURL), null);
});

test('imágenes: JSON-LD (cadena, arreglo, objeto, @graph), créditos y lo que no cuenta', () => {
  const one = (obj) => extractImage(PAGE(ld(obj)), PURL);
  eq(one({ '@context': 'https://schema.org', '@type': 'NewsArticle', image: 'https://cdn.example.com/l1.jpg' }), { url: 'https://cdn.example.com/l1.jpg', width: null, height: null, source: 'ld', credit: null });
  is(one({ '@type': 'NewsArticle', image: ['https://cdn.example.com/l2.jpg', 'https://cdn.example.com/l3.jpg'] }).url, 'https://cdn.example.com/l2.jpg');
  eq(one({ '@type': 'Article', image: { '@type': 'ImageObject', url: 'https://cdn.example.com/l4.jpg', width: 1200, height: 800, creditText: 'Foto: Ana' } }),
    { url: 'https://cdn.example.com/l4.jpg', width: 1200, height: 800, source: 'ld', credit: 'Foto: Ana' });
  eq(one({ '@type': 'NewsArticle', image: { url: 'https://cdn.example.com/l5.jpg', width: '1280', height: { '@type': 'QuantitativeValue', value: 720 } } }),
    { url: 'https://cdn.example.com/l5.jpg', width: 1280, height: 720, source: 'ld', credit: null });
  is(one({ '@type': 'ReportageNewsArticle', image: [{ '@type': 'ImageObject', contentUrl: 'https://cdn.example.com/l6.jpg' }] }).url, 'https://cdn.example.com/l6.jpg');
  const graph = one({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', name: 'Medio', image: 'https://cdn.example.com/org.jpg', logo: 'https://cdn.example.com/logo-medio.png' },
    { '@type': 'WebSite', image: 'https://cdn.example.com/site.jpg' },
    { '@type': ['NewsArticle', 'Thing'], image: { '@type': 'ImageObject', url: 'https://cdn.example.com/nota.jpg', width: 1000, height: 500 } }] });
  is(graph.url, 'https://cdn.example.com/nota.jpg', 'del @graph solo cuenta el nodo de la nota');
  is(one({ '@type': 'Organization', image: 'https://cdn.example.com/org.jpg' }), null, 'la imagen de una Organization no es la de la nota');
  is(one({ '@type': 'NewsArticle', image: 42 }), null); is(one({ '@type': 'NewsArticle', image: { url: 7 } }), null); is(one([]), null); is(one({}), null);
  // un bloque roto no estorba al siguiente; un bloque que no es ld+json tampoco cuenta
  const broken = PAGE('<script type="application/ld+json">{ "image": "https://cdn.example.com/roto.jpg", </script><script type="text/javascript">var x = "https://cdn.example.com/js.jpg"</script>'
    + ld({ '@type': 'NewsArticle', image: 'https://cdn.example.com/bueno.jpg' }));
  is(extractImage(broken, PURL).url, 'https://cdn.example.com/bueno.jpg');
  // el crédito se limpia (sin etiquetas) y se acota
  const cred = extractImage(PAGE(ld({ '@type': 'NewsArticle', image: { url: 'https://cdn.example.com/c.jpg', creditText: '<b>Foto</b>: ' + 'x'.repeat(200) } })), PURL).credit;
  ok(cred.startsWith('Foto') && cred.length <= 80 && !cred.includes('<') && !cred.includes('>'));
});

test('imágenes: URLs relativas se resuelven y http sube a https', () => {
  const u = (c) => { const r = extractImage(ogOnly(c), PURL); return r && r.url; };
  is(u('/img/a.jpg'), 'https://noticias.example.com/img/a.jpg');
  is(u('//cdn.example.com/b.jpg'), 'https://cdn.example.com/b.jpg');
  is(u('img/c.jpg'), 'https://noticias.example.com/2026/img/c.jpg');
  is(u('../d.jpg'), 'https://noticias.example.com/d.jpg');
  is(u('http://cdn.example.com/e.jpg'), 'https://cdn.example.com/e.jpg', 'http sube a https');
  is(u('http://cdn.example.com:80/e.jpg'), 'https://cdn.example.com/e.jpg');
  is(extractImage(ogOnly('/img/a.jpg'), 'http://viejo.example.com/n.html').url, 'https://viejo.example.com/img/a.jpg', 'una página http también sube');
});

test('imágenes: descartes (svg, ico, gif, logos, relleno, data:, medidas chicas, esquemas raros)', () => {
  const u = (c, w, h) => { const r = extractImage(ogOnly(c, w, h), PURL); return r && r.url; };
  for (const bad of ['https://c.example.com/a.svg', 'https://c.example.com/a.SVG?v=2', 'https://c.example.com/favicon.ico', 'https://c.example.com/a.ico', 'https://c.example.com/anim.gif',
    'https://c.example.com/logo.png', 'https://c.example.com/img/logos/medio.jpg', 'https://c.example.com/medio-logo-1200.jpg', 'https://c.example.com/LOGO_medio.png', 'https://c.example.com/a.jpg?name=logo',
    'https://c.example.com/favicon-32.png', 'https://c.example.com/sprite.png', 'https://c.example.com/img/placeholder.jpg', 'https://c.example.com/noimage.jpg', 'https://c.example.com/no-image.jpg',
    'https://c.example.com/default-og.jpg', 'https://c.example.com/share-default.png', 'https://c.example.com/resize?u=https%3A%2F%2Fc.example.com%2Flogo.png',
    'data:image/png;base64,iVBORw0KGgo=', 'DATA:image/gif;base64,R0lGOD', 'javascript:alert(1)', 'ftp://c.example.com/a.jpg', 'blob:https://c.example.com/uuid', 'https://u:p@c.example.com/a.jpg',
    'https://c.example.com/' + 'a'.repeat(2100) + '.jpg', 'https://', '   ']) is(u(bad), null, 'debe descartarse: ' + bad.slice(0, 70));
  // "logo" solo es logo como palabra: estas son fotos de notas reales
  for (const good of ['https://c.example.com/catalogo-de-medicinas.jpg', 'https://c.example.com/dialogo-con-farmacias.jpg', 'https://c.example.com/monologo.jpg', 'https://c.example.com/tecnologia.jpg', 'https://c.example.com/logotipo-nuevo.jpg'])
    is(u(good), good, 'no debe descartarse: ' + good);
  // medidas declaradas: ancho < 300 o alto < 150 se descartan; justo en el borde pasan
  is(u('https://c.example.com/a.jpg', 299, 400), null); is(u('https://c.example.com/a.jpg', 300, 400), 'https://c.example.com/a.jpg');
  is(u('https://c.example.com/a.jpg', 400, 149), null); is(u('https://c.example.com/a.jpg', 400, 150), 'https://c.example.com/a.jpg');
  is(u('https://c.example.com/a.jpg', 1200, null), 'https://c.example.com/a.jpg', 'una sola medida declarada basta si es buena');
  is(u('https://c.example.com/a.jpg', null, 100), null);
  is(u('https://c.example.com/a.jpg', null, null), 'https://c.example.com/a.jpg', 'sin medidas declaradas no se descarta');
  // tras descartar la primera se prueba la siguiente en el orden de preferencia
  is(extractImage(PAGE('<meta property="og:image" content="https://c.example.com/logo.png"><meta name="twitter:image" content="https://c.example.com/foto.jpg">'), PURL).url, 'https://c.example.com/foto.jpg');
  is(extractImage(PAGE('<meta property="og:image" content="https://c.example.com/logo.png"><meta name="twitter:image" content="https://c.example.com/x.svg">'), PURL), null);
});

test('imágenes: un <head> hostil no traba ni truena', () => {
  const t0 = Date.now();
  const hostile = ['<meta '.repeat(100000), '<meta property="og:image" content="'.repeat(20000), '<script type="application/ld+json">'.repeat(5000), '<link '.repeat(100000),
    '<script type="application/ld+json">' + '['.repeat(100000), '<script type="application/ld+json">' + '{"image":'.repeat(50000), '<meta ' + 'a="b" '.repeat(100000) + '>',
    '<script ' + 'x'.repeat(2e5), '<script type="application/ld+json">' + 'x'.repeat(5e5), '<meta property="og:image" content="' + 'a'.repeat(3e5) + '">',
    '<script type="application/ld+json">' + '['.repeat(50000) + ']'.repeat(50000) + '</script>',                      // JSON cerrado y profundísimo
    '<script type="application/ld+json">' + '{"@graph":'.repeat(10) + '[{"image":"https://c.example.com/x.jpg"}]' + '}'.repeat(10) + '</script>',
    ('<meta ' + 'a'.repeat(1900) + '>').repeat(700), ('<meta ' + '='.repeat(1900) + '>').repeat(700), ('<meta ' + '"\''.repeat(950) + '>').repeat(700),   // atributos sin cierre ni nombre
    ('<meta ' + 'a=b '.repeat(480) + '>').repeat(700), ('<meta ' + 'a=\'"'.repeat(600) + '>').repeat(700), ('<meta ' + 'x&amp'.repeat(380) + '>').repeat(700)];
  for (const h of hostile) { const r = extractImage(PAGE(h), PURL); ok(r === null || typeof r.url === 'string'); }
  ok(Date.now() - t0 < 3000, 'el <head> hostil tardó ' + (Date.now() - t0) + ' ms');
  // miles de <meta> inútiles antes de la buena: se atiende a lo más ~600 etiquetas
  const many = extractImage(PAGE('<meta name="a" content="b">'.repeat(100) + '<meta property="og:image" content="https://c.example.com/tarde.jpg">'), PURL);
  is(many.url, 'https://c.example.com/tarde.jpg');
});

test('safeHttps y hostOf', () => {
  is(safeHttps('http://a.example.com/x'), 'https://a.example.com/x'); is(safeHttps('https://a.example.com/x?y=1#z'), 'https://a.example.com/x?y=1#z');
  is(safeHttps('/x', 'https://a.example.com/n'), 'https://a.example.com/x');
  for (const bad of ['ftp://a.example.com/x', 'javascript:alert(1)', 'https://u:p@a.example.com/', 'no es url', '', null, undefined, 'https://a.example.com/' + 'a'.repeat(2100)]) is(safeHttps(bad), '', String(bad).slice(0, 40));
  is(hostOf('https://www.Excelsior.com.mx/nota'), 'excelsior.com.mx'); is(hostOf('http://sub.medio.mx:8080/x'), 'sub.medio.mx');
  for (const bad of ['', 'x', 'http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', null]) is(hostOf(bad), null, String(bad));
});

// ───────────────────────────── anti-SSRF: clasificador de IP y URLs hostiles ─────────────────────────────
test('SSRF: clasificador de rangos privados (IPv4, IPv6, IPv4 mapeada)', () => {
  const priv = ['0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.255', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.0.0.1', '192.0.2.5', '192.88.99.1', '192.168.1.1', '192.168.255.255', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::2', 'fe80::1', 'fc00::1', 'fd12:3456:789a::1', 'ff02::1', 'fec0::1', '100::1', '1::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:192.168.0.1', '::ffff:169.254.169.254', '::ffff:0:0', '::127.0.0.1',
    '64:ff9b::7f00:1', '64:ff9b::1.2.3.4', '2001:db8::1', '2001:0::1', '2001:1::5', '2002:7f00:1::1', '2002:808:808::1', '3fff::1', 'fe80::1%eth0'];
  for (const ip of priv) is(isPublicIp(ip), false, 'debe ser privada: ' + ip);
  // la trampa de net.BlockList: una regla ::ffff:0:0/96 marcaría TODA IPv4 como privada. Las públicas tienen que pasar, mapeadas o no.
  const pub = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '184.194.10.20', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.1.1', '169.255.0.1', '198.17.255.255', '198.20.0.1',
    '223.255.255.255', '11.0.0.1', '126.255.255.255', '128.0.0.1', '192.0.1.1', '192.169.0.1', '2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001:81b::200e', '2001:200::1', '2620:fe::fe',
    '::ffff:8.8.8.8', '::ffff:184.194.10.20', '::ffff:808:808'];
  for (const ip of pub) is(isPublicIp(ip), true, 'debe ser pública: ' + ip);
  for (const junk of ['', ' ', 'abc', '1.2.3', '1.2.3.4.5', '256.1.1.1', '0x7f.0.0.1', '127.1', '2130706433', '1.2.3.4/8', '::g', ':::', '1:2:3:4:5:6:7:8:9', null, undefined, 7, {}, [], '8.8.8.8\n127.0.0.1']) is(isPublicIp(junk), false, 'lo raro no es público: ' + JSON.stringify(junk));
  is(isPublicIp(' 8.8.8.8 '), true, 'se recortan los espacios');
});

test('SSRF: 40 URLs hostiles se rechazan antes de conectar (y las buenas pasan)', () => {
  const hostile = ['http://127.0.0.1/', 'http://localhost/', 'http://localhost:8080/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/',
    'http://[::ffff:127.0.0.1]/', 'http://0/', 'http://10.0.0.5/', 'http://192.168.1.1/admin', 'https://example.com:8443/', 'http://example.com:81/', 'http://example.com:22/', 'http://example.com:65535/',
    'file:///etc/passwd', 'ftp://example.com/', 'gopher://example.com/', 'javascript:alert(1)', 'data:text/html,x', 'ws://example.com/', 'https://user:pass@example.com/', 'https://user@example.com/', 'http://:pass@example.com/',
    'http://intranet/', 'http://servidor.local/', 'http://db.internal/', 'http://x.localhost/', 'http://router.lan/', 'http://nas.home/', 'http://example.com./', 'http://example.com../', 'http://127.1/', 'http://[fd00::1]/',
    'http://1.2.3.4/', 'http://8.8.8.8:80/', 'http://[2606:4700:4700::1111]/', 'http://123/', 'http://a.b.1/', 'https://' + 'a'.repeat(2001), 'https://exa mple.com/', 'no es una url', '/ruta/relativa', '', null, undefined, 42, {}];
  ok(hostile.length >= 40);
  for (const h of hostile) ok(typeof urlProblem(h) === 'string', 'debe rechazarse: ' + String(JSON.stringify(h)).slice(0, 60));
  for (const good of ['https://www.excelsior.com.mx/nota', 'http://a.b.com/x', 'https://xn--espaa-rta.es/', 'https://sub.dominio.mx:443/x', 'http://x.com:80/', 'https://medio.example.com/n?id=1#a', 'https://news.google.com/rss/articles/abc']) is(urlProblem(good), null, good);
});

// ───────────────────────────── transporte y DNS falsos para probar safeGet sin red ─────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DNS = {
  'noticias.example.com': [{ address: '93.184.216.34', family: 4 }],
  'otro.example.com': [{ address: '93.184.216.35', family: 4 }],
  'news.google.com': [{ address: '142.250.80.46', family: 4 }, { address: '2607:f8b0:4004:c1b::64', family: 6 }],
  'rebind.example.com': [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }],
  'localtest.example.com': [{ address: '::1', family: 6 }],
  'meta.example.com': [{ address: '169.254.169.254', family: 4 }],
  'mapped.example.com': [{ address: '::ffff:127.0.0.1', family: 6 }],
  'privado.example.com': [{ address: '10.0.0.7', family: 4 }],
  'v6.example.com': [{ address: '2606:4700:4700::1111', family: 6 }],
  'vacio.example.com': [],
  'caido.example.com': Object.assign(new Error('getaddrinfo ENOTFOUND caido.example.com'), { code: 'ENOTFOUND' }),
};
const chunked = (buf, n = 16384) => { const b = Buffer.from(buf); const out = []; for (let i = 0; i < b.length; i += n) out.push(b.subarray(i, i + n)); return out; };

/** DNS y transporte (http/https) falsos: `handler` responde { status, headers, body } o 'hang'; las validaciones de safeGet son las reales */
async function withNet(handler, fn, table = DNS) {
  const saved = { ..._net };
  const log = { dns: [], reqs: [], handled: 0 };
  clearDnsCache();                                                                        // cada bloque parte sin nombres recordados
  _net.dnsLookup = (host, opts, cb) => {
    log.dns.push(host);
    const r = table[host];
    if (r instanceof Error) return setImmediate(() => cb(r));
    setImmediate(() => cb(null, r === undefined ? [{ address: '93.184.216.40', family: 4 }] : r));
  };
  const make = () => (options) => {
    const req = new EventEmitter();
    let dead = false;
    req.destroy = () => { dead = true; };
    req.end = (body) => {
      log.reqs.push({ options, body });
      options.lookup(options.hostname, { all: true }, async (err, addrs) => {
        if (dead) return;
        if (err) return req.emit('error', err);
        let r;
        log.handled++;
        try { r = await handler({ options, body, addrs, host: options.hostname, path: options.path }); } catch (e) { return req.emit('error', e); }
        if (dead || r === 'hang') return;
        const res = Readable.from([].concat(r.body == null ? [] : r.body).map((c) => Buffer.from(c)), { objectMode: false });
        res.statusCode = r.status || 200; res.headers = r.headers || {}; res.complete = true;
        req.emit('response', res);
      });
    };
    return req;
  };
  _net.http = make(); _net.https = make();
  try { return await fn(log); } finally { Object.assign(_net, saved); }
}
const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8' };
const okHtml = (body, extra) => ({ status: 200, headers: { ...HTML_HEADERS, ...extra }, body });
async function failsWith(p, code, msg) {
  checks++;
  try { await p; } catch (e) { assert.strictEqual(e && e.code, code, (msg || '') + ' [' + (e && e.code) + ': ' + (e && e.message) + ']'); return e; }
  assert.fail('debía fallar con ' + code + (msg ? ' (' + msg + ')' : ''));
}

test('safeGet: una petición normal (cabeceras fijas, sin cookies, sin reuso de sockets, sin red real)', async () => {
  await withNet(() => okHtml('<html><head></head></html>'), async (log) => {
    const r = await safeGet('https://noticias.example.com/2026/nota?id=7');
    is(r.status, 200); is(r.url, 'https://noticias.example.com/2026/nota?id=7'); is(r.text, '<html><head></head></html>'); is(r.stop, 'end');
    const o = log.reqs[0].options;
    is(o.hostname, 'noticias.example.com'); is(o.port, 443); is(o.path, '/2026/nota?id=7'); is(o.method, 'GET'); is(o.agent, false, 'sin reuso de sockets');
    ok(typeof o.lookup === 'function', 'el lookup propio valida las direcciones');
    ok(/SimiSentiment/.test(o.headers['user-agent'])); ok(/es-MX/.test(o.headers['accept-language'])); ok(/gzip/.test(o.headers['accept-encoding']));
    for (const k of Object.keys(o.headers)) ok(!/cookie|authorization|referer|origin|x-forwarded/i.test(k), 'no se reenvía ' + k);
  });
  await withNet(() => okHtml('x'), async (log) => {
    await safeGet('http://noticias.example.com/a'); is(log.reqs[0].options.port, 80);
    await safeGet('http://noticias.example.com:443/a'); is(log.reqs[1].options.port, '443');
  });
});

test('SSRF: lo bloqueado ni siquiera conecta (URL) y el DNS valida TODAS las direcciones (rebinding, ::1, 169.254, mapeada)', async () => {
  await withNet(() => okHtml('x'), async (log) => {
    for (const bad of ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/', 'http://[::1]/', 'https://x.example.com:8443/', 'file:///etc/passwd', 'https://u:p@noticias.example.com/', 'http://intranet/', 'no es url'])
      await failsWith(safeGet(bad), 'BLOCKED', bad);
    is(log.dns.length, 0, 'una URL mala no llega ni a resolver el nombre'); is(log.reqs.length, 0);
    for (const h of ['rebind', 'localtest', 'meta', 'mapped', 'privado', 'vacio']) await failsWith(safeGet('https://' + h + '.example.com/'), 'BLOCKED', h);
    is(log.handled, 0, 'ninguna conexión llegó a la respuesta: el lookup las cortó');
    const e = await failsWith(safeGet('https://caido.example.com/'), 'ENOTFOUND', 'DNS caído');
    ok(/ENOTFOUND/.test(e.message));
    is((await safeGet('https://v6.example.com/')).status, 200, 'una IPv6 pública sí conecta');
    is(log.handled, 1);
  });
  // la forma del lookup: con all:true entrega la lista validada; sin all, una sola dirección (Node < 20); con family filtra
  await withNet(() => okHtml('x'), async (log) => {
    await safeGet('https://news.google.com/');
    const lookup = log.reqs[0].options.lookup;
    const call = (opts) => new Promise((res) => lookup('news.google.com', opts, (...a) => res(a)));
    eq(await call({ all: true }), [null, [{ address: '142.250.80.46', family: 4 }, { address: '2607:f8b0:4004:c1b::64', family: 6 }]]);
    eq(await call({}), [null, '142.250.80.46', 4]);
    eq(await call({ family: 6, all: true }), [null, [{ address: '2607:f8b0:4004:c1b::64', family: 6 }]]);
    eq(await call({ family: 6 }), [null, '2607:f8b0:4004:c1b::64', 6]);
    const viejo = await new Promise((res) => lookup('rebind.example.com', (...a) => res(a)));   // firma (hostname, cb) sin opciones
    ok(viejo[0] && viejo[0].code === 'BLOCKED');
    const otro = await new Promise((res) => lookup('meta.example.com', { all: true }, (...a) => res(a)));
    ok(otro[0] && otro[0].code === 'BLOCKED' && otro.length === 1, 'el error no entrega direcciones');
  });
});

test('SSRF con el transporte REAL de Node: el lookup corta antes de abrir el socket (DNS falso que apunta a lo interno)', async () => {
  const saved = { ..._net };
  const asked = [];
  const table = {
    'loopback.example.com': [{ address: '127.0.0.1', family: 4 }], 'v6loop.example.com': [{ address: '::1', family: 6 }], 'meta.example.com': [{ address: '169.254.169.254', family: 4 }],
    'lan.example.com': [{ address: '192.168.1.10', family: 4 }], 'mapped.example.com': [{ address: '::ffff:127.0.0.1', family: 6 }],
    'mixto.example.com': [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }],      // basta UNA dirección interna para rechazar el nombre
  };
  _net.dnsLookup = (host, opts, cb) => { asked.push(host); setImmediate(() => cb(null, table[host])); };
  clearDnsCache();
  try {
    for (const host of Object.keys(table)) {
      for (const scheme of ['https', 'http']) {
        // sin socket: de haberse conectado a 127.0.0.1:443/80 el error sería ECONNREFUSED y no BLOCKED
        await failsWith(safeGet(scheme + '://' + host + '/x', { timeoutMs: 3000 }), 'BLOCKED', scheme + '://' + host);
      }
    }
    is(asked.length, 12, 'un nombre rechazado no se recuerda: cada petición lo vuelve a resolver y a rechazar');
  } finally { Object.assign(_net, saved); clearDnsCache(); }
});

test('SSRF: la caché de DNS solo recuerda respuestas validadas y las peticiones simultáneas comparten una resolución', async () => {
  // 12 peticiones a la vez por el mismo nombre: una sola resolución (en la carga en frío news.google.com se pedía 70 veces)
  await withNet(async () => { await sleep(5); return okHtml('ok'); }, async (log) => {
    const all = await Promise.all(Array.from({ length: 12 }, () => safeGet('https://noticias.example.com/x')));
    is(all.length, 12); is(log.dns.length, 1, 'una resolución para 12 peticiones simultáneas');
    await safeGet('https://noticias.example.com/y'); is(log.dns.length, 1, 'y la siguiente sale de la caché');
    await safeGet('https://otro.example.com/y'); is(log.dns.length, 2, 'otro nombre sí se resuelve');
    clearDnsCache();
    await safeGet('https://noticias.example.com/z'); is(log.dns.length, 3);
  });
  // lo rechazado o con error NO se recuerda (si el DNS se corrige, se ve); y los 12 que esperaban reciben el mismo rechazo
  await withNet(() => okHtml('ok'), async (log) => {
    const res = await Promise.allSettled(Array.from({ length: 5 }, () => safeGet('https://rebind.example.com/x')));
    ok(res.every((r) => r.status === 'rejected' && r.reason.code === 'BLOCKED')); is(log.dns.length, 1);
    await failsWith(safeGet('https://rebind.example.com/x'), 'BLOCKED'); is(log.dns.length, 2, 'un rechazo no se guarda');
    await failsWith(safeGet('https://caido.example.com/x'), 'ENOTFOUND'); await failsWith(safeGet('https://caido.example.com/x'), 'ENOTFOUND'); is(log.dns.length, 4, 'un error de DNS tampoco');
  });
  // si el DNS cambia a algo interno DESPUÉS de haber sido público, lo recordado sigue siendo lo validado (no se abre una segunda resolución)
  const flip = { 'cambia.example.com': [{ address: '93.184.216.50', family: 4 }] };
  await withNet(() => okHtml('ok'), async (log) => {
    is((await safeGet('https://cambia.example.com/a')).status, 200);
    flip['cambia.example.com'] = [{ address: '127.0.0.1', family: 4 }];
    const o = log.reqs[0].options;
    const addrs = await new Promise((res) => o.lookup('cambia.example.com', { all: true }, (...a) => res(a)));
    eq(addrs, [null, [{ address: '93.184.216.50', family: 4 }]], 'lo que se entrega al socket es lo validado');
    is(log.dns.length, 1);
  }, flip);
  // IPv4 primero aunque el DNS entregue IPv6 antes
  await withNet(() => okHtml('ok'), async (log) => {
    await safeGet('https://dual.example.com/');
    const o = log.reqs[0].options;
    eq(await new Promise((res) => o.lookup('dual.example.com', { all: true }, (...a) => res(a))), [null, [{ address: '93.184.216.60', family: 4 }, { address: '2606:4700:4700::1111', family: 6 }]]);
    eq(await new Promise((res) => o.lookup('dual.example.com', {}, (...a) => res(a))), [null, '93.184.216.60', 4]);
  }, { 'dual.example.com': [{ address: '2606:4700:4700::1111', family: 6 }, { address: '93.184.216.60', family: 4 }] });
});

test('safeGet: redirecciones manuales revalidadas (máximo 4; a IP interna, localhost, otro puerto o esquema se cortan)', async () => {
  const redir = (loc, status = 302) => ({ status, headers: { location: loc }, body: '' });
  // a otro host público: se sigue y se revalida el DNS del nuevo host
  await withNet(({ host }) => (host === 'noticias.example.com' ? redir('https://otro.example.com/final') : okHtml('<head>final</head>')), async (log) => {
    const r = await safeGet('https://noticias.example.com/a');
    is(r.text, '<head>final</head>'); is(r.url, 'https://otro.example.com/final');
    eq(log.dns, ['noticias.example.com', 'otro.example.com']);
  });
  // relativa y de distintos códigos
  for (const code of [301, 302, 303, 307, 308]) {
    await withNet(({ path }) => (path === '/a' ? redir('/b/c?x=1', code) : okHtml('ok ' + path)), async () => is((await safeGet('https://noticias.example.com/a')).text, 'ok /b/c?x=1'));
  }
  // hacia lo prohibido: cada destino se rechaza SIN conectar a él
  const targets = ['http://169.254.169.254/latest/meta-data/', 'http://localhost:8080/admin', 'http://127.0.0.1/', 'https://noticias.example.com:8080/x', 'file:///etc/passwd', 'ftp://otro.example.com/x',
    'https://u:p@otro.example.com/', 'http://[::1]/', 'https://privado.example.com/', 'https://rebind.example.com/', 'https://meta.example.com/', 'javascript:alert(1)', '//169.254.169.254/x'];
  for (const t of targets) {
    await withNet(({ host }) => (host === 'noticias.example.com' ? redir(t) : okHtml('NO DEBÍA LLEGAR')), async (log) => {
      await failsWith(safeGet('https://noticias.example.com/a'), 'BLOCKED', 'redirección a ' + t);
      is(log.handled, 1, 'solo se conectó al primero: ' + t);
    });
  }
  // un bucle se corta: 1 petición inicial + 4 redirecciones seguidas = 5 en total
  await withNet(() => redir('/otra'), async (log) => { await failsWith(safeGet('https://noticias.example.com/a'), 'REDIRECTS'); is(log.reqs.length, 5); });
  // cuatro redirecciones y luego una respuesta: pasa; cinco: no
  const chain = (n) => ({ path }) => { const i = Number(path.slice(1)); return i < n ? redir('/' + (i + 1)) : okHtml('llegó ' + i); };
  await withNet(chain(4), async (log) => { is((await safeGet('https://noticias.example.com/0')).text, 'llegó 4'); is(log.reqs.length, 5); });
  await withNet(chain(5), async () => { await failsWith(safeGet('https://noticias.example.com/0'), 'REDIRECTS'); });
  await withNet(() => redir(''), async () => { await failsWith(safeGet('https://noticias.example.com/a'), 'NET', 'sin Location'); });
  await withNet(() => redir('http://'), async () => { await failsWith(safeGet('https://noticias.example.com/a'), 'NET', 'Location inválido'); });
  await withNet(() => redir('/b'), async () => { await failsWith(safeGet('https://noticias.example.com/a', { method: 'POST', body: 'x=1' }), 'REDIRECTS', 'un POST no se redirige'); });
});

test('safeGet: tope de bytes tras descomprimir, corte en </head>, tipos de contenido y errores HTTP', async () => {
  const head = '<!doctype html><html><head><meta property="og:image" content="https://c.example.com/a.jpg"><title>x</title></head><body>';
  // 5 MB de página con </head> al principio: se corta en cuanto aparece (el informe midió 102 400 bytes con chunks de 100 KB; aquí de 16 KB)
  await withNet(() => okHtml(chunked(head + 'a'.repeat(5e6))), async () => {
    const r = await safeGet('https://noticias.example.com/', { until: (w) => /<\/head\s*>/i.test(w) });
    is(r.stop, 'until'); ok(r.text.includes('</head>') && r.bytes <= 32768, 'leyó ' + r.bytes + ' bytes');
  });
  // sin </head> y sin until: llega al tope y para
  await withNet(() => okHtml(chunked('<html><head>' + 'a'.repeat(5e6))), async () => {
    const r = await safeGet('https://noticias.example.com/', { maxBytes: 100 * 1024 });
    is(r.stop, 'limit'); ok(r.bytes >= 100 * 1024 && r.bytes <= 100 * 1024 + 65536, 'leyó ' + r.bytes);
  });
  // </head> partido entre dos chunks también se encuentra
  await withNet(() => okHtml(['<html><head>' + 'x'.repeat(100) + '</he', 'ad><body>' + 'y'.repeat(5000)]), async () => {
    const r = await safeGet('https://noticias.example.com/', { until: (w) => /<\/head\s*>/i.test(w) });
    is(r.stop, 'until');
  });
  // la ventana de `until` es el trozo nuevo más una cola del anterior (no todo lo acumulado: eso era cuadrático con 600 KB)
  await withNet(() => okHtml(chunked('x'.repeat(100000), 16384)), async () => {
    const sizes = [];
    await safeGet('https://noticias.example.com/', { until: (w) => { sizes.push(w.length); return false; } });
    is(sizes.length, 7); ok(sizes.every((n) => n <= 16384 + 400), 'ventanas: ' + sizes.join(','));
  });
  // y una marca de 200 caracteres partida entre dos trozos se encuentra (como la firma de Google)
  await withNet(() => okHtml([Buffer.from('a'.repeat(1000) + 'data-n-a-sg="' + 'S'.repeat(60)), Buffer.from('S'.repeat(60) + '" data-n-a-ts="12"' + 'b'.repeat(1000))]), async () => {
    let sg = null;
    await safeGet('https://noticias.example.com/', { until: (w) => { sg = sg || /data-n-a-sg="([A-Za-z0-9_-]{1,200})"/.exec(w); return !!sg; } });
    is(sg[1].length, 120);
  });
  // descompresión: gzip, brotli y deflate; el tope cuenta lo DESCOMPRIMIDO
  const html = head + 'cuerpo'.repeat(1000);
  for (const [enc, pack] of [['gzip', zlib.gzipSync], ['x-gzip', zlib.gzipSync], ['br', zlib.brotliCompressSync], ['deflate', zlib.deflateSync]]) {
    await withNet(() => okHtml(chunked(pack(Buffer.from(html)), 500), { 'content-encoding': enc }), async () => {
      const r = await safeGet('https://noticias.example.com/'); is(r.text, html, enc); is(r.bytes, Buffer.byteLength(html));
    });
  }
  const bomb = zlib.gzipSync(Buffer.alloc(80e6, 97), { level: 9 });
  ok(bomb.length < 200e3, 'la bomba pesa poco comprimida (' + bomb.length + ' bytes)');
  await withNet(() => okHtml(chunked(bomb, 4096), { 'content-encoding': 'gzip' }), async () => {
    const t0 = Date.now();
    const r = await safeGet('https://noticias.example.com/', { maxBytes: 300 * 1024 });
    is(r.stop, 'limit'); ok(r.bytes <= 300 * 1024 + 131072, 'una bomba de 80 MB se cortó a ' + r.bytes + ' bytes'); ok(Date.now() - t0 < 2000);
  });
  await withNet(() => okHtml(Buffer.from('esto no es gzip'), { 'content-encoding': 'gzip' }), async () => { await failsWith(safeGet('https://noticias.example.com/'), 'Z_DATA_ERROR', 'gzip corrupto'); });
  await withNet(() => okHtml('x', { 'content-encoding': 'compress' }), async () => { await failsWith(safeGet('https://noticias.example.com/'), 'TYPE', 'codificación desconocida'); });
  // tipos de contenido
  for (const type of ['image/png', 'application/json', 'text/plain', 'application/pdf', 'application/octet-stream', 'video/mp4', 'text/xml'])
    await withNet(() => ({ status: 200, headers: { 'content-type': type }, body: 'x' }), async () => { await failsWith(safeGet('https://noticias.example.com/'), 'TYPE', type); });
  for (const type of ['text/html', 'text/html; charset=utf-8', 'TEXT/HTML;charset=UTF-8', 'application/xhtml+xml', undefined])
    await withNet(() => ({ status: 200, headers: type ? { 'content-type': type } : {}, body: 'x' }), async () => is((await safeGet('https://noticias.example.com/')).text, 'x', String(type)));
  await withNet(() => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"a":1}' }), async () => is((await safeGet('https://noticias.example.com/', { accept: null })).text, '{"a":1}', 'accept:null acepta cualquier tipo'));
  // charset de la cabecera
  await withNet(() => ({ status: 200, headers: { 'content-type': 'text/html; charset=iso-8859-1' }, body: Buffer.from([0x63, 0x61, 0x66, 0xe9]) }), async () => is((await safeGet('https://noticias.example.com/')).text, 'café'));
  await withNet(() => ({ status: 200, headers: { 'content-type': 'text/html; charset=inventado-99' }, body: 'hola' }), async () => is((await safeGet('https://noticias.example.com/')).text, 'hola', 'un charset desconocido cae a utf-8'));
  // errores HTTP
  for (const status of [400, 401, 403, 404, 429, 500, 503])
    await withNet(() => ({ status, headers: HTML_HEADERS, body: 'x' }), async () => { const e = await failsWith(safeGet('https://noticias.example.com/'), 'HTTP', String(status)); ok(e.message.includes(String(status))); });
  // POST: cuerpo, content-length
  await withNet(({ body }) => okHtml('eco ' + body), async (log) => {
    const r = await safeGet('https://noticias.example.com/rpc', { method: 'POST', body: 'f.req=ñandú', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    is(r.text, 'eco f.req=ñandú'); const o = log.reqs[0].options; is(o.method, 'POST'); is(o.headers['content-length'], String(Buffer.byteLength('f.req=ñandú'))); is(o.headers['content-type'], 'application/x-www-form-urlencoded');
  });
});

test('safeGet: plazos (silencio, goteo, plazo ya vencido) y errores de red', async () => {
  await withNet(() => 'hang', async () => {
    const t0 = Date.now();
    await failsWith(safeGet('https://noticias.example.com/', { timeoutMs: 60 }), 'TIMEOUT', 'servidor mudo');
    ok(Date.now() - t0 < 600, 'tardó ' + (Date.now() - t0));
  });
  await withNet(async () => { await sleep(200); return okHtml('tarde'); }, async () => { await failsWith(safeGet('https://noticias.example.com/', { timeoutMs: 40 }), 'TIMEOUT', 'respuesta lenta'); });
  // deadlineAt ya vencido: ni se intenta
  await withNet(() => okHtml('x'), async (log) => { await failsWith(safeGet('https://noticias.example.com/', { deadlineAt: Date.now() - 1 }), 'TIMEOUT'); is(log.reqs.length, 0); });
  // el plazo cuenta todas las redirecciones juntas
  await withNet(async () => { await sleep(40); return { status: 302, headers: { location: '/x' }, body: '' }; }, async () => { await failsWith(safeGet('https://noticias.example.com/a', { timeoutMs: 100 }), 'TIMEOUT', 'redirecciones lentas'); });
  // un error del socket se propaga y no deja la promesa colgada
  await withNet(() => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); }, async () => { await failsWith(safeGet('https://noticias.example.com/'), 'ECONNRESET'); });
});

// ───────────────────────────── paso de Google ─────────────────────────────
const GID = (n) => 'CBMiXXXXXXXXXXXX' + String(n).padStart(8, '0');                   // 24 caracteres: id con la forma de uno real
const GLINK = (n) => 'https://news.google.com/rss/articles/' + GID(n) + '?oc=5';
const GART = (sg, ts, pad = 0) => '<html><head><title>Google News</title></head><body>' + 'x'.repeat(pad) + '<c-wiz data-n-a-sg="' + sg + '" data-n-a-ts="' + ts + '" data-n-a-id="z"></c-wiz>' + 'y'.repeat(pad) + '</body></html>';
const GRPC = (url) => ")]}'\n\n" + 300 + '\n' + JSON.stringify([['wrb.fr', 'Fbv4je', JSON.stringify(['garturlres', url, 1, 'https://amp.example.com/x']), null, null, null, 'generic'], ['di', 15], ['af.httprm', 14, '-233', 10]]) + '\n25\n[["e",4,null,null,300]]\n';

test('Google: resuelve el enlace con la llamada interna (GET de la firma + POST batchexecute), solo a news.google.com', async () => {
  const id = GID(7);
  await withNet(({ options, body }) => {
    if (options.method === 'POST') return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: GRPC('https://www.medio.example.com/nota-7.html') };
    return okHtml(chunked(GART('AbIaSL-I1iH_ltT', '1793053882', 300e3)), { 'content-encoding': undefined });
  }, async (log) => {
    const url = await resolveGoogleArticle(id);
    is(url, 'https://www.medio.example.com/nota-7.html');
    is(log.reqs.length, 2);
    const [g, p] = log.reqs;
    for (const r of log.reqs) is(r.options.hostname, 'news.google.com');
    is(g.options.method, 'GET'); is(g.options.path, '/rss/articles/' + id + '?hl=en-US&gl=US&ceid=US:en');
    is(p.options.method, 'POST'); is(p.options.path, '/_/DotsSplashUi/data/batchexecute'); is(p.options.headers['content-type'], 'application/x-www-form-urlencoded;charset=UTF-8');
    ok(p.body.startsWith('f.req='));
    const freq = JSON.parse(decodeURIComponent(p.body.slice(6)));
    is(freq[0][0][0], 'Fbv4je'); is(freq[0][0][3], 'generic');
    const inner = JSON.parse(freq[0][0][1]);
    is(inner[0], 'garturlreq'); is(inner[2], id); is(inner[3], 1793053882); is(inner[4], 'AbIaSL-I1iH_ltT');
    ok(g.options.lookup && p.options.lookup, 'también el paso de Google pasa por el lookup validado');
  });
  // la firma está a la mitad de una página de ~700 KB: se deja de leer al tenerla
  await withNet(({ options }) => (options.method === 'POST' ? { status: 200, headers: {}, body: GRPC('https://m.example.com/n') } : okHtml(chunked('<html>' + 'a'.repeat(100e3) + '<c-wiz data-n-a-sg="SG_1" data-n-a-ts="123"></c-wiz>' + 'b'.repeat(600e3)))), async (log) => {
    is(await resolveGoogleArticle(id), 'https://m.example.com/n');
  });
  // ids inválidos: ni una petición
  await withNet(() => okHtml('x'), async (log) => {
    for (const bad of ['', 'corto', '../../etc/passwd' + 'a'.repeat(30), GID(1) + '"><x', GID(1) + '?x=1', 'a'.repeat(1501), GID(1) + ' ' + GID(2), null, undefined, 7, {}])
      await rejects(() => resolveGoogleArticle(bad), 'id inválido: ' + String(bad).slice(0, 30));
    is(log.reqs.length, 0);
  });
  // la página sin firma (Google cambió el formato / página de consentimiento), el POST sin garturlres, errores HTTP
  await withNet(() => okHtml('<html><head><title>Antes de ir a Google</title></head></html>'), async () => { await rejects(() => resolveGoogleArticle(id), 'sin firma'); });
  await withNet(({ options }) => (options.method === 'POST' ? { status: 200, headers: {}, body: ")]}'\n\n20\n[[\"er\",null,null,null,null,400]]\n" } : okHtml(GART('SG', '1'))), async () => { await rejects(() => resolveGoogleArticle(id), 'sin garturlres'); });
  await withNet(({ options }) => (options.method === 'POST' ? { status: 429, headers: {}, body: '' } : okHtml(GART('SG', '1'))), async () => { await failsWith(resolveGoogleArticle(id), 'HTTP', 'Google limita'); });
  await withNet(() => ({ status: 429, headers: HTML_HEADERS, body: '' }), async () => { await failsWith(resolveGoogleArticle(id), 'HTTP', 'Google limita la página'); });
  // una firma con caracteres raros no se usa para armar el cuerpo de la llamada
  await withNet(({ options }) => (options.method === 'POST' ? { status: 200, headers: {}, body: GRPC('https://m.example.com/n') } : okHtml('<c-wiz data-n-a-sg="a&quot;b\\" data-n-a-ts="1">')), async (log) => {
    await rejects(() => resolveGoogleArticle(id), 'firma con caracteres raros'); is(log.reqs.length, 1, 'no se llegó a hacer el POST');
  });
});

async function rejects(fn, msg) { checks++; let threw = false; try { await fn(); } catch (e) { threw = true; } assert.ok(threw, 'debía fallar: ' + msg); }

test('Google: lectura de la respuesta de batchexecute', () => {
  is(parseGartUrl(GRPC('https://www.eleconomista.com.mx/empresas/nota.html')), 'https://www.eleconomista.com.mx/empresas/nota.html');
  is(parseGartUrl(GRPC('http://viejo.example.com/n')), 'https://viejo.example.com/n', 'http sube a https');
  for (const bad of [GRPC('javascript:alert(1)'), GRPC('ftp://x.example.com/'), GRPC('https://u:p@x.example.com/'), GRPC(''), '', null, undefined, 'basura', ")]}'\n\n[[", "[[\"wrb.fr\",\"Fbv4je\",\"no es json\"]]\n",
    '[["wrb.fr","Fbv4je","[\\"otra\\",\\"https://x.example.com/\\"]"]]\n', '[["wrb.fr","Fbv4je",null]]\n', '[7,null,"x"]\n', '[["wrb.fr","Fbv4je","[\\"garturlres\\"]"]]\n']) {
    let threw = false;
    try { parseGartUrl(bad); } catch (e) { threw = true; }
    ok(threw, 'debe fallar: ' + String(bad).slice(0, 60));
  }
  // la fila buena puede venir después de otras
  is(parseGartUrl('[["di",3],["wrb.fr","X","[1]"],["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://b.example.com/\\"]"]]\n'), 'https://b.example.com/');
});

test('fetchPageHead: solo hasta </head> y solo html', async () => {
  const head = '<html><head><meta property="og:image" content="https://c.example.com/a.jpg"></head><body>';
  await withNet(() => okHtml(chunked(head + 'a'.repeat(3e6))), async () => {
    const r = await fetchPageHead('https://noticias.example.com/n');
    is(r.stop, 'until'); ok(r.bytes <= 32768); is(extractImage(r.text, r.url).url, 'https://c.example.com/a.jpg');
  });
  await withNet(() => ({ status: 200, headers: { 'content-type': 'image/jpeg' }, body: 'x' }), async () => { await failsWith(fetchPageHead('https://noticias.example.com/n'), 'TYPE'); });
});

// ───────────────────────────── enriquecimiento de los titulares ─────────────────────────────
/** fetch de mentira que reparte un RSS distinto por consulta: `pick(q)` devuelve el XML del tema */
function feedFetch(pick, { delay = 0 } = {}) {
  const f = async (url) => {
    f.calls.push(String(url));
    if (delay) await sleep(delay);
    const u = new URL(url);
    const body = u.host === 'trends.google.com' ? TRENDS_XML : pick(u.searchParams.get('q') || '');
    return { ok: true, status: 200, text: async () => body };
  };
  f.calls = [];
  return f;
}
const articles = (tag, count, from = 0, link = GLINK, withSource = true) => rss(Array.from({ length: count }, (_, i) => newsItem({
  title: `${tag} nota número ${from + i} lanza regalos`, source: withSource ? 'Medio ' + (i % 4) : '', at: NOW - (i + 1) * H, link: link(from + i) })));
const topicOf = (q) => (q.includes('Dr. Simi') ? 'drsimi' : q.includes('Farmacias Similares') ? 'similares' : 'sector');
// dependencias de imágenes falsas: cada nota n se resuelve a medio-n.example.com y su página trae og:image img.example.com/n.jpg
function imgDeps({ delay = 0, failResolve = () => false, failPage = () => false, pageCode = 'HTTP', imageOf = (n) => 'https://img.example.com/' + n + '.jpg', html } = {}) {
  const d = { resolveCalls: [], pageCalls: [], active: 0, maxActive: 0 };
  d.resolve = async (id) => {
    d.resolveCalls.push(id); d.active++; d.maxActive = Math.max(d.maxActive, d.active);
    try { if (delay) await sleep(delay); if (failResolve(id)) throw new Error('Google no resolvió ' + id); return 'https://medio-' + Number(id.slice(-8)) + '.example.com/nota/' + Number(id.slice(-8)); }
    finally { d.active--; }
  };
  d.page = async (url) => {
    d.pageCalls.push(url);
    if (failPage(url)) throw Object.assign(new Error(pageCode === 'TIMEOUT' ? 'plazo agotado' : 'HTTP 403'), { code: pageCode });
    const n = Number(url.split('/').pop());
    return { text: html ? html(n) : PAGE('<meta property="og:image" content="' + imageOf(n) + '"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'), url };
  };
  return d;
}
const allHeadlines = (d) => d.topics.flatMap((t) => t.headlines);

test('imágenes: tope de 12 notas por tema, cada titular nace con image:null y las del final se quedan sin buscar', async () => {
  clearCache();
  const deps = imgDeps();
  const f = feedFetch((q) => articles(topicOf(q), 20, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps } });
  eq(validateContract(d), []);
  is(deps.resolveCalls.length, 36, '12 por tema × 3 temas'); is(deps.pageCalls.length, 36);
  for (const t of d.topics) {
    is(t.headlines.length, 20);
    t.headlines.forEach((h, i) => {
      if (i < 12) { ok(h.image && h.canonical, 'la nota ' + i + ' de ' + t.id + ' tiene imagen'); is(h.image.source, 'og'); is(h.image.width, 1200); is(h.image.height, 630); is(h.image.credit, null); }
      else { is(h.image, null, 'la nota ' + i + ' no se busca'); is(h.canonical, null); }
    });
  }
  is(d.sources.images, 'ok'); eq(Object.keys(d.imagesMeta), ['enriched', 'total', 'ms']);
  is(d.imagesMeta.enriched, 36); is(d.imagesMeta.total, 36); ok(d.imagesMeta.ms >= 0 && d.imagesMeta.ms < 2000);
  const h = d.topics[0].headlines[0];
  is(h.canonical, 'https://medio-0.example.com/nota/0'); is(h.image.url, 'https://img.example.com/0.jpg'); is(h.host, 'example.com', 'el host sale de <source url>');
  // del feed viene el dominio aunque no haya imagen
  ok(d.topics.every((t) => t.headlines.every((x) => x.host === 'example.com')));
});

test('imágenes: la misma nota en varios temas se busca una sola vez y se aplica a todos', async () => {
  clearCache();
  const deps = imgDeps();
  const xml = articles('Compartida', 12);
  const d = await getSentiment({ now: NOW, fetchImpl: feedFetch(() => xml), images: { deps } });
  is(deps.resolveCalls.length, 12, 'ids únicos, no 36'); eq(new Set(deps.resolveCalls).size, 12);
  ok(d.topics.every((t) => t.headlines.every((h) => h.image && h.image.url === 'https://img.example.com/' + Number(h.url.match(/(\d{8})\?/)[1]) + '.jpg')));
  is(d.imagesMeta.total, 36); is(d.imagesMeta.enriched, 36, 'cuentan los titulares, no las notas únicas');
  eq(validateContract(d), []);
});

test('imágenes: 12 trabajadores como máximo y las notas más nuevas primero', async () => {
  clearCache();
  const deps = imgDeps({ delay: 25 });
  const f = feedFetch((q) => articles(topicOf(q), 12, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  await getSentiment({ now: NOW, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 36); is(deps.maxActive, 12, 'nunca más de 12 a la vez, y se llegó a 12');
  // con un solo trabajador el orden es el de recencia entre los tres temas (cada tema trae notas de hace 1 h, 2 h, 3 h...)
  clearCache();
  const solo = imgDeps();
  await getSentiment({ now: NOW, fetchImpl: f, images: { deps: solo, workers: 1 } });
  const hoursAgo = solo.resolveCalls.map((id) => (Number(id.slice(-8)) % 100) + 1);
  eq(hoursAgo, [...hoursAgo].sort((a, b) => a - b), 'de la más nueva a la más vieja');
  is(solo.maxActive, 1);
  clearCache();
  const gate = imgDeps({ delay: 20 });                                                   // dos consultas a la vez comparten los mismos 12 trabajadores
  await Promise.all([getSentiment({ now: NOW, fetchImpl: f, images: { deps: gate } }), getSentiment({ q: 'Simipops', now: NOW, fetchImpl: feedFetch(() => articles('Q', 12, 500)), images: { deps: gate } })]);
  ok(gate.maxActive <= 12, 'compartidos: ' + gate.maxActive);
});

test('imágenes: una imagen repetida en 3 o más notas es la genérica del sitio y se descarta (con 2 se queda)', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 6, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  // notas 0..2 del tema 1 comparten imagen (3 → fuera); 3 y 4 la comparten (2 → se quedan)
  const generic = 'https://img.example.com/genérica.jpg';
  const deps = imgDeps({ imageOf: (n) => (n >= 0 && n <= 2 ? generic : n === 3 || n === 4 ? 'https://img.example.com/par.jpg' : 'https://img.example.com/' + n + '.jpg') });
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps } });
  const [a] = d.topics;
  for (let i = 0; i <= 2; i++) { is(a.headlines[i].image, null, 'genérica en la nota ' + i); ok(a.headlines[i].canonical, 'pero el enlace real sí se conserva'); }
  for (const i of [3, 4]) is(a.headlines[i].image.url, 'https://img.example.com/par.jpg');
  ok(a.headlines[5].image);
  eq(validateContract(d), []);
  is(d.imagesMeta.enriched, allHeadlines(d).filter((h) => h.image).length);
});

test('imágenes: cualquier fallo deja image:null y la respuesta sigue válida (nunca lanza)', async () => {
  const f = feedFetch((q) => articles(topicOf(q), 4, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const run = async (deps, opts = {}) => { clearCache(); const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps, articleMs: 200, ...opts } }); eq(validateContract(d), []); return d; };
  const noImg = (d) => ok(allHeadlines(d).every((h) => h.image === null));
  // la página falla (403): sin imagen pero con enlace real; el resolver bien → sources ok
  let d = await run(imgDeps({ failPage: () => true })); noImg(d); ok(allHeadlines(d).every((h) => h.canonical)); is(d.sources.images, 'ok'); is(d.imagesMeta.enriched, 0); is(d.imagesMeta.total, 12);
  // la página sin metadatos, con puros logos, con HTML roto
  d = await run(imgDeps({ html: () => PAGE('<meta property="og:image" content="https://c.example.com/logo.svg">') })); noImg(d);
  d = await run(imgDeps({ html: () => '<<<<>>>>' })); noImg(d);
  d = await run(imgDeps({ html: () => '' })); noImg(d);
  // el resolver lanza para algunas: esas quedan sin nada, las demás con imagen
  d = await run(imgDeps({ failResolve: (id) => Number(id.slice(-8)) % 2 === 0 }));
  ok(allHeadlines(d).some((h) => h.image) && allHeadlines(d).some((h) => !h.image && !h.canonical)); is(d.sources.images, 'ok', 'fallan pocas: no es "Google cambió"');
  // dependencias que devuelven basura o lanzan de forma síncrona
  for (const bad of [undefined, null, 42, {}, { text: 42 }, { text: null }, [], 'sí']) { d = await run({ resolve: async () => 'https://m.example.com/n', page: async () => bad }); noImg(d); }
  for (const bad of [undefined, null, 42, '', 'javascript:alert(1)', 'ftp://m.example.com/', {}]) { d = await run({ resolve: async () => bad, page: async () => { throw new Error('no debía llegar'); } }); noImg(d); ok(allHeadlines(d).every((h) => h.canonical === null)); }
  d = await run({ resolve: () => { throw new Error('síncrono'); }, page: () => { throw new Error('síncrono'); } }); noImg(d);
  d = await run({ resolve: async () => 'https://m.example.com/n', page: () => { throw new Error('síncrono'); } }); noImg(d); ok(allHeadlines(d).every((h) => h.canonical));
  // lanzar un objeto que no es Error tampoco rompe
  d = await run({ resolve: async () => { throw 'texto'; }, page: async () => { throw null; } }); noImg(d);
  // sin dependencias reales ni fake: fallo en la configuración → no truena
  clearCache();
  d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: { resolve: 'no soy función', page: 7 } } }); eq(validateContract(d), []); noImg(d);
});

test('imágenes: si el paso de Google falla en todo, sources.images es error y se reintenta pronto (2 min, no 15)', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 1, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const dead = imgDeps({ failResolve: () => true });
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: dead } });
  is(d.sources.images, 'error'); is(d.imagesMeta.enriched, 0); is(d.imagesMeta.total, 3); eq(validateContract(d), []);
  const callsBefore = f.calls.length;
  await getSentiment({ now: NOW + 1 * MIN, fetchImpl: f, images: { deps: dead } }); is(f.calls.length, callsBefore, 'a 1 minuto sale de la caché');
  const back = imgDeps();
  const d2 = await getSentiment({ now: NOW + 3 * MIN, fetchImpl: f, images: { deps: back } });
  is(f.calls.length, callsBefore + 4, 'a 3 minutos pide de nuevo: lo incompleto vive 2 minutos');
  is(back.resolveCalls.length, 0, 'pero el fallo del paso de Google se recuerda 5 minutos: no se vuelve a pedir todavía');
  is(d2.sources.images, 'error', 'mientras se recuerda el fallo sigue marcado: no se anuncia un "ok" sin fotos');
  const d3 = await getSentiment({ now: NOW + 6 * MIN + 1, fetchImpl: f, images: { deps: back } });
  is(back.resolveCalls.length, 3, 'pasados 5 minutos se vuelve a pedir'); is(d3.sources.images, 'ok'); is(d3.imagesMeta.enriched, 3);
  clearCache();
  const full = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: imgDeps() } });
  is(full.sources.images, 'ok');
  const c0 = f.calls.length;
  await getSentiment({ now: NOW + 14 * MIN, fetchImpl: f, images: { deps: imgDeps() } }); is(f.calls.length, c0, 'con todo bien se guarda 15 minutos');
});

test('imágenes: caché por nota (24 h con imagen, 30 min sin ella, 5 min si falla Google) y lo reciente no se vuelve a pedir', async () => {
  clearCache();
  // 2 notas por tema: la 0 tiene imagen, la 1 la página da 403
  const f = feedFetch((q) => articles(topicOf(q), 2, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const mk = () => imgDeps({ failPage: (url) => Number(url.split('/').pop()) % 100 === 1 });
  let deps = mk();
  const first = await getSentiment({ now: NOW, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 6); is(imageCacheSize(), 6);
  is(first.imagesMeta.enriched, 3);
  // 16 min después el JSON se rearma (15 min de caché), pero NINGUNA nota se vuelve a buscar
  deps = mk();
  const second = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 0, 'la caché por nota: con imagen 24 h y sin imagen 30 min');
  eq(allHeadlines(second).map((h) => h.image), allHeadlines(first).map((h) => h.image)); is(second.imagesMeta.enriched, 3);
  is(second.generatedAt, new Date(NOW + 16 * MIN).toISOString());
  // a los 31 min las que no tenían imagen se reintentan; las que sí, no
  deps = mk();
  await getSentiment({ now: NOW + 31 * MIN, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 3, 'solo las 3 sin imagen'); ok(deps.resolveCalls.every((id) => Number(id.slice(-8)) % 100 === 1));
  // a las 25 h todo vence
  deps = mk();
  await getSentiment({ now: NOW + 25 * 60 * MIN, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 6, 'pasadas 24 h se vuelve a pedir todo');
});

test('imágenes: si la página del medio agota el plazo (Google gastó casi todo) la nota se reintenta a los 5 min, no a los 30', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 2, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  let deps = imgDeps({ failPage: () => true, pageCode: 'TIMEOUT' });
  const first = await getSentiment({ now: NOW, fetchImpl: f, images: { deps } });
  is(first.sources.images, 'ok', 'la lentitud de la página no es un fallo del paso de Google'); is(first.imagesMeta.enriched, 0); ok(allHeadlines(first).every((h) => h.canonical && h.image === null));
  deps = imgDeps();
  const second = await getSentiment({ now: NOW + 16 * MIN, fetchImpl: f, images: { deps } });
  is(deps.resolveCalls.length, 6, 'a los 16 min (la respuesta se rearma) se vuelven a pedir: la entrada por nota duró 5 min'); is(second.imagesMeta.enriched, 6);
  // control: un 403 de verdad (el WAF del medio) sí se recuerda 30 min
  clearCache();
  const waf = imgDeps({ failPage: () => true });
  await getSentiment({ now: NOW, fetchImpl: f, images: { deps: waf } });
  const after = imgDeps();
  await getSentiment({ now: NOW + 16 * MIN, fetchImpl: f, images: { deps: after } });
  is(after.resolveCalls.length, 0, 'un 403 sigue recordándose 30 min');
});

test('imágenes: la caché por nota es LRU de 500 y lo que se usa seguido no se expulsa', async () => {
  clearCache();
  const deps = imgDeps();
  const at = (i) => NOW + i * 15e3;                                                       // una consulta nueva cada 15 s: dentro del límite por minuto
  const q = (i) => getSentiment({ q: 'tema ' + i, now: at(i), fetchImpl: feedFetch(() => articles('Q' + i, 12, i * 12)), images: { deps } });
  for (let i = 0; i < 45; i++) await q(i);                                                // 45 × 12 = 540 notas distintas
  is(deps.resolveCalls.length, 540); is(imageCacheSize(), 500, 'tope de 500');
  // las más viejas se soltaron y las últimas siguen
  deps.resolveCalls.length = 0;
  await getSentiment({ q: 'tema 44', now: at(44) + 60 * MIN, fetchImpl: feedFetch(() => articles('Q44', 12, 44 * 12)), images: { deps } });
  is(deps.resolveCalls.length, 0, 'las últimas siguen en caché');
  await getSentiment({ q: 'tema 0', now: at(44) + 60 * MIN, fetchImpl: feedFetch(() => articles('Q0', 12, 0)), images: { deps } });
  is(deps.resolveCalls.length, 12, 'las primeras 12 ya no estaban');
});

test('imágenes: el plazo manda (lo que no alcanzó va sin imagen, no se cachea como fallo y se completa en la siguiente)', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 2, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const deps = imgDeps({ delay: 60 });
  const t0 = Date.now();
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps, workers: 2, budgetMs: 100 } });
  const took = Date.now() - t0;
  ok(took < 500, 'respondió en ' + took + ' ms con plazo de 100');
  is(d.sources.images, 'partial'); eq(validateContract(d), []);
  ok(d.imagesMeta.enriched < 6 && d.imagesMeta.enriched >= 1, 'enriched ' + d.imagesMeta.enriched); is(d.imagesMeta.total, 6);
  ok(d.imagesMeta.ms >= 90 && d.imagesMeta.ms < 400, 'ms ' + d.imagesMeta.ms);
  await sleep(250);                                                                       // los que ya iban en camino terminan y dejan su resultado en la caché
  ok(imageCacheSize() > 0 && imageCacheSize() < 6, 'solo se cachearon las notas que se alcanzaron a pedir (' + imageCacheSize() + '), no las del final como fallo');
  const started = deps.resolveCalls.length;
  ok(started < 6, 'las notas que no tuvieron turno ni se pidieron (' + started + ')');
  // lo incompleto vive 2 minutos: a los 3 se rearma, y solo se pide lo que faltaba
  const deps2 = imgDeps();
  const d2 = await getSentiment({ now: NOW + 3 * MIN, fetchImpl: f, images: { deps: deps2 } });
  is(d2.sources.images, 'ok'); is(d2.imagesMeta.enriched, 6);
  is(deps2.resolveCalls.length, 6 - started, 'solo las que no se habían pedido');
  for (const id of deps2.resolveCalls) ok(!deps.resolveCalls.includes(id));
  // una nota que se cuelga: la mata el plazo por nota, no el global; y cuenta como fallo del paso de Google (se recuerda 5 min)
  clearCache();
  const hang = { resolve: () => new Promise(() => {}), page: async () => { throw new Error('no debía llegar'); } };
  const t1 = Date.now();
  const dh = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: hang, articleMs: 60 } });
  ok(Date.now() - t1 < 1500); is(dh.sources.images, 'error'); is(imageCacheSize(), 6); eq(validateContract(dh), []);
});

test('imágenes: presupuesto de la petición (RSS lento deja poco plazo) y apagado con images:false', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 2, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]), { delay: 60 });
  const deps = imgDeps();
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps, requestBudgetMs: 100 } });   // el RSS ya gastó ~60 ms de 100: quedan menos de 600
  is(d.sources.images, 'skipped'); is(deps.resolveCalls.length, 0); eq(d.imagesMeta, { enriched: 0, total: 0, ms: 0 }); eq(validateContract(d), []);
  ok(allHeadlines(d).every((h) => h.image === null));
  clearCache();
  const off = imgDeps();
  const d2 = await getSentiment({ now: NOW, fetchImpl: f, images: false });
  is(d2.sources.images, 'skipped'); is(off.resolveCalls.length, 0);
  // con un fetchImpl de pruebas y sin pedirlo, las imágenes se omiten (no hay red real en las pruebas)
  clearCache();
  const d3 = await getSentiment({ now: NOW, fetchImpl: f }); is(d3.sources.images, 'skipped');
  // sin notas de Google (todo vacío) tampoco hay nada que hacer
  clearCache();
  const d4 = await getSentiment({ now: NOW, fetchImpl: feedFetch(() => articles('X', 3, 0, (n) => 'javascript:alert(' + n + ')')), images: { deps } });
  is(d4.sources.images, 'skipped'); is(deps.resolveCalls.length, 0);
});

test('imágenes: cortacircuitos del paso de Google (5 fallos seguidos lo apagan 5 minutos)', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 12, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const dead = imgDeps({ failResolve: () => true });
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: dead, workers: 1 } });
  is(dead.resolveCalls.length, 5, 'al quinto fallo seguido se corta'); ok(breakerState().openUntil > NOW);
  is(d.sources.images, 'error'); eq(validateContract(d), []); ok(allHeadlines(d).every((h) => h.image === null));
  // abierto: ni se intenta (y el feed sigue igual, solo sin fotos)
  const next = imgDeps();
  const d2 = await getSentiment({ now: NOW + 3 * MIN, fetchImpl: f, images: { deps: next, workers: 1 } });
  is(next.resolveCalls.length, 0, 'cortacircuito abierto'); is(d2.sources.images, 'skipped'); eq(validateContract(d2), []);
  ok(d2.topics.every((t) => t.n > 0), 'los titulares siguen');
  // pasados los 5 minutos se prueba otra vez y, si funciona, vuelve todo
  const back = imgDeps();
  const d3 = await getSentiment({ now: NOW + 8 * MIN, fetchImpl: f, images: { deps: back } });
  is(d3.sources.images, 'ok'); ok(back.resolveCalls.length > 0); is(breakerState().fails, 0); is(breakerState().openUntil > NOW + 8 * MIN, false);
  // un éxito en medio reinicia la cuenta: 4 fallos + éxito + 4 fallos no abre
  clearCache();
  let n = 0;
  const flaky = imgDeps({ failResolve: () => ++n % 5 !== 0 });
  const g = (qq, k) => getSentiment({ q: qq, now: NOW + k * 15e3, fetchImpl: feedFetch(() => articles('F' + k, 12, 900 + k * 12)), images: { deps: flaky, workers: 1 } });
  await g('flaky a', 0);
  is(flaky.resolveCalls.length, 12, 'un éxito cada 5 intentos nunca llega a 5 fallos seguidos'); is(breakerState().openUntil, 0);
});

test('imágenes: los tiempos agotados no abren el cortacircuitos (red lenta no es Google cambiado)', async () => {
  clearCache();
  const f = feedFetch((q) => articles(topicOf(q), 12, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)]));
  const slow = { resolveCalls: 0, resolve: () => { slow.resolveCalls++; return new Promise(() => {}); }, page: async () => { throw new Error('no debía llegar'); } };
  const d = await getSentiment({ now: NOW, fetchImpl: f, images: { deps: slow, articleMs: 30 } });
  is(slow.resolveCalls, 36, 'se intentaron las 36 aunque todas agotaron su plazo'); is(breakerState().openUntil, 0); is(breakerState().fails, 0);
  is(d.sources.images, 'error', 'pero se anuncia que Google no respondió'); eq(validateContract(d), []);
  // los fallos de verdad (HTTP, formato) sí cuentan: ya está probado arriba con 5 seguidos
});

test('imágenes: el tema libre ?q= se enriquece con los mismos topes', async () => {
  clearCache();
  const deps = imgDeps();
  const d = await getSentiment({ q: 'Simipops', now: NOW, fetchImpl: feedFetch(() => articles('Q', 20)), images: { deps } });
  eq(validateContract(d, { custom: true }), []);
  is(deps.resolveCalls.length, 12, 'tope de 12 notas');
  const h = d.topics[0].headlines;
  ok(h.slice(0, 12).every((x) => x.image && x.canonical)); ok(h.slice(12).every((x) => x.image === null));
  is(d.sources.images, 'ok'); is(d.imagesMeta.total, 12); is(d.imagesMeta.enriched, 12); is(d.trends, null);
});

test('imágenes: un titular sin <source url> toma el host del enlace real; un enlace directo (no de Google) se pide tal cual', async () => {
  clearCache();
  const deps = imgDeps();
  const d = await getSentiment({ now: NOW, fetchImpl: feedFetch((q) => articles(topicOf(q), 2, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)], GLINK, false)), images: { deps } });
  const h = d.topics[0].headlines[0];
  is(h.host, 'medio-0.example.com'); is(h.canonical, 'https://medio-0.example.com/nota/0');
  // enlace directo: no hay paso de Google, se lee la página con ese enlace
  clearCache();
  const direct = imgDeps();
  const dd = await getSentiment({ now: NOW, fetchImpl: feedFetch((q) => articles(topicOf(q), 1, { drsimi: 0, similares: 100, sector: 200 }[topicOf(q)], (n) => 'http://directo.example.com/nota/' + n, false)), images: { deps: direct } });
  is(direct.resolveCalls.length, 0); is(direct.pageCalls[0], 'http://directo.example.com/nota/0', 'la página se pide con el enlace original');
  is(dd.topics[0].headlines[0].canonical, 'https://directo.example.com/nota/0', 'y el enlace "real" sube a https'); is(dd.topics[0].headlines[0].host, 'directo.example.com');
  ok(dd.topics[0].headlines[0].image);
});

test('imágenes: de punta a punta con el pipeline real (resolver + safeGet + extracción) sobre un transporte falso', async () => {
  clearCache();
  const REAL = (n) => 'https://medio' + n + '.example.com/2026/nota-' + n;
  const table = { ...DNS, 'medio7.example.com': [{ address: '10.0.0.9', family: 4 }] };
  const handler = ({ options, body, host }) => {
    if (host === 'news.google.com') {
      if (options.method === 'POST') {
        const id = JSON.parse(JSON.parse(decodeURIComponent(body.slice(6)))[0][0][1])[2];
        return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: GRPC(REAL(Number(id.slice(-8)))) };
      }
      return okHtml(chunked(zlib.gzipSync(GART('SIG-' + options.path.length, '1793053882', 200e3))), { 'content-encoding': 'gzip' });
    }
    const n = Number(/^medio(\d+)/.exec(host)?.[1] ?? 0);
    const og = (u) => okHtml(PAGE('<meta property="og:image" content="' + u + '"><meta property="og:image:width" content="1280">'));
    switch (n) {
      case 1: return og('https://fotos.example.com/uno.jpg');
      case 2: return { status: 403, headers: HTML_HEADERS, body: 'Forbidden' };
      case 3: return { status: 301, headers: { location: 'https://otro.example.com/final' }, body: '' };
      case 4: return { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' }, body: '' };
      case 5: return 'hang';
      case 6: return okHtml(PAGE('<meta property="og:image" content="https://c.example.com/logo.svg">' + ld({ '@type': 'Organization', image: 'https://c.example.com/org.jpg' })));
      case 7: return og('https://fotos.example.com/nunca.jpg');
      case 8: return { status: 200, headers: { 'content-type': 'image/png' }, body: 'PNG' };
      case 9: return okHtml(chunked(zlib.brotliCompressSync(Buffer.from(PAGE('<meta name="twitter:image" content="/img/nueve.jpg">') + 'z'.repeat(500e3)))), { 'content-encoding': 'br' });
      default: return host === 'otro.example.com' ? og('//fotos.example.com/tres.jpg') : { status: 404, headers: HTML_HEADERS, body: '' };
    }
  };
  const f = feedFetch((q) => (topicOf(q) === 'drsimi' ? articles('Real', 9, 1, GLINK, true) : articles('Vacío', 0)));
  // las notas se numeran 1..9 desde la más nueva; GLINK(n) → id con n al final
  await withNet(handler, async (log) => {
    const d = await getSentiment({ now: NOW, fetchImpl: f, images: { articleMs: 400, budgetMs: 3000 } });
    eq(validateContract(d), []);
    const byN = (n) => d.topics[0].headlines.find((h) => h.url.includes(GID(n)));
    is(byN(1).image.url, 'https://fotos.example.com/uno.jpg'); is(byN(1).image.width, 1280); is(byN(1).canonical, REAL(1) + '');
    is(byN(2).image, null); is(byN(2).canonical, REAL(2), 'con 403 queda el enlace real');
    is(byN(3).image.url, 'https://fotos.example.com/tres.jpg', 'se siguió la redirección y la imagen relativa al protocolo se completó'); is(byN(3).canonical, REAL(3), 'canonical es el enlace de Google resuelto, no el destino de la redirección');
    is(byN(4).image, null, 'la redirección a 169.254.169.254 se cortó'); is(byN(4).canonical, REAL(4));
    is(byN(5).image, null, 'la nota que se cuelga se corta por plazo');
    is(byN(6).image, null, 'solo logo svg y la imagen de una Organization');
    is(byN(7).image, null, 'el host que resuelve a 10.0.0.9 se bloqueó'); is(byN(7).canonical, REAL(7));
    is(byN(8).image, null, 'una respuesta image/png no es HTML');
    is(byN(9).image.url, 'https://medio9.example.com/img/nueve.jpg', 'brotli + twitter:image relativa'); is(byN(9).image.source, 'twitter');
    is(d.sources.images, 'ok', 'los fallos son de las páginas, no de Google'); is(d.imagesMeta.enriched, 3); is(d.imagesMeta.total, 9);
    for (const r of log.reqs) { ok(['news.google.com', ...Object.keys(table).filter((k) => k !== 'news.google.com'), 'medio1.example.com', 'medio2.example.com', 'medio3.example.com', 'medio4.example.com', 'medio5.example.com', 'medio6.example.com', 'medio7.example.com', 'medio8.example.com', 'medio9.example.com'].includes(r.options.hostname)); ok(r.options.hostname !== '169.254.169.254'); }
    ok(!log.dns.includes('169.254.169.254'), 'no se resolvió ni se pidió el destino interno');
  }, table);
});

test('imágenes: se alcanzan a ver los campos nuevos en el contrato (Trend.news image/host, Headline image/host/canonical)', async () => {
  clearCache();
  const d = await getSentiment({ now: NOW, fetchImpl: fakeFetch() });
  for (const t of d.trends.items) for (const n of t.news) { ok(n.image === null || n.image.startsWith('https://')); ok(n.host === null || isHost(n.host)); }
  const dengue = d.trends.items[0].news;
  eq(dengue.map((n) => n.image), ['https://img.test/p.jpg', 'https://img.test/p.jpg', 'https://img.test/p.jpg']);
  eq(dengue.map((n) => n.host), ['a.test', 'a.test', 'a.test']);
  is(d.trends.items[0].picture, 'https://img.test/pic.jpg', 'picture queda igual');
  for (const h of allHeadlines(d)) { is(h.image, null); is(h.canonical, null); ok(h.host === null || isHost(h.host)); }
  is(d.version, 1, 'la versión del contrato sigue en 1');
  // una miniatura con http sube a https; con esquema raro o de fuera de tamaño queda en null
  const mk = (pic) => parseTrendsRss('<rss><channel><item><title>t</title><ht:news_item><ht:news_item_title>n</ht:news_item_title><ht:news_item_url>https://www.Medio.mx/x</ht:news_item_url><ht:news_item_picture>' + pic + '</ht:news_item_picture></ht:news_item></item></channel></rss>', NOW)[0].news[0];
  is(mk('http://i.example.com/p.jpg').image, 'https://i.example.com/p.jpg'); is(mk('javascript:alert(1)').image, null); is(mk('').image, null); is(mk('https://i.example.com/' + 'a'.repeat(2100)).image, null);
  is(mk('https://i.example.com/p.jpg').host, 'medio.mx');
  is(parseTrendsRss('<rss><channel><item><title>t</title><ht:news_item><ht:news_item_title>n</ht:news_item_title></ht:news_item></item></channel></rss>', NOW)[0].news[0].host, null);
  // <source url> del feed → host del titular
  const it = parseNewsRss(rss(['<item><title>T - M</title><link>https://news.google.com/rss/articles/abc</link><pubDate>' + rfc(NOW) + '</pubDate><source url="https://www.Sitio.com.mx/portada">M</source></item>',
    '<item><title>U - M</title><pubDate>' + rfc(NOW) + '</pubDate><source url="javascript:x">M</source></item>', '<item><title>V - M</title><pubDate>' + rfc(NOW) + '</pubDate><source>M</source></item>']));
  eq(it.map((x) => x.host), ['sitio.com.mx', null, null]);
});

// ── helper de topic suelto
function validateContractTopic(t) { const e = []; validateTopic(t, 'topic', (m) => e.push(m)); return e; }

// ───────────────────────────── en vivo (--live) ─────────────────────────────
if (LIVE) {
  let liveHeadlines = [];
  test('EN VIVO: Google Noticias y Tendencias, forma del contrato, con imágenes (tasa mínima: 3 notas por tema)', async () => {
    clearCache();
    const t0 = Date.now();
    // solo 3 notas por tema (9 en total) pasan por el paso de Google y por la página del medio
    const d = await getSentiment({ noCache: true, images: { perTopic: 3 } });
    const t1 = Date.now();
    ok(d, 'Google no respondió (¿sin red?)');
    const errs = validateContract(d);
    eq(errs, []);
    eq({ news: d.sources.news, trends: d.sources.trends }, { news: 'ok', trends: 'ok' });
    ok(['ok', 'partial'].includes(d.sources.images), 'sources.images = ' + d.sources.images + ' (¿Google cambió la llamada interna o bloqueó la IP?)');
    ok(d.imagesMeta.total > 0 && d.imagesMeta.total <= 9, 'imagesMeta.total = ' + d.imagesMeta.total);
    ok(d.imagesMeta.enriched >= 1, 'ninguna de las ' + d.imagesMeta.total + ' notas trajo imagen');
    ok(allHeadlines(d).filter((h) => h.canonical).every((h) => !/news\.google\.com/.test(h.canonical)), 'canonical debe ser la URL del medio, no la de Google');
    ok(d.topics[0].n > 0 && d.topics[1].n > 0, 'Dr. Simi y Farmacias Similares deben tener titulares');
    ok(d.trends.items.length > 0);
    ok(d.trends.items.some((x) => x.news.some((n) => n.image && n.host)), 'las tendencias traen miniatura y dominio por nota');
    liveHeadlines = d.topics[0].headlines.concat(d.topics[1].headlines).filter((h) => /news\.google\.com\/rss\/articles\//.test(h.url)).slice(0, 3);
    const hot = await getSentiment({ noCache: true, images: { perTopic: 3 } });          // la caché por nota ya tiene las 9: solo se vuelve a bajar el RSS
    eq(validateContract(hot), []); is(hot.imagesMeta.enriched, d.imagesMeta.enriched, 'en caliente salen las mismas imágenes');
    const tops = d.topics.map((t) => `${t.id}: n=${t.n} score=${t.score} (${t.mood}) dominante=${t.dominant}`).join('\n    ');
    console.log(`    en vivo (${t1 - t0} ms; en caliente ${Date.now() - t1} ms)\n    ${tops}\n    tendencias: ${d.trends.items.length} (${d.trends.items.filter((x) => x.related).length} relacionadas)`
      + `\n    imágenes: ${d.imagesMeta.enriched}/${d.imagesMeta.total} con foto (sources.images = ${d.sources.images}, enriquecimiento ${d.imagesMeta.ms} ms)`);
  });
  test('EN VIVO: resolver el enlace de Google y leer la imagen de 3 notas reales (con pausa entre notas)', async () => {
    ok(liveHeadlines.length >= 2, 'faltan notas del paso anterior');
    let resolved = 0, withImage = 0;
    for (const h of liveHeadlines) {
      let line = '    ' + (h.source || '?').slice(0, 24).padEnd(24) + ' → ';
      try {
        const real = await resolveGoogleArticle(h.url.match(/articles\/([A-Za-z0-9_-]+)/)[1]);
        ok(isHttps(real) && !/google\./.test(new URL(real).host), 'URL resuelta inválida: ' + real);
        resolved++;
        line += new URL(real).host;
        try {
          const page = await fetchPageHead(real);
          const img = extractImage(page.text, page.url);
          if (img) { ok(isHttps(img.url)); withImage++; line += '  imagen ' + img.source + (img.width ? ' ' + img.width + 'x' + img.height : '') + ' ' + img.url.slice(0, 60); } else line += '  (sin imagen)';
        } catch (e) { line += '  (página: ' + e.code + ')'; }
      } catch (e) { line += 'FALLÓ ' + e.message; }
      console.log(line);
      await sleep(400);
    }
    ok(resolved >= 2, 'solo se resolvieron ' + resolved + ' de ' + liveHeadlines.length + ' enlaces de Google');
    ok(withImage >= 1, 'ninguna de las notas trajo imagen');
  });
  test('EN VIVO: consulta libre', async () => {
    const d = await getSentiment({ q: 'Simipops', noCache: true, images: { perTopic: 2 } });
    ok(d);
    eq(validateContract(d, { custom: true }), []);
    console.log(`    ?q=Simipops: n=${d.topics[0].n} score=${d.topics[0].score}, imágenes ${d.imagesMeta.enriched}/${d.imagesMeta.total} (${d.sources.images})`);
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
