/**
 * Pruebas de la app de red social de Sentiment (Node plano, sin DOM ni dependencias): validacion de URLs e imagenes, modelo del feed
 * (publicaciones, top, pulso, historias, emociones), arte de respaldo, elementos enfocables en orden, eleccion del elemento enfocado,
 * estabilidad de 250 ms, easing, velocidad y alineacion del scroll. El dibujo (sentiment-feed.js createFeed) se prueba en el navegador.
 * Uso: node scripts/check-sentiment-feed.mjs      (sale con codigo 1 si algo falla)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = (f) => import(pathToFileURL(path.join(root, 'web', f)).href);
const D = await imp('sentiment-data.js');
const F = await imp('sentiment-feed.js');
const demo = JSON.parse(fs.readFileSync(path.join(root, 'web', 'map', 'sentimiento-demo.json'), 'utf8'));
const NOW = Date.parse('2026-10-26T20:00:00Z');
const clone = (o) => JSON.parse(JSON.stringify(o));
/** El demo actual ya trae imagen, host y canonical (paquete A); esta copia es el contrato VIEJO: sin ninguno de esos campos. */
const legacy = (() => {
  const d = clone(demo);
  for (const t of d.topics) for (const h of t.headlines) { delete h.image; delete h.host; delete h.canonical; }
  for (const x of d.trends.items) for (const n of x.news || []) { delete n.image; delete n.host; }
  return d;
})();

// ───────────────────────────── mini arnes ─────────────────────────────
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
let failures = 0, checks = 0;
const eq = (...a) => { checks++; assert.deepStrictEqual(...a); };
const ok = (...a) => { checks++; assert.ok(...a); };
const is = (...a) => { checks++; assert.strictEqual(...a); };
const near = (a, b, tol, m) => { checks++; assert.ok(Math.abs(a - b) <= tol, (m || '') + ` ${a} vs ${b}`); };
const HEX = /^#[0-9a-f]{6}$/;

