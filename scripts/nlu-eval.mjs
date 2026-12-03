/**
 * Mide el modelo NLP.js guardado (web/voice/nlu-model.json) contra preguntas REALES de WhatsApp que no se entrenaron
 * (scripts/tests/fixtures/nlu-whatsapp.json). Correr después de node scripts/nlu-train.mjs.
 * Uso: node scripts/nlu-eval.mjs [--todo]   (--todo lista también los aciertos)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(ROOT, 'scripts/nlu-train/package.json'));
const { containerBootstrap } = req('@nlpjs/core');
const { Nlp } = req('@nlpjs/nlp');
const { LangEs } = req('@nlpjs/lang-es');

const MIN_SCORE = 0.6;   // el mismo umbral que web/voice-nlu.js
const { model } = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/voice/nlu-model.json'), 'utf8'));
const { casos } = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/tests/fixtures/nlu-whatsapp.json'), 'utf8'));

const container = await containerBootstrap();
container.use(Nlp);
container.use(LangEs);
const nlp = container.get('nlp');
nlp.settings.autoSave = false;
nlp.import(JSON.stringify(model));

const todo = process.argv.includes('--todo');
const porIntent = {};
let ok = 0;
for (const [texto, esperado] of casos) {
  const r = await nlp.process('es', texto);
  const got = r.score >= MIN_SCORE ? r.intent : 'None';
  const bien = esperado === 'mapa' ? got.startsWith('mapa.') : got === esperado;
  const k = (porIntent[esperado] ||= { ok: 0, n: 0 });
  k.n++;
  if (bien) { ok++; k.ok++; }
  const { entities = [] } = await nlp.extractEntities('es', texto);
  const ents = entities.filter((e) => e.accuracy >= 0.8).map((e) => `${e.entity}=${e.option}`).join(' ');
  if (!bien || todo) console.log(`${bien ? '✓' : '✗'} ${texto} → ${got} ${r.score.toFixed(2)}${bien ? '' : ` (esperado ${esperado})`}${ents ? `  [${ents}]` : ''}`);
}
console.log('\npor intención:');
for (const [k, v] of Object.entries(porIntent)) console.log(`  ${k.padEnd(22)} ${v.ok}/${v.n}`);
console.log(`\ntotal ${ok}/${casos.length} (${((ok / casos.length) * 100).toFixed(1)} %)`);
