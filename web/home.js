// home.js: la home de Dr. Simi. La importa boot.js cuando el codigo, el modelo y los datos ya estan descargados (pantalla de carga);
// aqui se monta la escena y, con todo listo, boot.finish() quita la pantalla y empieza la entrada del inicio Asistente.
import { boot } from './boot.js';
import { createRadialMenu } from './radial-menu.js';
import { createStage, toast, openGlobe, closeGlobe, mapControl } from './stage.js';
import { createSimiVideo, canShowVideo, videoKey, CLIP_VERSION, LOOP as VIDEO_LOOP } from './simi-video.js';
import { prefetchUnidades } from './map-unidades.js';
import { startWarmup } from './warmup.js';
import { loadSimi, LOD_AUTO_LEVELS } from './simi-lite.js';
import { createChat } from './chat.js';
import { kpiRespond, KPI_CHIPS } from './kpi.js';
import { createSummary } from './summary.js';
import { createStrategies } from './strategies.js';
import { createSentiment } from './sentiment.js';
import { createReportPanel } from './report-panel.js';
import { CHAT_SECTIONS, CHAT_CHIPS, chatRespond, setChatLog } from './chat-data.js';
import { createVoice } from './voice.js';
import { attachMapMic, loadNlu, listenMapCommand } from './voice-nlu.js';
import { attachHoldMenu } from './map-hold-menu.js';
import { createSettings } from './settings.js';
import { initTheme, initMode, getMode } from './themes.js';
import { initHome, getHome } from './home-layouts.js';
import { initUiMode, FOLLOW_POINTER, avatarVideoOnMap, setAvatarVideoOnMap, avatarLod, setAvatarLod, avatarBake, setAvatarBake, avatarMapFps, setAvatarMapFps, homeFps, setHomeFps } from './ui-mode.js';
import { drawThisFrame } from './frame-gate.js';
import { bakeSimi } from './simi-bake.js';
import { createAssistantHome } from './home-assistant.js';
import { getAvatarScale, bindAvatarPinch, exposeAvatarScaleGlobal, effectiveAvatarScale, AVATAR_SCALE_MIN } from './simi-scale.js';
import { createAvatarInput, installPageTouchGuards } from './simi-input.js';
import { createSimiInteractionLog } from './simi-interaction-log.js';
import { createGaze } from './simi-gaze.js';
import { EMOTIONS } from './sentiment-data.js';
import './liquid-glass.js';   // tema "Vidrio líquido": reflejo que sigue al puntero y refracción en Chromium
boot.step('Montando la escena');
initTheme();
initMode();
initHome();
initUiMode();   // 2D o 3D por pieza (Configuracion): los componentes lo consultan con use3D() al montarse
exposeAvatarScaleGlobal();
const simiLog = createSimiInteractionLog();
let avatarInput = createAvatarInput();
avatarInput = simiLog.wrapInput(avatarInput);
installPageTouchGuards({ isPinching: () => avatarInput.mode === 'pinch' });
let avatarScale = getAvatarScale();
document.addEventListener('simi-avatar-scale', (e) => {
  avatarScale = e.detail;
  simiLog.event('scale', { value: avatarScale });
});
const UI = '.rmenu-item, .chatBar, .chatChips, .voiceBar, #pane, #globe button, .mapboxgl-ctrl, .ah-top, .ah-ask, .ah-tiles, .sentiment';

const { THREE, renderer, scene, camera, ndc, faceCircle } = createStage(document.getElementById('stage'));
const hint = document.getElementById('hint');
const items = () => [
  { id: 'map', label: 'Mapa', icon: 'ti ti-map-2' },
  { id: 'chat', label: 'Chat IA', icon: 'ti ti-message-circle' },
  { id: 'kpi', label: 'KPI', icon: 'ti ti-chart-bar' },
  { id: 'summary', label: 'Resumen', icon: 'ti ti-file-text' },
  { id: 'sentiment', label: 'Sentiment', icon: 'ti ti-mood-heart' },
  { id: 'mic', label: 'Voz', icon: 'ti ti-microphone' },
  { id: 'settings', label: 'Ajustes', icon: 'ti ti-settings' },
];
const menu = createRadialMenu({
  items: items(),
  getCircle: () => faceCircle(simi.root, document.documentElement.dataset.theme === 'space' ? 0.64 : 0.42),   // con el casco puesto el circulo es mayor
  keepOpenFor: (e) => simi && simi.pick(ndc(e), camera),   // un click sobre la carita lo maneja la home (abre/cierra)
  debug: false,   // true muestra el radio (linea punteada) para depurar
  onSelect: (item) => select(item.id),
});
// inicio "Asistente": tarjeta 3D sin menu orbital; Simi se dibuja dentro de su hueco mientras no haya nada abierto
const assistant = createAssistantHome({
  items: [
    { id: 'summary', label: 'Resumen', icon: 'ti ti-report-analytics' },
    { id: 'strategies', label: 'Estrategias', icon: 'ti ti-target-arrow' },
    { id: 'map', label: 'Mapa', icon: 'ti ti-map-2' },
    // su icono 3D cambia de carita (icon3d.js, names + colors): feliz, sorprendida, triste, enojada, guiño y corazón. Las caritas
    // llevan el color de su emocion (colorimetria de datos); el corazon, el de la seccion (token: icon3d.js lo relee al cambiar de modo)
    { id: 'sentiment', label: 'Sentiment', icon: 'ti ti-mood-heart',
      faces: ['mood-happy', 'mood-surprised', 'mood-sad', 'mood-angry', 'mood-smile-beam', 'mood-heart'],
      faceColors: [...['alegria', 'sorpresa', 'tristeza', 'enojo', 'confianza'].map((id) => EMOTIONS[id].color), '--sec-sentiment'] },
    { id: 'chat', label: 'Chat', icon: 'ti ti-message-chatbot' },
  ],
  onSelect: (id) => {
    if (!simi) return;
    select(id);
  },
  onAsk: (text) => { if (chat) chat.ask(text); },
  onListen: () => { if (chat) openPanel('chat', { listen: true }); },
});
const assistantOn = () => getHome() === 'assistant' && !anyFeatureOpen();
if (getHome() === 'assistant') { assistant.show(); hint.style.opacity = 0; }
addEventListener('homechange', () => {
  if (getHome() === 'assistant') { menu.close(); hint.style.opacity = 0; }
  settle = true; mom.set(0, 0);
});

