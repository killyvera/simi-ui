// themes.js: base del sistema de temas. Un tema es un atributo en <html> (data-theme) y un bloque de CSS en glass.css que
// redefine las variables de color y el aspecto de los elementos del menu. Para agregar uno:
//   1) anade { id, name, desc, icon } a THEMES
//   2) en glass.css escribe  html[data-theme="<id>"] { ...variables... }  y, si cambia el menu, sus reglas .rmenu-item
// El tema elegido se recuerda en localStorage; un script en el <head> lo aplica antes de pintar (sin parpadeo).
export const THEMES = [
  { id: 'bubbles', name: 'Burbujas', desc: 'Cristal azul con burbujas de jabón que explotan', icon: 'ti ti-bubble' },
  { id: 'space', name: 'Espacio', desc: 'Negro profundo con meteoritos como iconos', icon: 'ti ti-meteor' },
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
