// sentiment.js: Sentiment, la red social de Simi. Pantalla completa (z 29, por debajo del canvas de Simi, igual que el inicio Asistente)
// pensada para una pantalla grande:
//   Simi         a la derecha, grande, mirando el celular; CAMBIA DE EXPRESION Y HABLA segun lo que se enfoca en la app
//   placa        la emocion en grande y su frase, como burbuja a la izquierda de Simi ("Esta nota transmite…" si es un titular)
//   cifras       a la izquierda: % positivo y menciones, calculadas de los datos
//   celular      3D (sentiment-phone.js): caratula CSS y cuerpo de titanio extruido en three.js; en el centro, arrastrable por el marco, con la app: Pulso, Top, Que sienten y Lo que se dice (sentiment-feed.js)
//   explorar     la nota enfocada: ver la fuente o ir a sus notas relacionadas; la barra inferior le pregunta a Simi (onAsk)
//   director     cada elemento que queda al centro de la pantalla visible del celular dirige a Simi, al color del ambiente,
//                a las reacciones que suben hacia ella, a las particulas y a su mirada
//   automatico   recorre la app solo, elemento por elemento; la rueda, el toque o una tecla lo pausan y se reanuda a los 20 s
// Los datos salen de sentiment-data.js (/api/sentimiento o la foto demo).
//
//   const sn = createSentiment(simi, { onLayout, gaze, onAsk });   sn.open() / close() / toggle() / isOpen / docked / slot()
// onAsk(texto): la barra de abajo manda la pregunta (home.html abre el chat con ella).
// docked: true en horizontal (>= 900 px y ancho >= alto). En ambos casos Simi va en el hueco que slot() mide (la hoja lo coloca en CSS).
import { createIcons3D } from './icon3d.js';
import { createMoodFx } from './sentiment-fx.js';
import { createPhone } from './sentiment-phone.js';
import { createFeed } from './sentiment-feed.js';
import { EMOTIONS, EMO_ORDER, emo, timeAgo, loadSentiment, greeting, buildPosts, focusTotals } from './sentiment-data.js';

const REFRESH = 10 * 60e3;    // se actualiza solo mientras esta abierto
const RESUME = 20000;         // tras tocar algo, el recorrido automatico espera esto antes de seguir
const MIN_SAY = 1800;         // Simi no dice dos frases con menos de esto entre ellas
const FAST = 1500;            // px/s: por encima de esto el scroll es rapido y Simi solo mira
const DWELL = { pulse: 5000, trend: 3800, emotions: 6500, post: 7000 };   // cuanto se queda el recorrido en cada tipo de elemento
const FACE_IDS = [...EMO_ORDER, 'neutral'];
const NOGAZE = { lookAt() {}, release() {}, nudge() {}, active: false };
const calm = matchMedia('(prefers-reduced-motion: reduce)');   // vivo: se lee en cada apertura
const motion = () => !calm.matches;
const wide = () => innerWidth >= 900 && innerWidth >= innerHeight;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const speechMs = (t) => clamp(t.length * 65, 1200, 20000);   // lo que tarda simi.say en hablar

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

