// liquid-glass.js: comportamiento del tema "Vidrio líquido" (html[data-theme="glass"], estilos en liquid-glass.css).
// 1) Reflejo que sigue al puntero: --lx / --ly (en %) en el control de vidrio bajo el puntero; la luz al tocar nace ahí.
// 2) Refraccion real (lensing) solo en Chromium: es el unico motor que pinta backdrop-filter: url(#filtro). Safari lo acepta como
//    valido y no dibuja nada, asi que @supports no sirve: se detecta el motor. Por cada tamaño de control se genera un mapa de
//    lente en <canvas> (R = desplazamiento X, G = Y, 128 = nada; maximo en el filo) y un filtro SVG feDisplacementMap.
//    Los demas navegadores se quedan con el blur + saturacion de liquid-glass.css.
// Nada de esto corre fuera del tema glass, con transparencia reducida, contraste alto o movimiento reducido (el reflejo).

const SELECTOR = '.ent-card .ent-tilt, .cl-card, .bus-panel, .rmenu-item, #globe > button, #globe > .globe-modes, .ent-views button, .deck-btn, .chatBar, .voiceBar, .chatBar button, .ah-ask, .ah-mic, .ah-send';
// lente del laboratorio (refraccion SVG) solo en paneles y barras anchas. Los controles chicos (botones redondos, chips, menu
// radial, columna de vistas) llevan el vidrio con blur CSS de liquid-glass.css: en 48 px la refraccion casi no se ve y eran 32
// filtros SVG de 3 pasadas que Chromium recalcula en CADA cuadro en que algo cambia en pantalla (medido: 30 fps -> 42 fps sin ellos)
// Sin el buscador del mapa (.bus-panel): la lente deja ver nitidos los pines de detras y el texto se perdia con el fondo; lleva el
// vidrio esmerilado casi opaco de ui.css (#globe .bus-panel). Para volver a refractarlo, agregarlo aqui.
const REFRACT = '#globe > .globe-modes, .ent-panel, .cl-card, .chatBar, .voiceBar, .ah-ask, .lg-lab';
const NS = 'http://www.w3.org/2000/svg';
import { FOLLOW_POINTER } from './ui-mode.js';

const isGlass = () => document.documentElement.dataset.theme === 'glass';
const mq = (q) => { try { return matchMedia(q).matches; } catch (e) { return false; } };
const reduced = () => mq('(prefers-reduced-transparency: reduce)') || mq('(prefers-contrast: more)');
const isChromium = () => {
  try { return !!(navigator.userAgentData?.brands?.some((b) => /Chromium/i.test(b.brand)) || window.chrome); } catch (e) { return false; }
};