// Simi se acomoda en pantalla: al centro en la home, a la izquierda y mas chico con el mapa detras
let simi = null, chat = null, kpi = null, summary = null, strategies = null, sentiment = null, voice = null, settings = null, mapOn = false;
const sides = new Set();   // paneles que piden a Simi hacerse a un lado (chat, kpi, summary)
const clock = new THREE.Clock();
const mouse = { x: 0, y: 0 };
const gaze = createGaze();   // una seccion (Sentiment) puede fijar a donde mira Simi; sin objetivo manda el puntero
// Simi SIEMPRE esta en el origen del mundo y la camara la mira de frente. Para colocarla en pantalla (centro, mitad izquierda,
// donde la arrastres) no se mueve el modelo sino la ventana de proyeccion (camera.setViewOffset, un "lens shift"): el
// modelo se desplaza en pantalla sin cambiar su perspectiva, asi que se ve igual de frontal en el centro que en un borde.
camera.position.set(0, 0.45, 3.2);
camera.lookAt(0, 0.45, 0);
const pose = { x: 0, y: 0.45, s: 1 };   // posicion en pantalla expresada en unidades de mundo a la distancia de Simi (y = 0.45 es el centro)
const user = { x: 0, y: 0 };   // cuanto la ha movido el usuario arrastrando (mundo), encima de la pose automatica
const vel = new THREE.Vector3();   // velocidad del arrastre: inclina la cabeza
const mom = new THREE.Vector2();   // impulso al soltar: Simi sigue deslizandose y puede rebotar en los bordes
let drag = null, pendingDrag = null, settle = false, lastLayout = false, lastBounce = 0;
const FLING_REST = 0.58;   // rebote en el borde (0..1)
const FLING_DRAG = 2.35;   // amortiguamiento en el aire
const half = () => 3.2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));   // semialto visible (mundo) a la distancia de Simi
const screenBounds = () => {
  const w = half() * camera.aspect * 0.92, h = half() * 0.92;
  return { minX: -w, maxX: w, minY: 0.45 - h, maxY: 0.45 + h };
};
function bounceFace(nx, ny) {
  const now = performance.now();
  if (now - lastBounce < 260) return;
  lastBounce = now;
  if (simi) simi.expr('sorpresa', 0.9);
  vel.x += nx * 0.22; vel.y += ny * 0.18;
}
const flingReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
function stepFling(dt) {
  if (drag || settle) return;
  if (mom.lengthSq() < 0.0012) { mom.set(0, 0); return; }
  user.x += mom.x * dt;
  user.y += mom.y * dt;
  const b = screenBounds();
  const rest = flingReduced ? 0.22 : FLING_REST;
  let tx = pose.x + user.x, ty = pose.y + user.y;
  if (tx < b.minX) { user.x = b.minX - pose.x; mom.x = Math.abs(mom.x) * rest; if (!flingReduced) bounceFace(-1, 0); else mom.x *= 0.5; }
  else if (tx > b.maxX) { user.x = b.maxX - pose.x; mom.x = -Math.abs(mom.x) * rest; if (!flingReduced) bounceFace(1, 0); else mom.x *= 0.5; }
  tx = pose.x + user.x; ty = pose.y + user.y;
  if (ty < b.minY) { user.y = b.minY - pose.y; mom.y = Math.abs(mom.y) * rest; if (!flingReduced) bounceFace(0, -1); else mom.y *= 0.5; }
  else if (ty > b.maxY) { user.y = b.maxY - pose.y; mom.y = -Math.abs(mom.y) * rest; if (!flingReduced) bounceFace(0, 1); else mom.y *= 0.5; }
  mom.multiplyScalar(Math.exp(-dt * (flingReduced ? 7.5 : FLING_DRAG)));
}
const mapCornerOnly = () => mapOn && sides.size === 0;
/** Esquina inferior derecha en modo mapa: margen en px según pantalla (más pegado en pantallas grandes / anchas). */
const mapCornerTarget = () => {
  const s = 0.46;
  const b = screenBounds();
  const faceR = 0.42 * s * AVATAR_SCALE_MIN * 1.08;
  const pxPerWorld = (innerHeight / 2) / half();
  const minSide = Math.min(innerWidth, innerHeight);
  const padBase = THREE.MathUtils.clamp(minSide * 0.02, 10, 42) / pxPerWorld;
  const aspect = innerWidth / innerHeight;
  const t = aspect >= 1
    ? THREE.MathUtils.clamp((aspect - 1) / 1.45, 0, 1)
    : THREE.MathUtils.clamp((1 / aspect - 1) / 1.1, 0, 1);
  const padX = padBase * THREE.MathUtils.lerp(1.2, 0.68, t);
  const padY = padBase * THREE.MathUtils.lerp(1.15, 0.75, t);
  return { x: b.maxX - padX - faceR, y: b.minY + padY + faceR, s, bias: -0.06 };
};
// Simi en reposo en la esquina del mapa, tal cual la dibuja el bucle (mismas formulas de pose, giro e inclinacion con el puntero en 0):
// lo que graba simi-video.js. Si cambia la pose del mapa aqui, subir CLIP_VERSION en simi-video.js.
// nivel de decimacion con Simi en la esquina del mapa (lo que se graba en el video) y tamano de texturas del horneado
const mapLod = () => { const l = avatarLod(); return l === 'auto' ? LOD_AUTO_LEVELS[1] : l; };
const bakeLod = () => { const l = avatarLod(); return l === 'auto' ? LOD_AUTO_LEVELS[0] : l; };
const mapRestSpec = () => {
  const g = mapCornerTarget(), W = innerWidth, H = innerHeight, ppw = (H / 2) / half(), pr = renderer.getPixelRatio();
  const space = document.documentElement.dataset.theme === 'space', rk = space ? 0.6 : 1;
  const ax = g.x / (half() * camera.aspect), ay = (g.y - 0.45) / half();
  return {
    key: videoKey({ w: W, h: H, dpr: pr, helmet: space, mode: getMode(), version: CLIP_VERSION, lod: mapLod(), bake: avatarBake() }),
    bake: avatarBake(), lod: mapLod(), bakeLod: bakeLod(),
    W, H, ppw, pr, camera,
    pose: { x: g.x, y: g.y, s: g.s, scale: g.s * effectiveAvatarScale({ mapCorner: true }),
      yaw: THREE.MathUtils.clamp(-ax * 0.35, -0.4, 0.4) * rk + g.bias, pitch: THREE.MathUtils.clamp(ay * 0.2, -0.25, 0.25) * rk },
    helmet: space, helmetLower: space ? 0.035 : 0.02, faceR: space ? 0.64 : 0.5,
  };
};
// hueco de la tarjeta Asistente (px) convertido a la pose de Simi; la escala del pinch se descuenta para que siempre quepa
const slotTarget = (r) => {
  const ppw = (innerHeight / 2) / half();
  const faceR = document.documentElement.dataset.theme === 'space' ? 0.64 : 0.5;
  const s = (Math.min(r.width, r.height) / 2) / (faceR * ppw) / effectiveAvatarScale();
  return { x: (r.left + r.width / 2 - innerWidth / 2) / ppw, y: 0.45 + (innerHeight / 2 - (r.top + r.height / 2)) / ppw, s, bias: 0 };
};
const assistantTarget = () => slotTarget(assistant.slot());
// Sentiment reserva un hueco para Simi (sentiment.js, slot()) y la hoja lo coloca en CSS: a la derecha en horizontal, arriba en vertical.
// Mientras ese hueco no tenga medida, Simi sigue el diseno de paneles.
const sentimentSlot = () => {
  if (!sentiment?.isOpen) return null;
  const r = sentiment.slot();
  return r.width > 8 && r.height > 8 ? r : null;
};
// Con un panel de cartas abierto (pantalla horizontal) Simi, el riel de iconos, la carta y los bordes quedan a la misma distancia g:
//   borde | g | Simi | g | iconos | g | carta | g | borde.   La carta mide ~45 % del ancho; g sale de lo que sobra.
const ICON_W = 60, RAIL_W = 106;   // = .sum-ic y .sum-rail de summary.css
function dockLayout() {
  if (innerHeight > innerWidth || !sides.size || !document.querySelector('.sumPanel.open')) return null;
  const halfW = half() * camera.aspect, s = Math.min(0.85, (0.3 * halfW) / 0.42);
  const D = 2 * 0.5 * s * effectiveAvatarScale() * ((innerHeight / 2) / half());
  const W = innerWidth, u = Math.min(W, innerHeight) / 100;
  const g = Math.max(5 * u, (W - D - ICON_W - 0.45 * W) / 4);
  return { D, g, left: 2 * g + D - (RAIL_W - ICON_W) / 2, cx: g + D / 2 };
}
let dockKey = '';
const setDockVars = (d) => {
  const key = d ? Math.round(d.g) + '/' + Math.round(d.left) + '/' + Math.round(d.D) : '';
  if (key === dockKey) return;
  dockKey = key;
  const st = document.documentElement.style;
  const bs = document.body.style;
  if (!d) { for (const k of ['--dock-g', '--dock-pl', '--dock-left', '--dock-d', '--dock-cx']) st.removeProperty(k); bs.removeProperty('--bx'); bs.removeProperty('--dock-bar-w'); return; }
  // la barra de texto y las sugerencias se centran bajo Simi y no llegan al riel de iconos
  bs.setProperty('--bx', Math.round(d.cx) + 'px'); bs.setProperty('--dock-bar-w', Math.round(d.D + d.g) + 'px');
  st.setProperty('--dock-g', Math.round(d.g) + 'px'); st.setProperty('--dock-pl', '0px'); st.setProperty('--dock-left', Math.round(d.left) + 'px');
  st.setProperty('--dock-d', Math.round(d.D) + 'px'); st.setProperty('--dock-cx', Math.round(d.cx) + 'px');   // diametro y centro de Simi (Sentiment coloca ahi su columna)
};
const target = () => {
  if (assistantOn()) return assistantTarget();
  const sentimentR = sentimentSlot();
  if (sentimentR) return slotTarget(sentimentR);
  if (!mapOn && !sides.size) return { x: 0, y: 0.45, s: 1, bias: 0 };
  if (mapCornerOnly()) return mapCornerTarget();
  // paneles: Simi a un lado
  if (innerHeight > innerWidth) return { x: 0, y: 0.45 + half() * 0.56, s: 0.6, bias: 0 };
  const halfW = half() * camera.aspect;
  const dock = dockLayout();
  if (dock) return { x: (dock.g + dock.D / 2 - innerWidth / 2) / ((innerHeight / 2) / half()), y: 0.45, s: Math.min(0.85, (0.3 * halfW) / 0.42), bias: 0.1 };
  return { x: -halfW / 2, y: 0.45, s: Math.min(0.85, (0.3 * halfW) / 0.42), bias: 0.1 };
};

