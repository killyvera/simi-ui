// ui-mode.js: 2D o 3D para la interfaz. Un ajuste global (Relieve 3D / Plano 2D) y, en el menu avanzado de Configuracion, un
// ajuste por tipo de pieza (cartas, iconos, barra de consulta, celular) que puede seguir al global (auto) o fijarse.
// Igual que temas y disenos del inicio: atributos en <html>, localStorage y un evento ('uichange') al cambiar.
//
// Cada pieza 3D pregunta una sola cosa antes de montarse:  if (use3D('icons')) montar3D().catch(montar2D); else montar2D();
// use3D() ya tiene en cuenta si el dispositivo puede dibujar WebGL: sin WebGL, las piezas que lo necesitan salen planas aunque el
// ajuste diga 3D. Lo que no carga en 3D cae a su version 2D (cada componente trae la suya).
//
// Atributos en <html> (para el CSS):  data-ui = ajuste global;  data-ui-<pieza> = '3d' | '2d' ya resuelto (ajuste + WebGL).

export const UI_MODES = [
  { id: '3d', name: 'Relieve 3D', desc: 'Cartas con relieve, iconos como piezas 3D, barra de consulta que se inclina y celular de metal', icon: 'ti ti-cube' },
  { id: '2d', name: 'Plano 2D', desc: 'Todo plano: menos trabajo para el dispositivo y sin gestos de profundidad', icon: 'ti ti-square' },
];
export const DEFAULT_UI = '3d';

// gl: la version 3D necesita WebGL (sin WebGL queda en 2D pase lo que pase)
export const UI_PARTS = [
  { id: 'cards', name: 'Cartas', desc: 'Resumen, Estrategias y datos del chat: riel de iconos y carta con relieve', icon: 'ti ti-cards', gl: false },
  { id: 'icons', name: 'Iconos', desc: 'Accesos del inicio, riel de las cartas y carita de Sentiment como piezas 3D', icon: 'ti ti-chart-bubble', gl: true },
  { id: 'input', name: 'Barra de consulta', desc: 'La pieza de cristal del inicio se inclina con el puntero', icon: 'ti ti-message-circle', gl: false },
  { id: 'phone', name: 'Celular', desc: 'Cuerpo de titanio del celular de Sentiment', icon: 'ti ti-device-mobile', gl: true },
];
export const PART_CHOICES = [
  { id: 'auto', name: 'Auto' },
  { id: '3d', name: '3D' },
  { id: '2d', name: '2D' },
];

const KEY = 'simi-ui', KEY_PARTS = 'simi-ui-parts';
const html = document.documentElement;
let parts = {};   // { cards: 'auto' | '3d' | '2d', ... } (lo que falte es auto)

const isMode = (id) => UI_MODES.some((m) => m.id === id);
const isPart = (id) => UI_PARTS.some((p) => p.id === id);

export function getUiMode() {
  return isMode(html.dataset.ui) ? html.dataset.ui : DEFAULT_UI;
}

/** Ajuste de una pieza: 'auto' (sigue al global), '3d' o '2d'. */
export function getPart(id) {
  const v = parts[id];
  return v === '3d' || v === '2d' ? v : 'auto';
}

let glOk = null;
/** Si el dispositivo puede dibujar WebGL (se prueba una sola vez). */
export function canRender3D() {
  if (glOk !== null) return glOk;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    glOk = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();   // el contexto de prueba no se queda ocupando sitio
  } catch (e) { glOk = false; }
  return glOk;
}

/** Modo resuelto de una pieza: '3d' o '2d' (ajuste por pieza, si no el global; y sin WebGL, 2D para las que lo necesitan). */
export function resolve(id) {
  const part = UI_PARTS.find((p) => p.id === id);
  const want = getPart(id) === 'auto' ? getUiMode() : getPart(id);
  if (want === '3d' && part?.gl && !canRender3D()) return '2d';
  return want;
}

/** La pregunta de cada componente: montar la version 3D de esta pieza. */
export function use3D(id) { return resolve(id) === '3d'; }

/**
 * Efectos que siguen al puntero (inclinacion de fichas, brillo que persigue al raton, cabeza de Simi que mira al cursor,
 * iconos que se ladean, giroscopio). La interfaz es tactil: sin raton no aportan nada y cada movimiento repintaba vidrio
 * con refraccion (caro en GPU). Apagados; ponerlo en true los vuelve a encender todos.
 */
