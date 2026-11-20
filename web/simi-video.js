// simi-video.js: Simi en video en el mapa (prueba apagable: avatarVideoOnMap en ui-mode.js, apagada por defecto).
// Diseno: docs/superpowers/specs/2026-11-20-avatar-video-idle-design.md
//
// En el mapa Simi pasa casi todo el tiempo en reposo en su esquina. Dibujarla en 3D repinta el lienzo #stage (pantalla completa) en
// cada cuadro, y eso cuesta con los vidrios del mapa (medido: ~41 fps con el 3D, ~58 con un video). Este modulo:
//   1. GRABA el ciclo idle (4 s = dos ciclos de 2 s, 60 fps) con una copia propia de Simi, un renderer propio y la MISMA camara,
//      luces y pose de reposo que el bucle de home.js, recortando la proyeccion al cuadrado de la cara: cada pixel del video es el
//      que pintaria #stage. MediaRecorder (VP9 con alfa) + webm-retime.js para marcas exactas.
//   2. GUARDA el clip en IndexedDB por clave (pantalla, densidad, casco y modo; simi-video-core.js).
//   3. REPRODUCE el clip (un <video> fuera de la pagina, pintado en un lienzo 2D de la esquina) al paso del reloj del 3D (cycleT de home.js, que nunca salta): suena siempre en el mapa
//      (invisible mientras se ve el 3D), corrige su desfase con la velocidad de reproduccion y solo se muestra al paso exacto.
// home.js decide cuando mostrarlo (canShowVideo) y deja de dibujar el 3D mientras se ve.
import * as THREE from 'three';
import { loadSimi } from './simi-lite.js';
import { setupStageRenderer, addStageLights } from './stage-look.js';
import { retimeWebm } from './webm-retime.js';
import { faceBox } from './simi-video-core.js';
import { bakeSimi } from './simi-bake.js';
export { canShowVideo, videoKey } from './simi-video-core.js';

export const CLIP_VERSION = 3;   // subir a mano si cambian el modelo, materiales, luces o la pose del mapa
export const LOOP = 4;           // s: dos ciclos idle; la flotacion en el mapa usa este periodo
const FPS = 60, FRAMES = LOOP * FPS, BITRATE = 4_000_000, MAX_CLIPS = 4;
const mod = (a, n) => ((a % n) + n) % n;

// ---------- IndexedDB ----------
let dbP = null;
const db = () => (dbP ||= new Promise((res, rej) => {
  const q = indexedDB.open('simi-video', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('clips');
  q.onsuccess = () => res(q.result);
  q.onerror = () => rej(q.error);
}));
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('clips', mode); const r = fn(t.objectStore('clips')); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }); };
const idbGet = (k) => tx('readonly', (s) => s.get(k));
async function idbPut(k, rec) {
  await tx('readwrite', (s) => s.put(rec, k));
  const all = await tx('readonly', (s) => s.getAll());
  const keys = await tx('readonly', (s) => s.getAllKeys());
  if (keys.length > MAX_CLIPS) {
    const old = keys.map((key, i) => ({ key, at: all[i].bornAt })).sort((a, b) => a.at - b.at).slice(0, keys.length - MAX_CLIPS);
    await tx('readwrite', (s) => { for (const o of old) s.delete(o.key); });
  }
}

/** Recuadro (px CSS) de la cara en reposo: circulo de la cara + margen para la flotacion y los pelitos. */
export function restBox(spec) {
  const { W, H, ppw, pose, faceR, pr } = spec;
  const cx = W / 2 + pose.x * ppw, cy = H / 2 - (pose.y - 0.45) * ppw;
  const r = faceR * pose.scale * ppw * 1.12 + 0.04 * pose.s * ppw;
  return faceBox({ cx, cy, r, dpr: pr });
}