function showMap() {
  mapOn = true; menu.setLabel('map', 'Cerrar mapa', 'ti ti-home'); hint.style.opacity = 0;
  mom.set(0, 0); user.x = user.y = 0; settle = false;
  simi.say('[feliz] ¡Aquí está México!', () => simi.expr('neutro'));
  return openGlobe(() => { mapOn = false; menu.setLabel('map', 'Mapa', 'ti ti-map-2'); backHome(); })
    // control por voz SOLO dentro del mapa (voice-nlu.js): su micrófono vive en el globo; NLP.js se entrena al abrirlo
    .then(() => {
      attachMapMic({ simi, closeMap: () => { if (mapOn) closeGlobe(); } });
      // mantener presionado el mapa 0.65 s: menú animado con el micrófono y el buscador (map-hold-menu.js)
      attachHoldMenu([
        { icon: 'ti ti-microphone', label: 'Hablar con Simi', run: listenMapCommand },
        { icon: 'ti ti-search', label: 'Buscar', run: () => mapControl.search() },
      ]);
      loadNlu().catch((e) => console.warn('[simi-nlu]', e));
    });
}

// control remoto desde el celular (remote-bridge.js): solo con el servidor local en modo red (serve.js --lan); sin --lan o en Netlify /api/remote/status no
// existe y no se carga nada. El puente toca el mapa solo a través de este host
async function startRemote() {
  try {
    const r = await fetch('/api/remote/status');
    if (!r.ok || !(await r.json()).ok) return;
  } catch (e) { return; }
  let fichaTitle = '';
  document.addEventListener('simi-cump-focus', (e) => { fichaTitle = e.detail?.title || ''; });
  const { attachRemote } = await import('./remote-bridge.js');
  const NAV = { zoomIn: () => mapControl.zoom(1), zoomOut: () => mapControl.zoom(-1), home: () => mapControl.home(), frame: () => mapControl.frame(),
    // las flechas mueven la vista hacia donde apuntan; pan sigue al dedo, así que el signo va invertido
    panLeft: () => mapControl.pan(0.25, 0), panRight: () => mapControl.pan(-0.25, 0), panUp: () => mapControl.pan(0, 0.25), panDown: () => mapControl.pan(0, -0.25),
    back: () => mapControl.back(), showMap: () => {},
    sleep: () => mapControl.sleep(true), wake: () => mapControl.sleep(false) };
  attachRemote({
    async openMap() {
      if (!mapOn) await showMap();
      if (!(await mapControl.ready())) throw new Error('el mapa no está listo');
    },
    isMapOpen: () => mapControl.isOpen(),
    isAsleep: () => mapControl.isAsleep(),
    runQuery: async (text, opts) => {
      if (!window.simiMapa) throw new Error('el mapa no está listo');
      return window.simiMapa(text, opts);
    },
    nav: (action) => NAV[action]?.(),
    gesture(p) {
      mapControl.gesture(p.dx, p.dy, p.scale !== 1 ? Math.log2(p.scale) : 0);
    },
    fling: (p) => mapControl.fling(p.vx, p.vy),
    getMode: () => mapControl.mode(),
    setMode: (kind) => mapControl.setMode(kind),
    getState: () => ({ open: mapControl.isOpen(), countryIso: mapControl.focusIso(), title: mapControl.isOpen() ? fichaTitle : '', indicator: mapControl.mode(), asleep: mapControl.isAsleep() }),
  });
}

