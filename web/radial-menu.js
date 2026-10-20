// radial-menu.js: menu circular alrededor de un circulo (la carita). Los elementos se reparten solos sobre un radio
// separado del circulo, asi que agregar uno nuevo es una linea: menu.add({ id, label, icon }).
//
// Animacion: al abrir, los elementos salen de DETRAS de la carita (el menu va por debajo del canvas de Simi) girando en
// espiral hacia afuera y se asientan en su posicion; al cerrar hacen el camino inverso y se esconden detras de ella.
//
//   const menu = createRadialMenu({
//     items: [{ id: 'map', label: 'Mapa', icon: '🗺️' }],
//     getCircle: () => ({ x, y, r }),        // centro y radio (px) de lo que rodea; se lee en cada cuadro
//     onSelect: (item) => {},
//     keepOpenFor: (event) => false,         // un click aqui no cierra el menu (p. ej. sobre la carita)
//     showRing: true,                        // dibuja el radio (borrar esta opcion o ponerla en false para apagarlo)
//   });
//   Medidas en u (lado menor de la ventana): ver RADIUS, MIN_GAP, SIZE y MARGIN abajo.
//   menu.open() / close() / toggle() / add(item) / remove(id) / setItems(list) / setLabel(id, label, icon)

// Todo es relativo a u = lado menor de la ventana (como vmin), asi el menu se ve igual en movil, tablet y PC.
const RADIUS = 0.36;   // radio del anillo, en u
const MIN_GAP = 0.10;  // separacion minima entre el borde de la carita y el anillo, en u
const SIZE = 0.12;     // diametro de cada elemento, en u
const MARGIN = 0.02;   // margen al borde de la ventana, en u

// espiral (ms y vueltas)
const DUR_IN = 950, STAGGER_IN = 110;    // salida: duracion de cada elemento y desfase entre ellos
const DUR_OUT = 560, STAGGER_OUT = 60;   // regreso (mas rapido)
const TURNS = 1.1;                       // vueltas que giran mientras se alejan

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c = 1.35; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };   // pasa un poco y se asienta

