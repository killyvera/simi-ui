// liquid-glass.js: comportamiento del tema "Vidrio líquido" (html[data-theme="glass"], estilos en liquid-glass.css).
// 1) Reflejo que sigue al puntero: --lx / --ly (en %) en el control de vidrio bajo el puntero; la luz al tocar nace ahí.
// 2) Refraccion real (lensing) solo en Chromium: es el unico motor que pinta backdrop-filter: url(#filtro). Safari lo acepta como
//    valido y no dibuja nada, asi que @supports no sirve: se detecta el motor. Por cada tamaño de control se genera un mapa de
//    lente en <canvas> (R = desplazamiento X, G = Y, 128 = nada; maximo en el filo) y un filtro SVG feDisplacementMap.
//    Los demas navegadores se quedan con el blur + saturacion de liquid-glass.css.
// Nada de esto corre fuera del tema glass, con transparencia reducida, contraste alto o movimiento reducido (el reflejo).

const SELECTOR = '.rmenu-item, #globe > button, #globe > .exe-tab, .ent-views button, .deck-btn, .chatBar, .voiceBar, .chatBar button, .ah-ask, .ah-mic, .ah-send';
const REFRACT = '.rmenu-item, #globe > button, #globe > .exe-tab, .ent-views button, .deck-btn, .ent-panel, .cl-card, .bus-panel, .cp-card';   // controles chicos y paneles del mapa (estos con lente gruesa)
const NS = 'http://www.w3.org/2000/svg';

const isGlass = () => document.documentElement.dataset.theme === 'glass';
const mq = (q) => { try { return matchMedia(q).matches; } catch (e) { return false; } };
const reduced = () => mq('(prefers-reduced-transparency: reduce)') || mq('(prefers-contrast: more)');
const isChromium = () => {
  try { return !!(navigator.userAgentData?.brands?.some((b) => /Chromium/i.test(b.brand)) || window.chrome); } catch (e) { return false; }
};

// ---- reflejo que sigue al puntero (un solo listener, delegado) ----
addEventListener('pointermove', (e) => {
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
}, { passive: true });

// ---- refraccion (Chromium) ----

/** Mapa de lente de un rectangulo redondeado w×h: cerca del filo el fondo se curva hacia dentro, como una lente convexa. */
export function lensMapData(w, h, radius, bezel) {
  const data = new Uint8ClampedArray(w * h * 4);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const d = r - (Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0));   // > 0 dentro: distancia al filo
      let nx = 0, ny = 0;
      if (ox > 0 || oy > 0) { const l = Math.hypot(ox, oy) || 1; nx = ox / l; ny = oy / l; } else if (qx > qy) nx = 1; else ny = 1;
      nx *= Math.sign(px) || 1; ny *= Math.sign(py) || 1;
      const t = d < bezel ? Math.pow(1 - Math.max(d, 0) / bezel, 2) : 0;   // fuerza: maxima en el filo, nula en el centro
      const i = (y * w + x) * 4;
      data[i] = Math.round(128 - nx * t * 127);
      data[i + 1] = Math.round(128 - ny * t * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return data;
}

let svg = null;
const filters = new Map();   // 'w×h×r' -> id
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

// paneles grandes (fichas, leyenda, buscador): material "mas grueso" segun la guia: el desenfoque va dentro del
// filtro (antes de desplazar), la lente del filo es mas ancha y el desplazamiento mayor
const CARDS = '.ent-panel, .cl-card, .bus-panel';
const MAX_FILTERS = 40;   // cada alto distinto de ficha crea un filtro: se descartan los mas viejos

function filterFor(w, h, radius, thick = false) {
  const key = `${w}x${h}x${radius}${thick ? 't' : ''}`;
  if (filters.has(key)) return filters.get(key);
  if (filters.size >= MAX_FILTERS) {
    const [oldKey, oldId] = filters.entries().next().value;
    filters.delete(oldKey);
    svg?.querySelector(`#${CSS.escape(oldId)}`)?.remove();
  }
  const bezel = thick ? Math.min(44, Math.max(22, Math.min(w, h) * 0.16)) : Math.max(6, Math.min(w, h) * 0.3);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(lensMapData(w, h, radius, bezel), w, h), 0, 0);
  const id = 'lg-lens-' + key;
  const f = document.createElementNS(NS, 'filter');
  f.setAttribute('id', id);
  for (const [k, v] of Object.entries({ x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, String(v));
  const img = document.createElementNS(NS, 'feImage');
  for (const [k, v] of Object.entries({ href: canvas.toDataURL(), x: 0, y: 0, width: w, height: h, result: 'map', preserveAspectRatio: 'none' })) img.setAttribute(k, String(v));
  const blur = document.createElementNS(NS, 'feGaussianBlur');
  blur.setAttribute('in', 'SourceGraphic'); blur.setAttribute('stdDeviation', thick ? '6' : '1.5'); blur.setAttribute('result', 'soft');
  const disp = document.createElementNS(NS, 'feDisplacementMap');
  const scale = thick ? 60 : Math.round(Math.min(28, Math.max(12, Math.min(w, h) * 0.45)));
  for (const [k, v] of Object.entries({ in: 'soft', in2: 'map', scale, xChannelSelector: 'R', yChannelSelector: 'G' })) disp.setAttribute(k, String(v));
  f.append(img, blur, disp);
  ensureSvg().appendChild(f);
  filters.set(key, id);
  return id;
}

const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => { for (const e of entries) applyLens(e.target); }) : null;

function applyLens(el) {
  // con las cartas en 2D (Configuracion) los botones de vista del mapa no llevan vidrio: tampoco lente
  const flat = document.documentElement.dataset.uiCards === '2d' && el.closest('.ent-views');
  if (!refractOn() || flat) { el.style.removeProperty('backdrop-filter'); return; }
  // tamaño del layout (pixeles locales del elemento, que son los del filtro): sin la inclinacion 3D ni el resorte de scale
  const w = el.offsetWidth, h = el.offsetHeight;
  const thick = el.matches(CARDS);
  const max = thick ? 1100 : 420;
  if (w < 16 || h < 16 || w > max || h > max) { el.style.removeProperty('backdrop-filter'); return; }
  const radius = Math.round(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  // paneles: atenuacion adaptable segun el modo (oscurece el mapa en oscuro, lo aclara en claro) para que el texto se lea
  const dim = thick ? (document.documentElement.dataset.mode === 'light' ? 1.06 : 0.86) : 1.04;
  el.style.backdropFilter = `url(#${filterFor(w, h, radius, thick)}) saturate(190%) brightness(${dim})`;
}

const refractOn = () => isGlass() && isChromium() && !reduced();

function scan() {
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

function start() {
  document.documentElement.classList.toggle('lg-refract', isChromium());
  // los controles nacen despues (menu radial, globo, ExE): se vigila el DOM, sin costo fuera del tema glass
  new MutationObserver(() => { if (isGlass()) schedule(); }).observe(document.body, { childList: true, subtree: true });
  addEventListener('themechange', schedule);
  addEventListener('modechange', () => { for (const el of watched) applyLens(el); });   // la atenuacion de los paneles depende del modo
  for (const q of ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)']) {
    try { matchMedia(q).addEventListener('change', schedule); } catch (e) { /* navegador sin esa consulta */ }
  }
  schedule();
}

if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