/** Graba el clip para `spec` y devuelve { blob, box }. spec: { W, H, ppw, pr, camera, pose: { x, y, s, scale, yaw, pitch },
 *  helmet, helmetLower, faceR }. Un cuadro del video = lo que pintaria #stage en ese recuadro con Simi en reposo. */
async function record(spec) {
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('sin MediaRecorder WebM');
  const box = restBox(spec);
  const s = await loadSimi(undefined, { lod: spec.lod });   // el nivel de decimacion de la esquina del mapa
  const scene = new THREE.Scene();
  addStageLights(scene);
  scene.add(s.root, s.helmetAnchor);
  s.root.position.set(0, 0.45, 0); s.model.position.set(0, -0.45, 0);
  s.setHelmet(spec.helmet); s.setHelmetLower(spec.helmetLower);
  s.root.rotation.set(spec.pose.pitch, spec.pose.yaw, 0);
  s.root.scale.setScalar(spec.pose.scale);
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  setupStageRenderer(renderer);
  if (spec.bake) bakeSimi(s, renderer, { lod: spec.bakeLod });   // igual que la Simi de la pagina
  renderer.setPixelRatio(spec.pr);
  renderer.setSize(box.w, box.h, false);
  // la misma camara de home.js con su lens shift (Simi en su sitio del mapa) y, encima, recortada al recuadro
  const cam = spec.camera.clone();
  cam.setViewOffset(spec.W, spec.H, -spec.pose.x * spec.ppw + box.x, (spec.pose.y - 0.45) * spec.ppw + box.y, box.w, box.h);
  const idle = s.actions.idle;
  const frame = (t, dt, draw = true) => {   // igual que el bucle de home.js en el mapa con el reloj del bucle
    idle.time = mod(t - dt, 2);
    s.update(dt, t);
    s.root.position.y = 0.45 + Math.sin(t * Math.PI * 2 / LOOP) * 0.04 * spec.pose.s;
    s.followHelmet();
    s.physics(dt);
    if (draw) renderer.render(scene, cam);
  };
  try {
    // calentamiento sin dibujar (dibujar 240 cuadros seguidos congelaba la pagina): los muelles y el casco entran en regimen
    for (let i = 0; i < FRAMES; i++) frame(i / FPS, 1 / FPS, false);
    const track = canvas.captureStream(0).getVideoTracks()[0];
    const rec = new MediaRecorder(new MediaStream([track]), { mimeType: mime, videoBitsPerSecond: BITRATE });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start();
    const t0 = performance.now(), stamps = [];
    for (let i = 0; i < FRAMES; i++) {
      frame(i / FPS, 1 / FPS);
      track.requestFrame();
      stamps.push(performance.now() - t0);   // hora de entrega: retime asigna cada bloque a su cuadro aunque se pierdan algunos
      const wait = t0 + ((i + 1) * 1000) / FPS - performance.now();
      await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    }
    rec.stop();
    await stopped;
    track.stop();
    const fixed = retimeWebm(new Uint8Array(await new Blob(chunks).arrayBuffer()), FPS, { closeLoop: true, stamps, total: FRAMES });
    return { blob: new Blob([fixed], { type: 'video/webm' }), box };
  } finally {
    s.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/** Controlador. getSpec() -> { key, ...spec de record } con la pantalla y el tema actuales. onShown(): el video ya esta visible
 *  (home.js limpia #stage en ese mismo cuadro). */
export function createSimiVideo({ getSpec, onShown }) {
  const video = document.createElement('video');
  video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
  // El <video> NO va en la pagina: en Windows Chrome lo sube a un plano de superposicion del hardware, y mostrarlo u ocultarlo
  // recomponia toda la pantalla (parpadeo) y ese plano pintaba un marco negro/gris en lugar de la transparencia. Cada cuadro se
  // pinta en un lienzo 2D pequeno que esta SIEMPRE en la esquina: pasar de 3D a video es pintar en el, y volver es limpiarlo
  // (sin cambios de opacidad ni de capa).
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', zIndex: '30', pointerEvents: 'none', margin: '0', left: '0', top: '0', width: '0', height: '0' });
  (document.getElementById('stage') || document.body).after(canvas);
  const ctx = canvas.getContext('2d');
  const blank = () => ctx.clearRect(0, 0, canvas.width, canvas.height);

  let loadedKey = '', loaded = false, url = '', busy = null, playing = false, clk = null, visible = false, timer = 0;
  // El reloj MAESTRO es el del 3D (home.js: cycleT avanza con el tiempo real y nunca salta, ni al cambiar de clip, de tamano o al
  // reabrir el mapa). El video lo sigue: sync(t) mide el desfase en cada cuadro y lo corrige variando un poco la velocidad de
  // reproduccion; si el desfase es grande (clip nuevo, mapa reabierto) salta al punto justo mientras esta oculto.
  // Lo que se PINTA lo decide el reloj del 3D, cuadro de pantalla a cuadro de pantalla (present): el cuadro del clip que toca
  // (round(t*60)), tomado del video si va justo en ese cuadro o de la memoria de cuadros de los extremos del bucle (EDGE al
  // principio y al final): al dar la vuelta el video tarda unos cuadros en volver a 0 y sin esa memoria se perdia el paso.
  let diff = Infinity, seeking = false, vidIdx = -1, expected = -1, painted = -1;
  const IN = 0.5 / FPS, SEEK = 0.15, EDGE = 12;
  const cache = new Map();   // indice de cuadro -> ImageBitmap (solo los extremos del bucle)
  const wrap = (d) => mod(d + LOOP / 2, LOOP) - LOOP / 2;
  const isEdge = (i) => i < EDGE || i >= FRAMES - EDGE;
  const clearCache = () => { for (const b of cache.values()) b.close?.(); cache.clear(); };

  const onFrame = (now, meta) => {
    if (!seeking) {
      clk = { media: meta.mediaTime, at: meta.expectedDisplayTime };
      vidIdx = Math.round(meta.mediaTime * FPS) % FRAMES;
      if (isEdge(vidIdx) && !cache.has(vidIdx)) {
        const i = vidIdx, key = loadedKey;
        cache.set(i, null);   // reservado mientras se crea
        createImageBitmap(video).then((bmp) => { if (key === loadedKey && cache.get(i) === null) cache.set(i, bmp); else bmp.close?.(); })
          .catch(() => cache.delete(i));
      }
    }
    if (playing) video.requestVideoFrameCallback(onFrame);
  };
  /** Se puede pintar el cuadro que toca ahora (del video o de la memoria). */
  const canPaint = () => expected >= 0 && (vidIdx === expected || !!cache.get(expected));
  /** Pinta el cuadro que toca; false si no lo tiene. */
  function present() {
    if (!visible) return false;
    if (painted === expected) return true;
    const bmp = vidIdx === expected ? null : cache.get(expected);
    if (vidIdx !== expected && !bmp) return false;
    blank();
    ctx.drawImage(bmp || video, 0, 0, canvas.width, canvas.height);
    painted = expected;
    return true;
  }

  function load(key, rec) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(rec.blob);
    loaded = false; loadedKey = key; clk = null; diff = Infinity; vidIdx = -1; painted = -1;
    clearCache();
    if (visible) { visible = false; blank(); }
    Object.assign(canvas.style, { left: rec.box.x + 'px', top: rec.box.y + 'px', width: rec.box.w + 'px', height: rec.box.h + 'px' });
    video.addEventListener('loadeddata', () => {
      if (loadedKey !== key) return;
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;   // el clip ya viene a pixeles de dispositivo
      loaded = true;
      if (playing) play();
    }, { once: true });
    video.src = url;
  }
  function play() {
    if (!loaded) return;
    video.play().then(() => video.requestVideoFrameCallback(onFrame)).catch(() => {});
  }
  /** t: reloj maestro (s dentro del bucle) en este cuadro. */
  function sync(t) {
    const now = performance.now();
    expected = Math.round(mod(t, LOOP) * FPS) % FRAMES;
    // sin cuadros recientes del video (cargando, buscando, pestana en segundo plano) no hay medida: ni se muestra ni se corrige
    if (!playing || !loaded || !clk || seeking || now - clk.at > 100) { diff = Infinity; return; }
    diff = wrap(t - (clk.media + (now - clk.at) / 1000));
    if (Math.abs(diff) > SEEK) {
      if (!visible) {
        seeking = true; clk = null; diff = Infinity; vidIdx = -1; video.playbackRate = 1;
        video.currentTime = mod(t + 0.08, LOOP);   // un poco adelante: lo que tarda en buscar
        video.addEventListener('seeked', () => { seeking = false; }, { once: true });
      }
      return;
    }
    video.playbackRate = Math.min(1.05, Math.max(0.95, 1 + diff));   // suave: 10 ms de desfase = 1 % de velocidad
  }

  /** Busca o graba el clip de la pantalla y tema actuales (en segundo plano; una grabacion a la vez). */
  async function prepare() {
    if (busy) return busy;
    busy = (async () => {
      try {
        for (;;) {
          const spec = getSpec();
          if (loadedKey === spec.key) return;
          let rec = await idbGet(spec.key).catch(() => null);
          if (!rec) {
            const t0 = performance.now();
            rec = { ...(await record(spec)), bornAt: Date.now() };
            console.info(`[simi-video] clip ${spec.key}: ${(rec.blob.size / 1024).toFixed(0)} KB en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
            await idbPut(spec.key, rec).catch((e) => console.warn('[simi-video] no se guardo el clip', e));
          }
          if (getSpec().key === spec.key) { load(spec.key, rec); return; }   // si la pantalla cambio mientras grababa, otra vuelta
        }
      } catch (e) {
        console.warn('[simi-video] sin video (se queda el 3D):', e);
      } finally { busy = null; }
    })();
    return busy;
  }

  return {
    /** Pide preparar el clip tras `ms` de calma (resize, cambio de tema o de modo). */
    prepareSoon(ms = 1500) { clearTimeout(timer); timer = setTimeout(prepare, ms); },
    prepare,
    /** Hay clip cargado para la pantalla y el tema actuales. */
    ready: () => loaded && loadedKey === getSpec().key,
    /** El mapa se abrio: el video empieza a sonar (invisible) y se pone al paso del reloj del 3D (sync). */
    start() { if (playing) return; playing = true; play(); },
    /** El mapa se cerro: se oculta y se pausa. */
    stop() { if (!playing) return; playing = false; visible = false; painted = -1; blank(); video.pause(); clk = null; diff = Infinity; vidIdx = -1; },
    sync,
    /** Se puede mostrar el clip: para entrar, el video va a menos de medio cuadro del reloj y tiene el cuadro que toca; ya
     *  visible, basta con tener el cuadro que toca (del video o de la memoria de los extremos del bucle). */
    synced: () => (visible ? canPaint() : Math.abs(diff) < IN && canPaint()),
    present,
    get visible() { return visible; },
    /** Desfase (s) del video respecto al reloj del 3D en el ultimo cuadro (diagnostico). */
    get diff() { return diff; },
    /** Mostrar ya, en este cuadro: pinta el cuadro que toca y avisa (onShown limpia #stage en el mismo cuadro). */
    show() { if (visible || !playing || !canPaint()) return; visible = true; painted = -1; present(); onShown?.(); },
    /** Ocultar ya (home.js dibuja el 3D en este mismo cuadro). */
    hide() { if (visible) { visible = false; painted = -1; blank(); } },
    el: video,
    canvas,
    /** true: el video no se muestra aunque se pueda (pruebas y comparaciones; window.__simiVideo.hold = true en la consola). */
    hold: false,
  };
}
