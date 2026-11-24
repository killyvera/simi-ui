// map-touch.js: ayudas tactiles del mapa. El proyecto se usa en pantalla grande con el dedo y tambien con raton: lo que depende
// del tipo de puntero se decide aqui, en un solo sitio.
//
//   trackPointer(globeEl)   recuerda con que se toco por ultima vez (dedo, lapiz o raton)
//   hitArea(point, pad)     zona de consulta para queryRenderedFeatures: con el dedo, una caja de 2*pad px alrededor del toque
//                           (un pin de 20 px se falla facil); con raton, el punto exacto
//   canHover                el dispositivo tiene un puntero que flota (hover real); en tactil el :hover se queda pegado tras tocar
//   mouseOnly(e)            el evento de puntero viene del raton (inclinaciones de las fichas: con el dedo no tienen sentido)

//   fingers()               cuantos dedos (o lapices) hay ahora sobre el globo: 0, 1, 2, 3…
//   gesture()               el gesto tactil en curso o el ultimo: { fingers, max, moved, tap }
//
// Un toque es UN dedo que baja y sube sin moverse. Pellizco (dos dedos), dos o tres dedos a la vez o un arrastre no lo son:
// el clic que el navegador sintetiza al terminar esos gestos se descarta antes de llegar al mapa, para que un zoom con los
// dedos no abra ni cierre la ficha ni vuele a un pin (que ademas cortaba el zoom). Solo tactil: el raton no cambia.
// Con GESTURE_GATE = false (o ?gestureGate=0 en la dirección, para comparar) vuelve el comportamiento anterior.
const GESTURE_GATE = !/(?:^|[?&])gestureGate=0(?:&|$)/.test(location.search);
const TAP_MOVE = 12;     // px que un dedo puede moverse y seguir siendo toque
const SWALLOW_MS = 450;  // tras un gesto que no fue toque, los clics en el mapa durante este tiempo se ignoran

let lastType = 'mouse';
const down = new Map();   // pointerId → { x, y } donde bajo cada dedo
let current = { fingers: 0, max: 0, moved: false, tap: false };
let swallowUntil = 0;

const touchLike = (e) => e.pointerType === 'touch' || e.pointerType === 'pen';
const onMapSurface = (t) => !!(t && t.closest && t.closest('.mapboxgl-canvas-container'));

export const fingers = () => down.size;
export const gesture = () => ({ ...current, fingers: down.size });

export function trackPointer(el) {
  el.addEventListener('pointerdown', (e) => {
    lastType = e.pointerType || 'mouse';
    if (!touchLike(e)) return;
    if (!down.size) { current = { fingers: 0, max: 0, moved: false, tap: false }; swallowUntil = 0; }   // gesto nuevo: el toque que sigue a un pellizco si cuenta
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    current.max = Math.max(current.max, down.size);
  }, { capture: true, passive: true });
  el.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId);
    if (p && !current.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_MOVE) current.moved = true;
  }, { capture: true, passive: true });
  const up = (e) => {
    if (!down.delete(e.pointerId) || down.size) return;
    current.tap = current.max === 1 && !current.moved && e.type !== 'pointercancel';
    if (!current.tap) swallowUntil = performance.now() + SWALLOW_MS;
  };
  // en window: un dedo que se levanta fuera del globo (sobre la ficha, el buscador) tambien cuenta
  addEventListener('pointerup', up, { capture: true, passive: true });
  addEventListener('pointercancel', up, { capture: true, passive: true });
  if (!GESTURE_GATE) return;
  // fase de captura en el globo: llega antes que los oyentes del mapa (mapboxgl escucha en su contenedor)
  el.addEventListener('click', (e) => {
    if (!onMapSurface(e.target)) return;
    const busy = down.size > 0 && (current.max > 1 || current.moved);   // aun con dedos puestos de un pellizco
    if (busy || performance.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);
}

export const isTouch = () => lastType === 'touch' || lastType === 'pen';

export function hitArea(point, pad = 12) {
  return isTouch() ? [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]] : point;
}