// ───────────────────────────── URLs de fuera ─────────────────────────────
test('safeUrl: solo https de un medio publico', () => {
  is(D.safeUrl('https://www.excelsior.com.mx/nota?a=1#x'), 'https://www.excelsior.com.mx/nota?a=1#x');
  is(D.safeUrl('https://imagenes.excelsior.com.mx/files/og_thumbnail/uploads/2026/10/24/6adcb4ba5b14e.jpeg').startsWith('https://imagenes.'), true);
  for (const bad of [
    'http://excelsior.com.mx/', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'file:///etc/passwd', 'ftp://x.com/a', '//excelsior.com.mx/a', 'excelsior.com.mx/a',
    'https://user:pass@excelsior.com.mx/', 'https://user@excelsior.com.mx/', 'https://excelsior.com.mx:8443/a', 'https://excelsior.com.mx:443@evil.com:81/',
    'https://127.0.0.1/a', 'https://2130706433/', 'https://0x7f.1/', 'https://017700000001/', 'https://[::1]/a', 'https://[::ffff:127.0.0.1]/', 'https://10.0.0.1/', 'https://169.254.169.254/latest',
    'https://localhost/a', 'https://intranet/a', 'https://servidor.local/a', 'https://app.internal/a', 'https://excelsior.com.mx./a', 'https://exa mple.com/', '',
  ]) is(D.safeUrl(bad), '', 'debia rechazar ' + bad);
  for (const bad of [null, undefined, 42, {}, [], true]) is(D.safeUrl(bad), '');
  is(D.safeUrl('https://a.mx/' + 'x'.repeat(2000)), '', 'mas de 2000 caracteres');
  ok(D.safeUrl('https://a.mx/' + 'x'.repeat(1900)) !== '');
});
test('cleanHost, hostOf y faviconUrl', () => {
  is(D.cleanHost('www.Excelsior.com.mx'), 'excelsior.com.mx');
  is(D.cleanHost('  eje-central.com  '), 'eje-central.com');
  for (const bad of ['', 'localhost', '127.0.0.1', 'a b.com', 'x.com/path', 'http://x.com', 'x.com:80', '-x.com', null, 5, '.com', 'a..com', 'x.local']) is(D.cleanHost(bad), '', 'host ' + bad);
  is(D.cleanHost('a'.repeat(250) + '.com'), '');
  is(D.hostOf('https://www.milenio.com/politica/nota'), 'milenio.com');
  is(D.hostOf('http://milenio.com/'), '');
  is(D.faviconUrl('excelsior.com.mx'), 'https://www.google.com/s2/favicons?domain=excelsior.com.mx&sz=128');
  is(D.faviconUrl('evil.com&x=<script>'), '');
  is(D.faviconUrl(''), ''); is(D.faviconUrl(null), '');
});
test('cleanImage: objeto del contrato, texto por tolerancia y todo lo demas es null', () => {
  eq(D.cleanImage({ url: 'https://i.x.com/a.jpg', width: 1200, height: 630, source: 'og', credit: 'Foto X' }), { url: 'https://i.x.com/a.jpg', width: 1200, height: 630, source: 'og', credit: 'Foto X' });
  eq(D.cleanImage('https://i.x.com/a.jpg'), { url: 'https://i.x.com/a.jpg', width: null, height: null, source: null, credit: null });
  eq(D.cleanImage({ url: 'https://i.x.com/a.jpg', width: -5, height: 'ancho', credit: '' }), { url: 'https://i.x.com/a.jpg', width: null, height: null, source: null, credit: null });
  for (const bad of [null, undefined, {}, { url: '' }, { url: 'http://i.x.com/a.jpg' }, { url: 'javascript:1' }, 'http://x.com/a.jpg', 7, [], { url: { toString: () => 'https://x.com' } }]) is(D.cleanImage(bad), null);
  is(D.cleanImage({ url: 'https://i.x.com/a.jpg', credit: 'c'.repeat(500) }).credit.length, 120);
});
test('loadSentiment: sanea los campos nuevos (imagen, host, canonical, news[i].image) y tolera que falten', async () => {
  const d = clone(legacy);
  const [a, b, c] = d.topics[0].headlines;
  a.image = { url: 'https://i.x.com/a.jpg', width: 1200, height: 630, source: 'og', credit: null }; a.host = 'www.Excelsior.com.mx'; a.canonical = 'https://excelsior.com.mx/nota-a';
  b.image = { url: 'http://i.x.com/b.jpg' }; b.host = 'localhost'; b.canonical = 'javascript:alert(1)';
  c.image = 'https://i.x.com/c.jpg'; c.host = 7; c.canonical = 'https://u:p@x.com/';
  d.trends.items[0].news[0].image = 'https://i.x.com/n.jpg'; d.trends.items[0].news[0].host = 'clarosports.com';
  d.trends.items[1].news[0].image = 'http://i.x.com/n.jpg'; d.trends.items[1].news[0].host = '127.0.0.1';
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => d });
  try {
    const { data, live } = await D.loadSentiment();
    is(live, true);
    const [A, B, C] = data.topics[0].headlines;
    eq(A.image, { url: 'https://i.x.com/a.jpg', width: 1200, height: 630, source: 'og', credit: null });
    is(A.host, 'excelsior.com.mx'); is(A.canonical, 'https://excelsior.com.mx/nota-a');
    is(B.image, null); is(B.host, null); is(B.canonical, null);
    is(C.image.url, 'https://i.x.com/c.jpg'); is(C.host, null); is(C.canonical, null);
    is(data.topics[0].headlines[3].image, null, 'sin campo = null');
    const n0 = data.trends.items[0].news[0], n1 = data.trends.items[1].news[0];
    is(n0.image, 'https://i.x.com/n.jpg'); is(n0.host, 'clarosports.com');
    is(n1.image, null); is(n1.host, hostFromUrl(n1.url));
  } finally { globalThis.fetch = real; }
  function hostFromUrl(u) { return u ? new URL(u).hostname.replace(/^www\./, '') : null; }
});