export const FOLLOW_POINTER = false;

function applyAttrs() {
  for (const p of UI_PARTS) html.dataset['ui' + p.id[0].toUpperCase() + p.id.slice(1)] = resolve(p.id);
  // efectos :hover de los CSS (botones que crecen, brillos, tarjetas que se resaltan): solo existen con html[data-hover],
  // es decir con FOLLOW_POINTER. En la interfaz táctil el :hover se queda pegado tras cada toque
  html.toggleAttribute('data-hover', FOLLOW_POINTER);
}
function emit() {
  applyAttrs();
  dispatchEvent(new CustomEvent('uichange', { detail: { mode: getUiMode(), parts: Object.fromEntries(UI_PARTS.map((p) => [p.id, resolve(p.id)])) } }));
}

export function setUiMode(id) {
  if (!isMode(id) || id === getUiMode()) return;
  html.dataset.ui = id;
  try { localStorage.setItem(KEY, id); } catch (e) { /* almacenamiento no disponible */ }
  emit();
}

export function setPart(id, v) {
  if (!isPart(id) || !PART_CHOICES.some((c) => c.id === v) || getPart(id) === v) return;
  if (v === 'auto') delete parts[id]; else parts[id] = v;
  try { localStorage.setItem(KEY_PARTS, JSON.stringify(parts)); } catch (e) { /* almacenamiento no disponible */ }
  emit();
}

/** Avisa cuando cambia cualquier ajuste (global o por pieza); devuelve la funcion para dejar de escuchar. */
export function onUiChange(fn) {
  const h = (e) => fn(e.detail);
  addEventListener('uichange', h);
  return () => removeEventListener('uichange', h);
}

/** Lee lo guardado (el <head> ya puso data-ui; esto resuelve las piezas y cubre paginas sin ese script). */
export function initUiMode() {
  let id = DEFAULT_UI;
  try { id = localStorage.getItem(KEY) || DEFAULT_UI; } catch (e) { /* sin almacenamiento */ }
  if (!isMode(id)) id = DEFAULT_UI;
  html.dataset.ui = id;
  parts = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY_PARTS) || '{}');
    for (const p of UI_PARTS) if (raw[p.id] === '3d' || raw[p.id] === '2d') parts[p.id] = raw[p.id];
  } catch (e) { /* sin ajustes por pieza */ }
  applyAttrs();
}

/**
 * Prueba: en el mapa, Simi en reposo se muestra como un video con transparencia grabado en este navegador (simi-video.js) en vez
 * del modelo 3D; cualquier interaccion o cambio de estado vuelve al 3D. Ahorra GPU con el mapa en reposo (medido: ~22-41 -> ~58 fps).
 * APAGADA por defecto (3D siempre, no se graba nada). Se enciende o apaga por navegador desde la consola, y recarga la pagina:
 *   simiAvatarVideo(true)    // encender      simiAvatarVideo(false)   // apagar      simiAvatarVideo()   // ver como esta
 */
export const AVATAR_VIDEO_DEFAULT = false;
const KEY_AVATAR_VIDEO = 'simi-avatar-video';
export function avatarVideoOnMap() {
  try { const v = localStorage.getItem(KEY_AVATAR_VIDEO); if (v === '1') return true; if (v === '0') return false; } catch { /* sin almacenamiento */ }
  return AVATAR_VIDEO_DEFAULT;
}
export function setAvatarVideoOnMap(on) {
  try { localStorage.setItem(KEY_AVATAR_VIDEO, on ? '1' : '0'); } catch { /* sin almacenamiento: queda el valor por defecto */ }
}

/**
 * Decimacion de Simi (simi-lod.js). APAGADA por defecto (1 = modelo completo). 'auto': 50 % en la home, 30 % en las transiciones
 * y en la esquina del mapa, cambiando al vuelo sin recalcular nada. O un nivel fijo: 0.5, 0.3 o 0.1. Por navegador desde la consola (recarga):
 *   simiAvatarLod('auto')   simiAvatarLod(0.3)   simiAvatarLod(1)   // completo        simiAvatarLod()   // ver como esta
 * Vista previa de los cuatro niveles: /lod-preview.html
 */