export function createSentiment(simi, { onLayout = () => {}, gaze = NOGAZE, onAsk = () => {} } = {}) {
  let root = null, isOpen = false, gen = 0;
  let data = null, live = false;
  let phone = null, feed = null, fx = null, icons = null, offVisible = null, ui = {};
  let vis = { top: 0, bottom: 0, left: 0, right: 0, cx: 0, cy: 0, insetTop: 0, insetBottom: 0 };
  let auto = false, held = false, autoIdx = -1, walked = false;
  let tAuto = 0, tHold = 0, tFallback = 0, tAct = 0, tSettle = 0, tRefresh = 0, tClock = 0;
  let want = null, acted = '', nextSayAt = 0, vel = 0, lastTop = 0;
  const floaters = new Set();
  const lineN = {};

  // ------------------------------------------------------------------ esqueleto
  function build() {
    root = el('section', 'sentiment');
    root.setAttribute('aria-label', 'Sentiment: qué se siente sobre Dr. Simi y Farmacias Similares');
    root.style.setProperty('--emo', EMOTIONS.neutral.color);
    root.innerHTML = `
      <div class="sn-aura" aria-hidden="true"></div>
      <canvas class="sn-fx" aria-hidden="true"></canvas>
      <canvas class="sn-icons3d" aria-hidden="true"></canvas>
      <header class="sn-head">
        <span class="sn-mark" aria-hidden="true"><i class="ti ti-mood-heart"></i></span>
        <div class="sn-title">
          <h2>Sentiment</h2>
          <p class="sn-sub">Mirada social</p>
        </div>
        <div class="sn-tools">
          <span class="sn-live" role="status"><i aria-hidden="true"></i><b>Cargando…</b><small></small></span>
          <button type="button" class="sn-btn" data-act="play"><i class="ti ti-player-pause" aria-hidden="true"></i></button>
          <button type="button" class="sn-btn" data-act="refresh" aria-label="Actualizar datos"><i class="ti ti-refresh" aria-hidden="true"></i></button>
          <button type="button" class="sn-btn" data-act="close" aria-label="Cerrar Sentiment"><i class="ti ti-x" aria-hidden="true"></i></button>
        </div>
      </header>
      <aside class="sn-stats" aria-label="Cifras de las menciones">
        <section class="sn-stat sn-stat-pos">
          <div class="sn-ring-box" aria-hidden="true">
            <svg class="sn-ring" viewBox="0 0 36 36"><circle class="sn-ring-bg" cx="18" cy="18" r="15.5"></circle><circle class="sn-ring-fg" cx="18" cy="18" r="15.5" pathLength="100"></circle></svg>
            <i class="ti ti-mood-happy"></i>
          </div>
          <div class="sn-stat-txt"><b class="sn-stat-v">—</b><span>Positivo</span></div>
        </section>
        <section class="sn-stat sn-stat-men">
          <span class="sn-stat-ic" aria-hidden="true"><i class="ti ti-message-circle"></i></span>
          <div class="sn-stat-txt"><b class="sn-stat-v">—</b><span>Menciones</span><small>titulares, 30 días</small></div>
        </section>
      </aside>
      <div class="sn-avatar" aria-hidden="true"><i class="sn-pedestal"></i></div>
      <div class="sn-plaque" aria-live="polite" aria-label="Simi se siente">
        <span class="sn-pl-k">Simi se siente</span>
        <b class="sn-pl-emo">—</b>
        <span class="sn-pl-meter" aria-hidden="true"><i></i></span>
        <p class="sn-pl-say"></p>
        <small class="sn-pl-why"></small>
      </div>
      <section class="sn-explore" aria-label="Explorar esta nota">
        <h3><i class="ti ti-compass" aria-hidden="true"></i>Explorar esta nota</h3>
        <button type="button" class="sn-ex" data-act="source" disabled><span>Ver fuente</span><i class="ti ti-external-link" aria-hidden="true"></i></button>
        <button type="button" class="sn-ex" data-act="related" disabled><span>Notas relacionadas</span><i class="ti ti-arrow-right" aria-hidden="true"></i></button>
      </section>
      <form class="sn-ask" role="search">
        <input type="text" class="sn-ask-in" aria-label="Pregunta a Simi" placeholder="Simi, explícame esta noticia…" autocomplete="off">
        <button type="submit" class="sn-ask-go" aria-label="Enviar a Simi"><i class="ti ti-send" aria-hidden="true"></i></button>
      </form>
      <div class="sn-zone"></div>
      <div class="sn-reacts" aria-hidden="true"></div>`;
    document.body.appendChild(root);

    const $ = (s) => root.querySelector(s);
    ui = {
      live: $('.sn-live'), play: $('[data-act="play"]'), refresh: $('[data-act="refresh"]'), mark: $('.sn-mark'), icons: $('.sn-icons3d'),
      avatar: $('.sn-avatar'), plaque: $('.sn-plaque'), plK: $('.sn-pl-k'), plEmo: $('.sn-pl-emo'), plMeter: $('.sn-pl-meter i'), plSay: $('.sn-pl-say'), plWhy: $('.sn-pl-why'),
      zone: $('.sn-zone'), reacts: $('.sn-reacts'),
      posV: $('.sn-stat-pos .sn-stat-v'), posRing: $('.sn-ring-fg'), menV: $('.sn-stat-men .sn-stat-v'),
      explore: $('.sn-explore'), src: $('[data-act="source"]'), rel: $('[data-act="related"]'), ask: $('.sn-ask'), askIn: $('.sn-ask-in'),
    };
    $('[data-act="close"]').addEventListener('click', close);
    ui.refresh.addEventListener('click', () => refresh(true));
    ui.play.addEventListener('click', () => setAuto(!auto));
    ui.play.hidden = !motion();   // con movimiento reducido no hay recorrido automatico
    ui.src.addEventListener('click', openSource);
    ui.rel.addEventListener('click', relatedNotes);
    ui.ask.addEventListener('submit', askSimi);

    // icono 3D propio: la carita cambia de emocion (la dirige actuate) y de color
    try {
      icons = createIcons3D(ui.icons, [{
        el: ui.mark, names: FACE_IDS.map((id) => EMOTIONS[id].icon), colors: FACE_IDS.map((id) => EMOTIONS[id].color), every: 0, name: 'mood-heart',
        hover: () => ui.mark.matches(':hover'),
      }]);
      const mine = icons;
      mine.ready.then(() => { if (root && icons === mine) { root.classList.add('icons3d'); mine.start({ delay: 0.2, stagger: 0, dur: 0.8 }); } }, () => { mine.dispose(); if (icons === mine) icons = null; });
    } catch (e) { icons = null; }

    fx = createMoodFx($('.sn-fx'));
    fx.setEmotion('dust', EMOTIONS.neutral.color);
    requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('on')));
  }

  /** El celular y la app: la app se arma dentro de la pantalla del celular. */
  function mount() {
    phone = createPhone(ui.zone, { reduced: !motion() });
    phone.flat(!wide());
    root.classList.toggle('is-dock', wide());
    root.classList.toggle('is-stack', !wide());
    vis = phone.visible();
    // abrir una nota pausa el recorrido; el boton de actualizar de la app (y su "Reintentar") vuelve a pedir los datos
    feed = createFeed(phone.screen, { onFocus, onScroll, onOpenLink: () => hold(), onRefresh: () => refresh(true) });
    feed.setInsets({ top: vis.insetTop, bottom: vis.insetBottom });
    offVisible = phone.onVisible((v) => {
      vis = v;
      feed?.setInsets({ top: v.insetTop, bottom: v.insetBottom });
      placeFx();
      look(feed?.focused());
    });
    // cualquier gesto sobre el celular pausa el recorrido automatico (la rueda, el toque, una tecla, el foco de teclado)
    const act = () => hold();
    for (const t of ['wheel', 'pointerdown', 'touchstart', 'keydown']) phone.el.addEventListener(t, act, { passive: true });
    phone.el.addEventListener('focusin', act);
  }

  // ------------------------------------------------------------------ Simi: una emocion = una cara, una frase, un ambiente
  function nextLine(id) {
    const L = emo(id).lines;
    lineN[id] = ((lineN[id] ?? -1) + 1) % L.length;
    return L[lineN[id]];
  }
  function placeFx() {
    if (!fx || !ui.avatar) return;
    const a = ui.avatar.getBoundingClientRect(), r0 = root.getBoundingClientRect();
    fx.setOrigin(a.left - r0.left + a.width / 2, a.top - r0.top + a.height / 2, Math.min(a.width, a.height) * 0.42);
  }
  /** Simi actua una emocion: cara, boca, color del ambiente, particulas, reacciones, icono y placa. */
  function actuate(id, { line, why = '', intensity = 0.6, burst = true, kind = '' } = {}) {
    const E = emo(id), say = line || nextLine(E.id);
    root.style.setProperty('--emo', E.color);
    phone?.setTint(E.color);
    ui.plK.textContent = kind === 'post' ? 'Esta nota transmite' : 'Simi se siente';
    ui.plEmo.textContent = E.name;
    ui.plSay.textContent = say;
    ui.plWhy.textContent = why;
    ui.plMeter.style.setProperty('--v', clamp(intensity, 0.12, 1).toFixed(2));
    ui.plaque.classList.remove('is-new'); void ui.plaque.offsetWidth; ui.plaque.classList.add('is-new');   // reinicia el destello de la placa
    fx.setEmotion(E.fx, E.color); placeFx(); if (burst) fx.burst();
    icons?.setFace(0, FACE_IDS.indexOf(E.id));
    if (motion()) floatReactions(E, intensity);
    simi.say(say);
    simi.expr(E.expr, 0);   // despues de say(): la cara se queda hasta la siguiente emocion
    nextSayAt = performance.now() + MIN_SAY;
  }
  /** De 3 a 6 iconos de la emocion suben desde el canto del celular hacia Simi, como las reacciones de un directo. */
  function floatReactions(E, intensity) {
    const a = ui.avatar.getBoundingClientRect();
    if (!a.width || floaters.size > 18 || !vis.right) return;
    const n = 3 + Math.round(clamp(intensity, 0, 1) * 3), h = vis.bottom - vis.top;
    for (let i = 0; i < n; i++) {
      const f = el('i', 'sn-react ti ti-' + E.icon);
      f.setAttribute('aria-hidden', 'true');
      f.style.color = E.color;
      const x0 = vis.left - 6 + rnd(-8, 8), y0 = vis.top + h * rnd(0.3, 0.75);
      const x1 = a.left + a.width * rnd(0.6, 0.95), y1 = a.top + a.height * rnd(0.25, 0.7);
      const xm = x0 + (x1 - x0) * 0.5, ym = Math.min(y0, y1) - rnd(30, 110);
      const at = (x, y, s) => `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -50%) scale(${s})`;
      ui.reacts.append(f);
      const an = f.animate([
        { transform: at(x0, y0, 0.4), opacity: 0 },
        { transform: at(xm, ym, 1), opacity: 1, offset: 0.35 },
        { transform: at(x1, y1, 0.7), opacity: 0 },
      ], { duration: rnd(1500, 2500), delay: i * 140, easing: 'cubic-bezier(.3, .6, .4, 1)', fill: 'both' });
      floaters.add(an);
      an.onfinish = an.oncancel = () => { floaters.delete(an); f.remove(); };
    }
  }

  // ------------------------------------------------------------------ director: que hace Simi con lo que se enfoca
  /** La mirada: al centro de la parte visible del celular, a la altura del elemento. */
  function look(item) {
    if (!isOpen || !vis.right) return;
    const r = item?.el?.getBoundingClientRect?.();
    const y = r && r.height > 0 ? clamp(r.top + r.height / 2, vis.top + 24, vis.bottom - 24) : vis.cy;
    gaze.lookAt(vis.cx, y);
  }
  /** Un elemento quedo al centro (ya estable en el feed). Siempre se mira; la expresion y la frase siguen las reglas de ritmo. */
  function onFocus(item, { via } = {}) {
    if (!isOpen || !item) return;
    paintExplore();
    look(item);
    want = item;
    if (via === 'tap') { tryAct(true); return; }          // el usuario lo pidio: se actua ya
    if (via === 'scroll' && Math.abs(vel) > FAST) return;  // scroll rapido: solo mirada; settle() lo retoma al frenar
    tryAct(false);
  }
  function tryAct(now) {
    clearTimeout(tAct);
    const it = want;
    if (!isOpen || !it) return;
    if (!now && it.id === acted) { want = null; return; }   // el mismo elemento no repite su frase (salvo que lo toquen)
    const wait = now ? 0 : nextSayAt - performance.now();
    if (wait > 0) { tAct = setTimeout(() => tryAct(false), wait); return; }   // entre frases, al menos MIN_SAY; gana el ultimo elemento
    want = null; acted = it.id;
    gaze.nudge(it.emotion === 'sorpresa' || it.emotion === 'miedo' ? -0.1 : 0.12);   // asiente al fijarse; con sorpresa o miedo levanta la cabeza
    actuate(it.emotion, { line: it.line, why: it.why, intensity: it.intensity, kind: it.kind });
  }
  function onScroll(s) {
    if (!isOpen || !s) return;
    vel = Number.isFinite(s.v) ? s.v : 0;
    if (Number.isFinite(s.top)) { phone.pushScroll(s.top - lastTop); lastTop = s.top; }
    // la mirada sube y baja con la posicion del scroll dentro del celular, un poco por delante del movimiento
    const p = s.max > 0 ? clamp(s.top / s.max, 0, 1) : 0;
    gaze.lookAt(vis.cx, vis.top + (vis.bottom - vis.top) * (0.2 + 0.6 * p), { lead: clamp(vel * 0.12, -0.12 * innerHeight, 0.12 * innerHeight) });
    clearTimeout(tSettle);
    tSettle = setTimeout(settle, 280);
  }
  /** El scroll se detuvo: lo que quedo al centro se actua aunque el scroll haya sido rapido. */
  function settle() {
    vel = 0;
    const f = feed?.focused();
    if (!isOpen || !f) return;
    look(f); want = f; tryAct(false);
  }

  // ------------------------------------------------------------------ modo automatico: recorre la app solo
  function schedule(ms) {
    clearTimeout(tAuto);
    if (!isOpen || !auto || held || !feed) return;
    tAuto = setTimeout(step, ms);
  }
  function step() {
    if (!isOpen || !auto || held || !feed) return;
    // con el foco de teclado dentro del celular no se avanza: se perderia el elemento enfocado (un clic con el raton no cuenta: no es :focus-visible)
    if (feed.userActive() || phone.el.querySelector(':focus-visible')) { hold(); return; }
    const list = feed.items();
    if (!list.length) { schedule(1500); return; }
    autoIdx = (autoIdx + 1) % list.length;           // al llegar al final vuelve arriba y repite
    const it = list[autoIdx], wrap = autoIdx === 0 && walked, ms = wrap ? 1600 : 900;
    walked = true;
    feed.scrollToItem(it, { smooth: true, ms });
    // si el feed no avisa un foco nuevo (el mismo elemento, o uno que no llega al centro), el director lo actua igual
    clearTimeout(tFallback);
    tFallback = setTimeout(() => { if (isOpen && !want) { want = feed.focused() || it; tryAct(false); } }, ms + 500);
    schedule(ms + (DWELL[it.kind] || 6000));
  }
  /** Una interaccion pausa el recorrido; sin actividad durante RESUME sigue desde donde quedo el usuario. */
  function hold() {
    if (!auto || !feed) return;
    clearTimeout(tAuto); clearTimeout(tFallback); clearTimeout(tHold);
    held = true;
    root.classList.add('is-held');
    tHold = setTimeout(resume, RESUME);
  }
  /** El recorrido sigue desde donde quedo el usuario, no desde donde lo dejo el automatico. */
  function syncIdx() {
    const f = feed?.focused();
    // tocar una emocion enfoca un elemento sintetico ('emotion:miedo'): en la lista es el bloque 'emotions'. Si el enfocado ya no esta (salio tras actualizar), el recorrido conserva su lugar
    const i = f ? feed.items().findIndex((x) => x.id === f.id || (f.kind === 'emotions' && x.kind === 'emotions')) : -1;
    if (i >= 0) autoIdx = i;
  }
  function resume() {
    held = false;
    root?.classList.remove('is-held');
    syncIdx();
    schedule(800);
  }
  function setAuto(v) {
    auto = !!v && motion();
    held = false;
    for (const t of [tAuto, tHold, tFallback]) clearTimeout(t);
    ui.play.classList.toggle('paused', !auto);   // la etiqueta ya dice la accion contraria, asi que no lleva aria-pressed
    ui.play.setAttribute('aria-label', auto ? 'Pausar el recorrido automático' : 'Reanudar el recorrido automático');
    ui.play.firstElementChild.className = 'ti ti-player-' + (auto ? 'pause' : 'play');
    root.classList.toggle('is-auto', auto);
    root.classList.remove('is-held');
    if (auto) { syncIdx(); schedule(600); }
  }

  // ------------------------------------------------------------------ la nota enfocada: fuente, relacionadas y preguntarle a Simi
  /** Solo un titular es una nota: el pulso, las tendencias y las emociones no tienen fuente ni notas relacionadas. */
  const focusedNote = () => { const f = feed?.focused(); return f && f.kind === 'post' ? f : null; };
  function paintExplore() {
    if (!ui.explore) return;
    const n = focusedNote();
    ui.explore.classList.toggle('is-idle', !n);
    ui.src.disabled = !n || !n.link;
    ui.rel.disabled = !n;
  }
  function openSource() {
    const n = focusedNote();
    if (!n?.link) return;
    hold();
    window.open(n.link, '_blank', 'noopener,noreferrer');
  }
  /** Notas relacionadas: la app va a "Lo que se dice" filtrada por el tema de la nota enfocada. */
  function relatedNotes() {
    const n = focusedNote();
    if (!n || !feed) return;
    hold();
    feed.setFilter(n.topic || 'all');
    feed.jump('dicen');
  }
  /** La barra de abajo: lo escrito, o si esta vacia y hay una nota enfocada, que Simi la explique. Abre el chat (cierra Sentiment). */
  function askSimi(e) {
    e.preventDefault();
    const n = focusedNote(), typed = ui.askIn.value.trim();
    const q = typed || (n ? `Explícame esta noticia: «${n.title}»` : '');
    if (!q) return;
    ui.askIn.value = '';
    onAsk(q);
  }
  /** Las cifras de la izquierda: positivo (parte de los titulares con tono positivo) y menciones (titulares de los dos temas). */
  function paintStats() {
    if (!data || !ui.posV) return;
    const posts = buildPosts(data, 'all', { limit: Infinity });
    const pos = posts.filter((p) => p.pill.id === 'pos').length;
    const pct = posts.length ? Math.round((pos / posts.length) * 100) : null;
    ui.posV.textContent = pct == null ? '—' : pct + '%';
    ui.posRing.style.strokeDasharray = `${pct ?? 0} 100`;
    ui.menV.textContent = String(focusTotals(data, 'all').n);
  }

  // ------------------------------------------------------------------ datos
  function setLive() {
    const t = data.generatedAt || data.capturedAt;
    ui.live.dataset.live = String(live);
    ui.live.querySelector('b').textContent = live ? (data.stale ? 'En vivo (copia reciente)' : 'En vivo') : 'Datos de ejemplo';
    ui.live.querySelector('small').textContent = live ? timeAgo(data.generatedAt) : (data.capturedAt ? 'corte ' + new Date(data.capturedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
    ui.live.title = live ? 'Datos reales de Google Noticias y Google Tendencias' : 'Sin conexión con el servidor: se muestra una foto guardada de ' + (t ? new Date(t).toLocaleDateString('es-MX') : 'un día anterior');
  }
  async function refresh(manual = false) {
    const g = gen;
    ui.refresh.classList.add('spin');
    try {
      const r = await loadSentiment();
      if (g !== gen || !root) return;
      // un corte de red no debe cambiar datos en vivo por la foto vieja: se quedan los que ya estaban
      if (data && live && !r.live) { if (manual) ui.live.querySelector('small').textContent = 'no se pudo actualizar'; return; }
      const first = !data;
      data = r.data; live = r.live;
      setLive();
      feed.setData(r);   // al actualizar, la app conserva el lugar (el elemento enfocado sigue al centro)
      paintStats();
      if (first) begin();
      else syncIdx();
    } catch (e) {
      if (g !== gen || !root) return;
      console.warn('[simi] sentiment', e);
      if (!data) { ui.live.dataset.live = 'false'; ui.live.querySelector('b').textContent = 'Sin datos'; ui.live.querySelector('small').textContent = ''; feed?.setState?.('error'); }
      else if (manual) ui.live.querySelector('small').textContent = 'no se pudo actualizar';
    } finally { ui.refresh?.classList.remove('spin'); }
  }
  /** Primera entrada: Simi saluda segun el animo general y despues empieza el recorrido. */
  function begin() {
    const g = greeting(data);
    actuate(g.emotion, { line: g.line, why: 'Te leo lo más fuerte de hoy.', intensity: 0.7 });
    const ms = speechMs(g.line);
    nextSayAt = performance.now() + ms + 400;   // el primer elemento espera a que termine el saludo
    schedule(ms + 800);
  }

  // ------------------------------------------------------------------ ciclo de vida
  function onKey(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key === ' ' && motion() && !e.target.closest?.('button, a, input, textarea, select, [role="tab"]')) { setAuto(!auto); e.preventDefault(); }
  }
  function onResize() {
    if (!isOpen || !phone) return;
    const w = wide();
    root.classList.toggle('is-dock', w);
    root.classList.toggle('is-stack', !w);
    phone.flat(!w);
    placeFx();
  }

  function open() {
    if (isOpen) return;
    isOpen = true; gen++;
    build();
    mount();
    paintExplore();
    setAuto(motion());
    simi.expr('feliz', 1.5);
    onLayout('side');
    fx.start();
    placeFx();
    gaze.lookAt(vis.cx, vis.cy);   // Simi gira al celular antes de que lleguen los datos
    addEventListener('keydown', onKey);
    addEventListener('resize', onResize);
    refresh();
    tRefresh = setInterval(() => refresh(false), REFRESH);
    tClock = setInterval(() => { if (data && live) ui.live.querySelector('small').textContent = timeAgo(data.generatedAt); }, 30000);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; gen++;
    for (const t of [tAuto, tHold, tFallback, tAct, tSettle]) clearTimeout(t);
    for (const t of [tRefresh, tClock]) clearInterval(t);
    removeEventListener('keydown', onKey);
    removeEventListener('resize', onResize);
    gaze.release();
    simi.stop(); simi.expr('neutro');
    offVisible?.();
    feed?.dispose(); phone?.dispose();   // la app vive dentro de la pantalla del celular: primero ella
    fx?.dispose(); icons?.dispose();
    for (const a of [...floaters]) a.cancel();
    floaters.clear();
    root?.remove();
    root = phone = feed = fx = icons = offVisible = null; ui = {}; data = null; live = false;
    auto = held = false; autoIdx = -1; walked = false; want = null; acted = ''; nextSayAt = 0; vel = 0; lastTop = 0;
    onLayout('center');
  }

  return {
    open, close, toggle: () => (isOpen ? close() : open()),
    /** Hueco de Simi en pantalla (px); home.html la coloca ahi. */
    slot: () => (ui.avatar ? ui.avatar.getBoundingClientRect() : new DOMRect(0, 0, 0, 0)),
    get isOpen() { return isOpen; },
    /** Horizontal: Simi a la derecha, en el hueco de la hoja. Vertical o angosto: franja de Simi arriba. */
    get docked() { return isOpen && wide(); },
  };
}