export function createRadialMenu({ items = [], getCircle, onSelect, keepOpenFor, showRing = true }) {
  const root = document.createElement('div');
  root.className = 'rmenu';
  root.innerHTML = '<div class="rmenu-ring"></div>';
  document.body.appendChild(root);
  const ring = root.firstChild;
  let list = [...items], nodes = new Map(), open = false, raf = 0;
  const anim = new Map();   // id -> { p0, t0, dir, delay }  progreso al empezar, instante, sentido (+1 sale, -1 regresa) y desfase

  const progress = (id, now) => {
    const a = anim.get(id);
    if (!a) return 0;
    const dt = Math.max(0, now - a.t0 - a.delay) / (a.dir > 0 ? DUR_IN : DUR_OUT);
    return clamp01(a.p0 + a.dir * dt);
  };
  // reinicia la animacion de todos los elementos en un sentido, desde el punto en que esten
  function retarget(dir, now) {
    const n = list.length;
    list.forEach((it, i) => {
      anim.set(it.id, { p0: progress(it.id, now), t0: now, dir, delay: dir > 0 ? i * STAGGER_IN : (n - 1 - i) * STAGGER_OUT });
    });
  }

  function build() {
    for (const n of nodes.values()) n.remove();
    nodes = new Map();
    for (const it of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rmenu-item';
      b.dataset.id = it.id;
      b.innerHTML = '<span class="ic"></span><span class="lb"></span>';
      b.querySelector('.ic').textContent = it.icon || '•';
      b.querySelector('.lb').textContent = it.label || it.id;
      b.addEventListener('click', (e) => { e.stopPropagation(); close(); if (onSelect) onSelect(it); });
      root.appendChild(b);
      nodes.set(it.id, b);
    }
  }

  // arco libre: si el circulo esta pegado a un borde de la ventana, los elementos usan solo el lado con sitio
  function arc(c, R, edge) {
    const left = c.x - R < edge, right = c.x + R > innerWidth - edge;
    const top = c.y - R < edge, bottom = c.y + R > innerHeight - edge;
    let a0 = -90, a1 = 270, closed = true;   // vuelta completa, empezando arriba
    if (left && !right) { a0 = -90; a1 = 90; closed = false; }
    else if (right && !left) { a0 = 90; a1 = 270; closed = false; }
    else if (top && !bottom) { a0 = 0; a1 = 180; closed = false; }
    else if (bottom && !top) { a0 = 180; a1 = 360; closed = false; }
    return { a0, a1, closed };
  }

  // coloca todo en el instante `now`; devuelve true mientras algun elemento siga en movimiento o visible
  function layout(now) {
    const c = getCircle();
    const u = Math.min(innerWidth, innerHeight);
    const R = Math.max(u * RADIUS, c.r + u * MIN_GAP);
    root.style.setProperty('--cx', c.x + 'px');
    root.style.setProperty('--cy', c.y + 'px');
    root.style.setProperty('--s', u * SIZE + 'px');
    ring.style.width = ring.style.height = 2 * R + 'px';
    const n = list.length, { a0, a1, closed } = arc(c, R, u * (SIZE / 2 + MARGIN));
    const step = n <= 1 ? 0 : (a1 - a0) / (closed ? n : n - 1);
    const start = n === 1 ? (a0 + a1) / 2 : a0;
    let sum = 0, active = false;
    list.forEach((it, i) => {
      const p = progress(it.id, now);
      const a = anim.get(it.id);
      if (p > 0 || (a && a.dir > 0)) active = true;
      sum += p;
      const base = ((start + step * i) * Math.PI) / 180;
      const r = R * easeOutBack(p);                                        // se aleja del centro (con un pequeno rebote)
      const ang = base - TURNS * 2 * Math.PI * (1 - easeOutCubic(p));     // gira hacia su sitio: espiral
      const node = nodes.get(it.id);
      if (!node) return;
      node.style.setProperty('--x', Math.cos(ang) * r + 'px');
      node.style.setProperty('--y', Math.sin(ang) * r + 'px');
      node.style.setProperty('--sc', 0.35 + 0.65 * easeOutCubic(p));
      node.style.opacity = clamp01(p * 4);
    });
    const all = n ? sum / n : 0;
    ring.style.display = showRing ? '' : 'none';
    ring.style.opacity = 0.6 * all;
    ring.style.transform = `translate(-50%, -50%) scale(${0.6 + 0.4 * all})`;
    return active;
  }

  function tick(now) {
    const active = layout(now);
    if (open || active) raf = requestAnimationFrame(tick); else raf = 0;
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(tick); };

  function openMenu() {
    if (open) return;
    open = true;
    const now = performance.now();
    if (!nodes.size) build();
    retarget(1, now);
    root.classList.add('open');   // los elementos reciben clicks
    run();
  }
  function close() {
    if (!open) return;
    open = false;
    root.classList.remove('open');
    retarget(-1, performance.now());   // regresan en espiral y se esconden detras de la carita
    run();
  }
  // al cambiar la lista con el menu abierto: los nuevos elementos salen en espiral, los demas se quedan
  function refresh() {
    const now = performance.now(), had = new Set(anim.keys());
    for (const k of [...anim.keys()]) if (!list.some((i) => i.id === k)) anim.delete(k);
    build();
    list.forEach((it, i) => { if (!had.has(it.id) || !open) anim.set(it.id, { p0: open ? 0 : progress(it.id, now), t0: now, dir: open ? 1 : -1, delay: open ? i * STAGGER_IN : 0 }); });
    if (open) list.forEach((it) => { if (had.has(it.id)) anim.set(it.id, { p0: 1, t0: now, dir: 1, delay: 0 }); });
    run();
  }

  addEventListener('click', (e) => {
    if (!open || e.target.closest('.rmenu-item') || (keepOpenFor && keepOpenFor(e))) return;
    close();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  return {
    open: openMenu, close, toggle: () => (open ? close() : openMenu()),
    get isOpen() { return open; },
    add(item) { list.push(item); refresh(); },
    remove(id) { list = list.filter((i) => i.id !== id); refresh(); },
    setItems(next) { list = [...next]; refresh(); },
    setLabel(id, label, icon) { const it = list.find((i) => i.id === id); if (it) { it.label = label; if (icon) it.icon = icon; const n = nodes.get(id); if (n) { n.querySelector('.lb').textContent = label; if (icon) n.querySelector('.ic').textContent = icon; } } },
  };
}