boot.track(loadSimi(), 'Armando el modelo de Simi', { weight: 200_000, optional: false }).then(async (s) => {
  simi = s;
  s.root.position.set(0, 0.45, 0);   // el centro de la cara, fijo en el origen de la camara
  s.model.position.set(0, -0.45, 0);
  scene.add(s.root);
  // luces y materiales horneados en texturas (simi-bake.js), al tamano del nivel de decimacion. Va DENTRO de la pantalla de carga,
  // antes de que arranque el bucle que dibuja a Simi: cuando aparece ya esta horneada
  if (avatarBake()) {
    boot.step('Horneando luces y materiales de Simi');
    const b = bakeSimi(s, renderer, { lod: bakeLod() });   // las texturas valen para todos los niveles (mismas UV)
    console.info(`[simi-bake] ${b.meshes} mallas, ${(b.texels / 1e6).toFixed(2)} Mtexeles en ${b.ms.toFixed(0)} ms`);
  }
  if (s.setLod) {   // LOD 'auto': cada nivel se dibuja una vez ahora (oculto) para que su indice ya este en la GPU al cambiar
    const rt = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(rt);
    for (const r of [...LOD_AUTO_LEVELS].reverse()) { s.setLod(r); renderer.render(scene, camera); }
    renderer.setRenderTarget(null);
    rt.dispose();
    s.setLod(LOD_AUTO_LEVELS[0]);
  }
  // el casco de astronauta acompana al tema Espacio
  const syncHelmet = () => {
    const space = document.documentElement.dataset.theme === 'space';
    s.setHelmet(space);
    // mas abajo en el visor: ~la mitad del hueco que habia entre cara y collar
    s.setHelmetLower(space ? 0.035 : 0.02);
  };
  syncHelmet(); addEventListener('themechange', syncHelmet);
  scene.add(s.helmetAnchor);   // ancla del casco: sigue a Simi (posicion y escala) pero no gira con la cara
  const layout = (key) => (m) => {
    if (m === 'side') sides.add(key); else sides.delete(key);
    document.body.classList.toggle('side', sides.size > 0);
    if (m === 'center') backHome();   // un panel se cerro: si no queda nada abierto, volver al inicio con el menu desplegado
  };
  boot.step('Montando paneles');
  // el chat contesta con cifras reales y abre su carta en un panel de cartas apiladas con riel 3D
  const chatPanel = createReportPanel(s, { label: 'Chat con datos', sections: CHAT_SECTIONS, escape: false, onDismiss: () => chat.close() });
  chat = createChat(s, { onLayout: layout('chat'), respond: chatRespond, chips: CHAT_CHIPS, panel: chatPanel });
  setChatLog(chat.logEl);
  kpi = createChat(s, { onLayout: layout('kpi'), title: 'KPI · Dr. Simi (demo)', placeholder: 'Pregunta por un KPI…', chips: KPI_CHIPS, respond: kpiRespond });
  summary = createSummary(s, { onLayout: layout('summary') });
  strategies = createStrategies(s, { onLayout: layout('strategies') });
  sentiment = createSentiment(s, { onLayout: layout('sentiment'), gaze });
  voice = createVoice(s, { onLayout: layout('voice') });
  settings = createSettings(s, { onLayout: layout('settings') });
  // pines del mapa ya rasterizados y conteos hechos ANTES de la entrada: asi abrir el mapa no analiza nada a mitad de animacion
  await boot.track(prefetchUnidades(), 'Pines del mapa rasterizados', { weight: 300_000 }).catch((e) => console.warn('[simi] prefetch unidades', e));
  // la pantalla de carga espera lo que falte y se funde; la entrada empieza con todo en memoria
  await boot.finish();
  // ya con todo lo necesario: en segundo plano, polígonos de detalle y la sección ExE (warmup.js)
  startWarmup();
  startRemote().catch((e) => console.warn('[simi-remote]', e));
  // entrada del inicio Asistente: Simi espera oculta en su hueco hasta que todo cargo y entra primero, con un pequeno rebote
  const intro = { k: assistantOn() ? 0 : 1, t0: 0 };
  if (assistantOn()) { const a = assistantTarget(); Object.assign(pose, { x: a.x, y: a.y, s: a.s }); }
  assistant.reveal({ onAvatar: (animate) => {
    if (!animate) { intro.k = 1; return; }
    intro.t0 = performance.now();
    s.expr('feliz', 1.4);
  } });
  let nodApplied = 0;   // cabeceo de la mirada ya sumado a rotation.x (se resta antes de suavizar)
  // GPU (prueba apagable, avatarVideoOnMap en ui-mode.js; consola: simiAvatarVideo(true|false)): en el mapa, Simi en reposo se ve como un video grabado en este navegador (simi-video.js) y
  // #stage deja de dibujarse: medido ~41 fps con el 3D y ~58 con el video con el mapa en reposo. El video es el reloj del bucle
  // (cycleT, 4 s): el 3D sigue animandose por debajo (mixer, muelles; solo se salta el render) con ese mismo reloj, asi que al tocarla,
  // hablar o cambiar de estado el 3D aparece en el mismo cuadro sin salto. bobT: reloj de la flotacion fuera del mapa.
  let bobT = 0, cycleT = 0, bobMix = 0, vCalm = 0, lodCalm = 0;
  // Simi a menos fps (ui-mode.js: avatarMapFps con el mapa abierto, homeFps en la home): su contexto WebGL entregando un cuadro en
  // cada cuadro de pantalla dejaba el mapa en ~30 fps y la GPU de la home a ~97 %. Se dibuja en los cuadros que marca frame-gate.js
  // (los mismos que los iconos 3D). La animacion avanza igual (solo se salta el dibujo).
  const MAP_FPS = avatarMapFps(), HOME_FPS = homeFps();
  // decimacion de Simi (simi-lod.js): simiAvatarLod(0.5 | 0.3 | 0.1 | 1); vista previa en /lod-preview.html
  window.simiHomeFps = (v) => { if (v === undefined) return homeFps(); const f = setHomeFps(v); location.reload(); return f; };
  window.simiAvatarMapFps = (v) => { if (v === undefined) return avatarMapFps(); const f = setAvatarMapFps(v); location.reload(); return f; };
  window.simiAvatarLod = (v) => { if (v === undefined) return avatarLod(); const lod = setAvatarLod(v); location.reload(); return lod; };
  if (s.lodInfo) console.info(`[simi-lod] ${s.lod === 'auto' ? 'auto 50/30 %' : Math.round(s.lod * 100) + ' %'}: ${s.lodInfo.before} -> ${s.lodInfo.after} triangulos en ${s.lodInfo.ms.toFixed(0)} ms`);
  window.simiAvatarBake = (on) => { if (on === undefined) return avatarBake(); setAvatarBake(!!on); location.reload(); return !!on; };
  window.simiAvatarVideo = (on) => { if (on === undefined) return avatarVideoOnMap(); setAvatarVideoOnMap(!!on); location.reload(); return !!on; };
  const simiVideo = avatarVideoOnMap() && !FOLLOW_POINTER && typeof MediaRecorder !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype
    ? createSimiVideo({ getSpec: mapRestSpec, onShown: () => { renderer.setRenderTarget(null); renderer.clear(); } })
    : null;
  if (simiVideo) {
    window.__simiVideo = simiVideo;   // consola: __simiVideo.hold = true fuerza el 3D (comparar video y modelo)
    const later = () => simiVideo.prepareSoon(1500);
    addEventListener('resize', later); addEventListener('themechange', later); addEventListener('modechange', later);
    const prepareIdle = () => (window.requestIdleCallback ? requestIdleCallback(() => simiVideo.prepare(), { timeout: 5000 }) : simiVideo.prepare());
    setTimeout(prepareIdle, 3000);   // tras la entrada
  }
  renderer.setAnimationLoop((frameTs) => {
    const dt = clock.getDelta(), k = 1 - Math.exp(-dt * 3.5);   // suavizado independiente del fps
    const g = target();
    setDockVars(dockLayout());
    pose.x += (g.x - pose.x) * k;
    pose.y += (g.y - pose.y) * k;
    pose.s += (g.s - pose.s) * k;
    const layoutOn = mapOn || sides.size > 0;
    if (layoutOn !== lastLayout) { lastLayout = layoutOn; settle = true; mom.set(0, 0); }   // al cambiar la distribucion, vuelve a su sitio
    if (menu.busy) avatarInput.lock('menu-busy'); else avatarInput.unlock('menu-busy');
    if (mapCornerOnly()) avatarInput.lock('map-scale'); else avatarInput.unlock('map-scale');
    const cardOn = assistantOn();
    if (cardOn !== assistant.isShown) { if (cardOn) assistant.show(); else assistant.hide(); settle = true; }
    if (cardOn) avatarInput.lock('assistant-home'); else avatarInput.unlock('assistant-home');
    if (sentiment.isOpen) avatarInput.lock('sentiment'); else avatarInput.unlock('sentiment');   // en la sala Simi no se arrastra ni se escala: su sitio es el hueco
    if (!sentiment.isOpen) gaze.release();   // red de seguridad: aunque la sala falle al cerrarse, la mirada no queda pegada
    if (settle && !drag) {
      user.x += (0 - user.x) * k; user.y += (0 - user.y) * k;
      mom.multiplyScalar(0.82);
      if (Math.hypot(user.x, user.y) < 0.002 && mom.lengthSq() < 0.0008) { user.x = user.y = 0; mom.set(0, 0); settle = false; }
    } else stepFling(dt);
    if (intro.t0) {
      const p = Math.min(1, (performance.now() - intro.t0) / 950);
      intro.k = 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);   // easeOutBack suave
      if (p >= 1) { intro.k = 1; intro.t0 = 0; }
    }
    // video del mapa. cycleT es el reloj MAESTRO del bucle de 4 s: avanza con el tiempo real y nunca salta (ni al cambiar de
    // tamano, de clip o al reabrir el mapa); el video lo sigue (simiVideo.sync) y solo se muestra cuando va al paso.
    const corner = mapCornerOnly();
    if (s.setLod) {   // LOD 'auto': 30 % mientras se mueve (transiciones, arrastre) y en la esquina del mapa; 50 % quieta en la home
      const moving = Math.abs(g.x - pose.x) + Math.abs(g.y - pose.y) + Math.abs(g.s - pose.s) > 2e-3 || settle || !!intro.t0 || !!drag || mom.lengthSq() > 1e-6;
      lodCalm = moving ? 0 : lodCalm + dt;
      s.setLod(moving || corner ? LOD_AUTO_LEVELS[1] : lodCalm > 0.3 ? LOD_AUTO_LEVELS[0] : s.lodLevel());
    }
    cycleT = (cycleT + dt) % VIDEO_LOOP;
    const vOn = !!simiVideo && mapOn;
    if (simiVideo) { if (mapOn) { simiVideo.start(); simiVideo.sync(cycleT); } else simiVideo.stop(); }
    // asentada = en su sitio Y con el giro ya en la pose grabada (el giro se suaviza por cuadro: con pocos fps tarda en llegar)
    const rest = vOn && corner ? mapRestSpec().pose : null;
    const vState = vOn ? {
      mapCorner: corner, hasClip: simiVideo.ready() && simiVideo.synced(),
      settled: Math.abs(g.x - pose.x) + Math.abs(g.y - pose.y) + Math.abs(g.s - pose.s) < 1e-3 && !!rest
        && Math.abs(s.root.rotation.y - rest.yaw) + Math.abs(s.root.rotation.x - rest.pitch) + Math.abs(s.root.rotation.z) < 2e-3,
      userOff: user.x !== 0 || user.y !== 0 || mom.lengthSq() > 0, drag: !!drag || !!pendingDrag, intro: !!intro.t0, settle,
      menuBusy: menu.busy, active: s.active(), sentiment: sentiment.isOpen,
    } : null;
    if (simiVideo) simiVideo.state = vState;   // diagnostico: __simiVideo.state dice que condicion frena el video
    const wantVideo = vOn && !simiVideo.hold && canShowVideo(vState);
    vCalm = wantVideo ? vCalm + dt : 0;
    if (vCalm > 0.3) simiVideo.show();
    const videoShown = wantVideo && simiVideo.visible && simiVideo.present();   // pinta el cuadro del clip que toca a cycleT
    s.actions.idle.time = (((cycleT - dt) % 2) + 2) % 2;   // el idle (ciclo de 2 s) siempre al paso del reloj del bucle
    s.update(dt, vOn ? cycleT : undefined);
    bobT += dt;
    const rise = (1 - Math.min(1, intro.k)) * 0.12 * pose.s;
    // flota; en el mapa con periodo de 4 s (el del video), mezclando ambas formulas 0.6 s al entrar o salir para no saltar
    bobMix = THREE.MathUtils.clamp(bobMix + (corner ? dt : -dt) / 0.6, 0, 1);
    const bob = THREE.MathUtils.lerp(Math.sin(bobT * 1.3), Math.sin(cycleT * Math.PI * 2 / VIDEO_LOOP), bobMix) * 0.04 * pose.s;
    s.root.position.set(0, 0.45 + bob - rise, 0);
    s.root.scale.setScalar(Math.max(0.001, intro.k) * pose.s * effectiveAvatarScale({ mapCorner: mapCornerOnly() }));
    s.followHelmet();
    // lens shift: coloca a Simi en pantalla sin mover el modelo (ver arriba)
    const W = innerWidth, H = innerHeight, pxPerWorld = (H / 2) / half();
    camera.setViewOffset(W, H, -(pose.x + user.x) * pxPerWorld, (pose.y + user.y - 0.45) * pxPerWorld, W, H);
    // mira de frente y sigue un poco al raton: el giro depende de donde esta el puntero RESPECTO A ELLA, no de la pantalla
    const ax = (pose.x + user.x) / (half() * camera.aspect), ay = (pose.y + user.y - 0.45) / half();
    const rk = document.documentElement.dataset.theme === 'space' ? 0.6 : 1;   // con casco la cabeza gira menos para no rozar la pared
    // si una seccion fija la mirada (Sentiment: el celular) Simi mira ese punto en vez del puntero; sin objetivo, todo igual que siempre
    const gz = gaze.frame(dt, W, H);
    const yaw = gz ? THREE.MathUtils.clamp((gz.x - ax) * gz.yawK, -gz.yawMax, gz.yawMax) * rk + gz.bias
      : THREE.MathUtils.clamp((mouse.x - ax) * 0.35, -0.4, 0.4) * rk + g.bias;
    const pitch = gz ? THREE.MathUtils.clamp(-(gz.y - ay) * gz.pitchK, -gz.pitchMax, gz.pitchMax) * rk
      : THREE.MathUtils.clamp(-(mouse.y - ay) * 0.2, -0.25, 0.25) * rk;
    const kr = gz ? 1 - Math.exp(-dt * gz.rate) : 0.05;   // el puntero conserva su 0.05 por cuadro
    const nodNow = gz ? gz.nod : (Math.abs(nodApplied) > 1e-4 ? nodApplied * Math.exp(-dt * 10) : 0);   // al soltar, el asentimiento se apaga solo
    s.root.rotation.y += (yaw - s.root.rotation.y) * kr;
    const baseX = s.root.rotation.x - nodApplied;   // el asentimiento se suma DESPUES de suavizar; si no, el suavizado lo recortaria
    s.root.rotation.x = baseX + (pitch + vel.y * 0.5 - baseX) * kr + nodNow; nodApplied = nodNow;
    s.root.rotation.z += (-vel.x * 0.5 - s.root.rotation.z) * 0.15;
    s.physics(dt);   // fisica: bigote, pelitos y orejas siguen el movimiento de la cabeza (simi-springs.js)
    vel.multiplyScalar(0.85);
    simiLog.state('simi', {
      inputMode: avatarInput.mode,
      locks: avatarInput.locks,
      menuPhase: menu.phase,
      drag: !!drag,
      pendingDrag: !!pendingDrag,
      mapOn,
      sidePanels: sides.size,
      avatarScale,
      effectiveScale: effectiveAvatarScale({ mapCorner: mapCornerOnly() }),
    });
    // con tope: solo en los cuadros que marca frame-gate.js; a tope mientras la arrastran y al volver del video (ese cuadro ya).
    // Con el video visible #stage no se dibuja.
    const free = drag || pendingDrag || (simiVideo && simiVideo.visible);
    if (!videoShown && (free || drawThisFrame(frameTs, mapOn ? MAP_FPS : HOME_FPS))) renderer.render(scene, camera);
    if (simiVideo && !videoShown) simiVideo.hide();    // salida: el 3D ya se pinto en este cuadro
  });
  const hitSimiStrict = (pt) => {
    if (document.elementFromPoint(pt.x ?? pt.clientX, pt.y ?? pt.clientY)?.closest?.(UI)) return false;
    return !!simi.pick(ndc(pt), camera);
  };
  const hitSimiLoose = (pt) => {
    const x = pt.x ?? pt.clientX, y = pt.y ?? pt.clientY;
    if (document.elementFromPoint(x, y)?.closest?.(UI)) return false;
    if (simi.pick(ndc(pt), camera)) return true;
    const fc = faceCircle(simi.root, document.documentElement.dataset.theme === 'space' ? 0.64 : 0.42);
    return Math.hypot(x - fc.x, y - fc.y) <= fc.r * 1.5;
  };
  simiLog.bindPointerHooks({
    overSimi: hitSimiStrict,
    getContext: () => ({ inputMode: avatarInput.mode, menuPhase: menu.phase }),
  });
  bindAvatarPinch({
    input: avatarInput,
    ready: () => !!simi && !mapCornerOnly() && !avatarInput.isLocked('menu-busy') && !avatarInput.isLocked('map-scale'),
    overSimi: hitSimiStrict,
    nearSimi: hitSimiLoose,
    onPinchStart: () => {
      pendingDrag = null;
      if (drag) { drag = null; document.body.style.cursor = ''; avatarInput.end('drag'); }
      mom.set(0, 0);
      simiLog.event('gesture.pinchStart', {});
    },
    onPinchEnd: () => { simi.expr('feliz', 0.8); simiLog.event('gesture.pinchEnd', { scale: getAvatarScale() }); },
  });
  addEventListener('simi-pinch-start', () => { pendingDrag = null; drag = null; });
  const shortcut = new URLSearchParams(location.search).get('open');
  if (['map', 'chat', 'kpi', 'summary', 'strategies', 'sentiment', 'settings'].includes(shortcut)) setTimeout(() => select(shortcut), 600);
}).catch((e) => { boot.fail(e); toast('No se pudo cargar el modelo: ' + e.message + '. Sirve la carpeta web/ por http.'); });

