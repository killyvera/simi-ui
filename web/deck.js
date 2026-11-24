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
// Modo 2D o 3D: lo decide quien crea el mazo con la opcion `mode` ('3d' relieve, 'flat' plano), que sale del ajuste de
// Configuracion (ui-mode.js, pieza 'cards'). Los gestos, la rueda, las teclas y los puntos solo navegan: NO cambian de modo
// (antes subir pasaba a 3D y deslizar a plano). deck.setMode() lo cambia en vivo si hace falta (p. ej. el riel 3D no cargo).
//
// Lectura completa (pila), por gestos: un gesto vertical (un arrastre, una racha de rueda, una tecla) que EMPIEZA con contenido
// pendiente en esa direccion solo desplaza el cuerpo de la carta activa, aunque llegue al final. El gesto que empieza ya en el
// borde (abajo del todo, o arriba viendo la cabecera) cambia de carta: abajo la siguiente, arriba la anterior. Una racha de rueda
// es un gesto mientras sus eventos vengan seguidos (WHEEL_GAP); la inercia del trackpad sigue siendo el mismo gesto. Un velo con
// flecha al pie de la carta (.deck-more) avisa de que queda contenido por leer.
//
//   const deck = createDeck({ label: 'Resumen', cards: [{ title, render: (host) => {...} }], onChange: (i) => {}, mode: '3d' });
//   container.appendChild(deck.el);  deck.add(card, { focus: true });  deck.goTo(i);  deck.next();  deck.prev();  deck.remove(i)

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
let hinted = false;   // el empujoncito de descubrimiento solo la primera vez por carga de pagina

