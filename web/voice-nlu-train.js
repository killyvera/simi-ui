// voice-nlu-train.js: qué aprende NLP.js para el control del mapa por voz. Puro (sin DOM ni red): lo usan el navegador
// (voice-nlu.js, si no hay modelo pre-entrenado) y scripts/nlu-train.mjs, que entrena en Node y guarda el modelo en
// web/voice/nlu-model.json para que el navegador solo lo cargue.
//   - intenciones: las frases de voice-nlu-corpus.js (sin el nombre concreto: %lugar% se quita; la intención la dan los verbos)
//   - entidades: países y estados / regiones / departamentos de México, Chile y Colombia con sus nombres bien escritos
//     (voice-speech.js) y sus apodos (edomex, cdmx, nl…)
import { INTENTS, ESTADO_ALIAS, PAIS_ALIAS } from './voice-nlu-corpus.js';
import { DATOS_INTENTS, DATOS_NONE, DATOS_ENTIDADES } from './voice-nlu-datos.js';
import { entidadHablada, PAISES_HABLADOS } from './voice-speech.js';

export const NLP_VERSION = '4.26.1';   // la misma en el navegador (CDN) y en scripts/nlu-train/package.json

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** Estado (nombre en entidades.geojson) → iso de su país. */
export const estadosDe = (entidades) => new Map(entidades.features.map((f) => [f.properties.nombre, f.properties.iso]));

/** Le enseña a `nlp` (ya con el idioma 'es') las intenciones y las entidades. No entrena: después va nlp.train(). */
export function enseñar(nlp, entidades, paises) {
  const doc = (p, intent) => nlp.addDocument('es', p.replace(/%lugar%/g, ' ').replace(/\s+/g, ' ').trim(), intent);
  for (const [intent, phrases] of Object.entries(INTENTS)) for (const p of phrases) doc(p, intent);
  // consultas de datos (venta, cuotas, top…): se clasifican; el mapa no las ejecuta (voice-nlu-datos.js)
  for (const [intent, phrases] of Object.entries(DATOS_INTENTS)) for (const p of new Set(phrases)) doc(p, intent);
  for (const p of DATOS_NONE) doc(p, 'None');
  for (const [entidad, opciones] of Object.entries(DATOS_ENTIDADES)) {
    for (const [opcion, textos] of Object.entries(opciones)) nlp.addNerRuleOptionTexts('es', entidad, opcion, [...new Set([...textos, ...textos.map(norm)])]);
  }
  for (const f of entidades.features) {
    const { nombre } = f.properties;
    // como se escribe y como se dice: "IV DE COQUIMBO" también es "Coquimbo"; "QUERETARO", "Querétaro"
    const hablado = entidadHablada(nombre).nombre;
    const core = nombre.replace(/^[IVXL]+\s+(DE\s+|DEL\s+|LA\s+)?/, '');
    const texts = new Set([nombre, titleCase(nombre), norm(nombre), titleCase(core), norm(core), hablado, norm(hablado), ...(ESTADO_ALIAS[nombre] || [])]);
    nlp.addNerRuleOptionTexts('es', 'estado', nombre, [...texts].filter((t) => t.length > 1));
  }
  for (const p of paises) {
    const hablado = PAISES_HABLADOS[p.iso] || p.name;
    nlp.addNerRuleOptionTexts('es', 'pais', p.iso, [...new Set([p.name, norm(p.name), hablado, norm(hablado), ...(PAIS_ALIAS[p.iso] || [])])]);
  }
}

/** Huella de lo que se enseña: si el corpus o los datos cambian, el modelo guardado ya no vale y se entrena en el navegador. */
export function huella(entidades, paises) {
  const s = JSON.stringify([NLP_VERSION, INTENTS, DATOS_INTENTS, DATOS_NONE, DATOS_ENTIDADES, ESTADO_ALIAS, PAIS_ALIAS, entidades.features.map((f) => f.properties.nombre), paises.map((p) => p.iso + p.name)]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
