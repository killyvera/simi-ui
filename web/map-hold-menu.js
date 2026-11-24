// map-hold-menu.js: menú del mapa al mantener presionado. Dedo (o clic) quieto sobre el mapa 0.65 s → aparece, junto al punto, una
// lista de iconos que entra animada uno tras otro (Hablar con Simi, Buscar…). Mientras se sostiene, un anillo se va llenando
// para que se note que algo va a pasar. Mover el dedo, pellizcar o soltar antes lo cancela (el mapa se usa como siempre).
// Solo existe dentro del globo (#globe) y no en la vista ExE.
const HOLD_MS = 650;      // cuánto hay que sostener (antes 2 s y luego 1 s: demasiada espera)
const RING_DELAY = 250;   // el anillo aparece tras este tiempo (un toque normal no lo muestra)
const MOVE_TOL = 10;      // px que puede moverse el dedo sin cancelar
import { msSinceLift } from './map-touch.js';

let bound = null;

/**
 * Monta el menú en el globo (una vez; llamadas siguientes solo actualizan las opciones).
 * items: [{ icon: 'ti ti-…', label, run() }]
 */
export function attachHoldMenu(items) {
  const globe = document.getElementById('globe');
  if (!globe) return;
  if (bound?.globe === globe) { bound.items = items; return; }
  bound = { globe, items };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ring = document.createElement('div');
  ring.className = 'hold-ring';
  ring.setAttribute('aria-hidden', 'true');
  ring.style.setProperty('--hold-ms', HOLD_MS - RING_DELAY + 'ms');
  const menu = document.createElement('div');
  menu.className = 'hold-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Acciones del mapa');
  globe.append(ring, menu);

  const pointers = new Set();
  let hold = null;          // { id, x, y, timer, ringTimer }
  let swallowUntil = 0;     // el clic que sigue a soltar tras abrir el menú no toca el mapa (no elige estado ni ficha)

  const onMap = (e) => !!e.target.closest?.('.mapboxgl-canvas-container') && !globe.classList.contains('exe-on');
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.timer); clearTimeout(hold.ringTimer);
    hold = null;
    ring.classList.remove('on');
  }
  function open(x, y) {
    ring.classList.remove('on');
    navigator.vibrate?.(12);
    menu.innerHTML = bound.items.map((it, i) => `<button type="button" role="menuitem" style="--i:${i}" data-i="${i}">
      <span class="hold-ic"><i class="${it.icon}" aria-hidden="true"></i></span><span class="hold-label">${it.label}</span></button>`).join('');
    // junto al dedo, a la derecha (a la izquierda si no cabe), centrado en alto y siempre dentro de la pantalla
    menu.style.left = '0px'; menu.style.top = '0px';
    menu.classList.add('measuring');
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.classList.remove('measuring');
    const gap = 26;
    const left = x + gap + w <= innerWidth - 8 ? x + gap : Math.max(8, x - gap - w);
    const top = Math.min(innerHeight - h - 8, Math.max(8, y - h / 2));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.setProperty('--ox', (x - left) + 'px');
    menu.style.setProperty('--oy', (y - top) + 'px');
    menu.classList.toggle('instant', reduced());
    menu.classList.add('on');
    menu.querySelector('button')?.focus({ preventScroll: true });
  }
  function close() {
    if (!menu.classList.contains('on')) return;
    menu.classList.remove('on');
  }
  const isOpen = () => menu.classList.contains('on');

  globe.addEventListener('pointerdown', (e) => {
    pointers.add(e.pointerId);
    if (isOpen() && !menu.contains(e.target)) close();
    if (pointers.size > 1) { cancelHold(); return; }   // pellizco: es zoom, no menú
    if (!onMap(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    cancelHold();
    // la pantalla táctil del proyecto corta el contacto a media arrastre: un dedo "nuevo" justo tras un corte es el mismo que
    // sigue arrastrando, no uno que se queda quieto para pedir el menú (map-touch.js)
    if (e.pointerType !== 'mouse' && msSinceLift() < 300) return;
    const x = e.clientX, y = e.clientY;
    hold = { id: e.pointerId, x, y };
    hold.ringTimer = setTimeout(() => {
      ring.style.left = x + 'px'; ring.style.top = y + 'px';
      ring.classList.add('on');
    }, RING_DELAY);
    hold.timer = setTimeout(() => { hold = null; swallowUntil = Infinity; open(x, y); }, HOLD_MS);
  });
  globe.addEventListener('pointermove', (e) => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > MOVE_TOL) cancelHold();
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (hold && e.pointerId === hold.id) cancelHold();
    if (swallowUntil === Infinity) swallowUntil = performance.now() + 450;   // el menú se abrió con este dedo
  };
  globe.addEventListener('pointerup', up);
  globe.addEventListener('pointercancel', up);
  globe.addEventListener('click', (e) => {
    if (performance.now() < swallowUntil && !menu.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  // sostener con el dedo en Windows/Android abre el menú contextual del navegador: dentro del mapa no hace falta
  globe.addEventListener('contextmenu', (e) => { if (onMap(e) || menu.contains(e.target)) e.preventDefault(); });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const it = bound.items[+b.dataset.i];
    close();
    it?.run();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
  // con el mapa cerrado o al cambiar a ExE el menú se va
  new MutationObserver(() => { if (!globe.classList.contains('on') || globe.classList.contains('exe-on')) { cancelHold(); close(); } })
    .observe(globe, { attributes: true, attributeFilter: ['class'] });
}
