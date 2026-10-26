/**
 * Foto de respaldo de Sentiment: pide Google en vivo (sin caché) y la guarda en web/map/sentimiento-demo.json con source "demo".
 * La sala la usa cuando /api/sentimiento no responde (sin red, Google caído, sitio sin función).
 * Uso: node scripts/build-sentiment-demo.mjs        (luego: node scripts/check-sentimiento.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { getSentiment } = await import(pathToFileURL(path.join(root, 'netlify', 'functions', 'lib', 'sentimiento-core.mjs')).href);
const OUT = path.join(root, 'web', 'map', 'sentimiento-demo.json');

const live = await getSentiment({ noCache: true });
if (!live) { console.error('Google no respondió: no se guardó nada (el respaldo anterior sigue igual).'); process.exit(1); }
// una foto sin Dr. Simi ni Farmacias Similares no sirve de respaldo
const [drsimi, similares] = live.topics;
if (!drsimi || !similares || !drsimi.headlines.length || !similares.headlines.length) {
  console.error(`Faltan titulares (Dr. Simi: ${drsimi ? drsimi.headlines.length : 0}, Farmacias Similares: ${similares ? similares.headlines.length : 0}): no se guardó nada.`);
  process.exit(1);
}

// campos del contrato en su orden; el demo no lleva stale y sí la fecha de la foto
const demo = {
  version: live.version,
  source: 'demo',
  generatedAt: live.generatedAt,
  capturedAt: new Date().toISOString(),
  geo: live.geo,
  topics: live.topics,
  trends: live.trends,
  sources: live.sources,
};

// sangría de 1 espacio: el archivo se descarga en cada visita sin red y conviene que pese poco
const tmp = OUT + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(demo, null, 1) + '\n', 'utf8');
fs.renameSync(tmp, OUT);

const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log('Guardado ' + path.relative(root, OUT) + ' (' + kb + ' KB), capturado ' + demo.capturedAt);
for (const t of demo.topics) console.log(`  ${t.label}: ${t.n} titulares analizados (${t.headlines.length} guardados), neto ${t.score == null ? '—' : t.score} (${t.mood}), dominante ${t.dominant}`);
const total = demo.topics.reduce((a, t) => a + t.headlines.length, 0);
console.log(`Total: ${total} titulares y ${demo.trends ? demo.trends.items.length : 0} tendencias guardados.`);
if (live.sources.news !== 'ok' || live.sources.trends !== 'ok' || live.stale) console.warn('Aviso: la foto salió incompleta (fuentes: ' + JSON.stringify(live.sources) + (live.stale ? ', con partes de una copia vieja' : '') + '). Conviene repetirla.');