// ───────────────────────────── modelo del feed ─────────────────────────────
/** Contrato viejo + imagenes inventadas en una parte de las notas (y credito en una), para probar la mezcla con y sin imagen. */
const withImages = () => {
  const d = clone(legacy);
  d.topics.forEach((t) => t.headlines.forEach((h, i) => {
    h.host = i % 3 ? 'excelsior.com.mx' : null; h.canonical = i % 2 ? 'https://excelsior.com.mx/nota-' + h.id : null;
    h.image = i % 4 === 0 ? null : { url: 'https://i.x.com/' + h.id + '.jpg', width: 1200, height: 630, source: 'og', credit: i === 1 ? 'Autor, CC BY 2.0' : null };
  }));
  return d;
};
test('buildPosts: sin repetir, las mas nuevas primero, con limite y filtro', () => {
  const all = D.buildPosts(demo, 'all', { now: NOW });
  is(all.length, D.POST_LIMIT);
  is(new Set(all.map((p) => p.id)).size, all.length, 'ids unicos');
  for (let i = 1; i < all.length; i++) ok(all[i - 1].time >= all[i].time, 'orden por fecha descendente');
  const ids = D.buildPosts(demo, 'all', { now: NOW, limit: 500 });
  is(ids.length, new Set(demo.topics.flatMap((t) => t.headlines.map((h) => h.id))).size, 'sin limite salen todas las notas distintas');
  for (const f of ['drsimi', 'similares', 'sector']) {
    const ps = D.buildPosts(demo, f, { now: NOW, limit: 500 });
    ok(ps.length > 0 && ps.every((p) => p.topic === f || demo.topics.find((t) => t.id === f).headlines.some((h) => String(h.id) === p.id)), 'filtro ' + f);
  }
  eq(D.buildPosts(demo, 'no-existe', { now: NOW }).map((p) => p.id), all.map((p) => p.id), 'filtro invalido = todo');
  eq(D.buildPosts(null), []); eq(D.buildPosts({}), []); eq(D.buildPosts({ topics: 5 }), []);
});
test('buildPosts: campos de cada publicacion (todo opcional)', () => {
  const [p] = D.buildPosts(legacy, 'all', { now: NOW });
  for (const k of ['id', 'topic', 'brand', 'brandShort', 'title', 'source', 'host', 'logo', 'ts', 'time', 'ago', 'emotion', 'intensity', 'polarity', 'pill', 'image', 'credit', 'link', 'canonical']) ok(k in p, 'falta ' + k);
  is(p.image, null, 'sin imagen en los datos: null, no cadena vacia');
  is(p.host, ''); is(p.logo, ''); is(p.canonical, false);
  ok(p.link.startsWith('https://news.google.com/'), 'sin canonical usa el enlace de Google');
  ok(p.intensity >= 0 && p.intensity <= 1);
  const d = withImages();
  const ps = D.buildPosts(d, 'all', { now: NOW, limit: 500 });
  const withImg = ps.filter((x) => x.image);
  ok(withImg.length > 10 && withImg.every((x) => x.image.startsWith('https://i.x.com/')));
  ok(ps.some((x) => x.canonical && x.link.startsWith('https://excelsior.com.mx/nota-')), 'prefiere canonical');
  ok(ps.some((x) => x.host === 'excelsior.com.mx' && x.logo.startsWith('https://www.google.com/s2/favicons?domain=excelsior.com.mx')));
  ok(ps.some((x) => x.credit === 'Autor, CC BY 2.0'));
  ok(ps.some((x) => !x.image && x.link), 'sin imagen sigue habiendo nota');
  // los datos reales del demo (ya con imagen, host y canonical del paquete A)
  const real = D.buildPosts(demo, 'all', { now: NOW, limit: 500 });
  ok(real.filter((x) => x.image).length >= 60, 'la mayoria trae imagen');
  ok(real.every((x) => x.image === null || x.image.startsWith('https://')));
  ok(real.every((x) => x.link.startsWith('https://')));
  ok(real.filter((x) => x.canonical).length > 60 && real.filter((x) => x.canonical).every((x) => !x.link.startsWith('https://news.google.com/')), 'con canonical abre la nota real');
  ok(real.every((x) => x.host === '' || x.logo.includes(encodeURIComponent(x.host))));
});
test('buildPosts: aguanta datos rotos sin lanzar', () => {
  const d = clone(demo);
  d.topics[0].headlines = [null, 5, 'x', { title: 'sin id' }, { id: 'ok1', title: 'Bien', ts: 'ayer', polarity: 'x', emotion: 'raro', intensity: 9, image: 12, host: {}, canonical: 'http://x.com' }, ...d.topics[0].headlines.slice(0, 2)];
  d.topics[1].headlines = 'no es lista'; d.topics[2].headlines = undefined;
  const ps = D.buildPosts(d, 'all', { now: NOW });
  const p = ps.find((x) => x.id === 'ok1');
  ok(p); is(p.emotion, 'neutral'); is(p.intensity, 1); is(p.pill.id, 'neu'); is(p.time, 0); is(p.image, null); is(p.canonical, false); is(p.link, '');
});
test('sentimentPill: mismo umbral que el servidor (0.15)', () => {
  is(D.sentimentPill(0.15).id, 'pos'); is(D.sentimentPill(0.14).id, 'neu'); is(D.sentimentPill(0).id, 'neu'); is(D.sentimentPill(-0.14).id, 'neu');
  is(D.sentimentPill(-0.15).id, 'neg'); is(D.sentimentPill(undefined).id, 'neu'); is(D.sentimentPill('x').id, 'neu');
  eq(D.sentimentPill(0.9), { id: 'pos', label: 'Tono positivo' }); is(D.sentimentPill(-1).label, 'Tono negativo'); is(D.sentimentPill(0).label, 'Tono neutro');
});
test('buildTrendRows: filas del Top con nota, imagen y volumen', () => {
  const rows = D.buildTrendRows(demo, { now: NOW });
  is(rows.length, demo.trends.items.length);
  rows.forEach((r, i) => {
    is(r.rank, i + 1); is(r.id, 'trend:' + (i + 1)); ok(r.label[0] === r.label[0].toUpperCase() && r.label.toLowerCase() === r.term.toLowerCase());
    ok(r.w >= 0.1 && r.w <= 1); ok(r.notes.length <= 3); ok(r.image === null || r.image.startsWith('https://'));
    ok(r.notes.every((n) => typeof n.title === 'string' && (n.link === '' || n.link.startsWith('https://'))));
  });
  ok(rows.some((r) => r.picture), 'las miniaturas del demo llegan');
  ok(rows.some((r) => r.notes[0] && r.notes[0].image && r.notes[0].host), 'el demo trae la imagen de la nota y su dominio');
  const d = clone(legacy);
  d.trends.items[0].news[0].image = 'https://i.x.com/n.jpg'; d.trends.items[0].news[0].host = 'clarosports.com'; d.trends.items[1].related = true;
  const r2 = D.buildTrendRows(d, { now: NOW });
  is(r2[0].image, 'https://i.x.com/n.jpg', 'la imagen de la nota gana a la miniatura'); is(r2[0].notes[0].logo.includes('clarosports.com'), true); is(r2[1].related, true);
  eq(D.buildTrendRows({ trends: null }), []); eq(D.buildTrendRows({}), []); eq(D.buildTrendRows(null), []);
  eq(D.buildTrendRows({ trends: { items: [null, 3, { term: 'solo termino' }] } }, { now: NOW }).map((r) => [r.rank, r.label, r.image, r.notes.length]), [[1, 'Solo termino', null, 0]]);
});
test('buildPulseSlides: un slide por tema fijo, con neto, variacion y minigrafica', () => {
  const s = D.buildPulseSlides(demo);
  eq(s.map((x) => x.id), ['drsimi', 'similares', 'sector']);
  s.forEach((x, i) => {
    const t = demo.topics[i];
    is(x.score, t.score); is(x.scoreText, D.fmtScore(t.score)); is(x.color, D.scoreColor(t.score)); is(x.n, t.n); is(x.mood, D.moodName(t.mood));
    ok(HEX.test(x.color)); ok(x.intensity >= 0.25 && x.intensity <= 1); ok(x.line.length > 20 && x.line.length < 90, 'frase corta para Simi: ' + x.line);
    ok(x.spark && x.spark.line.startsWith('M') && x.days >= 2);
  });
  // El demo se regenera con datos reales: lo esperado sale del propio demo, no de cifras fijas.
  const t0 = demo.topics[0], d0 = t0.delta;
  is(s[0].deltaDir, d0 > 0 ? 'up' : d0 < 0 ? 'down' : 'flat'); is(s[0].deltaText, (d0 > 0 ? '▲ ' : d0 < 0 ? '▼ ' : '= ') + Math.abs(d0) + ' pts');
  ok(s[0].base.includes(`(${t0.recent.n} titulares)`) && s[0].base.includes(`${(t0.windowDays || 30) - 7} anteriores (${t0.prev.n})`));
  const d = clone(demo);
  d.topics[0].n = 0; d.topics[0].score = null; d.topics[0].delta = null; d.topics[0].series = d.topics[0].series.map((p) => ({ ...p, score: null }));
  d.topics.push({ id: 'custom', label: 'x', n: 1, headlines: [], emotions: {}, series: [] });
  const s2 = D.buildPulseSlides(d);
  is(s2.length, 3, 'custom no entra'); is(s2[0].score, null); is(s2[0].scoreText, '—'); is(s2[0].deltaText, 'sin comparación'); is(s2[0].deltaDir, 'none');
  is(s2[0].mood, 'Sin titulares'); is(s2[0].spark, null); is(s2[0].intensity, 0.25); is(s2[0].line, 'De este tema no encontré titulares.');
  eq(D.buildPulseSlides(null), []);
});
test('buildStories: un anillo por tema y uno para Tendencias, con el color de su emocion', () => {
  const s = D.buildStories(demo);
  eq(s.map((x) => x.id), ['drsimi', 'similares', 'sector', 'tendencias']);
  eq(s.map((x) => x.label), ['Dr. Simi', 'Farmacias Similares', 'Sector', 'Tendencias']);
  s.forEach((x) => { ok(HEX.test(x.color) && D.EMOTIONS[x.emotion] && x.icon); is(x.color, D.emo(x.emotion).color); });
  const d = clone(demo); d.trends = null;
  eq(D.buildStories(d).map((x) => x.id), ['drsimi', 'similares', 'sector']);
  is(D.trendDominant([{ emotion: 'neutral' }, { emotion: 'tristeza' }, { emotion: 'tristeza' }, { emotion: 'enojo' }]), 'tristeza');
  is(D.trendDominant([{ emotion: 'neutral' }]), 'neutral'); is(D.trendDominant([]), 'neutral'); is(D.trendDominant(null), 'neutral');
});
test('dominantEmotion y buildEmotionPanel', () => {
  is(D.dominantEmotion({ dominant: 'enojo', emotions: {} }), 'enojo');
  is(D.dominantEmotion({ dominant: 'neutral', emotions: { alegria: 1, miedo: 4, neutral: 50 } }), 'miedo');
  is(D.dominantEmotion({ emotions: {} }), 'neutral'); is(D.dominantEmotion(null), 'neutral');
  const P = D.buildEmotionPanel(demo, 'all');
  is(P.scope, 'Todo'); is(P.rows.length, 7); eq(P.rows.map((r) => r.id), D.EMO_ORDER);
  is(P.n, demo.topics.reduce((s, t) => s + t.n, 0));
  ok(P.rows.filter((r) => r.dominant).length === 1 && P.rows.find((r) => r.dominant).id === P.dominant);
  ok(P.rows.every((r) => r.w >= 0 && r.w <= 1 && r.pct >= 0 && r.pct <= 100)); is(Math.max(...P.rows.map((r) => r.w)), 1);
  ok(P.phrase.startsWith('Lo que más se siente es ') && P.phrase.includes(P.dominantPct + '%'));
  ok(P.neutralPct >= 0 && P.neutralPct <= 100);
  const one = D.buildEmotionPanel(demo, 'drsimi');
  is(one.scope, 'Dr. Simi'); is(one.n, demo.topics[0].n);
  const d = clone(demo); d.topics.forEach((t) => { t.n = 0; for (const k of Object.keys(t.emotions)) t.emotions[k] = 0; });
  const z = D.buildEmotionPanel(d, 'all');
  is(z.n, 0); is(z.dominant, 'neutral'); is(z.dominantPct, null); is(z.neutralPct, null); is(z.rows[0].pct, null); is(z.phrase, 'Sin titulares para medir emociones.');
});
test('liveInfo: En vivo / copia reciente / Datos de ejemplo', () => {
  const live = { generatedAt: '2026-10-26T19:40:00Z' };
  eq(D.liveInfo(live, true, NOW), { live: true, label: 'En vivo', detail: 'hace 20 min', title: 'Datos reales de Google Noticias y Google Tendencias' });
  is(D.liveInfo({ ...live, stale: true }, true, NOW).label, 'En vivo (copia reciente)');
  const x = D.liveInfo(demo, false, NOW);
  is(x.live, false); is(x.label, 'Datos de ejemplo'); ok(x.detail.startsWith('corte ')); ok(x.title.startsWith('Sin conexión'));
  is(D.liveInfo(null, true).label, 'Sin datos');
});
test('artFor: arte de respaldo determinista, con degradado de la emocion, icono y logo del medio', () => {
  const a = D.artFor('alegria', 'nota-1', 'excelsior.com.mx');
  eq(a, D.artFor('alegria', 'nota-1', 'excelsior.com.mx'));
  ok(HEX.test(a.from) && HEX.test(a.to) && HEX.test(a.color)); is(a.color, D.EMOTIONS.alegria.color); is(a.icon, D.EMOTIONS.alegria.icon);
  ok(a.angle >= 115 && a.angle < 185 && a.gx >= 18 && a.gx < 78 && a.gy >= 8 && a.gy < 58);
  is(a.logo, 'https://www.google.com/s2/favicons?domain=excelsior.com.mx&sz=128'); is(a.host, 'excelsior.com.mx');
  const b = D.artFor('alegria', 'nota-2', 'excelsior.com.mx');
  ok(a.angle !== b.angle || a.gx !== b.gx || a.gy !== b.gy, 'dos notas no son identicas');
  const sin = D.artFor('rara', undefined, 'host malo!');
  is(sin.emotion, 'neutral'); is(sin.logo, ''); is(sin.host, '');
  for (const k of Object.keys(D.EMOTIONS)) { const x = D.artFor(k, 'z', ''); ok(HEX.test(x.from) && HEX.test(x.to)); }
});
test('plural: la base de la cifra se escribe bien con 1', () => {
  is(D.plural(1, 'titular', 'titulares'), '1 titular'); is(D.plural(0, 'titular', 'titulares'), '0 titulares'); is(D.plural(52, 'titular', 'titulares'), '52 titulares');
  const d = clone(legacy); d.topics[0].recent = { n: 1, score: 0 }; d.topics[0].prev = { n: 5, score: 0 };
  ok(D.buildPulseSlides(d)[0].base.includes('(1 titular)'));
});
test('outletInitial', () => {
  is(D.outletInitial('Excélsior'), 'E'); is(D.outletInitial('  la jornada'), 'L'); is(D.outletInitial('¡Hola!'), 'H'); is(D.outletInitial('24 Horas'), '2');
  is(D.outletInitial(''), '•'); is(D.outletInitial(null), '•'); is(D.outletInitial('---'), '•');
});
test('contrato anterior intacto: lo que usa el orquestador sigue exportado; buildRunway ya no', () => {
  for (const k of ['EMOTIONS', 'EMO_ORDER', 'emo', 'moodName', 'scoreColor', 'fmtScore', 'timeAgo', 'loadSentiment', 'focusTopics', 'focusTotals', 'greeting', 'sparkPath']) ok(k in D, 'falta ' + k);
  ok(!('buildRunway' in D));
  is(D.fmtScore(34), '+34'); is(D.fmtScore(-12), '−12'); is(D.fmtScore(0), '0'); is(D.fmtScore(null), '—');
  eq(D.focusTopics(demo, 'all').map((t) => t.id), ['drsimi', 'similares', 'sector']);
  is(D.focusTotals(demo, 'all').n, demo.topics.reduce((s, t) => s + t.n, 0));
  ok(D.greeting(demo).line.length > 10);
  is(D.sparkPath([{ score: null }, { score: 5 }]), null);
  is(D.normFilter('sector'), 'sector'); is(D.normFilter('x'), 'all'); is(D.normFilter(undefined), 'all'); eq(D.FILTERS.map((f) => f[0]), ['all', 'drsimi', 'similares', 'sector']);
});