export const canHover = matchMedia('(hover: hover)').matches;

/**
 * Puente de dedos para Mapbox. Mapbox GL 3.9 arrastra y pellizca SOLO con eventos touch* (touchstart/touchmove/touchend); no
 * escucha pointermove. Hay navegadores con pantalla táctil que no los entregan y mandan el dedo únicamente como pointer*:
 * Chrome en Windows cuando no detecta la pantalla al arrancar (monitor táctil conectado después) y la vista del navegador de
 * la app de escritorio (maxTouchPoints 10, 'ontouchstart' in window = false). Ahí el pellizco con dos dedos no hacía nada.
 * Este puente traduce cada dedo de pointer* a touch* sobre el mismo elemento, con la lista completa de dedos, como lo haría
 * el navegador: Mapbox (y quien escuche touch* en el mapa) recibe un pellizco normal. Donde el navegador ya entrega touch*,
 * no hace nada. ?touchBridge=1 lo fuerza y ?touchBridge=0 lo apaga.
 */
export function bridgeTouch(container) {
  const q = location.search;
  const forced = /(?:^|[?&])touchBridge=1(?:&|$)/.test(q);
  if (/(?:^|[?&])touchBridge=0(?:&|$)/.test(q)) return false;
  if (!forced && 'ontouchstart' in window) return false;   // el navegador ya manda touch*: Mapbox los recibe directo
  if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return false;
  const live = new Map();   // pointerId → { id, target, x, y }
  let nextId = 0;
  const touchOf = (p) => new Touch({ identifier: p.id, target: p.target, clientX: p.x, clientY: p.y, pageX: p.x + scrollX, pageY: p.y + scrollY,
    screenX: p.sx, screenY: p.sy, radiusX: 4, radiusY: 4, force: 0.5 });
  const send = (type, changed) => {
    const all = [...live.values()].map(touchOf);
    const ch = touchOf(changed);
    const target = changed.target;
    const ev = new TouchEvent(type, {
      bubbles: true, cancelable: type !== 'touchcancel', composed: true,
      touches: type === 'touchend' || type === 'touchcancel' ? all.filter((t) => t.identifier !== changed.id) : all,
      targetTouches: all.filter((t) => t.target === target && (type === 'touchstart' || type === 'touchmove' || t.identifier !== changed.id)),
      changedTouches: [ch],
    });
    target.dispatchEvent(ev);
  };
  const isFinger = (e) => e.pointerType === 'touch' || e.pointerType === 'pen';
  container.addEventListener('pointerdown', (e) => {
    if (!isFinger(e) || live.has(e.pointerId)) return;
    const p = { id: nextId++ % 1e6, target: e.target, x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY };
    live.set(e.pointerId, p);
    send('touchstart', p);
  }, true);
  // pointermove/up en window: el dedo puede salir del lienzo (sobre la ficha) y el gesto sigue siendo del mapa
  addEventListener('pointermove', (e) => {
    const p = live.get(e.pointerId);
    if (!p || (p.x === e.clientX && p.y === e.clientY)) return;
    p.x = e.clientX; p.y = e.clientY; p.sx = e.screenX; p.sy = e.screenY;
    send('touchmove', p);
  }, true);
  const end = (type) => (e) => {
    const p = live.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    send(type, p);
    live.delete(e.pointerId);
  };
  addEventListener('pointerup', end('touchend'), true);
  addEventListener('pointercancel', end('touchcancel'), true);
  return true;
}

/**
 * Diagnóstico táctil (?touchDebug=1, o localStorage 'simi-touch-debug' = '1'): un recuadro con lo que ve la página en cada
 * gesto. Dedos puestos y sobre qué cae cada uno; cuántos toques llegan al mapa; si algo corta el evento antes que Mapbox
 * (stopPropagation) o si el navegador cancela el gesto (pointercancel, touchmove no cancelable); y el zoom. También a la consola.
 */
