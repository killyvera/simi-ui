// home-layouts.js: disenos del inicio. Igual que los temas: un atributo en <html> (data-home), guardado en localStorage y
// avisado con el evento 'homechange'. Para agregar uno: anade { id, name, desc, icon } a HOMES y atiendelo en home.html.
export const HOMES = [
  { id: 'assistant', name: 'Asistente', desc: 'Pantalla completa: saludo, consulta y accesos en cristal 3D', icon: 'ti ti-layout-cards' },
  { id: 'orbital', name: 'Orbital', desc: 'Menú circular que sale girando alrededor de Simi', icon: 'ti ti-planet' },
];
export const DEFAULT_HOME = 'assistant';
const KEY = 'simi-home';

export function getHome() {
  const h = document.documentElement.dataset.home;
  return HOMES.some((x) => x.id === h) ? h : DEFAULT_HOME;
}

export function setHome(id) {
  if (!HOMES.some((x) => x.id === id) || id === getHome()) return;
  document.documentElement.dataset.home = id;
  try { localStorage.setItem(KEY, id); } catch (e) { /* almacenamiento no disponible */ }
  dispatchEvent(new CustomEvent('homechange', { detail: id }));
}

export function initHome() {
  let id = DEFAULT_HOME;
  try { id = localStorage.getItem(KEY) || DEFAULT_HOME; } catch (e) { /* sin almacenamiento */ }
  if (!HOMES.some((x) => x.id === id)) id = DEFAULT_HOME;
  document.documentElement.dataset.home = id;
}
