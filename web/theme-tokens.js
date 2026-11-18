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

/** Llama a fn cada vez que cambian el modo o el tema. Devuelve la funcion que quita el aviso. */
export function onModeChange(fn) {
  const h = () => fn();
  addEventListener('modechange', h);
  addEventListener('themechange', h);
  return () => {
    removeEventListener('modechange', h);
    removeEventListener('themechange', h);
  };
}
