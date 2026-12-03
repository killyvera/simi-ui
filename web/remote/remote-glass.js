// remote-glass.js: refracción real del vidrio líquido del control (el fondo se dobla y se amplía en los filos, como al mirar
// a través de una gota de agua; en el centro casi no cambia). Filtro SVG por tamaño de componente:
//   mapa de lente (lens-map.js: R = desplazamiento X, G = Y, más fuerte en el filo) + feTurbulence suave (ondulación del agua)
//   → feDisplacementMap por canal R, G y B con escalas distintas (dispersión cromática: franja de arcoíris en el filo)
//   → recombinación aritmética. La escarcha es un feGaussianBlur previo.
// Solo Chromium pinta backdrop-filter: url(#filtro). Safari (y todo navegador de iOS, que usa WebKit) lo acepta como válido y
// no dibuja nada, así que @supports no sirve: se detecta el motor. Fuera de Chromium queda el vidrio CSS de remote.css
// (desenfoque, brillo, filos y franja cromática), y con transparencia reducida o contraste alto no hay refracción.
// Ajustes en tokens.css: --lg-refraction, --lg-dispersion, --lg-frost, --lg-splay (luz y profundidad son solo CSS).
import { lensMapData } from '../lens-map.js';

const NS = 'http://www.w3.org/2000/svg';
/** Componentes de vidrio (los de dentro de una tarjeta no llevan otro vidrio). */
export const GLASS = '.top, .tabs-g, .card, .tl, .tp, .ar, .zm, .dc, .rec, .primary, .dlg, .toast, .pad-off';
/** Gotas (lente esférica con el índice del agua): la gota que viaja por la barra, el micrófono elegido o grabando y el reposo. */
export const DROP = '.tabs-drop[data-on], #tab-mic[aria-selected="true"], .pwr[aria-pressed="true"], #tab-mic[data-rec]';
const WATER_IOR = 1.33;

export const SETTINGS_DEFAULTS = Object.freeze({ refraction: 26, dispersion: 16, frost: 4, splay: 24 });
const LIMITS = { refraction: [0, 80], dispersion: [0, 40], frost: [0, 20], splay: [4, 64] };

/** Lee los ajustes de las variables CSS (--lg-*); valores ausentes o fuera de rango vuelven al rango o al de fábrica. */
export function readSettings(get = () => '') {
  const out = { ...SETTINGS_DEFAULTS };
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = parseFloat(get('--lg-' + k));
    if (Number.isFinite(v)) out[k] = Math.max(lo, Math.min(hi, v));
  }
  return out;
}

/** Parámetros del filtro para un componente de w×h: bisel (caída), escalas R/G/B, desenfoque y física de la lente. */
export function lensSpec(w, h, s, drop = false) {
  const side = Math.min(w, h);
  const bezel = Math.max(4, Math.min(s.splay, side / 2));
  // en controles chicos la misma fuerza se vería como un remolino: se reduce con el lado menor
  const base = s.refraction * Math.min(1, side / 72) * (drop ? 0.9 : 1);
  const c = s.dispersion / 100;
  return {
    bezel,
    physics: drop ? 'sphere' : 'meniscus',
    scales: [base * (1 + c), base, Math.max(0, base * (1 - c))],
    blur: +(s.frost * 0.5).toFixed(2),
  };
}

/** Chromium es el único motor que dibuja filtros SVG en backdrop-filter (en iOS todos los navegadores son WebKit). */
export function isChromium(nav = globalThis.navigator, win = globalThis) {
  try {
    if (/iPhone|iPad|iPod/.test(nav?.userAgent || '')) return false;
    return !!(nav?.userAgentData?.brands?.some((b) => /Chromium/i.test(b.brand)) || win.chrome);
  } catch (e) { return false; }
}

const MATRIX = ['1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'];