// ───────────────────────────── elementos enfocables ─────────────────────────────
test('buildFocusItems: slides, filas del Top, emociones y publicaciones, en ese orden', () => {
  const model = F.buildFeedModel(demo, 'all', { now: NOW });
  const items = F.buildFocusItems(model);
  const kinds = items.map((i) => i.kind);
  eq(kinds.slice(0, 3), ['pulse', 'pulse', 'pulse']);
  is(kinds.filter((k) => k === 'trend').length, demo.trends.items.length);
  is(kinds.filter((k) => k === 'emotions').length, 1);
  is(kinds.filter((k) => k === 'post').length, model.posts.length);
  const order = []; for (const k of kinds) if (order[order.length - 1] !== k) order.push(k);
  eq(order, ['pulse', 'trend', 'emotions', 'post'], 'orden de la app');
  is(new Set(items.map((i) => i.id)).size, items.length, 'ids unicos');
  for (const it of items) {
    ok(D.EMOTIONS[it.emotion], 'emocion valida ' + it.emotion); ok(it.intensity >= 0 && it.intensity <= 1, 'intensidad ' + it.intensity);
    ok(typeof it.why === 'string' && it.why.length > 3, 'why'); ok(!('el' in it), 'la parte pura no trae el DOM');
  }
  ok(items.find((i) => i.kind === 'pulse').line.length > 10); ok(items.find((i) => i.kind === 'emotions').line.includes('%'));
  ok(items.find((i) => i.kind === 'trend').why.startsWith('Se busca: «'));
  ok(items.find((i) => i.kind === 'post').why.startsWith('«'));
  const nada = F.buildFocusItems(F.buildFeedModel(null));
  eq(nada, []); eq(F.buildFocusItems(), []);
  const d = clone(demo); d.topics.forEach((t) => { t.n = 0; for (const k of Object.keys(t.emotions)) t.emotions[k] = 0; t.headlines = []; });
  is(F.buildFocusItems(F.buildFeedModel(d, 'all', { now: NOW })).filter((i) => i.kind === 'emotions').length, 0, 'sin titulares no hay bloque de emociones que enfocar');
  const sector = F.buildFocusItems(F.buildFeedModel(demo, 'sector', { now: NOW }));
  ok(sector.filter((i) => i.kind === 'post').length > 0 && sector.filter((i) => i.kind === 'post').length <= D.POST_LIMIT);
});

