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