export function startGlass(doc = document) {
  const win = doc.defaultView;
  const mq = (q) => { try { return win.matchMedia(q).matches; } catch (e) { return false; } };
  const on = () => isChromium(win.navigator, win) && !mq('(prefers-reduced-transparency: reduce)') && !mq('(prefers-contrast: more)');
  const set = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
  const fe = (name, attrs) => set(doc.createElementNS(NS, name), attrs);
  const settings = readSettings((k) => win.getComputedStyle(doc.documentElement).getPropertyValue(k));
  let svg = null;
  const filters = new Map();   // 'w x h x r (gota)' -> id
  const watched = new Set();

  function filterFor(w, h, radius, drop) {
    const key = `${w}x${h}x${radius}${drop ? 'd' : ''}`;
    if (filters.has(key)) return filters.get(key);
    const sp = lensSpec(w, h, settings, drop);
    const canvas = doc.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').putImageData(new win.ImageData(lensMapData(w, h, radius, sp.bezel, Math.max(1, sp.scales[0]), sp.physics, WATER_IOR), w, h), 0, 0);
    const id = 'rg-lens-' + key;
    const f = fe('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    f.append(
      fe('feImage', { href: canvas.toDataURL(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'lens' }),
      // ondulación del agua: ruido suave sumado al mapa (±4 % alrededor de 128)
      fe('feTurbulence', { type: 'fractalNoise', baseFrequency: 0.014, numOctaves: 2, seed: 7, result: 'noise' }),
      fe('feComposite', { in: 'lens', in2: 'noise', operator: 'arithmetic', k1: 0, k2: 1, k3: 0.08, k4: -0.04, result: 'map' }),
      fe('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: sp.blur, edgeMode: 'duplicate', result: 'soft' }),
    );
    sp.scales.forEach((sc, i) => f.append(
      fe('feDisplacementMap', { in: 'soft', in2: 'map', scale: sc.toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + i }),
      fe('feColorMatrix', { in: 'd' + i, type: 'matrix', values: MATRIX[i], result: 'c' + i }),
    ));
    f.append(
      fe('feComposite', { in: 'c0', in2: 'c1', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' }),
      fe('feComposite', { in: 'rg', in2: 'c2', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0 }),
    );
    if (!svg) {
      svg = doc.createElementNS(NS, 'svg');
      set(svg, { width: 0, height: 0, 'aria-hidden': 'true' });
      svg.style.position = 'absolute';
      svg.style.pointerEvents = 'none';
      doc.body.appendChild(svg);
    }
    svg.appendChild(f);
    filters.set(key, id);
    return id;
  }

  function apply(el) {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!on() || w < 16 || h < 16 || w > 1100 || h > 1100) { el.style.removeProperty('backdrop-filter'); return; }
    const drop = el.matches(DROP);
    if (!drop && !el.matches(GLASS)) { el.style.removeProperty('backdrop-filter'); return; }
    const radius = Math.round(parseFloat(win.getComputedStyle(el).borderTopLeftRadius) || 0);
    el.style.backdropFilter = `url(#${filterFor(w, h, Math.min(radius, Math.floor(Math.min(w, h) / 2)), drop)}) saturate(${drop ? 1.6 : 1.4})`;
  }

  const ro = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver((es) => { for (const e of es) apply(e.target); }) : null;
  let raf = 0;
  function scan() {
    raf = 0;
    const now = new Set(doc.querySelectorAll(`${GLASS}, ${DROP}`));
    for (const el of watched) if (!now.has(el)) { el.style.removeProperty('backdrop-filter'); ro?.unobserve(el); watched.delete(el); }
    for (const el of now) {
      if (!watched.has(el)) { watched.add(el); ro?.observe(el); }
      apply(el);
    }
  }
  const schedule = () => { if (!raf) raf = win.requestAnimationFrame(scan); };
  // la opción activa cambia de dueño (pestaña elegida, reposo) y aparecen tarjetas: se vuelve a revisar en el siguiente cuadro
  new win.MutationObserver(schedule).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed', 'hidden', 'open', 'data-rec', 'data-on'] });
  for (const q of ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)']) {
    try { win.matchMedia(q).addEventListener('change', schedule); } catch (e) { /* sin esa consulta */ }
  }
  doc.documentElement.classList.toggle('rg-refract', on());
  schedule();
}