// ───────────────────────────── eleccion del enfocado ─────────────────────────────
const VIEW = { left: 0, right: 390, top: 60, bottom: 700, cx: 195, cy: 380 };
const R = (id, top, bottom, left = 0, right = 390) => ({ id, top, bottom, left, right });
test('pickFocus: el mas cercano al centro de la parte visible', () => {
  is(F.pickFocus([R('a', 0, 300), R('b', 310, 650), R('c', 660, 1000)], VIEW), 'b', 'el que contiene el centro');
  is(F.pickFocus([R('a', 100, 200), R('b', 450, 520)], VIEW), 'b', 'sin ninguno en el centro, el de menor distancia al centro');
  is(F.pickFocus([R('a', 100, 380), R('b', 381, 640)], VIEW), 'a', 'el centro (380) cae dentro de a');
  is(F.pickFocus([R('alto', 0, 1200), R('chico', 360, 400)], VIEW), 'chico', 'ambos contienen el centro: gana el de centro mas cercano');
  is(F.pickFocus([R('alto', 0, 1600), R('b', 1700, 1800)], VIEW), 'alto');
  is(F.pickFocus([], VIEW), null); is(F.pickFocus(null, VIEW), null);
  is(F.pickFocus([{ id: 'x', top: NaN, bottom: 1, left: 0, right: 1 }, R('ok', 0, 800)], VIEW), 'ok', 'ignora rectangulos rotos');
});
test('pickFocus: slides horizontales (solo el activo se ve) y partes fuera de la zona visible', () => {
  const slides = [R('s0', 100, 420, 28, 362), R('s1', 100, 420, 372, 706), R('s2', 100, 420, 716, 1050)];
  is(F.pickFocus([...slides, R('t0', 700, 800)], VIEW), 's0');
  const mid = [R('s0', 100, 420, -150, 184), R('s1', 100, 420, 194, 528), R('s2', 100, 420, 538, 872)];   // a medio deslizar: el centro (195) cae en s1
  is(F.pickFocus(mid, VIEW), 's1');
  const oculto = [R('barra', 0, 50), R('lejos', 900, 1200), R('visible', 640, 900)];   // 'visible' asoma en la zona; el de la barra no entra en la zona visible
  is(F.pickFocus(oculto, VIEW), 'visible');
  is(F.pickFocus([R('a', 800, 900), R('b', 1000, 1100)], VIEW), 'a', 'si ninguno se ve, el mas cercano');
});
test('createFocusGate: estable >= 250 ms antes de avisar, sin repetir', () => {
  const g = F.createFocusGate(250);
  is(g.update('a', 0), null); is(g.wait(0), 250); is(g.wait(100), 150);
  is(g.update('a', 249), null); is(g.update('a', 250), 'a'); is(g.shown, 'a'); is(g.wait(251), -1);
  is(g.update('a', 900), null, 'ya anunciado: no repite');
  is(g.update('b', 1000), null); is(g.update('c', 1200), null, 'cambiar de candidato reinicia el reloj');
  is(g.update('c', 1449), null); is(g.update('c', 1450), 'c');
  is(g.update('a', 1500), null); is(g.update('c', 1600), null, 'volver al anunciado sin llegar a 250 ms no avisa de nuevo');
  g.force('z', 2000); is(g.shown, 'z'); is(g.update('z', 2500), null, 'un toque (force) ya cuenta como anunciado');
  is(g.update('w', 2600), null); is(g.update('w', 2850), 'w');
  g.reset(); is(g.shown, null); is(g.wait(0), -1);
  is(g.update(null, 5000), null); is(g.update(null, 6000), null, 'sin candidato no avisa nada');
  is(F.STABLE_MS, 250);
});
test('activeSection: scrollspy', () => {
  const tops = [{ key: 'pulso', top: -400 }, { key: 'top', top: 120 }, { key: 'sienten', top: 900 }, { key: 'dicen', top: 1500 }];
  is(F.activeSection(tops, 300), 'top'); is(F.activeSection(tops, 100), 'pulso'); is(F.activeSection(tops, 1000), 'sienten');
  is(F.activeSection(tops, 5000), 'dicen'); is(F.activeSection(tops, -5000), 'pulso'); is(F.activeSection(tops, 300, true), 'dicen', 'al fondo, la ultima');
  is(F.activeSection([], 1), null); is(F.activeSection(null, 1), null);
});