// el canvas no recibe eventos (deja pasar al mapa); Simi se detecta con raycast sobre la ventana
let down = null, swallowed = false;   // swallowed: el pointerdown cayo sobre el avatar con el menu ocupado: su clic se ignora
// Click sostenido sobre Simi: lo arrastra por la pantalla (un click corto sigue abriendo el menu). Se atiende en la fase de
// captura y se corta la propagacion para que el mapa no se desplace a la vez.
// el puntero convertido a unidades de la posicion en pantalla de Simi (las mismas de pose + user)
const onPlane = (e, out) => { const p = ndc(e); return out.set(p.x * half() * camera.aspect, 0.45 + p.y * half(), 0); };
const tmp = new THREE.Vector3();
const place = () => new THREE.Vector3(pose.x + user.x, pose.y + user.y, 0);   // donde esta Simi en pantalla
const overSimi = (e) => simi && !(e.target.closest && e.target.closest(UI)) && simi.pick(ndc(e), camera);
addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY };   // aqui tambien: stopPropagation impide que llegue el listener de abajo
  swallowed = false;
  if (e.button !== 0 || !overSimi(e)) return;
  if (menu.busy || avatarInput.busy) { swallowed = true; simiLog.event('pointer.blocked', { reason: 'busy' }); e.stopPropagation(); return; }
  if (!avatarInput.canStart('drag')) return;
  const p = onPlane(e, new THREE.Vector3());
  if (!p) return;
  mom.set(0, 0);
  const payload = { id: e.pointerId, x0: e.clientX, y0: e.clientY, off: p.sub(place()), moved: false, t0: performance.now(), pt: 0 };
  if (e.pointerType === 'touch') { pendingDrag = payload; drag = null; }
  else { drag = payload; pendingDrag = null; }
  simiLog.event('pointer.dragArm', { touch: e.pointerType === 'touch' });
  e.stopPropagation();
}, true);
for (const type of ['mousedown', 'touchstart']) addEventListener(type, (e) => {   // el mapa escucha eventos de raton y tactil
  const pt = e.touches ? e.touches[0] : e;
  if ((e.button || 0) === 0 && pt && overSimi({ clientX: pt.clientX, clientY: pt.clientY, target: e.target })) e.stopPropagation();
}, true);
addEventListener('pointermove', (e) => {
  if (!drag && pendingDrag && pendingDrag.id === e.pointerId && avatarInput.mode !== 'pinch') {
    if (Math.hypot(e.clientX - pendingDrag.x0, e.clientY - pendingDrag.y0) > 5) {
      drag = pendingDrag; pendingDrag = null;
    }
  }
  if (!drag) return;
  if (avatarInput.mode === 'pinch') return;
  if (e.buttons === 0) { endDrag(); return; }
  if (e.pointerId !== drag.id) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
  if (!drag.moved) {
    if (!avatarInput.begin('drag')) { drag = null; return; }
    drag.moved = true; menu.close(); hint.style.opacity = 0; document.body.style.cursor = 'grabbing'; simi.expr('sorpresa', 0);
  }
  const p = onPlane(e, tmp);
  if (!p) return;
  const next = p.sub(drag.off);
  const b = screenBounds();
  next.x = THREE.MathUtils.clamp(next.x, b.minX, b.maxX);
  next.y = THREE.MathUtils.clamp(next.y, b.minY, b.maxY);
  const cur = place();
  const now = performance.now();
  const dt = drag.pt ? Math.min(0.05, (now - drag.pt) / 1000) : 0.016;
  drag.pt = now;
  const dx = next.x - cur.x, dy = next.y - cur.y;
  vel.add(new THREE.Vector3(dx, dy, 0).multiplyScalar(0.5));
  if (dt > 0) {
    const vx = dx / dt, vy = dy / dt;
    mom.x += (vx - mom.x) * 0.42;
    mom.y += (vy - mom.y) * 0.42;
  }
  user.x = next.x - pose.x; user.y = next.y - pose.y; settle = false;
});
const endDrag = () => {
  if (!drag && !pendingDrag) return;
  if (!drag) { pendingDrag = null; return; }
  const d = drag; drag = null; pendingDrag = null;
  document.body.style.cursor = '';
  if (d.moved) avatarInput.end('drag');
  if (!d.moved) return;
  const hold = (performance.now() - d.t0) / 1000;
  const boost = THREE.MathUtils.clamp(0.55 + hold * 0.45, 0.55, 1.4);
  mom.multiplyScalar(boost);
  const cap = 4.5;
  if (mom.length() > cap) mom.multiplyScalar(cap / mom.length());
  if (mom.length() > 0.35) simi.expr('feliz', 0.7);
  else simi.expr('feliz', 1.15);
};
addEventListener('pointerup', endDrag);
addEventListener('blur', endDrag);
addEventListener('dragstart', (e) => e.preventDefault());   // el arrastre nativo del navegador cancelaria el nuestro
addEventListener('pointercancel', endDrag);
// Simi mira al cursor y la mano de arrastre aparece sobre ella: solo con FOLLOW_POINTER (interfaz tactil: sin cursor que seguir,
// y el raycast en cada movimiento costaba CPU); sin el, mira de frente
if (FOLLOW_POINTER) addEventListener('pointermove', (e) => {
  const p = ndc(e); mouse.x = p.x; mouse.y = p.y;
  if (simi && !drag) document.body.style.cursor = simi.pick(p, camera) ? 'grab' : '';
});
addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
addEventListener('click', (e) => {
  const moved = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5;   // arrastrar el mapa no es click en Simi
  if (swallowed) { swallowed = false; return; }
  if (!simi || moved || menu.busy || avatarInput.busy || e.target.closest('.rmenu-item, .chatBar, .chatChips, .voiceBar, #pane, #globe button, .mapboxgl-ctrl, .cump-legend, .ent-card, .country-picker, .mapboxgl-popup, .ah-top, .ah-ask, .ah-tiles, .sentiment')) return;
  const pk = simi.pick(ndc(e), camera);
  if (!pk) return;
  if (anyFeatureOpen()) {
    simiLog.event('feature.dismiss', { nose: !!pk.nose });
    closeAllFeatures();
    hint.style.opacity = 0;
    simi.expr(pk.nose ? 'sorpresa' : 'feliz', pk.nose ? 1.1 : 0.9);
    settle = true;
    return;
  }
  if (getHome() === 'assistant') { simi.expr(pk.nose ? 'sorpresa' : 'feliz', 1.2); return; }
  simiLog.event('menu.toggle', { open: menu.isOpen });
  hint.style.opacity = 0;
  if (!menu.isOpen) simi.expr('feliz', 1.5);
  menu.toggle();
});

