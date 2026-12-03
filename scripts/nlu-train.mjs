/**
 * Pre-entrena NLP.js del control del mapa por voz y guarda el modelo en web/voice/nlu-model.json: el navegador lo carga en
 * lugar de entrenar al abrir el mapa (voice-nlu.js). Lo que aprende está en web/voice-nlu-train.js (corpus + entidades).
 * Volver a correrlo cuando cambie voice-nlu-corpus.js o entidades.geojson; si no, el navegador detecta que el modelo no
 * corresponde (huella) y entrena él mismo, como antes.
 *
 * Una vez: (cd scripts/nlu-train && npm install)
 * Uso:     node scripts/nlu-train.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const req = createRequire(path.join(ROOT, 'scripts/nlu-train/package.json'));
const { containerBootstrap } = req('@nlpjs/core');
const { Nlp } = req('@nlpjs/nlp');
const { LangEs } = req('@nlpjs/lang-es');
const T = await import(pathToFileURL(path.join(WEB, 'voice-nlu-train.js')).href);

const entidades = JSON.parse(fs.readFileSync(path.join(WEB, 'map/entidades.geojson'), 'utf8'));
const paises = JSON.parse(fs.readFileSync(path.join(WEB, 'map/paises.json'), 'utf8'));
const version = req('@nlpjs/nlp/package.json').version;
if (version !== T.NLP_VERSION) throw new Error(`NLP.js ${version} instalado, el navegador usa ${T.NLP_VERSION}`);

const t0 = performance.now();
const container = await containerBootstrap();
container.use(Nlp);
container.use(LangEs);
const nlp = container.get('nlp');
nlp.settings.autoSave = false;
nlp.addLanguage('es');
T.enseñar(nlp, entidades, paises);
await nlp.train();
const model = JSON.parse(nlp.export(true));
const out = { version: T.NLP_VERSION, huella: T.huella(entidades, paises), model };
fs.writeFileSync(path.join(WEB, 'voice/nlu-model.json'), JSON.stringify(out));

// prueba rápida del modelo recién guardado
const check = async (t) => { const r = await nlp.process('es', t); return `${t} → ${r.intent} ${r.score.toFixed(2)}`; };
for (const t of ['muéstrame jalisco', 'acércate', 'razón social sihamo', 'cierra el mapa', 'qué hora es', 'insurgentes 1', 'ciudad insurgentes', 'estado insurgentes']) console.log(' ', await check(t));
const kb = (fs.statSync(path.join(WEB, 'voice/nlu-model.json')).size / 1024).toFixed(0);
console.log(`modelo NLP.js ${T.NLP_VERSION} entrenado en ${(performance.now() - t0).toFixed(0)} ms → web/voice/nlu-model.json (${kb} KB, huella ${out.huella})`);