// ───────────────────────────── movimiento ─────────────────────────────
test('easing: extremos, monotonia y aceleracion', () => {
  for (const f of [F.easeInOutCubic, F.easeOutCubic]) { is(f(0), 0); is(f(1), 1); is(f(-1), 0); is(f(2), 1); let prev = -1; for (let i = 0; i <= 100; i++) { const y = f(i / 100); ok(y >= prev - 1e-12); prev = y; } }
  is(F.easeInOutCubic(0.5), 0.5);
  ok(F.easeInOutCubic(0.1) < 0.1, 'arranca despacio (aceleracion)'); ok(F.easeInOutCubic(0.9) > 0.9, 'frena al final');
  ok(F.easeOutCubic(0.3) > 0.3);
});
test('scrollMs: crece con la distancia dentro de limites', () => {
  is(F.scrollMs(0), 480); is(F.scrollMs(NaN), 480); ok(F.scrollMs(600) > 800 && F.scrollMs(600) < 1300, 'siguiente publicacion ~1 s: ' + F.scrollMs(600));
  ok(F.scrollMs(5000) > F.scrollMs(600)); is(F.scrollMs(1e9), 2200); is(F.scrollMs(-600), F.scrollMs(600));
  let prev = 0; for (let d = 0; d <= 20000; d += 250) { const m = F.scrollMs(d); ok(m >= prev && m >= 480 && m <= 2200); prev = m; }
});
test('smoothVelocity: converge, conserva el signo y se apaga', () => {
  let v = 0;
  for (let i = 0; i < 60; i++) v = F.smoothVelocity(v, 16, 1 / 60);   // 16 px por cuadro a 60 fps = 960 px/s
  near(v, 960, 5, 'converge a la velocidad real');
  let w = 0; for (let i = 0; i < 60; i++) w = F.smoothVelocity(w, -10, 1 / 60); near(w, -600, 5, 'hacia arriba es negativa');
  let a = 960; for (let i = 0; i < 90; i++) a = F.smoothVelocity(a, 0, 1 / 60); ok(Math.abs(a) < 3, 'sin movimiento decae a ~0 en 1.5 s: ' + a);
  ok(F.smoothVelocity(0, 100, 1 / 60) < 100 * 60, 'no salta de golpe'); is(F.smoothVelocity(5, 10, 0), 5); is(F.smoothVelocity(5, 10, -1), 5);
  let slow = 0, fast = 0; for (let i = 0; i < 30; i++) { slow = F.smoothVelocity(slow, 16, 1 / 30); fast = F.smoothVelocity(fast, 8, 1 / 60); }
  near(slow, fast, 40, 'a 30 y a 60 cuadros por segundo da casi lo mismo');
});
test('MAX_V acota la velocidad informada', () => {
  is(F.MAX_V, 20000);
  const v = F.smoothVelocity(0, 6000, 1 / 60);   // un salto de 6000 px en un cuadro
  ok(v > 1500 && Math.abs(F.clamp(v, -F.MAX_V, F.MAX_V)) <= F.MAX_V);
});
test('countValue e isActive', () => {
  is(F.countValue(0, 70, 0), 0); is(F.countValue(0, 70, 1), 70); is(F.countValue(0, -45, 1), -45); is(F.countValue(10, 20, 1), 20); is(F.countValue(10, 20, 0), 10);
  ok(F.countValue(0, 100, 0.2) > 40, 'arranca rapido y frena'); let prev = -1; for (let p = 0; p <= 1; p += 0.05) { const x = F.countValue(0, 80, p); ok(x >= prev); prev = x; }
  is(F.countValue(0, 70, 5), 70);
  is(F.isActive(1000, 1100), true); is(F.isActive(1000, 2199), true); is(F.isActive(1000, 2200), false); is(F.isActive(-1e9, 0), false); is(F.isActive(NaN, 5), false); is(F.isActive(2000, 1000), false);
  is(F.ACTIVE_MS, 1200);
});
test('alignTarget: centra lo que cabe y pone arriba lo que no cabe', () => {
  const base = { viewTop: 60, viewBottom: 700, scrollTop: 1000, max: 5000, margin: 12 };
  is(F.alignTarget({ ...base, top: 500, bottom: 800 }), 1000 + (650 - 380), 'cabe: su centro al centro de la parte visible');
  is(F.alignTarget({ ...base, top: 100, bottom: 300 }), 1000 + (200 - 380));
  is(F.alignTarget({ ...base, top: 500, bottom: 1300 }), 1000 + (500 - 72), 'no cabe: su borde de arriba bajo la barra');
  is(F.alignTarget({ ...base, top: -2000, bottom: -1700 }), 0, 'no baja de 0');
  is(F.alignTarget({ ...base, top: 6000, bottom: 6300 }), 5000, 'no pasa del maximo');
  is(F.alignTarget({ ...base, max: -4, top: 6000, bottom: 6300 }), 0);
  const t = F.alignTarget({ ...base, top: 500, bottom: 800 }); is(t - 1000, 270);
});
test('uiScale: 1 unidad = 1 px de un celular de 390 px', () => {
  is(F.uiScale(390, 844), 1); near(F.uiScale(588, 1274), 588 / 390, 1e-9); is(F.uiScale(1176, 2548) > 3, true, 'el celular gigante no se topa');
  is(F.uiScale(1000, 900), 1.6, 'pantalla plana y ancha: tope'); is(F.uiScale(768, 1024), 1.6);
  is(F.uiScale(0, 100), 1); is(F.uiScale(NaN, 100), 1);
  ok(F.uiScale(844, 214) < 0.75, 'celular de lado (zona baja y ancha): las barras no se comen la altura'); near(F.uiScale(844, 214), 214 / 290, 1e-9);
  is(F.uiScale(588, 1274), 588 / 390, 'una zona alta no se ve afectada por el tope de altura');
});

