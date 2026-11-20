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
  lightNeighbors(el);
}, { passive: true });

// ---- la luz del toque se extiende a los vidrios vecinos (mismo grupo: columna de vistas, menu radial, barra) ----
const GROUPS = '.ent-views, .rmenu, .chatBar, .ah-ask, .country-picker, .exe-viz';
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
if (typeof DeviceOrientationEvent !== 'undefined' && mq('(pointer: coarse)')) {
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
  const bezel = thick ? Math.min(52, Math.max(26, Math.min(w, h) * 0.18)) : Math.max(6, Math.min(w, h) * 0.3);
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
  blur.setAttribute('in', 'SourceGraphic'); blur.setAttribute('stdDeviation', thick ? '2.5' : '1.5');   // fichas casi transparentes: el material lo da el filo blur.setAttribute('result', 'soft');
  const disp = document.createElementNS(NS, 'feDisplacementMap');
  const scale = thick ? 74 : Math.round(Math.min(28, Math.max(12, Math.min(w, h) * 0.45)));
  for (const [k, v] of Object.entries({ in: 'soft', in2: 'map', scale, xChannelSelector: 'R', yChannelSelector: 'G' })) disp.setAttribute(k, String(v));
  f.append(img, blur, disp);
  ensureSvg().appendChild(f);
  filters.set(key, id);
  materialize(disp, scale);
  return id;
}

/** La lente crece de 0 a su fuerza en ~0.5 s: el vidrio se materializa modulando la refraccion. */
function materialize(disp, target) {
  if (mq('(prefers-reduced-motion: reduce)')) return;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 520);
    disp.setAttribute('scale', String(Math.round(target * (1 - Math.pow(1 - k, 3)))));
    if (k < 1) requestAnimationFrame(step);
  };
  disp.setAttribute('scale', '0');
  requestAnimationFrame(step);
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
  // la atenuacion la decide liquid-glass.css (--lg-dim segun modo y fondo del mapa): mismo valor con o sin lente
  const dim = thick ? (parseFloat(getComputedStyle(el).getPropertyValue('--lg-dim')) || 1) : 1.04;
  // fichas: colores de detras naturales (con mucha saturacion el mar se volvia neon)
  el.style.backdropFilter = `url(#${filterFor(w, h, radius, thick)}) saturate(${thick ? 125 : 185}%) brightness(${dim})`;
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

function start() {
  document.documentElement.classList.toggle('lg-refract', isChromium());
  // los controles nacen despues (menu radial, globo, ExE): se vigila el DOM, sin costo fuera del tema glass
  new MutationObserver(() => { if (isGlass()) schedule(); }).observe(document.body, { childList: true, subtree: true });
  addEventListener('themechange', schedule);
  addEventListener('modechange', () => { for (const el of watched) applyLens(el); });   // la atenuacion de los paneles depende del modo
  // ...y del fondo del mapa (stage.js cambia data-map-tone al elegir Terreno, Satelite, Clasico...)
  new MutationObserver(() => { if (isGlass()) for (const el of watched) applyLens(el); })
    .observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-map-tone'] });
  for (const q of ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)']) {
    try { matchMedia(q).addEventListener('change', schedule); } catch (e) { /* navegador sin esa consulta */ }
  }
  schedule();
}

if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
