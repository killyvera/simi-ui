// voice-clips.js: la voz de Simi para las respuestas del control del mapa (fase NLU, voice-nlu.js). Todo es audio pregrabado
// con el TTS de simibot (scripts/tts-prerender.mjs → web/voice/frases/<id>.wav + manifest.json): suena al instante, sin esperar
// a la cola. Las respuestas de los LLM (chat) no pasan por aquí: esas irán por streaming.
//   frase completa  sayWithClip(simi, 'listo', …)
//   frase por trozos sayWithClip(simi, ['Te muestro', 'el estado de', 'Morelos'], …): cada trozo es un archivo (voice-speech.js
//                   idTrozo); se les quita el silencio de las orillas y se encadenan con Web Audio, con una pausa corta entre
//                   ellos, para que suenen como una sola frase.
// La boca de Simi se mueve exactamente lo que dura lo que suena (simi.say con opts.secs).
import { idTrozo } from './voice-speech.js';

const BASE = '/voice/frases/';
const GAP = 0.045;          // s entre trozos (los separa lo justo para que se entiendan sin sonar cortados)
const SILENCE = 0.012;      // nivel bajo el que una muestra cuenta como silencio al recortar las orillas
const PAD = 0.02;           // s de margen que se deja al recortar

let manifestP = null;
/** Índice de frases y trozos { id: { text, file, ms } } (una sola descarga; vacío si no hay carpeta). */
export function clipManifest() {
  if (!manifestP) manifestP = fetch(BASE + 'manifest.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return manifestP;
}

let ctx = null;
function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

const buffers = new Map();   // id → Promise<AudioBuffer> ya recortado
/** Un clip decodificado y sin el silencio de sus orillas. */
function bufferFor(id, entry) {
  if (!buffers.has(id)) {
    const p = fetch(BASE + entry.file).then((r) => r.arrayBuffer()).then((ab) => audioCtx().decodeAudioData(ab)).then(trim);
    p.catch(() => buffers.delete(id));
    buffers.set(id, p);
  }
  return buffers.get(id);
}
function trim(buf) {
  const ch = buf.getChannelData(0);
  let a = 0, b = ch.length - 1;
  while (a < b && Math.abs(ch[a]) < SILENCE) a++;
  while (b > a && Math.abs(ch[b]) < SILENCE) b--;
  const pad = Math.round(PAD * buf.sampleRate);
  a = Math.max(0, a - pad); b = Math.min(ch.length - 1, b + pad);
  if (a === 0 && b === ch.length - 1) return buf;
  const out = audioCtx().createBuffer(buf.numberOfChannels, b - a + 1, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(a, b + 1), c);
  return out;
}

let playing = [];   // fuentes que suenan ahora (una frase a la vez)
/** Calla lo que esté sonando. */
export function stopClip() {
  for (const s of playing) { try { s.stop(); } catch (e) { /* ya terminó */ } }
  playing = [];
}

/** ids de archivo de lo que se pide decir: un id de frase o una lista de trozos (textos). */
const idsOf = (what) => (Array.isArray(what) ? what.map(idTrozo) : what ? [what] : []);

/**
 * Simi dice `reply` (con su etiqueta de expresión, p. ej. "[feliz] Te muestro el estado de Morelos.") y suena `what`: el id de
 * una frase pregrabada o la lista de trozos que la arman. Si falta algún audio o el navegador no deja reproducir, Simi lo dice
 * como antes (solo la boca, sin sonido). Devuelve true si sonó.
 */
export async function sayWithClip(simi, what, reply, onEnd) {
  stopClip();
  const ids = idsOf(what);
  const m = await clipManifest();
  const ac = ids.length && ids.every((id) => m[id]) ? audioCtx() : null;
  if (!ac) {
    if (ids.length && !ids.every((id) => m[id])) console.info('[simi-voz] sin audio para', ids.filter((id) => !m[id]));
    simi?.say?.(reply, onEnd);
    return false;
  }
  try {
    if (ac.state === 'suspended') await ac.resume();
    const bufs = await Promise.all(ids.map((id) => bufferFor(id, m[id])));
    if (ac.state !== 'running') throw new Error('audio bloqueado');
    const t0 = ac.currentTime + 0.03;
    let t = t0;
    playing = bufs.map((b, i) => {
      const src = ac.createBufferSource();
      src.buffer = b;
      src.connect(ac.destination);
      src.start(t);
      t += b.duration + (i < bufs.length - 1 ? GAP : 0);
      return src;
    });
    simi?.say?.(reply, onEnd, { secs: t - t0 });
    return true;
  } catch (e) {
    console.info('[simi-voz] sin sonido:', e.message);
    simi?.say?.(reply, onEnd);
    return false;
  }
}

// consola: escuchar una frase o trozos sin dictar nada. simiVoz('listo'); simiVoz(['Te muestro', 'el estado de', 'Morelos'])
window.simiVoz = (what) => sayWithClip(null, what, '');

/** Descarga y decodifica por adelantado (al abrir el mapa): la primera respuesta ya no espera la red. what: ids o trozos. */
export async function preloadClips(what) {
  const m = await clipManifest();
  if (!audioCtx()) return;
  for (const id of what.flatMap(idsOf)) if (m[id]) bufferFor(id, m[id]).catch(() => {});
}
