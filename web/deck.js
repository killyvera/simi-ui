// deck.js: sistema de tarjetas deslizables (carrusel tactil) para KPI y Resumen. Sustituye al scroll vertical.
//
// Decisiones de UX (carruseles, accesibilidad tactil):
//  - pocas tarjetas (<= 6) y SIEMPRE se asoma un borde de la anterior / siguiente: se ve que hay mas contenido
//  - sin avance automatico; el usuario manda. Los controles estan en posicion fija
//  - el gesto de deslizar tiene alternativa: flechas, puntos, teclado (flechas, Inicio, Fin) y rueda horizontal
//  - objetivos tactiles >= 44 px (WCAG 2.5.5) con 8 px o mas entre ellos; en pantallas grandes crecen con la ventana
//  - indicador de posicion (puntos + "2 / 6") y etiquetas ARIA ("2 de 6")
//  - descubribilidad: un empujoncito inicial de la tarjeta y la etiqueta "Desliza" la primera vez
//  - prefers-reduced-motion: sin muelle ni profundidad, cambio directo
//
// Movimiento: la tarjeta sigue al dedo 1:1; en los extremos hay resistencia elastica; al soltar se proyecta la velocidad
// (un "flick" corto basta) y un muelle amortiguado la asienta en la tarjeta destino conservando el impulso. La tarjeta
// enfocada va a escala 1 y las vecinas se achican y atenuan con una ligera rotacion (profundidad).
//
//   const deck = createDeck({ label: 'Resumen', cards: [{ title, render: (host) => {...} }], onChange: (i) => {} });
//   container.appendChild(deck.el);  deck.add(card, { focus: true });  deck.goTo(i);  deck.next();  deck.prev();  deck.remove(i)

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
let hinted = false;   // el empujoncito de descubrimiento solo la primera vez por carga de pagina

