// radial-menu.js: menu circular alrededor de un circulo (la carita). Los elementos se reparten solos sobre un radio
// separado del circulo, asi que agregar uno nuevo es una linea: menu.add({ id, label, icon }).
//
//   const menu = createRadialMenu({
//     items: [{ id: 'map', label: 'Mapa', icon: '🗺️' }],
//     getCircle: () => ({ x, y, r }),        // centro y radio (px) de lo que rodea; se lee en cada cuadro
//     onSelect: (item) => {},
//     keepOpenFor: (event) => false,         // un click aqui no cierra el menu (p. ej. sobre la carita)
//     showRing: true,                        // dibuja el radio (borrar esta opcion o ponerla en false para apagarlo)
//   });
//   menu.open() / close() / toggle() / add(item) / remove(id) / setItems(list) / setLabel(id, label, icon)

const GAP = 46;        // separacion entre el borde de la carita y el centro de cada elemento (px)
const SIZE = 56;       // diametro de cada elemento (px)
const EDGE = SIZE / 2 + 14;   // margen minimo al borde de la ventana

export function createRadialMenu({ items = [], getCircle, onSelect, keepOpenFor, showRing = true }) {
  const root = document.createElement('div');
  root.className = 'rmenu';
  root.innerHTML = '<div class="rmenu-ring"></div>';
  document.body.appendChild(root);
  const ring = root.firstChild;
  let list = [...items], nodes = new Map(), open = false, raf = 0;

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
  function arc(c, R) {
    const left = c.x - R < EDGE, right = c.x + R > innerWidth - EDGE;
    const top = c.y - R < EDGE, bottom = c.y + R > innerHeight - EDGE;
    let a0 = -90, a1 = 270, closed = true;   // vuelta completa, empezando arriba
    if (left && !right) { a0 = -90; a1 = 90; closed = false; }
    else if (right && !left) { a0 = 90; a1 = 270; closed = false; }
    else if (top && !bottom) { a0 = 0; a1 = 180; closed = false; }
    else if (bottom && !top) { a0 = 180; a1 = 360; closed = false; }
    return { a0, a1, closed };
  }

  function layout() {
    const c = getCircle();
    const R = c.r + GAP;
    root.style.setProperty('--cx', c.x + 'px');
    root.style.setProperty('--cy', c.y + 'px');
    ring.style.width = ring.style.height = 2 * R + 'px';
    ring.style.display = showRing ? '' : 'none';
    const n = list.length, { a0, a1, closed } = arc(c, R);
    const step = n <= 1 ? 0 : (a1 - a0) / (closed ? n : n - 1);
    const start = n === 1 ? (a0 + a1) / 2 : a0;
    list.forEach((it, i) => {
      const a = ((start + step * i) * Math.PI) / 180;
      const node = nodes.get(it.id);
      node.style.setProperty('--x', Math.cos(a) * R + 'px');
      node.style.setProperty('--y', Math.sin(a) * R + 'px');
      node.style.setProperty('--i', i);
    });
  }
  const tick = () => { layout(); raf = requestAnimationFrame(tick); };

  function openMenu() {
    if (open) return;
    open = true; build(); layout();
    root.classList.add('open');
    cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
  }
  function close() {
    if (!open) return;
    open = false; root.classList.remove('open');
    cancelAnimationFrame(raf);
  }

  addEventListener('click', (e) => {
    if (!open || e.target.closest('.rmenu-item') || (keepOpenFor && keepOpenFor(e))) return;
    close();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  return {
    open: openMenu, close, toggle: () => (open ? close() : openMenu()),
    get isOpen() { return open; },
    add(item) { list.push(item); if (open) { build(); layout(); } },
    remove(id) { list = list.filter((i) => i.id !== id); if (open) { build(); layout(); } },
    setItems(next) { list = [...next]; if (open) { build(); layout(); } },
    setLabel(id, label, icon) { const it = list.find((i) => i.id === id); if (it) { it.label = label; if (icon) it.icon = icon; if (open) { build(); layout(); } } },
  };
}