export function createDeck({ label = 'Tarjetas', cards = [], onChange = () => {}, keys = true, peek: peekRatio = 0.06, nav = 'full', onClose = null, layout = 'row', onMode = () => {}, onPose = () => {}, renderAt = 0.95, mode: initialMode = '3d' } = {}) {
  const el = document.createElement('div');
  el.className = 'deck' + (nav === 'dots' ? ' deck--dotsOnly' : '') + (onClose ? ' deck--closable' : '') + (layout === 'stack' ? ' deck--stack' : '');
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
  let mode = initialMode === '3d' ? '3d' : 'flat', tease = 0;   // flat = plano (en pila: puntos y carta plana); 3d = relieve (en pila: iconos y carta inclinada)
  el.classList.toggle('is-3d', mode === '3d');

  // ---------- lectura completa: cada gesto vertical o desplaza el cuerpo de la carta activa o cambia de carta ----------
  const EDGE = 2, WHEEL_GAP = 280;   // px de tolerancia en el borde; ms sin eventos de rueda que separan dos gestos
  let glideRaf = 0, wheelAt = 0, wheelDir = 0, wheelScrolls = false;   // inercia del arrastre; estado de la racha de rueda en curso
  const activeBody = () => items[cur]?.body || null;
  /** Cuanto puede desplazarse aun el cuerpo en esa direccion (+1 hacia abajo, -1 hacia arriba), en px. */
  function scrollRoom(body, dir) {
    if (!body) return 0;
    return dir > 0 ? body.scrollHeight - body.clientHeight - body.scrollTop : body.scrollTop;
  }
  function glide(body, v) {   // inercia del arrastre sobre el cuerpo (px/ms), decae y se frena en el borde
    cancelAnimationFrame(glideRaf);
    let last = performance.now();
    const stepG = (now) => {
      const dt = Math.min(40, now - last); last = now;
      body.scrollTop += v * dt; v *= Math.exp(-dt / 320);
      if (Math.abs(v) > 0.02 && scrollRoom(body, v > 0 ? 1 : -1) > EDGE) glideRaf = requestAnimationFrame(stepG); else glideRaf = 0;
    };
    glideRaf = requestAnimationFrame(stepG);
  }
  /** Velo al pie: queda contenido por leer en la carta activa (y nada en las demas). */
  function updateMore() {
    items.forEach((it, i) => {
      const b = it.body, more = i === cur && scrollRoom(b, 1) > EDGE;
      it.el.classList.toggle('has-more', more);
      it.el.classList.toggle('has-less', i === cur && b.scrollTop > EDGE);
    });
  }

  // ---------- geometria ----------
  let lastW = 0;
  function metrics() {
    const W = vp.clientWidth || 1;
    lastW = vp.clientWidth;
    if (layout === 'stack') { step = Math.max(150, (vp.clientHeight || 1) * 0.46); return; }
    const peek = Math.round(Math.min(Math.max(W * peekRatio, 12), 72));    // lo que se asoma de las vecinas
    const gap = Math.round(Math.max(10, W * 0.018));
    const cw = Math.max(80, W - 2 * peek);
    step = cw + gap;
    track.style.paddingLeft = peek + 'px';
    track.style.paddingRight = peek + 'px';
    track.style.gap = gap + 'px';
    for (const it of items) it.el.style.width = cw + 'px';
  }

  // pila: el borde visible de cada carta es mas delgado cuanto mas lejos esta de la activa
  function stackOffset(ad) {
    let y = 0, edge = 20;
    const n = Math.floor(ad), f = ad - n;
    for (let k = 0; k < n; k++) { y += edge; edge *= 0.58; }
    return y + edge * f;
  }
  function setMode(m) {
    if (m !== 'flat' && m !== '3d') return;
    if (m === mode) return;
    mode = m;
    el.classList.toggle('is-3d', m === '3d');
    hintText();
    onMode(m);
    apply();
  }

  // ---------- pintado (cada cuadro de la animacion) ----------
  function apply() {
    if (vp.clientWidth !== lastW) metrics();   // por si cambio el ancho sin que el ResizeObserver avisara (p. ej. ventana oculta)
    if (layout === 'stack') applyStack();
    else applyRow();
    const idx = Math.min(items.length - 1, Math.max(0, Math.round(pos)));
    if (idx !== cur) { cur = idx; updateNav(); onChange(cur); }
    if (layout === 'stack') onPose(items.map((_, i) => i - pos));
  }
  function applyRow() {
    track.style.transform = `translate3d(${-pos * step}px,0,0)`;
    const flat = REDUCED.matches || mode !== '3d';   // en 2D las vecinas no giran ni se alejan
    items.forEach((it, i) => {
      const d = i - pos, ad = Math.min(1, Math.abs(d));
      it.el.style.transform = flat ? '' : `translateZ(${-70 * ad}px) rotateY(${(-d * 5).toFixed(2)}deg) scale(${(1 - 0.05 * ad).toFixed(4)})`;
      it.el.style.opacity = flat ? (ad > 0.5 ? 0.6 : 1) : (1 - 0.62 * ad).toFixed(3);
      it.el.style.filter = flat || ad < 0.12 ? '' : `saturate(${Math.max(0.5, 1 - ad * 0.45).toFixed(2)}) brightness(${Math.max(0.72, 1 - ad * 0.22).toFixed(2)})`;
      if (!it.rendered && Math.abs(d) < renderAt) renderItem(it);
    });
  }
  // la activa se separa, a color pleno; las siguientes se apilan debajo, mas delgadas y mas transparentes cuanto mas lejos
  function applyStack() {
    track.style.transform = 'none';
    const tiltOn = mode === '3d' && !REDUCED.matches;
    let nextI = -1, best = 99;
    items.forEach((_, i) => { const d = i - pos; if (d > 0.12 && d < best) { best = d; nextI = i; } });
    items.forEach((it, i) => {
      const d = i - pos, ad = Math.abs(d);
      const presence = Math.max(0, 1 - ad);
      const y = d > 0.02 ? stackOffset(ad) : 0;
      const shown = i === Math.round(pos);
      const lift = shown ? (tiltOn ? 8 : 6) : 0;
      // la activa queda delante aunque la esquina retroceda al inclinarse; el mazo va mucho mas atras
      const z = tiltOn ? (shown ? 48 * Math.max(presence, 0.4) : (d < 0 ? -160 : -110 * ad)) : 0;
      const rx = tiltOn ? (shown ? 7 * presence : Math.min(3, ad * 1.4)) : 0;
      const ry = tiltOn && shown ? -9 * presence : 0;
      const op = shown ? 1 : (d < 0 ? 0 : Math.min(1, Math.pow(0.62, ad) + (tease && i === nextI ? tease : 0)));
      it.el.style.clipPath = 'none';
      it.el.style.zIndex = String(Math.round(20 + presence * 40));
      it.el.style.opacity = op.toFixed(3);
      it.el.style.filter = '';
      it.el.style.transform = REDUCED.matches
        ? `translate3d(0, ${y.toFixed(1)}px, 0)`
        : `translate3d(0, ${(y - lift).toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      it.el.classList.toggle('beneath', i === nextI);
      if (!it.rendered && ad < renderAt) renderItem(it);
    });
  }

  function renderItem(it) {
    it.rendered = true;
    if (it.card.render) it.card.render(it.body);
    it.el.classList.add('rendered');   // las animaciones propias de la tarjeta (numeros, graficas) arrancan aqui, al llegar a ella
    requestAnimationFrame(updateMore);
  }

  function updateNav() {
    const n = items.length;
    countEl.textContent = n ? `${cur + 1} / ${n}` : '';
    prevBtn.disabled = cur <= 0; nextBtn.disabled = cur >= n - 1;
    el.classList.toggle('single', n <= 1);
    dotsEl.querySelectorAll('.deck-dot').forEach((b, i) => { b.classList.toggle('on', i === cur); b.setAttribute('aria-selected', String(i === cur)); });
    items.forEach((it, i) => { it.el.setAttribute('aria-label', `${i + 1} de ${n}: ${it.card.title}`); it.el.setAttribute('aria-hidden', String(i !== cur)); it.el.classList.toggle('active', i === cur); });
    updateMore();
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
    cancelAnimationFrame(glideRaf); glideRaf = 0;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, pos0: pos, active: false, samples: [{ t: e.timeStamp, x: e.clientX }] };
  });
  vp.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.active) {
      const ax = Math.abs(dx), ay = Math.abs(dy);
      if (layout === 'stack') {
        if (ax < 8 && ay < 8) return;
        drag.axis = ay > ax ? 'y' : 'x';   // en pila se desliza en los dos ejes (arriba o a la izquierda avanza); el modo no cambia
        if (drag.axis === 'y') {           // dedo hacia arriba = leer hacia abajo: mientras quede contenido (o recien llegado al borde) el arrastre desplaza el cuerpo
          const body = activeBody(), dir = dy < 0 ? 1 : -1;
          if (scrollRoom(body, dir) > EDGE) { drag.scroll = body; drag.st0 = body.scrollTop; }   // si empieza en el borde, el arrastre cambia de carta
        }
      } else if (ax > 5 && ax > ay) drag.axis = 'x';
      else if (ay > 12) { drag = null; return; }
      else return;
      drag.active = true; interacted = true; tease = 0;
      try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ya capturado */ }
      vp.classList.add('dragging'); stopAnim(); vel = 0; hideHint();
      drag.samples = [{ t: e.timeStamp, v: drag.axis === 'y' ? e.clientY : e.clientX }];
    }
    if (drag.scroll) {
      drag.scroll.scrollTop = drag.st0 - dy;
      drag.samples.push({ t: e.timeStamp, v: e.clientY });
      if (drag.samples.length > 12) drag.samples.shift();
      return;
    }
    const along = drag.axis === 'y' ? dy : dx;
    const n = items.length;
    let raw = drag.pos0 - along / step;
    if (raw < 0) raw *= 0.35;                           // resistencia elastica en los extremos
    else if (raw > n - 1) raw = n - 1 + (raw - (n - 1)) * 0.35;
    pos = raw; apply();
    drag.samples.push({ t: e.timeStamp, v: drag.axis === 'y' ? e.clientY : e.clientX });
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
    const vx = b.t > a.t ? (b.v - a.v) / (b.t - a.t) : 0;
    if (d.scroll) { if (Math.abs(vx) > 0.05) glide(d.scroll, -vx); return; }   // el cuerpo sigue con la inercia del dedo; no cambia de carta
    const v = (-vx / step) * 1000;                                   // tarjetas/s
    const base = Math.round(d.pos0), moved = pos - d.pos0;           // moved: + = hacia la siguiente
    const dxPx = Math.abs(moved) * step;
    let t = Math.round(pos + v * 0.24);                              // hacia donde iria con inercia
    // Un gesto ligero tiene que bastar: un roce rapido (> 0.15 px/ms) o un arrastre de ~6% de tarjeta / 20 px cambia de tarjeta
    if (t === base) {
      if (Math.abs(vx) > 0.15 && Math.abs(moved) > 0.012) t = base + (vx < 0 ? 1 : -1);
      else if (Math.abs(moved) > 0.06 || dxPx > 20) t = base + Math.sign(moved);
    }
    const span = layout === 'stack' ? 1 : 2;                             // en pila, un gesto = una carta (se lee una a una)
    t = Math.max(base - span, Math.min(base + span, t));
    animateTo(t, Math.max(-6, Math.min(6, v * 0.5)));
  }
  vp.addEventListener('pointerup', endDrag);
  vp.addEventListener('pointercancel', endDrag);
  // Solo cuenta la captura que pierde el propio mazo. Con el dedo el navegador captura el toque en el elemento tocado (captura
  // implicita); al pedirla el mazo (setPointerCapture), ese elemento la pierde y su lostpointercapture SUBE hasta aqui: antes
  // se tomaba como soltar y cortaba el gesto al empezar (en tactil la carta no avanzaba ni bajaba; con raton si funcionaba).
  vp.addEventListener('lostpointercapture', (e) => { if (e.target === vp) endDrag(e); });
  // un arrastre no cuenta como clic; un clic sobre una tarjeta vecina la trae al frente
  vp.addEventListener('click', (e) => {
    if (suppressClick) { e.stopPropagation(); e.preventDefault(); return; }
    const card = e.target.closest && e.target.closest('.deck-card');
    const i = items.findIndex((it) => it.el === card);
    if (i >= 0 && i !== cur) { interacted = true; goTo(i); }
  }, true);
  // trackpad / rueda con desplazamiento horizontal
  vp.addEventListener('wheel', (e) => {
    const vertical = layout === 'stack' && Math.abs(e.deltaY) >= Math.abs(e.deltaX);
    if (vertical || Math.abs(e.deltaX) > Math.abs(e.deltaY) + 2) {
      e.preventDefault();
      const now = performance.now();
      if (vertical) {
        // racha de rueda = un gesto: lo que decide al empezar (desplazar o cambiar de carta) vale hasta que haya una pausa o cambie el sentido
        const body = activeBody(), dir = e.deltaY > 0 ? 1 : -1;
        if (now - wheelAt > WHEEL_GAP || dir !== wheelDir) { wheelDir = dir; wheelScrolls = scrollRoom(body, dir) > EDGE; }
        wheelAt = now;
        if (wheelScrolls) {
          if (body) body.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * body.clientHeight : e.deltaY;
          return;
        }
      }
      if (now - lastWheel < (layout === 'stack' ? 560 : 420)) return;
      lastWheel = now;
      const delta = vertical ? e.deltaY : e.deltaX;
      (delta > 0 ? next : prev)();   // rueda hacia abajo (tras leer) o hacia la derecha: siguiente
    }
  }, { passive: false });

  // ---------- teclado ----------
  const onKey = (e) => {
    if (!el.isConnected || !el.offsetParent) return;
    const t = e.target;
    if (t && /^(input|textarea|select)$/i.test(t.tagName)) return;
    if (layout === 'stack' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const dir = e.key === 'ArrowDown' ? 1 : -1, body = activeBody();
      e.preventDefault();
      if (scrollRoom(body, dir) > EDGE) { body.scrollBy({ top: dir * body.clientHeight * 0.8, behavior: REDUCED.matches ? 'auto' : 'smooth' }); return; }   // primero se lee la carta
      (dir > 0 ? next : prev)();
    } else if (layout === 'stack' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      (e.key === 'ArrowLeft' ? next : prev)(); e.preventDefault();
    } else if (e.key === 'ArrowRight') { next(); e.preventDefault(); }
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
      if (layout === 'stack') {
        const t0 = performance.now();
        const pulse = (now) => {
          const p = (now - t0) / 900;
          tease = p < 1 && !interacted ? Math.sin(Math.min(1, p) * Math.PI) * 0.2 : 0;
          apply();
          if (p < 1 && !interacted && !drag) requestAnimationFrame(pulse);
        };
        requestAnimationFrame(pulse);   // el borde de la siguiente se enciende y vuelve: anticipa, no cambia de carta
      } else {
        animateTo(0.17);                                        // asoma un poco la siguiente...
        setTimeout(() => { if (!interacted && !drag) animateTo(0); }, 420);   // ...y vuelve
      }
      setTimeout(() => hintEl.classList.remove('show'), 3600);
    }, layout === 'stack' ? 2300 : 1300);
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
    a.innerHTML = `<header>${card.kicker ? '<p class="ex-kicker"></p>' : ''}<h3></h3>${card.sub ? '<p class="ex-sub"></p>' : ''}${closeBtn}</header><div class="deck-body"></div><div class="deck-more" aria-hidden="true"><i class="ti ti-chevron-down"></i></div>`;
    a.querySelector('.deck-body').addEventListener('scroll', updateMore, { passive: true });
    if (card.kicker) a.querySelector('.ex-kicker').textContent = card.kicker;
    a.querySelector('h3').textContent = card.title;
    if (card.sub) a.querySelector('header .ex-sub').textContent = card.sub;
    if (layout === 'stack') { const sh = document.createElement('span'); sh.className = 'deck-sheen'; sh.setAttribute('aria-hidden', 'true'); a.prepend(sh); }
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
  function destroy() { stopAnim(); cancelAnimationFrame(glideRaf); removeEventListener('keydown', onKey); ro.disconnect(); el.remove(); }

  const ro = new ResizeObserver(() => { metrics(); apply(); updateMore(); });
  ro.observe(vp);
  cards.forEach((c) => items.push(makeItem(c)));
  buildDots(); metrics(); updateNav(); apply();
  requestAnimationFrame(() => { metrics(); apply(); discover(); });

  // pista de la pila: en relieve se sube (el riel va al lado), en plano se desliza (los puntos van debajo); los dos ejes sirven
  function hintText() {
    if (layout !== 'stack') return;
    hintEl.classList.toggle('up', mode === '3d');
    hintEl.innerHTML = mode === '3d'
      ? '<i class="ti ti-chevron-up" aria-hidden="true"></i> Sube <span>para avanzar</span>'
      : '<i class="ti ti-chevron-left" aria-hidden="true"></i> Desliza <i class="ti ti-chevron-right" aria-hidden="true"></i>';
  }
  hintText();

  return {
    el, add, remove, goTo, next, prev, destroy, setMode,
    get index() { return cur; }, get count() { return items.length; },
    get mode() { return mode; },
  };
}