export const AVATAR_LOD_DEFAULT = 1;
const KEY_AVATAR_LOD = 'simi-avatar-lod';
const LODS = [1, 0.5, 0.3, 0.1];
const parseLod = (v) => (v === 'auto' ? 'auto' : LODS.includes(Number(v)) && v !== null && v !== '' ? Number(v) : null);
export function avatarLod() {
  try { const v = parseLod(localStorage.getItem(KEY_AVATAR_LOD)); if (v !== null) return v; } catch { /* sin almacenamiento */ }
  return AVATAR_LOD_DEFAULT;
}
export function setAvatarLod(v) {
  const lod = parseLod(v) ?? AVATAR_LOD_DEFAULT;
  try { localStorage.setItem(KEY_AVATAR_LOD, String(lod)); } catch { /* sin almacenamiento */ }
  return lod;
}

/**
 * Prueba: horneado de luces y materiales de Simi (simi-bake.js): cada malla pasa a una textura con su sombreado ya calculado y un
 * material sin luces. El tamano de las texturas sigue a la decimacion (avatarLod). ACTIVO por defecto. Desde la consola:
 *   simiAvatarBake(true)   // hornear      simiAvatarBake(false)   // materiales completos      simiAvatarBake()   // ver
 */
export const AVATAR_BAKE_DEFAULT = true;
const KEY_AVATAR_BAKE = 'simi-avatar-bake';
export function avatarBake() {
  try { const v = localStorage.getItem(KEY_AVATAR_BAKE); if (v === '1') return true; if (v === '0') return false; } catch { /* sin almacenamiento */ }
  return AVATAR_BAKE_DEFAULT;
}
export function setAvatarBake(on) {
  try { localStorage.setItem(KEY_AVATAR_BAKE, on ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

/**
 * Simi a menos cuadros por segundo con el mapa abierto: su lienzo WebGL es un segundo contexto junto al del mapa y entregar un
 * cuadro en CADA cuadro de pantalla deja el mapa en ~30 fps (medido: con Simi a 30 fps el mapa va a 60; achicar el lienzo, menos
 * triangulos o materiales horneados no cambiaban nada). Mientras la arrastran se dibuja a tope. 30 por defecto; 60 = sin limite.
 *   simiAvatarMapFps(30)   simiAvatarMapFps(60)   simiAvatarMapFps()   // ver
 */
export const AVATAR_MAP_FPS_DEFAULT = 30;
const KEY_AVATAR_MAP_FPS = 'simi-avatar-map-fps';
export function avatarMapFps() {
  try { const v = Number(localStorage.getItem(KEY_AVATAR_MAP_FPS)); if ([20, 30, 60].includes(v)) return v; } catch { /* sin almacenamiento */ }
  return AVATAR_MAP_FPS_DEFAULT;
}
export function setAvatarMapFps(v) {
  const fps = [20, 30, 60].includes(Number(v)) ? Number(v) : AVATAR_MAP_FPS_DEFAULT;
  try { localStorage.setItem(KEY_AVATAR_MAP_FPS, String(fps)); } catch { /* sin almacenamiento */ }
  return fps;
}

/**
 * Tope de fps de los lienzos WebGL de la home (Simi e iconos 3D del menu; frame-gate.js). Dos contextos WebGL de pantalla completa
 * entregando un cuadro en cada cuadro de pantalla (y los vidrios recalculandose detras) llevaban la GPU integrada a ~97 % en reposo.
 * 30 por defecto; 60 = sin tope. Mientras arrastran a Simi se dibuja a tope.
 *   simiHomeFps(30)   simiHomeFps(60)   simiHomeFps()   // ver
 */
export const HOME_FPS_DEFAULT = 30;
const KEY_HOME_FPS = 'simi-home-fps';
export function homeFps() {
  try { const v = Number(localStorage.getItem(KEY_HOME_FPS)); if ([20, 30, 60].includes(v)) return v; } catch { /* sin almacenamiento */ }
  return HOME_FPS_DEFAULT;
}
export function setHomeFps(v) {
  const fps = [20, 30, 60].includes(Number(v)) ? Number(v) : HOME_FPS_DEFAULT;
  try { localStorage.setItem(KEY_HOME_FPS, String(fps)); } catch { /* sin almacenamiento */ }
  return fps;
}