export function createDeck({ label = 'Tarjetas', cards = [], onChange = () => {}, keys = true, peek: peekRatio = 0.06, nav = 'full', onClose = null } = {}) {
  const el = document.createElement('div');
  el.className = 'deck' + (nav === 'dots' ? ' deck--dotsOnly' : '') + (onClose ? ' deck--closable' : '');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-roledescription', 'carrusel');
  el.setAttribute('aria-label', label);
  el.innerHTML = `<div class="deck-vp" tabindex="0"><div class="deck-track"></div></div>
    <div class="deck-nav">
      <button type="button" class="deck-btn prev" aria-label="Tarjeta anterior"><i class="ti ti-chevron-left" aria-hidden="true"></i></button>
      <div class="deck-mid"><div class="deck-dots" role="tablist" aria-label="Tarjetas"></div><span class="deck-count" aria-live="polite"></span></div>
      <button type="button" class="deck-btn next" aria-label="Tarjeta siguiente"><i class="ti ti-chevron-right" aria-hidden="true"></i></button>
    </div>
    <div class="deck-hint" aria-hidden="true"><i class="ti ti-chevron-left" aria-hidden="true"></i> Desliza <i class="ti ti-chevron-right" aria-hidden="true"></i></div>`;
  const vp = el.querySelector('.deck-vp'), track = el.querySelector('.deck-track');
  const dotsEl = el.querySelector('.deck-dots'), countEl = el.querySelector('.deck-count');
  const prevBtn = el.querySelector('.prev'), nextBtn = el.querySelector('.next');

  const items = [];          // { card, el, body, rendered }
  let pos = 0, vel = 0, target = 0, raf = 0, last = 0;   // posicion fraccionaria (indice), velocidad y destino
  let step = 1, cur = 0, interacted = false, drag = null, suppressClick = false, lastWheel = 0;

  // ---------- geometria ----------
  let lastW = 0;
  function metrics() {
    const W = vp.clientWidth || 1;
    lastW = vp.clientWidth;
    const peek = Math.round(Math.min(Math.max(W * peekRatio, 12), 72));    // lo que se asoma de las vecinas
    const gap = Math.round(Math.max(10, W * 0.018));
    const cw = Math.max(80, W - 2 * peek);
    step = cw + gap;
    track.style.paddingLeft = peek + 'px';
    track.style.paddingRight = peek + 'px';
    track.style.gap = gap + 'px';
    for (const it of items) it.el.style.width = cw + 'px';
  }

  // ---------- pintado (cada cuadro de la animacion) ----------
  function apply() {
    if (vp.clientWidth !== lastW) metrics();   // por si cambio el ancho sin que el ResizeObserver avisara (p. ej. ventana oculta)
    track.style.transform = `translate3d(${-pos * step}px,0,0)`;
    const flat = REDUCED.matches;
    items.forEach((it, i) => {
      const d = i - pos, ad = Math.min(1, Math.abs(d));
      it.el.style.transform = flat ? '' : `translateZ(${-70 * ad}px) rotateY(${(-d * 5).toFixed(2)}deg) scale(${(1 - 0.05 * ad).toFixed(4)})`;
      it.el.style.opacity = flat ? (ad > 0.5 ? 0.6 : 1) : (1 - 0.62 * ad).toFixed(3);
      it.el.style.filter = flat || ad < 0.12 ? '' : `saturate(${Math.max(0.5, 1 - ad * 0.45).toFixed(2)}) brightness(${Math.max(0.72, 1 - ad * 0.22).toFixed(2)})`;
      if (!it.rendered && Math.abs(d) < 0.95) renderItem(it);
    });
    const idx = Math.min(items.length - 1, Math.max(0, Math.round(pos)));
    if (idx !== cur) { cur = idx; updateNav(); onChange(cur); }
  }

  function renderItem(it) {
    it.rendered = true;
    if (it.card.render) it.card.render(it.body);
    it.el.classList.add('rendered');   // las animaciones propias de la tarjeta (numeros, graficas) arrancan aqui, al llegar a ella
  }

  function updateNav() {
    const n = items.length;
    countEl.textContent = n ? `${cur + 1} / ${n}` : '';
    prevBtn.disabled = cur <= 0; nextBtn.disabled = cur >= n - 1;
    el.classList.toggle('single', n <= 1);
    dotsEl.querySelectorAll('.deck-dot').forEach((b, i) => { b.classList.toggle('on', i === cur); b.setAttribute('aria-selected', String(i === cur)); });
    items.forEach((it, i) => { it.el.setAttribute('aria-label', `${i + 1} de ${n}: ${it.card.title}`); it.el.setAttribute('aria-hidden', String(i !== cur)); it.el.classList.toggle('active', i === cur); });
  }

  function buildDots() {
    dotsEl.innerHTML = '';
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'deck-dot'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-label', `Ir a ${it.card.title}`); b.title = it.card.title;
      b.innerHTML = '<span></span>';
      b.addEventListener('click', () => { interacted = true; goTo(i); });
      dotsEl.appendChild(b);
    });
  }

  // ---------- animacion: muelle amortiguado (conserva el impulso del dedo) ----------
  function animateTo(t, v0 = 0) {
    target = Math.min(items.length - 1, Math.max(0, t));
    vel = v0;
    if (REDUCED.matches || !items.length) { pos = target; vel = 0; apply(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  function tick(now) {
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000)); last = now;
    const k = 190, c = 2 * Math.sqrt(k) * 0.88;      // rigidez y amortiguamiento (un poco subamortiguado: asienta con un leve rebote)
    vel += (-k * (pos - target) - c * vel) * dt;
    pos += vel * dt;
    apply();
    if (Math.abs(pos - target) < 0.0008 && Math.abs(vel) < 0.004) { pos = target; vel = 0; apply(); raf = 0; return; }
    raf = requestAnimationFrame(tick);
  }
  const stopAnim = () => { cancelAnimationFrame(raf); raf = 0; };

  function goTo(i) { animateTo(i); }
  function next() { interacted = true; goTo(Math.round(target) + 1); }
  function prev() { interacted = true; goTo(Math.round(target) - 1); }

  // ---------- gestos (raton, tactil y lapiz con pointer events) ----------
  const NODRAG = 'button, a, input, textarea, select, [data-nodrag]';
  vp.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || (e.target.closest && e.target.closest(NODRAG))) return;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, pos0: pos, active: false, samples: [{ t: e.timeStamp, x: e.clientX }] };
  });
  vp.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.active) {
      if (Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) {   // gesto horizontal: lo tomamos nosotros (umbral bajo: un toque ligero ya cuenta)
        drag.active = true; interacted = true;
        try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ya capturado */ }
        vp.classList.add('dragging'); stopAnim(); vel = 0; hideHint();
      } else if (Math.abs(dy) > 12) { drag = null; return; }          // vertical: scroll del navegador dentro de la tarjeta
      else return;
    }
    const n = items.length;
    let raw = drag.pos0 - dx / step;
    if (raw < 0) raw *= 0.35;                           // resistencia elastica en los extremos
    else if (raw > n - 1) raw = n - 1 + (raw - (n - 1)) * 0.35;
    pos = raw; apply();
    drag.samples.push({ t: e.timeStamp, x: e.clientX });
    if (drag.samples.length > 12) drag.samples.shift();
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    vp.classList.remove('dragging');
    if (!d.active) return;
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    // velocidad del dedo en los ultimos ~100 ms (px/ms)
    const s = d.samples, b = s[s.length - 1];
    const recent = s.filter((p) => b.t - p.t <= 100), a = recent[0];
    const vx = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const v = (-vx / step) * 1000;                                   // tarjetas/s
    const base = Math.round(d.pos0), moved = pos - d.pos0;           // moved: + = hacia la siguiente
    const dxPx = Math.abs(moved) * step;
    let t = Math.round(pos + v * 0.24);                              // hacia donde iria con inercia
    // Un gesto ligero tiene que bastar: un roce rapido (> 0.15 px/ms) o un arrastre de ~6% de tarjeta / 20 px cambia de tarjeta
    if (t === base) {
      if (Math.abs(vx) > 0.15 && Math.abs(moved) > 0.012) t = base + (vx < 0 ? 1 : -1);
      else if (Math.abs(moved) > 0.06 || dxPx > 20) t = base + Math.sign(moved);
    }
    t = Math.max(base - 2, Math.min(base + 2, t));
    animateTo(t, Math.max(-6, Math.min(6, v * 0.5)));
  }
  vp.addEventListener('pointerup', endDrag);
  vp.addEventListener('pointercancel', endDrag);
  vp.addEventListener('lostpointercapture', endDrag);
  // un arrastre no cuenta como clic; un clic sobre una tarjeta vecina la trae al frente
  vp.addEventListener('click', (e) => {
    if (suppressClick) { e.stopPropagation(); e.preventDefault(); return; }
    const card = e.target.closest && e.target.closest('.deck-card');
    const i = items.findIndex((it) => it.el === card);
    if (i >= 0 && i !== cur) { interacted = true; goTo(i); }
  }, true);
  // trackpad / rueda con desplazamiento horizontal
  vp.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) + 2) {
      e.preventDefault();
      const now = performance.now();
      if (now - lastWheel > 420) { lastWheel = now; (e.deltaX > 0 ? next : prev)(); }
    }
  }, { passive: false });

  // ---------- teclado ----------
  const onKey = (e) => {
    if (!el.isConnected || !el.offsetParent) return;
    const t = e.target;
    if (t && /^(input|textarea|select)$/i.test(t.tagName)) return;
    if (e.key === 'ArrowRight') { next(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { prev(); e.preventDefault(); }
    else if (e.key === 'Home') { interacted = true; goTo(0); }
    else if (e.key === 'End') { interacted = true; goTo(items.length - 1); }
  };
  if (keys) addEventListener('keydown', onKey);
  prevBtn.addEventListener('click', prev);
  nextBtn.addEventListener('click', next);

  // ---------- descubribilidad ----------
  let hintTimer = 0;
  const hintEl = el.querySelector('.deck-hint');
  function hideHint() { hintEl.classList.remove('show'); clearTimeout(hintTimer); }
  function discover() {
    if (hinted || items.length < 2 || REDUCED.matches) return;
    hinted = true;
    hintTimer = setTimeout(() => {
      if (interacted || !el.isConnected) return;
      hintEl.classList.add('show');
      animateTo(0.17);                                        // asoma un poco la siguiente...
      setTimeout(() => { if (!interacted && !drag) animateTo(0); }, 420);   // ...y vuelve
      setTimeout(() => hintEl.classList.remove('show'), 3600);
    }, 1300);
  }

  // ---------- API ----------
  function makeItem(card) {
    const a = document.createElement('article');
    a.className = 'deck-card';
    a.setAttribute('role', 'group');
    a.setAttribute('aria-roledescription', 'tarjeta');
    const closeBtn = onClose
      ? '<button type="button" class="deck-close x" aria-label="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>'
      : '';
    a.innerHTML = `<header><h3></h3>${closeBtn}</header><div class="deck-body"></div>`;
    a.querySelector('h3').textContent = card.title;
    if (onClose) a.querySelector('.deck-close').addEventListener('click', (e) => { e.stopPropagation(); onClose(); });
    track.appendChild(a);
    return { card, el: a, body: a.querySelector('.deck-body'), rendered: false };
  }
  function add(card, { focus = false } = {}) {
    items.push(makeItem(card));
    buildDots(); metrics(); updateNav(); apply();
    if (focus) { interacted = true; hideHint(); goTo(items.length - 1); }
  }
  function remove(i) {
    const it = items[i];
    if (!it) return;
    it.el.remove(); items.splice(i, 1);
    if (pos > 0 && i <= Math.round(pos)) { pos = Math.max(0, pos - 1); target = Math.max(0, target - 1); }
    buildDots(); metrics(); updateNav(); apply();
  }
  function destroy() { stopAnim(); removeEventListener('keydown', onKey); ro.disconnect(); el.remove(); }

  const ro = new ResizeObserver(() => { metrics(); apply(); });
  ro.observe(vp);
  cards.forEach((c) => items.push(makeItem(c)));
  buildDots(); metrics(); updateNav(); apply();
  requestAnimationFrame(() => { metrics(); apply(); discover(); });

  return {
    el, add, remove, goTo, next, prev, destroy,
    get index() { return cur; }, get count() { return items.length; },
  };
}