export function touchDebug(globeEl, getMap) {
  let on = /(?:^|[?&])touchDebug=1(?:&|$)/.test(location.search);
  try { on = on || localStorage.getItem('simi-touch-debug') === '1'; } catch (e) { /* sin almacenamiento */ }
  if (!on) return;
  const hud = document.createElement('pre');
  hud.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;margin:0;padding:8px 10px;max-width:46vw;font:12px/1.35 ui-monospace,monospace;'
    + 'background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;pointer-events:none;white-space:pre-wrap;opacity:.94';
  document.body.appendChild(hud);
  const who = (t) => {
    if (!(t instanceof Element)) return String(t?.nodeName || '?');
    if (t.closest('.mapboxgl-canvas-container')) return 'MAPA';
    const el = t.closest('[class]');
    return el ? el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] : t.tagName.toLowerCase();
  };
  const st = { ptr: new Map(), cancel: 0, tsCap: 0, tsBub: 0, tmNoCancel: 0, tmPrevented: 0, tmTotal: 0, maxTouches: 0, mapTouches: 0, clicks: 0, swallowed: 0, log: [] };
  const log = (m) => { st.log.push(m); if (st.log.length > 8) st.log.shift(); console.log('[touch]', m); };
  const cap = { capture: true, passive: true };
  addEventListener('pointerdown', (e) => { st.ptr.set(e.pointerId, `${e.pointerType} → ${who(e.target)}`); log(`down #${e.pointerId} ${e.pointerType} ${who(e.target)}`); }, cap);
  addEventListener('pointerup', (e) => { st.ptr.delete(e.pointerId); }, cap);
  addEventListener('pointercancel', (e) => { st.ptr.delete(e.pointerId); st.cancel++; log(`CANCEL #${e.pointerId} ${who(e.target)}`); }, cap);
  addEventListener('touchstart', (e) => {
    st.tsCap++;
    st.maxTouches = Math.max(st.maxTouches, e.touches.length);
    st.mapTouches = [...e.touches].filter((t) => t.target instanceof Element && t.target.closest('.mapboxgl-canvas-container')).length;
  }, cap);
  addEventListener('touchstart', () => { st.tsBub++; }, { passive: true });   // si cap > bub, alguien cortó el evento
  addEventListener('touchmove', (e) => {
    st.tmTotal++;
    if (!e.cancelable) st.tmNoCancel++;
    if (e.defaultPrevented) st.tmPrevented++;   // en burbuja, tras Mapbox: debe subir (Mapbox toma el gesto)
  }, { passive: true });
  addEventListener('click', () => { st.clicks++; }, cap);
  globeEl.addEventListener('click', (e) => { if (onMapSurface(e.target) && e.cancelBubble) { st.swallowed++; log('clic descartado (gesto)'); } }, true);
  const draw = () => {
    const map = getMap();
    const fingersTxt = [...st.ptr.entries()].map(([id, s]) => `  #${id} ${s}`).join('\n') || '  —';
    hud.textContent = `dedos ahora: ${st.ptr.size}\n${fingersTxt}\n`
      + `gesto: max=${current.max} movido=${current.moved} toque=${current.tap}\n`
      + `touches max: ${st.maxTouches}  en el mapa: ${st.mapTouches}\n`
      + `touchstart captura/burbuja: ${st.tsCap}/${st.tsBub}\n`
      + `touchmove: ${st.tmTotal}  tomados por Mapbox: ${st.tmPrevented}  no cancelables: ${st.tmNoCancel}\n`
      + `pointercancel: ${st.cancel}  clics: ${st.clicks}  descartados: ${st.swallowed}\n`
      + `zoom: ${map ? map.getZoom().toFixed(2) : '—'}  touchZoom: ${map ? map.touchZoomRotate.isEnabled() : '—'}  activo: ${map ? map.touchZoomRotate.isActive() : '—'}\n`
      + st.log.join('\n');
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

export const mouseOnly = (e) => (e.pointerType || 'mouse') === 'mouse';
