// radial-menu.js: menu circular alrededor de un circulo (la carita). Los elementos se reparten solos sobre un radio
// separado del circulo, asi que agregar uno nuevo es una linea: menu.add({ id, label, icon }).
//
// Animacion: al abrir, los elementos salen de DETRAS de la carita (el menu va por debajo del canvas de Simi) girando en
// espiral hacia afuera y se asientan en su posicion; al cerrar hacen el camino inverso y se esconden detras de ella.
//
//   const menu = createRadialMenu({
//     items: [{ id: 'map', label: 'Mapa', icon: 'ti ti-map-2' }],
//     getCircle: () => ({ x, y, r }),        // centro y radio (px) de lo que rodea; se lee en cada cuadro
//     onSelect: (item) => {},
//     keepOpenFor: (event) => false,         // un click aqui no cierra el menu (p. ej. sobre la carita)
//     debug: false,                          // true dibuja el radio (linea punteada) para depurar
//   });
//   Medidas en u (lado menor de la ventana): ver RADIUS, MIN_GAP, SIZE y MARGIN abajo.
//   menu.open() / close() / toggle() / add(item) / remove(id) / setItems(list) / setLabel(id, label, icon)
//   menu.busy  true mientras se despliega o repliega: en ese lapso open/close/toggle y los clics no tienen efecto
//   menu.phase 'closed' | 'opening' | 'open' | 'closing'

// Todo es relativo a u = lado menor de la ventana (como vmin), asi el menu se ve igual en movil, tablet y PC.
const RADIUS = 0.36;   // radio del anillo, en u
const MIN_GAP = 0.10;  // separacion minima entre el borde de la carita y el anillo, en u
const SIZE = 0.12;     // diametro de cada elemento, en u
const MARGIN = 0.02;   // margen al borde de la ventana, en u

// espiral (ms y vueltas)
const DUR_IN = 950, STAGGER_IN = 110;    // salida: duracion de cada elemento y desfase entre ellos
const DUR_OUT = 560, STAGGER_OUT = 60;   // regreso (mas rapido)
const TURNS = 1.1;                       // vueltas que giran mientras se alejan

// icono: clases de Tabler Icons (p. ej. 'ti ti-map-2'; CDN en la pagina) o, si no parece una clase, texto
const setIcon = (el, icon) => { el.textContent = ''; if (/^ti\b/.test(icon || '')) { const i = document.createElement('i'); i.className = icon; i.setAttribute('aria-hidden', 'true'); el.appendChild(i); } else el.textContent = icon || ''; };
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const POP_DELAY = 230;   // ms entre la explosion y la apertura de la funcion
const DROP_COLORS = ['#ff6ad5', '#6ad8ff', '#7affc2', '#ffe66a', '#ffffff', '#a98bff'];   // por defecto; cada tema define --pop-palette
const dropPalette = () => {
  const p = getComputedStyle(document.documentElement).getPropertyValue('--pop-palette').split(',').map((s) => s.trim()).filter(Boolean);
  return p.length ? p : DROP_COLORS;
};
const READY = 0.85;   // progreso minimo para que un elemento reciba clicks (antes esta en camino, detras de la carita)
const ORBIT_DEG_PER_SEC = 3.2;   // giro horario muy suave con el menu abierto (los iconos siguen siendo tocables)
const TARGET_MAX_DEG_PER_SEC = 42;   // tope al recentrar si Simi o el arco libre se mueven: sin giros bruscos
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c = 1.35; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };   // pasa un poco y se asienta
const shortestDelta = (from, to) => { let d = to - from; while (d > 180) d -= 360; while (d < -180) d += 360; return d; };

