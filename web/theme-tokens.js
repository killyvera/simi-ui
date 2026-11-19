// theme-tokens.js: lectura de los tokens de tokens.css desde JS (mapa, WebGL, graficas). Los valores dependen del tema y del
// modo activos, asi que quien los use debe volver a leerlos con onModeChange.

/** Valor actual de un token ('--map-land' -> '#1a2438'), sin espacios; '' si no existe. */
export function token(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Valor numerico de un token ('--map-stars' -> 0.7); NaN si no existe o no es un numero. */
export function tokenNumber(name) {
  return parseFloat(token(name));
}

/** Lista de un token separado por comas ('--pop-palette' -> ['#ff6ad5', ...]); las comas dentro de rgba(...) no cortan. */
export function tokenList(name) {
  return token(name).split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
}

/** Color de un token con otra opacidad, como '#rrggbbaa' ('--hi', .5 -> '#ffffff80'). Acepta #rgb, #rrggbb y rgb()/rgba() del token. */
export function tokenAlpha(name, alpha) {
  const v = token(name);
  let rgb = null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(([^)]+)\)$/i.exec(v);
    if (fn) rgb = fn[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number);
  }
  if (!rgb || rgb.some((n) => !Number.isFinite(n))) return v;
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255);
  return '#' + [...rgb, a].map((n) => n.toString(16).padStart(2, '0')).join('');
}

/** Llama a fn cada vez que cambian el modo resuelto o el tema. Un 'modechange' que solo cambia la preferencia (oscuro -> auto con el
 *  sistema en oscuro: detail.mode === detail.prevMode) no llama a fn: los colores no cambiaron. Devuelve la funcion que quita el aviso. */
export function onModeChange(fn) {
  const onMode = (e) => { const d = e && e.detail; if (d && d.prevMode && d.mode === d.prevMode) return; fn(); };
  const onTheme = () => fn();
  addEventListener('modechange', onMode);
  addEventListener('themechange', onTheme);
  return () => {
    removeEventListener('modechange', onMode);
    removeEventListener('themechange', onTheme);
  };
}

/** Color de dato (#rrggbb) oscurecido hasta la luminosidad OKLab `maxL` (0-1) sin cambiar el tono: escala L, a y b por igual
 *  (= escalar el RGB lineal, asi que no sale del gamut). Es lo mismo que hace ui.css con oklab(from ...). maxL >= 1 o un color que
 *  no sea #rrggbb: lo devuelve tal cual. */
export function toneInk(hex, maxL) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m || !(maxL < 1)) return hex;
  const lin = [0, 2, 4].map((i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const [r, g, b] = lin;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * mm - 0.0040720468 * s;
  if (L <= maxL) return hex;
  const k = (maxL / L) ** 3;   // L se escala por maxL/L; el RGB lineal, por su cubo
  return '#' + lin.map((v) => {
    v *= k;
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0');
  }).join('');
}
