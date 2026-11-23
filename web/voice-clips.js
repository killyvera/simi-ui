// voice-clips.js: la voz de Simi para las respuestas del control del mapa (fase NLU, voice-nlu.js). Son frases pregrabadas con
// el TTS de simibot (scripts/tts-prerender.mjs → web/voice/frases/<id>.wav + manifest.json): suenan al instante, sin esperar
// a la cola. Las respuestas de los LLM (chat) no pasan por aquí: esas irán por streaming.
// Mientras suena un clip, la boca de Simi se mueve exactamente lo que dura (simi.say con opts.secs).
const BASE = '/voice/frases/';

let manifestP = null;
/** Índice de frases { id: { text, file, ms } } (una sola descarga; vacío si no hay carpeta). */
export function clipManifest() {
  if (!manifestP) manifestP = fetch(BASE + 'manifest.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return manifestP;
}

let audio = null;     // el clip que suena ahora (uno a la vez)
const cache = new Map();   // id → HTMLAudioElement ya cargado (los clips pesan ~50 KB; se reutilizan)

function audioFor(entry) {
  let a = cache.get(entry.file);
  if (!a) { a = new Audio(BASE + entry.file); a.preload = 'auto'; cache.set(entry.file, a); }
  return a;
}

/** Calla el clip que esté sonando. */
export function stopClip() {
  if (!audio) return;
  audio.pause();
  audio.onended = null;
  audio = null;
}

/**
 * Simi dice `reply` (con su etiqueta de expresión, p. ej. "[feliz] Te muestro Jalisco.") y suena el clip `id`.
 * Si el clip no existe o el navegador no deja reproducir, Simi lo dice como antes (solo la boca, sin audio).
 * Devuelve true si sonó un clip.
 */
export async function sayWithClip(simi, id, reply, onEnd) {
  stopClip();
  const entry = id ? (await clipManifest())[id] : null;
  if (!entry) { simi?.say?.(reply, onEnd); return false; }
  const a = audioFor(entry);
  a.currentTime = 0;
  audio = a;
  const secs = entry.ms / 1000;
  try {
    await a.play();
  } catch (e) {
    audio = null;
    simi?.say?.(reply, onEnd);   // reproducción bloqueada (sin gesto del usuario todavía): solo la boca
    return false;
  }
  a.onended = () => { if (audio === a) audio = null; };
  simi?.say?.(reply, onEnd, { secs });
  return true;
}

/** Descarga por adelantado las frases más usadas (al abrir el mapa): la primera respuesta ya no espera la red. */
export async function preloadClips(ids) {
  const m = await clipManifest();
  for (const id of ids) if (m[id]) audioFor(m[id]).load();
}