export function createRadialMenu({ items = [], getCircle, onSelect, keepOpenFor, debug = false }) {
  const root = document.createElement('div');
  root.className = 'rmenu';
  root.innerHTML = '<div class="rmenu-ring"></div>';
  document.body.appendChild(root);
  const ring = root.firstChild;
  let list = [...items], nodes = new Map(), open = false, raf = 0;
  // Fases: closed -> opening -> open -> closing -> closed. Mientras el menu se despliega o se repliega (opening / closing) esta
  // OCUPADO: no acepta clics ni abrir/cerrar, para no interrumpir la animacion. Solo en 'open' recibe interaccion.
  let phase = 'closed';
  const smoothAng = new Map();   // id -> angulo objetivo suavizado (grados, sin envolver)
  let lastNow = 0, snap = true, orbit = 0;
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

  // Explosion de la burbuja: se hincha un instante, desaparece y deja una onda, un destello y gotitas iridiscentes
  function pop(node) {
    const r = node.getBoundingClientRect(), s = r.width, x = r.left + s / 2, y = r.top + r.height / 2;
    node.style.setProperty('--hs', '1.3');
    setTimeout(() => { node.classList.add('popped'); node.style.removeProperty('--hs'); }, 90);
    const fx = document.createElement('div');
    fx.className = 'rmenu-pop';
    fx.style.cssText = `left:${x}px;top:${y}px;--d:${s}px;--c:${getComputedStyle(node).getPropertyValue('--c')}`;
    root.appendChild(fx);
    const add = (cls) => { const e = document.createElement('i'); e.className = cls; fx.appendChild(e); return e; };
    const center = 'translate(-50%, -50%)';
    add('pop-ring').animate([{ transform: center + ' scale(.7)', opacity: .95 }, { transform: center + ' scale(2.2)', opacity: 0 }], { duration: 560, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
    add('pop-flash').animate([{ transform: center + ' scale(.5)', opacity: .9 }, { transform: center + ' scale(1.5)', opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const n = 16, palette = dropPalette();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, dist = s * (0.6 + Math.random() * 0.55), sz = s * (0.045 + Math.random() * 0.07);
        const d = add('pop-drop');
        d.style.width = d.style.height = sz + 'px';
        d.style.setProperty('--dc', palette[i % palette.length]);
        const fall = s * (0.12 + Math.random() * 0.25);   // un poco de gravedad
        d.animate([
          { transform: `${center} translate(${Math.cos(a) * s * 0.42}px, ${Math.sin(a) * s * 0.42}px) scale(1)`, opacity: 1 },
          { transform: `${center} translate(${Math.cos(a) * dist}px, ${Math.sin(a) * dist + fall}px) scale(.25)`, opacity: 0 },
        ], { duration: 480 + Math.random() * 380, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
      }
    }
    setTimeout(() => fx.remove(), 1100);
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
      setIcon(b.querySelector('.ic'), it.icon);
      b.querySelector('.lb').textContent = it.label || it.id;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (phase !== 'open') return;
        pop(b);                                   // la burbuja explota
        close();                                  // las demas regresan detras de la carita
        setTimeout(() => { if (onSelect) onSelect(it); }, POP_DELAY);   // la funcion abre cuando ya exploto
      });
      root.appendChild(b);
      nodes.set(it.id, b);
    }
  }

  // Arco libre: angulos (grados, 0 = derecha, -90 = arriba) cuyo punto del anillo cae dentro de la ventana. Si todo el anillo cabe
  // devuelve null (vuelta completa); si no, el tramo contiguo mas largo. Es continuo: no hay saltos de "mitad superior" a
  // "mitad inferior" al cruzar un borde, el arco solo se va acortando.
  function freeArc(c, R, m) {
    const ok = new Array(360);
    let all = true;
    for (let d = 0; d < 360; d++) {
      const a = ((d - 90) * Math.PI) / 180, x = c.x + R * Math.cos(a), y = c.y + R * Math.sin(a);
      ok[d] = x >= m && x <= innerWidth - m && y >= m && y <= innerHeight - m;
      if (!ok[d]) all = false;
    }
    if (all) return null;
    const s0 = ok.indexOf(false);
    let best = 0, bestStart = 0, run = 0, runStart = 0;
    for (let k = 1; k <= 360; k++) {
      const d = (s0 + k) % 360;
      if (ok[d]) { if (!run) runStart = d; run++; if (run > best) { best = run; bestStart = runStart; } } else run = 0;
    }
    return best ? { from: bestStart - 90, to: bestStart - 90 + best - 1 } : { from: -90, to: -90 };
  }
  // reparte n elementos: vuelta completa desde arriba, o centrados en el arco libre sin separarse mas que en la vuelta completa
  function anglesFor(n, c, R, margin) {
    const arc = freeArc(c, R, margin), full = 360 / n;
    if (!arc) return Array.from({ length: n }, (_, i) => -90 + i * full);
    const step = n > 1 ? Math.min(full, (arc.to - arc.from) / (n - 1)) : 0;
    const start = (arc.from + arc.to) / 2 - (step * (n - 1)) / 2;
    return Array.from({ length: n }, (_, i) => start + step * i);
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
    const n = list.length;
    const target = n ? anglesFor(n, c, R, u * (SIZE / 2 + MARGIN)) : [];
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (phase === 'open' && !reduced) orbit += ORBIT_DEG_PER_SEC * dt;
    const follow = 1 - Math.exp(-dt * 14);
    const maxStep = TARGET_MAX_DEG_PER_SEC * dt;
    let sum = 0, active = false, minP = Infinity, maxP = -Infinity;
    list.forEach((it, i) => {
      const p = progress(it.id, now);
      if (p < minP) minP = p;
      if (p > maxP) maxP = p;
      const a = anim.get(it.id);
      if (p > 0 || (a && a.dir > 0)) active = true;
      sum += p;
      const t = target[i];
      let sm = smoothAng.get(it.id);
      if (sm === undefined || snap) sm = t;
      else {
        let d = shortestDelta(sm, t) * follow;
        if (Math.abs(d) > maxStep) d = Math.sign(d) * maxStep;
        sm += d;
      }
      smoothAng.set(it.id, sm);
      const base = ((sm + orbit) * Math.PI) / 180;
      const r = R * easeOutBack(p);                                        // se aleja del centro (con un pequeno rebote)
      const ang = base - TURNS * 2 * Math.PI * (1 - easeOutCubic(p));     // gira hacia su sitio: espiral
      const node = nodes.get(it.id);
      if (!node) return;
      node.style.setProperty('--x', Math.cos(ang) * r + 'px');
      node.style.setProperty('--y', Math.sin(ang) * r + 'px');
      node.style.setProperty('--sc', 0.35 + 0.65 * easeOutCubic(p));
      node.style.opacity = clamp01(p * 4);
    });
    // fin de la animacion: todos desplegados -> open; todos replegados -> closed
    if (phase === 'opening' && minP >= 1) phase = 'open';
    else if (phase === 'closing' && maxP <= 0) { phase = 'closed'; orbit = 0; }
    // los elementos solo reciben clics con el menu totalmente desplegado; antes, el clic pasa a lo que haya debajo
    for (const nd of nodes.values()) nd.style.pointerEvents = phase === 'open' ? 'auto' : 'none';
    snap = false;
    const all = n ? sum / n : 0;
    ring.style.display = debug ? '' : 'none';
    ring.style.opacity = 0.6 * all;
    ring.style.transform = `translate(-50%, -50%) scale(${0.6 + 0.4 * all})`;
    return active || phase === 'open';
  }

  // El bucle se reprograma siempre (aunque layout lance un error) y run() lo reinicia desde cero: asi nunca queda "atorado".
  function tick(now) {
    let active = false;
    try { active = layout(now); } catch (err) { console.error('radial-menu:', err); active = open; }
    raf = open || active || phase === 'open' ? requestAnimationFrame(tick) : 0;
  }
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };

  function openMenu() {
    if (phase !== 'closed') return;
    phase = 'opening';
    open = true;
    const now = performance.now();
    if (!nodes.size) build();
    for (const n of nodes.values()) n.classList.remove('popped');   // la burbuja que exploto vuelve a salir
    retarget(1, now);
    orbit = 0;
    snap = true; lastNow = now;   // el primer cuadro coloca los elementos directamente en su angulo
    root.classList.add('open');   // los elementos reciben clicks
    run();
  }
  function close() {
    if (phase !== 'open') return;
    phase = 'closing';
    open = false;
    list.forEach((it) => { const sm = smoothAng.get(it.id); if (sm !== undefined) smoothAng.set(it.id, sm + orbit); });
    orbit = 0;
    root.classList.remove('open');
    for (const n of nodes.values()) n.style.pointerEvents = 'none';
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
    if (open) phase = 'opening';
    run();
  }

  addEventListener('click', (e) => {
    if (phase !== 'open' || e.target.closest('.rmenu-item') || (keepOpenFor && keepOpenFor(e))) return;
    close();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  return {
    open: openMenu, close,
    toggle: () => { if (phase === 'open') close(); else if (phase === 'closed') openMenu(); },   // ocupado (opening/closing): sin efecto
    get isOpen() { return open; },
    get busy() { return phase === 'opening' || phase === 'closing'; },
    get phase() { return phase; },
    add(item) { list.push(item); refresh(); },
    remove(id) { list = list.filter((i) => i.id !== id); refresh(); },
    setItems(next) { list = [...next]; refresh(); },
    setLabel(id, label, icon) { const it = list.find((i) => i.id === id); if (it) { it.label = label; if (icon) it.icon = icon; const n = nodes.get(id); if (n) { n.querySelector('.lb').textContent = label; if (icon) setIcon(n.querySelector('.ic'), icon); } } },
  };
}
