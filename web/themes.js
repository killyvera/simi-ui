// themes.js: tema y modo de la interfaz, dos ejes independientes que viven en <html>.
//   TEMA (data-theme): la identidad visual (Burbujas, Espacio, Vidrio líquido). Se recuerda en localStorage ('simi-theme').
//   MODO (data-mode-pref = lo elegido: light | dark | auto; data-mode = lo ya resuelto: light | dark). Se recuerda en 'simi-mode'.
// Un script en el <head> de home.html pone los atributos antes de pintar (sin parpadeo); setTheme y setMode los cambian en vivo y
// avisan con los eventos 'themechange' y 'modechange' (theme-tokens.js: onModeChange).
// Los colores NO van aqui: viven en tokens.css, un bloque por tema x modo. Guia completa en docs/temas.md.
// Para agregar un tema:
//   1) anade { id, name, desc, icon } a THEMES
//   2) en tokens.css copia los bloques html[data-theme="<id>"][data-mode="dark"] y [data-mode="light"] con TODOS los tokens por modo
//      (scripts/tests/tokens.test.mjs revisa que no falte ninguno y el contraste de texto)
//   3) si cambia el menu u otras reglas (no solo colores), escribelas en glass.css bajo html[data-theme="<id>"], con var(--token)
// Para agregar un modo: una entrada en MODES y un bloque por cada tema en tokens.css.
export const THEMES = [
  { id: 'bubbles', name: 'Burbujas', desc: 'Cristal azul con burbujas de jabón que explotan', icon: 'ti ti-bubble' },
  { id: 'space', name: 'Espacio', desc: 'Negro profundo con meteoritos como iconos', icon: 'ti ti-meteor' },
  { id: 'glass', name: 'Vidrio líquido', desc: 'Vidrio que refracta la luz y responde al tacto, estilo Liquid Glass', icon: 'ti ti-droplet' },
];
export const DEFAULT_THEME = 'bubbles';
const KEY = 'simi-theme';

export function getTheme() {
  const t = document.documentElement.dataset.theme;
  return THEMES.some((x) => x.id === t) ? t : DEFAULT_THEME;
}

/** Aplica un tema (con fundido suave si el navegador lo permite) y lo guarda. */
export function setTheme(id) {
  if (!THEMES.some((x) => x.id === id) || id === getTheme()) return;
  const apply = () => {
    document.documentElement.dataset.theme = id;
    try { localStorage.setItem(KEY, id); } catch (e) { /* almacenamiento no disponible */ }
    dispatchEvent(new CustomEvent('themechange', { detail: id }));
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
  else apply();
}

/** Lee el tema guardado (el <head> ya lo aplico; esto cubre paginas sin ese script). */
export function initTheme() {
  let id = DEFAULT_THEME;
  try { id = localStorage.getItem(KEY) || DEFAULT_THEME; } catch (e) { /* sin almacenamiento */ }
  if (!THEMES.some((x) => x.id === id)) id = DEFAULT_THEME;
  document.documentElement.dataset.theme = id;
}

// ---- Modo claro / oscuro / automatico: eje independiente del tema. <html data-mode-pref="light|dark|auto"> guarda lo elegido y
// <html data-mode="light|dark"> lo ya resuelto (el que usa el CSS). Se recuerda en localStorage ('simi-mode').
export const MODES = [
  { id: 'light', name: 'Claro', desc: 'Fondo claro, ideal con luz de día', icon: 'ti ti-sun' },
  { id: 'dark', name: 'Oscuro', desc: 'El aspecto de siempre', icon: 'ti ti-moon' },
  { id: 'auto', name: 'Automático', desc: 'Sigue al modo del dispositivo', icon: 'ti ti-device-desktop' },
];
export const DEFAULT_MODE = 'dark';
const MODE_KEY = 'simi-mode';
const THEME_COLOR = { dark: '#0b1f4d', light: '#eaf3ff' };   // check-colors: allow <meta name="theme-color"> no resuelve var(); el <head> de home.html repite estos dos valores
const DARK_QUERY = '(prefers-color-scheme: dark)';
let modeListening = false;

/** Resuelve la preferencia ('light' | 'dark' | 'auto') al modo real, segun el sistema cuando es auto. */
export function resolveMode(pref, prefersDark) {
  if (pref === 'light' || pref === 'dark') return pref;
  return prefersDark ? 'dark' : 'light';
}

const validPref = (p) => (MODES.some((x) => x.id === p) ? p : DEFAULT_MODE);
const systemDark = () => { try { return !!matchMedia(DARK_QUERY).matches; } catch (e) { return true; } };

export function getModePref() { return validPref(document.documentElement.dataset.modePref); }
export function getMode() { return document.documentElement.dataset.mode === 'light' ? 'light' : 'dark'; }

/** Pone los atributos de <html> y las metas del navegador (barra de estado y controles nativos). */
function applyMode(pref) {
  const mode = resolveMode(pref, systemDark());
  const el = document.documentElement;
  el.dataset.modePref = pref;
  el.dataset.mode = mode;
  if (el.style) el.style.colorScheme = mode;
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.content = THEME_COLOR[mode];
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.content = mode;
  return mode;
}

/** Cambia el modo (con fundido suave si se puede), lo guarda y avisa con 'modechange' ({ pref, mode, prevMode }).
 *  Si no cambia nada (la opcion ya elegida) no hace nada. Si solo cambia la preferencia y no el modo resuelto (oscuro -> auto
 *  con el sistema en oscuro) guarda y avisa sin fundido; onModeChange no repinta en ese caso (mode === prevMode). */
export function setMode(pref) {
  pref = validPref(pref);
  const prevMode = getMode();
  const same = resolveMode(pref, systemDark()) === prevMode;
  if (same && document.documentElement.dataset.modePref === pref) return;
  const apply = () => {
    const mode = applyMode(pref);
    try { localStorage.setItem(MODE_KEY, pref); } catch (e) { /* almacenamiento no disponible */ }
    dispatchEvent(new CustomEvent('modechange', { detail: { pref, mode, prevMode } }));
  };
  if (!same && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(apply);
  else apply();
}

/** Lee el modo guardado y lo aplica; en auto sigue los cambios del sistema mientras la pagina siga abierta. */
export function initMode() {
  let pref = DEFAULT_MODE;
  try { pref = validPref(localStorage.getItem(MODE_KEY)); } catch (e) { /* sin almacenamiento */ }
  applyMode(pref);
  if (modeListening) return;
  try {
    matchMedia(DARK_QUERY).addEventListener('change', () => {
      if (getModePref() !== 'auto') return;
      const prevMode = getMode();
      const mode = applyMode('auto');
      dispatchEvent(new CustomEvent('modechange', { detail: { pref: 'auto', mode, prevMode } }));
    });
    modeListening = true;
  } catch (e) { /* matchMedia no disponible */ }
}