// ---- reflejo que sigue al puntero (un solo listener, delegado); apagado en la interfaz tactil (ui-mode.js FOLLOW_POINTER) ----
if (FOLLOW_POINTER) addEventListener('pointermove', (e) => {
  if (!isGlass() || mq('(prefers-reduced-motion: reduce)')) return;
  const el = e.target?.closest?.(SELECTOR);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  el.style.setProperty('--lx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
  el.style.setProperty('--ly', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
}, { passive: true });
addEventListener('pointerdown', (e) => {   // en tactil no hay pointermove previo: la luz nace donde cae el dedo
  if (!isGlass()) return;
  const el = e.target?.closest?.(SELECTOR);
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  el.style.setProperty('--lx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
  el.style.setProperty('--ly', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
  lightNeighbors(el);
}, { passive: true });

// ---- la luz del toque se extiende a los vidrios vecinos (mismo grupo: columna de vistas, menu radial, barra) ----
const GROUPS = '.ent-views, .globe-modes, .rmenu, .chatBar, .ah-ask, .country-picker, .exe-viz';
function lightNeighbors(el) {
  if (mq('(prefers-reduced-motion: reduce)')) return;
  const group = el.closest(GROUPS);
  if (!group) return;
  const r0 = el.getBoundingClientRect();
  for (const n of group.querySelectorAll(SELECTOR + ', .cp-card, .exe-viz button')) {
    if (n === el) continue;
    const r = n.getBoundingClientRect();
    // mas luz mientras mas cerca; desde el lado que mira al toque
    const d = Math.hypot(r.left + r.width / 2 - (r0.left + r0.width / 2), r.top + r.height / 2 - (r0.top + r0.height / 2));
    const k = Math.max(0, 1 - d / 220);
    if (!k) continue;
    n.style.setProperty('--lg-near', k.toFixed(2));
    n.style.setProperty('--lx', ((r0.left + r0.width / 2 - r.left) / r.width * 100).toFixed(0) + '%');
    n.style.setProperty('--ly', ((r0.top + r0.height / 2 - r.top) / r.height * 100).toFixed(0) + '%');
    n.classList.add('lg-near');
    clearTimeout(n.__lgNear);
    n.__lgNear = setTimeout(() => n.classList.remove('lg-near'), 420);
  }
}

// ---- el vidrio retrocede cuando la ventana pierde el foco (como en iPad / Mac) ----
addEventListener('blur', () => document.documentElement.classList.add('lg-away'));
addEventListener('focus', () => document.documentElement.classList.remove('lg-away'));

// ---- los brillos responden a la inclinacion del dispositivo (pantallas tactiles; sin pedir permisos) ----
if (FOLLOW_POINTER && typeof DeviceOrientationEvent !== 'undefined' && mq('(pointer: coarse)')) {
  let raf = 0;
  addEventListener('deviceorientation', (e) => {
    if (!isGlass() || mq('(prefers-reduced-motion: reduce)') || e.gamma == null) return;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const x = Math.max(0, Math.min(100, 50 + (e.gamma || 0) * 1.4));          // izquierda / derecha
      const y = Math.max(0, Math.min(100, 30 + ((e.beta || 45) - 45) * 1.2));   // inclinado hacia el usuario = luz arriba
      document.documentElement.style.setProperty('--lgx', x.toFixed(0) + '%');
      document.documentElement.style.setProperty('--lgy', y.toFixed(0) + '%');
    });
  }, { passive: true });
}

// ---- bordes de desplazamiento: el contenido se disuelve solo del lado por donde hay mas (arriba si ya bajo, abajo si falta) ----
const SCROLLERS = '.bus-results, .win .winBody, .chatWin .log, .exe-diag-pop ul, .deck-body';
function edges(el) {
  el.classList.toggle('lg-st', el.scrollTop > 2);
  el.classList.toggle('lg-sb', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
}
addEventListener('scroll', (e) => {
  if (isGlass() && e.target instanceof Element && e.target.matches(SCROLLERS)) edges(e.target);
}, { passive: true, capture: true });

// ---- selectores de segmentos: un lente de vidrio se desliza (y se estira) hasta la opcion elegida ----
const SEGMENTS = '.exe-viz, .seg';
function segments() {
  for (const g of document.querySelectorAll(SEGMENTS)) {
    const on = g.querySelector('[aria-checked="true"], button.on');
    if (!on || !g.offsetWidth) { g.style.removeProperty('--seg-w'); continue; }
    g.style.setProperty('--seg-l', on.offsetLeft + 'px');
    g.style.setProperty('--seg-w', on.offsetWidth + 'px');
  }
}
addEventListener('click', (e) => {
  if (isGlass() && e.target instanceof Element && e.target.closest(SEGMENTS)) setTimeout(segments, 30);   // tras el repintado de la opcion elegida
}, true);   // en captura: la ficha redibuja sus botones en el mismo clic y el boton tocado sale del documento

// ---- refraccion (Chromium) ----

// Motor optico portado de la demo de referencia ("Liquid Glass — Optica de Refraccion Real"):
// - menisco: centro plano y cristalino, borde curvo de `bezel` px. La normal sale del gradiente del SDF del rectangulo
//   redondeado y la fuerza sigue (1 - u)^1.85 con u = profundidad / bezel; los ultimos 2 px del contorno se atenuan a 0.
// - el desplazamiento apunta siempre hacia adentro y se recorta (clamping) para que ningun canal muestree fuera del
//   elemento ni con la aberracion cromatica maxima: sin franjas ni bordes negros.
// - dispersion cromatica: R, G y B se desplazan con escalas distintas (1 + c, 1, 1 - c) y se recombinan con
//   feComposite aritmetico; el desenfoque previo usa edgeMode="duplicate".
const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** SDF exacto de un rectangulo redondeado centrado en (0, 0): < 0 dentro, 0 en el contorno. */
export function sdRoundedBox(px, py, bx, by, rad) {
  const qx = Math.abs(px) - (bx - rad);
  const qy = Math.abs(py) - (by - rad);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

/** Distancia del centro al contorno del rectangulo redondeado a lo largo del rayo (ux, uy) unitario. */
export function borderAlongRay(ux, uy, hw, hh, rad) {
  const ax = Math.max(0, hw - rad), ay = Math.max(0, hh - rad);
  const absUx = Math.abs(ux), absUy = Math.abs(uy);
  const tBox = Math.min(absUx > 1e-6 ? hw / absUx : 1e9, absUy > 1e-6 ? hh / absUy : 1e9);
  if (tBox * absUx <= ax || tBox * absUy <= ay) return tBox;   // lado recto
  const bb = ax * absUx + ay * absUy, c = ax * ax + ay * ay - rad * rad;   // arco de la esquina
  return bb + Math.sqrt(Math.max(0, bb * bb - c));
}

/**
 * Mapa de desplazamiento (RGBA de w×h): R = X, G = Y (128 = sin desplazamiento).
 * maxScale: la escala mayor que lo usara (la del canal rojo con dispersion), para el clamping.
 * physics: 'meniscus' (centro plano, borde curvo de `bezel` px) o 'sphere' (cupula 3D con la ley de Snell:
 *   desviacion δ(ρ) = 2·(asin ρ − asin(ρ / n)), aire → medio → aire, con n = ior; converge hacia el centro en todo el cuerpo).
 */
export function lensMapData(w, h, radius, bezel, maxScale = 45, physics = 'meniscus', ior = 1.45) {
  const data = new Uint8ClampedArray(w * h * 4);
  const halfW = w / 2, halfH = h / 2;
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const effBezel = Math.max(4, Math.min(bezel, halfW, halfH));
  const halfMax = Math.max(0.5, maxScale * 0.5);
  const eps = 1;
  const sphere = physics === 'sphere';
  const n = Math.max(1.05, Math.min(1.8, ior));
  const maxDelta = Math.max(0.05, 2 * (Math.asin(0.985) - Math.asin(0.985 / n)));
  const normSnell = Math.max(0.15, Math.sin(Math.min(Math.PI * 0.49, maxDelta)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x - halfW + 0.5, py = y - halfH + 0.5;
      const dist = sdRoundedBox(px, py, halfW, halfH, r);
      let dispX = 0, dispY = 0;
      if (dist < 0) {
        const inset = -dist;
        const outerFeather = smoothstep(0, 2, inset);
        if (sphere) {
          const d0 = Math.hypot(px, py);
          if (d0 > 1e-4) {
            const ux = px / d0, uy = py / d0;
            const rho = Math.min(0.985, d0 / Math.max(1, borderAlongRay(ux, uy, halfW, halfH, r)));
            const z = Math.sqrt(Math.max(0, 1 - rho * rho));
            const delta = 2 * (Math.asin(rho) - Math.asin(rho / n));
            const mag = Math.min(1, (Math.sin(Math.min(Math.PI * 0.49, delta)) / normSnell) * (0.35 + 0.65 * (1 - z * 0.55))) * outerFeather;
            dispX = -ux * mag;
            dispY = -uy * mag;
          }
        } else if (inset < effBezel) {
          const dx = sdRoundedBox(px + eps, py, halfW, halfH, r) - sdRoundedBox(px - eps, py, halfW, halfH, r);
          const dy = sdRoundedBox(px, py + eps, halfW, halfH, r) - sdRoundedBox(px, py - eps, halfW, halfH, r);
          const len = Math.hypot(dx, dy) || 1;
          const t = 1 - inset / effBezel;
          const mag = Math.pow(t, 1.85) * smoothstep(0, 0.12, t) * outerFeather;
          dispX = -(dx / len) * mag;
          dispY = -(dy / len) * mag;
        }
      }
      // clamping estricto dentro de [2, w - 3] x [2, h - 3] para el canal de mayor escala
      const maxRight = Math.max(0, (w - 3 - x) / halfMax), maxLeft = Math.min(0, (2 - x) / halfMax);
      const maxDown = Math.max(0, (h - 3 - y) / halfMax), maxUp = Math.min(0, (2 - y) / halfMax);
      const sx = Math.max(-1, Math.min(1, Math.max(maxLeft, Math.min(maxRight, dispX))));
      const sy = Math.max(-1, Math.min(1, Math.max(maxUp, Math.min(maxDown, dispY))));
      const i = (y * w + x) * 4;
      data[i] = Math.round(128 + sx * 127);
      data[i + 1] = Math.round(128 + sy * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return data;
}

// ---- laboratorio optico: parametros que el usuario ajusta (se recuerdan en este navegador) ----
const OPTICS_KEY = 'simi-glass-optics';
export const OPTICS_DEFAULTS = Object.freeze({ mode: 'liquid', physics: 'meniscus', refraction: 36, bevel: 36, ior: 1.45, chroma: 14, blur: 1, fresnel: 85 });
export const OPTICS_LIMITS = Object.freeze({ refraction: [0, 80, 1], bevel: [12, 64, 2], ior: [1.1, 1.65, 0.01], chroma: [0, 40, 1], blur: [0, 10, 0.2], fresnel: [0, 100, 5] });
/** Normaliza un objeto de parametros: valores fuera de rango o invalidos vuelven al rango o al de fabrica. */
export function sanitizeOptics(o = {}) {
  const out = { ...OPTICS_DEFAULTS };
  if (o.mode === 'liquid' || o.mode === 'classic') out.mode = o.mode;
  if (o.physics === 'meniscus' || o.physics === 'sphere') out.physics = o.physics;
  for (const [k, [lo, hi]] of Object.entries(OPTICS_LIMITS)) {
    const v = Number(o[k]);
    if (o[k] !== undefined && o[k] !== null && o[k] !== '' && Number.isFinite(v)) out[k] = Math.max(lo, Math.min(hi, v));
  }
  return out;
}
/** Material segun el indice de refraccion (como en la demo). */
export const iorName = (n) => (n < 1.24 ? 'Gel óptico' : n < 1.38 ? 'Agua' : n < 1.49 ? 'Cristal' : n < 1.58 ? 'Vidrio' : 'Zafiro');
let optics = (() => { try { return sanitizeOptics(JSON.parse(localStorage.getItem(OPTICS_KEY) || '{}')); } catch (e) { return { ...OPTICS_DEFAULTS }; } })();
export const getOptics = () => ({ ...optics });
// parte de la firma que obliga a regenerar el mapa (desenfoque y Fresnel se cambian en el sitio)
const mapSig = () => `${optics.physics}${optics.refraction}b${optics.bevel}n${optics.ior}c${optics.chroma}`;

function opticsVars() {
  const root = document.documentElement;
  if (!root?.style) return;
  root.style.setProperty('--fresnel', (optics.fresnel / 100).toFixed(2));
  root.style.setProperty('--schlick-f0', Math.pow((1 - optics.ior) / (1 + optics.ior), 2).toFixed(4));   // Schlick: R0
  root.classList.toggle('lg-classic', optics.mode === 'classic');
  root.classList.toggle('lg-sphere', optics.physics === 'sphere');
}

/** Cambia parametros del laboratorio; los mapas se regeneran en el siguiente cuadro (un solo trabajo por cuadro). */
export function setOptics(patch) {
  const prev = optics;
  optics = sanitizeOptics({ ...optics, ...patch });
  try { localStorage.setItem(OPTICS_KEY, JSON.stringify(optics)); } catch (e) { /* sin almacenamiento */ }
  opticsVars();
  const remap = ['mode', 'physics', 'refraction', 'bevel', 'ior', 'chroma'].some((k) => prev[k] !== optics[k]);
  if (remap) relens();
  else if (prev.blur !== optics.blur) for (const f of filters.values()) f.blur.setAttribute('stdDeviation', blurOf(f.thick));
  dispatchEvent(new CustomEvent('opticschange', { detail: getOptics() }));
}
export const resetOptics = () => setOptics(OPTICS_DEFAULTS);

let relensRaf = 0;
function relens() {
  if (relensRaf) return;
  relensRaf = requestAnimationFrame(() => {
    relensRaf = 0;
    for (const f of filters.values()) svg?.querySelector(`#${CSS.escape(f.id)}`)?.remove();
    filters.clear();
    for (const el of watched) applyLens(el, false);
  });
}

let svg = null;
const filters = new Map();   // 'w×h×r…' -> { id, blur, thick }
const watched = new Set();

function ensureSvg() {
  if (svg) return svg;
  svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.style.pointerEvents = 'none';
  document.body.appendChild(svg);
  return svg;
}

// paneles grandes (fichas, leyenda, buscador) y controles chicos usan el mismo motor con valores de la demo:
// tarjeta = bisel 36 px, refraccion 36, dispersion 14 %, blur 1 px; controles = bisel 30 % del lado menor, blur 0.4 px
const CARDS = '.ent-panel, .cl-card, .bus-panel, .lg-lab';
const MAX_FILTERS = 80;   // cada tamaño distinto crea un filtro: se descartan los mas viejos sin uso
const blurOf = (thick) => (thick ? optics.blur : optics.blur * 0.4).toFixed(2);
const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
const fe = (name, attrs) => set(document.createElementNS(NS, name), attrs);

function filterFor(w, h, radius, thick = false, animate = true) {
  // tarjetas: los valores del laboratorio tal cual; controles chicos: bisel proporcional al lado menor y refraccion
  // proporcional (con la de fabrica, 36, dan los mismos valores de antes), dispersion x1.15 como la gota de la demo
  const k = optics.refraction / 36;
  const bezel = thick ? optics.bevel : Math.max(6, Math.round(Math.min(w, h) * 0.3 * (optics.bevel / 36)));
  const base = thick ? optics.refraction : Math.min(26, Math.max(12, Math.min(w, h) * 0.42)) * k;
  const chroma = (optics.chroma / 100) * (thick ? 1 : 1.15);
  const scales = [base * (1 + chroma), base, Math.max(0, base * (1 - chroma))];
  const key = `${w}x${h}x${radius}${thick ? 't' : ''}${mapSig()}`;
  if (filters.has(key)) return filters.get(key).id;
  // se descartan los mas viejos que YA NADIE USA: si se borra el filtro de una ficha visible, Chromium ignora todo su
  // backdrop-filter (sin lente ni desenfoque) y la ficha se queda distinta a las demas
  if (filters.size >= MAX_FILTERS) {
    const used = new Set();
    for (const el of watched) if (el.isConnected) used.add((el.style.backdropFilter.match(/#([\w-]+)/) || [])[1]);
    for (const [k, old] of filters) {
      if (filters.size < MAX_FILTERS) break;
      if (used.has(old.id)) continue;
      filters.delete(k);
      svg?.querySelector(`#${CSS.escape(old.id)}`)?.remove();
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(lensMapData(w, h, radius, bezel, Math.max(1, scales[0]), optics.physics, optics.ior), w, h), 0, 0);
  const id = 'lg-lens-' + key.replace(/[^\w-]/g, '_');
  const f = fe('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
  f.append(
    fe('feImage', { href: canvas.toDataURL(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }),
  );
  const blur = fe('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: blurOf(thick), edgeMode: 'duplicate', result: 'soft' });
  f.append(blur);
  // un desplazamiento por canal, cada uno con su escala, y se aisla su color
  const MATRIX = ['1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'];
  const disps = scales.map((sc, i) => {
    const d = fe('feDisplacementMap', { in: 'soft', in2: 'map', scale: sc.toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + i });
    f.append(d, fe('feColorMatrix', { in: 'd' + i, type: 'matrix', values: MATRIX[i], result: 'c' + i }));
    return d;
  });
  // recombinacion aritmetica exacta (suma de canales) sin franjas negras
  f.append(
    fe('feComposite', { in: 'c0', in2: 'c1', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' }),
    fe('feComposite', { in: 'rg', in2: 'c2', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rgb' }),
  );
  ensureSvg().appendChild(f);
  filters.set(key, { id, blur, thick });
  if (animate) materialize(disps, scales);
  return id;
}

/** La lente crece de 0 a su fuerza en ~0.5 s: el vidrio se materializa modulando la refraccion (los tres canales). */
function materialize(disps, targets) {
  if (mq('(prefers-reduced-motion: reduce)')) return;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 520);
    const e = 1 - Math.pow(1 - k, 3);
    disps.forEach((d, i) => d.setAttribute('scale', (targets[i] * e).toFixed(2)));
    if (k < 1) requestAnimationFrame(step);
  };
  disps.forEach((d) => d.setAttribute('scale', '0'));
  requestAnimationFrame(step);
}

const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => { for (const e of entries) applyLens(e.target); }) : null;

function applyLens(el, animate = true) {
  if (!refractOn()) { el.style.removeProperty('backdrop-filter'); return; }
  // tamaño del layout (pixeles locales del elemento, que son los del filtro): sin la inclinacion 3D ni el resorte de scale
  const w = el.offsetWidth, h = el.offsetHeight;
  const thick = el.matches(CARDS);
  if (w < 16 || h < 16 || w > 1100 || h > 1100) { el.style.removeProperty('backdrop-filter'); return; }
  const radius = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  // paneles: atenuacion adaptable segun el modo (oscurece el mapa en oscuro, lo aclara en claro) para que el texto se lea
  // la atenuacion la decide liquid-glass.css (--lg-dim segun modo y fondo del mapa): mismo valor con o sin lente
  const dim = thick ? (parseFloat(getComputedStyle(el).getPropertyValue('--lg-dim')) || 1) : 1.04;
  // modo comparativo de la demo: glassmorphism clasico, blur plano sin refraccion
  if (optics.mode === 'classic') { el.style.backdropFilter = `blur(${thick ? 16 : 8}px) saturate(1.1) brightness(${thick ? dim : 1.05})`; return; }
  // fichas: colores de detras naturales (con mucha saturacion el mar se volvia neon)
  el.style.backdropFilter = `url(#${filterFor(w, h, radius, thick, animate)}) saturate(${thick ? 1.18 : 1.24}) brightness(${thick ? dim : 1.05})`;
}

const refractOn = () => isGlass() && isChromium() && !reduced();

function scan() {
  if (isGlass()) {
    segments();
    for (const el of document.querySelectorAll(SCROLLERS)) edges(el);
  }
  if (!refractOn()) {
    for (const el of watched) { el.style.removeProperty('backdrop-filter'); ro?.unobserve(el); }
    watched.clear();
    return;
  }
  for (const el of document.querySelectorAll(REFRACT)) {
    if (watched.has(el)) continue;
    watched.add(el);
    ro?.observe(el);
    applyLens(el);
  }
  for (const el of watched) if (!el.isConnected) { watched.delete(el); ro?.unobserve(el); }
}

let pending = 0;
const schedule = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; scan(); }); };

let domeRaf = 0;
if (FOLLOW_POINTER) addEventListener('pointermove', (e) => {
  if (domeRaf || optics.physics !== 'sphere' || !isGlass()) return;
  const { clientX, clientY } = e;
  domeRaf = requestAnimationFrame(() => {
    domeRaf = 0;
    const nx = (clientX / Math.max(1, innerWidth)) * 2 - 1, ny = (clientY / Math.max(1, innerHeight)) * 2 - 1;
    const st = document.documentElement.style;
    st.setProperty('--sphere-light-x', (50 + nx * 26).toFixed(1) + '%');
    st.setProperty('--sphere-light-y', (44 + ny * 24).toFixed(1) + '%');
    st.setProperty('--sphere-caustic-x', (50 - nx * 28).toFixed(1) + '%');
    st.setProperty('--sphere-caustic-y', (54 - ny * 26).toFixed(1) + '%');
  });
}, { passive: true });

function start() {
  opticsVars();
  document.documentElement.classList.toggle('lg-refract', isChromium());
  // los controles nacen despues (menu radial, globo, ExE): se vigila el DOM, sin costo fuera del tema glass
  new MutationObserver(() => { if (isGlass()) schedule(); }).observe(document.body, { childList: true, subtree: true });
  addEventListener('themechange', schedule);
  addEventListener('modechange', () => { for (const el of watched) applyLens(el, false); });   // la atenuacion de los paneles depende del modo
  // ...y del fondo del mapa (stage.js cambia data-map-tone al elegir Terreno, Satelite, Clasico...)
  new MutationObserver(() => { if (isGlass()) for (const el of watched) applyLens(el, false); })
    .observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-map-tone'] });
  for (const q of ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)']) {
    try { matchMedia(q).addEventListener('change', schedule); } catch (e) { /* navegador sin esa consulta */ }
  }
  schedule();
}

if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