// Volver al inicio: al cerrar una funcion (mapa, chat, KPI, resumen, voz) Simi vuelve al centro y el menu se despliega solo,
// con la animacion de espiral. Espera a que no quede nada abierto y a que el menu termine de replegarse.
let homeTimer = 0;
function backHome(tries = 12) {
  clearTimeout(homeTimer);
  homeTimer = setTimeout(() => {
    const anyOpen = mapOn || [chat, kpi, summary, strategies, sentiment, voice, settings].some((p) => p && p.isOpen);
    if (anyOpen || drag || avatarInput.busy || getHome() === 'assistant') return;
    if (menu.phase === 'closed') { hint.style.opacity = 0; menu.open(); }
    else if (menu.phase === 'closing' && tries > 0) backHome(tries - 1);   // aun replegandose: reintentar
  }, 450);
}

// un solo panel a la vez (el mapa puede quedar detras)
const panels = () => ({ chat, kpi, summary, strategies, sentiment, voice, settings });
function anyFeatureOpen() {
  return mapOn || Object.values(panels()).some((p) => p && p.isOpen);
}
function closeAllFeatures() {
  if (mapOn) closeGlobe();
  for (const p of Object.values(panels())) if (p?.isOpen) p.close();
}
function openPanel(name, opts) {
  for (const [n, p] of Object.entries(panels())) if (n !== name) p.close();
  panels()[name].open(opts);
}
function select(id) {
  if (id === 'map') { if (mapOn) closeGlobe(); else showMap(); }
  else if (id === 'chat') openPanel('chat');
  else if (id === 'kpi') openPanel('kpi');
  else if (id === 'summary') openPanel('summary');
  else if (id === 'strategies') openPanel('strategies');
  else if (id === 'sentiment') { if (mapOn) closeGlobe(); openPanel('sentiment'); }   // pantalla completa: el mapa no se queda detras
  else if (id === 'settings') openPanel('settings');
  else if (id === 'mic') { if (voice.isOpen) voice.close(); else openPanel('voice'); }
}
