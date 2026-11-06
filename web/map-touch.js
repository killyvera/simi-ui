// map-touch.js: ayudas tactiles del mapa. El proyecto se usa en pantalla grande con el dedo y tambien con raton: lo que depende
// del tipo de puntero se decide aqui, en un solo sitio.
//
//   trackPointer(globeEl)   recuerda con que se toco por ultima vez (dedo, lapiz o raton)
//   hitArea(point, pad)     zona de consulta para queryRenderedFeatures: con el dedo, una caja de 2*pad px alrededor del toque
//                           (un pin de 20 px se falla facil); con raton, el punto exacto
//   canHover                el dispositivo tiene un puntero que flota (hover real); en tactil el :hover se queda pegado tras tocar
//   mouseOnly(e)            el evento de puntero viene del raton (inclinaciones de las fichas: con el dedo no tienen sentido)

let lastType = 'mouse';

export function trackPointer(el) {
  el.addEventListener('pointerdown', (e) => { lastType = e.pointerType || 'mouse'; }, { capture: true, passive: true });
}

export const isTouch = () => lastType === 'touch' || lastType === 'pen';

export function hitArea(point, pad = 12) {
  return isTouch() ? [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]] : point;
}

export const canHover = matchMedia('(hover: hover)').matches;

export const mouseOnly = (e) => (e.pointerType || 'mouse') === 'mouse';
