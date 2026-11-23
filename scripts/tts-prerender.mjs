/**
 * Pregraba las respuestas de Simi (web/voice/frases.json) con el servicio TTS de simibot, el mismo de Digital Room
 * (Z:\asistant_helpers.js): POST /tts-in/request { text, language, source } → { id }; GET /tts-in/result/{id} responde 202
 * mientras la cola trabaja y 200 con el WAV (24 kHz, 16 bits, mono).
 *
 * Salida: web/voice/frases/<id>.wav y web/voice/frases/manifest.json ({ id: { text, file, bytes, ms } }).
 * Solo genera lo que falta o cambió de texto: se puede volver a correr cuando se agreguen frases.
 * Las pide de UNA en UNA (la cola es compartida: no se satura con peticiones en paralelo) y reintenta los errores.
 *
 * Uso: node scripts/tts-prerender.mjs [--force] [id ...]
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://simibot.farmaciasdesimilares.com.mx/tts-in';
const SOURCE = 'digitalroom-mapa';
const POLL_MS = 400;
const RETRIES = 2;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const LIST = path.join(ROOT, 'web/voice/frases.json');
const OUT = path.join(ROOT, 'web/voice/frases');
const MANIFEST = path.join(OUT, 'manifest.json');

// mismo timeout que Digital Room: clamp(1.25 * (5000 + chars * 120), 12 s, 40 s)
const timeoutFor = (text) => Math.min(40000, Math.max(12000, Math.round(1.25 * (5000 + text.length * 120))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synth(text) {
  const t0 = Date.now();
  const req = await fetch(BASE + '/request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language: 'es', source: SOURCE }),
  });
  if (!req.ok) throw new Error('request ' + req.status);
  const { id } = await req.json();
  if (!id) throw new Error('request sin id');
  const limit = timeoutFor(text);
  while (Date.now() - t0 < limit) {
    await sleep(POLL_MS);
    let res;
    try { res = await fetch(BASE + '/result/' + encodeURIComponent(id)); } catch (e) { continue; }
    if (res.status === 202) continue;
    if (res.status !== 200) {
      const body = await res.text().catch(() => '');
      throw new Error('result ' + res.status + ' ' + body.slice(0, 200));
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 44 || buf.subarray(0, 4).toString() !== 'RIFF') throw new Error('respuesta sin WAV (' + buf.length + ' bytes)');
    return { buf, elapsed: Date.now() - t0 };
  }
  throw new Error('timeout ' + limit + ' ms');
}

/** Duración de un WAV PCM por su cabecera (bytes por segundo en el offset 28, tamaño de datos del chunk "data"). */
function wavMs(buf) {
  const byteRate = buf.readUInt32LE(28);
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.subarray(off, off + 4).toString();
    const size = buf.readUInt32LE(off + 4);
    if (id === 'data') return Math.round((Math.min(size, buf.length - off - 8) / byteRate) * 1000);
    off += 8 + size + (size % 2);
  }
  return Math.round(((buf.length - 44) / byteRate) * 1000);
}

const args = process.argv.slice(2);
const force = args.includes('--force');
const only = new Set(args.filter((a) => !a.startsWith('--')));
const { frases } = JSON.parse(fs.readFileSync(LIST, 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};

const todo = Object.entries(frases).filter(([id, text]) => {
  if (only.size && !only.has(id)) return false;
  const m = manifest[id];
  return force || !m || m.text !== text || !fs.existsSync(path.join(OUT, m.file));
});
console.log(`${Object.keys(frases).length} frases; por generar: ${todo.length}`);

let ok = 0, fail = 0;
for (const [id, text] of todo) {
  let lastErr = null;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const { buf, elapsed } = await synth(text);
      const file = id + '.wav';
      fs.writeFileSync(path.join(OUT, file), buf);
      manifest[id] = { text, file, bytes: buf.length, ms: wavMs(buf) };
      fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');   // tras cada frase: un corte no pierde lo hecho
      console.log(`  ok  ${id}  ${(manifest[id].ms / 1000).toFixed(1)} s de audio, ${(elapsed / 1000).toFixed(1)} s de espera`);
      ok++;
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if (attempt < RETRIES) await sleep(1500 * (attempt + 1));
    }
  }
  if (lastErr) { fail++; console.log(`  ERR ${id}  ${lastErr.message}`); }
}
// frases que ya no están en la lista: fuera del índice y sus archivos
for (const id of Object.keys(manifest)) {
  if (frases[id]) continue;
  fs.rmSync(path.join(OUT, manifest[id].file), { force: true });
  delete manifest[id];
}
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
console.log(`listo: ${ok} generadas, ${fail} con error, ${Object.keys(manifest).length} en el índice`);
process.exit(fail ? 1 : 0);