// ───────────────────────────── de punta a punta con el demo ─────────────────────────────
test('modelo completo con el demo y con imagenes: nada rompe y todo es coherente', () => {
  for (const d of [demo, legacy, withImages()]) {
    for (const f of D.FILTERS.map((x) => x[0])) {
      const m = F.buildFeedModel(d, f, { now: NOW });
      is(m.slides.length, 3); is(m.stories.length, 4); is(m.trends.length, 10); ok(m.panel.n > 0); ok(m.posts.length > 0);
      const items = F.buildFocusItems(m);
      is(items.length, 3 + 10 + 1 + m.posts.length);
      for (const p of m.posts) { ok(p.title.length > 0 && D.EMOTIONS[p.emotion] && (p.image === null || p.image.startsWith('https://'))); }
    }
  }
  const s = JSON.stringify(F.buildFeedModel(withImages(), 'all', { now: NOW }));
  ok(!/javascript:|<script/i.test(s));
});
test('los modulos se cargan sin DOM (la prueba corre en Node)', () => {
  is(typeof F.createFeed, 'function'); is(typeof document, 'undefined'); is(typeof matchMedia, 'undefined');
  eq(F.SECTIONS, ['pulso', 'top', 'sienten', 'dicen']);
});

// ───────────────────────────── ejecucion ─────────────────────────────
for (const { name, fn } of tests) {
  try { await fn(); console.log('  ok   ' + name); }
  catch (e) {
    failures++;
    console.log('  FALLA ' + name + '\n' + String(e && e.stack ? e.message : e).split('\n').map((l) => '        ' + l).join('\n'));
  }
}
console.log(`\n${tests.length - failures}/${tests.length} grupos bien, ${checks} comprobaciones`);
if (failures) { console.log(failures + ' grupo(s) con fallas'); process.exit(1); }
console.log('todo bien');
