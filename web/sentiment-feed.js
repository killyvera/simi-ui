// sentiment-feed.js: la app de la red social ficticia ("Sentiment") que vive DENTRO del celular 3D. Es DOM plano con desplazamiento nativo:
// la pantalla del celular solo la pone en pie y le dice cuanto de ella se ve (setInsets).
//   estado + cabecera   hora, senal y bateria de adorno; nombre, estado de los datos e historias (anillos del color de la emocion dominante)
//   Pulso               carrusel horizontal con scroll-snap: un slide por tema (neto con cuenta animada, animo, variacion, 14 dias, esfera)
//   Top                 busquedas del dia; la fila se expande con la nota y su imagen
//   Que sienten         las siete emociones como reacciones (barra y %), la dominante con su frase
//   Lo que se dice      chips pegajosos y publicaciones con imagen (o arte de respaldo), emocion, sentimiento e intensidad
//   barra de pestanas   Pulso, Top, Sienten, Dicen: salta a cada seccion y se marca con el scroll
// Contrato (spec 8.2): createFeed(screen, { onFocus, onScroll, onOpenLink }) -> { setData, setFilter, items, scrollToItem, jump, focused,
// userActive, setInsets, dispose }. Extras que no estorban: setState('loading'|'error'), opcion onRefresh y scrollToItem devuelve una promesa.
// Toda la logica sin DOM (foco, estabilidad, easing, velocidad, alineacion) esta exportada y la prueba scripts/check-sentiment-feed.mjs.
import {
  emo, fmtScore, plural, FILTERS, normFilter, buildPosts, buildTrendRows, buildPulseSlides, buildStories, buildEmotionPanel,
  liveInfo, artFor, outletInitial, safeUrl,
} from './sentiment-data.js';

export const STABLE_MS = 250;     // un elemento debe seguir siendo el mas cercano al centro este tiempo antes de avisar a Simi
export const MAX_V = 20000;       // tope de la velocidad que se informa (px/s): un salto de miles de px no debe dar un numero absurdo
export const ACTIVE_MS = 1200;    // cuanto dura "hubo actividad del usuario" tras la ultima rueda, toque o tecla
export const SECTIONS = ['pulso', 'top', 'sienten', 'dicen'];
const TABS = { pulso: ['Pulso', 'heartbeat'], top: ['Top', 'flame'], sienten: ['Sienten', 'mood-smile'], dicen: ['Dicen', 'news'] };
const LEVELS = ['muy baja', 'baja', 'media', 'alta', 'muy alta'];
const NS = 'http://www.w3.org/2000/svg';

// =============================================================================================================================
// Parte pura (sin DOM)
// =============================================================================================================================
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const easeInOutCubic = (t) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/** Duracion (ms) de un desplazamiento suave: crece con la raiz de la distancia, para que un salto largo no se sienta ni brusco ni eterno. */
export const scrollMs = (dist) => clamp(420 + Math.sqrt(Math.abs(Number(dist) || 0)) * 24, 480, 2200);

/** Velocidad suavizada (px/s con signo): promedio exponencial de la velocidad instantanea dy/dt con constante de tiempo tau. */
export function smoothVelocity(v, dy, dt, tau = 0.1) {
  if (!(dt > 0)) return v;
  return v + (dy / dt - v) * (1 - Math.exp(-dt / tau));
}

/** Valor de la cuenta animada del neto (entero) en el avance p de 0 a 1. */
export const countValue = (from, to, p) => Math.round(from + (to - from) * easeOutCubic(p));

/** El usuario sigue activo si su ultima rueda, toque o tecla fue hace menos de ACTIVE_MS. */
export const isActive = (lastInput, now, win = ACTIVE_MS) => Number.isFinite(lastInput) && now - lastInput >= 0 && now - lastInput < win;

/**
 * Elemento enfocado: el mas cercano al centro de la parte VISIBLE. rects = [{ id, left, top, right, bottom }] y view = { left, right, top,
 * bottom, cx, cy }. La distancia es al rectangulo (0 si el centro cae dentro: un elemento alto no pierde contra uno chico vecino); a
 * igualdad, gana el de centro mas cercano. Se prefieren los que se ven algo dentro de la parte visible; si ninguno, el mas cercano.
 */
export function pickFocus(rects, view) {
  let best = null, bestSeen = null;
  const score = (r) => {
    const dx = Math.max(r.left - view.cx, 0, view.cx - r.right), dy = Math.max(r.top - view.cy, 0, view.cy - r.bottom);
    const mx = (r.left + r.right) / 2 - view.cx, my = (r.top + r.bottom) / 2 - view.cy;
    return [dx * dx + dy * dy, mx * mx + my * my];
  };
  const less = (a, b) => (a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]);
  for (const r of rects || []) {
    if (!r || ![r.left, r.top, r.right, r.bottom].every(Number.isFinite)) continue;
    const s = score(r);
    if (!best || less(s, best.s)) best = { id: r.id, s };
    const seen = r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
    if (seen && (!bestSeen || less(s, bestSeen.s))) bestSeen = { id: r.id, s };
  }
  return bestSeen ? bestSeen.id : best ? best.id : null;
}

/**
 * Puerta de estabilidad: update(id, now) devuelve el id solo cuando lleva >= stableMs siendo el candidato y todavia no se habia anunciado;
 * wait(now) dice cuantos ms faltan para confirmar al candidato (-1 si no hay nada pendiente); force(id) anuncia de inmediato (toque o llegada).
 */
export function createFocusGate(stableMs = STABLE_MS) {
  let cand = null, since = 0, shown = null;
  return {
    update(id, now) {
      if (id !== cand) { cand = id; since = now; }
      if (cand != null && cand !== shown && now - since >= stableMs) { shown = cand; return cand; }
      return null;
    },
    wait(now) { return cand != null && cand !== shown ? Math.max(0, stableMs - (now - since)) : -1; },
    force(id, now = 0) { cand = shown = id; since = now; },
    reset() { cand = shown = null; since = 0; },
    get shown() { return shown; },
    get candidate() { return cand; },
  };
}

/** Seccion activa para el scrollspy: la ultima cuyo inicio ya paso la linea; en el fondo del scroll, la ultima. tops = [{ key, top }] en orden. */
export function activeSection(tops, line, atEnd = false) {
  if (!tops || !tops.length) return null;
  if (atEnd) return tops[tops.length - 1].key;
  let key = tops[0].key;
  for (const t of tops) if (t.top <= line) key = t.key;
  return key;
}

/**
 * Posicion de scroll que deja un elemento a la vista: centrado en la parte visible si cabe; si es mas alto, su borde de arriba justo bajo la barra.
 * top/bottom: borde del elemento y viewTop/viewBottom: la parte visible, todos en el mismo sistema (px de la pantalla del celular).
 */
export function alignTarget({ top, bottom, viewTop, viewBottom, scrollTop, max, margin = 12 }) {
  const vh = viewBottom - viewTop, h = bottom - top;
  const delta = h <= vh * 0.94 ? (top + bottom) / 2 - (viewTop + viewBottom) / 2 : top - (viewTop + margin);
  return clamp(scrollTop + delta, 0, Math.max(0, max));
}

/** Escala de la interfaz: 1 unidad = 1 px de un celular de 390 px de ancho. En pantallas planas y anchas se topa para no ampliar de mas. */
export function uiScale(w, h) {
  if (!(w > 0)) return 1;
  let s = w / 390;
  if (!(h > 0)) return s;
  if (h / w < 1.9) s = Math.min(s, 1.6);
  // zona baja y ancha (celular de lado): la barra de estado y la de pestanas suman ~130 unidades y no deben comerse la altura
  return Math.min(s, h / 290);
}

/** Elementos enfocables en el orden de la app: slides de Pulso, filas del Top, el bloque de emociones y las publicaciones (sin `el`). */
export function buildFocusItems({ slides = [], trends = [], panel = null, posts = [] } = {}) {
  const out = [];
  for (const s of slides) out.push({ id: 'pulse:' + s.id, kind: 'pulse', emotion: s.emotion, intensity: s.intensity, why: `${s.label}: sentimiento neto ${s.scoreText} · ${s.mood}`, line: s.line });
  for (const t of trends) out.push({ id: t.id, kind: 'trend', emotion: t.emotion, intensity: t.intensity, why: `Se busca: «${t.label}»` });
  if (panel && panel.n) {
    const d = panel.rows.find((r) => r.dominant);
    out.push({
      id: 'emotions', kind: 'emotions', emotion: panel.dominant, intensity: clamp(0.3 + ((panel.dominantPct || 0) / 100) * 1.2, 0.2, 1),
      why: d ? `${d.pct}% de los titulares se sienten ${d.name.toLowerCase()}` : panel.phrase, line: panel.phrase,
    });
  }
  for (const p of posts) out.push({ id: 'post:' + p.id, kind: 'post', emotion: p.emotion, intensity: p.intensity, why: `«${p.title}»`, title: p.title, link: p.link, topic: p.topic });
  return out;
}

const emptyModel = () => ({ slides: [], stories: [], trends: [], panel: null, posts: [] });
/** Todo lo que el feed pinta, calculado de los datos y el filtro. */
export function buildFeedModel(data, filter = 'all', { now = Date.now() } = {}) {
  if (!data || !Array.isArray(data.topics)) return emptyModel();
  const f = normFilter(filter);
  return { slides: buildPulseSlides(data), stories: buildStories(data), trends: buildTrendRows(data, { now }), panel: buildEmotionPanel(data, f), posts: buildPosts(data, f, { now }) };
}

// =============================================================================================================================
// DOM
// =============================================================================================================================
let UID = 0;
const noop = () => {};
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const icon = (name, cls) => { const i = el('i', 'ti ti-' + name + (cls ? ' ' + cls : '')); i.setAttribute('aria-hidden', 'true'); return i; };
const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

/** Imagen externa segura: perezosa, sin Referer (algunos medios la bloquean con uno ajeno) y se quita si falla o es un pixel de seguimiento. */
function extImg(url, cls, onDead) {
  const im = document.createElement('img');
  im.className = cls; im.alt = ''; im.decoding = 'async'; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.draggable = false;
  im.addEventListener('load', () => { if (im.naturalWidth < 24 || im.naturalHeight < 24) { im.remove(); if (onDead) onDead(); } else im.classList.add('ready'); });
  im.addEventListener('error', () => { im.remove(); if (onDead) onDead(); });
  im.src = url;
  return im;
}

/** Arte de respaldo: degradado de la emocion + icono + logo del medio. Siempre va debajo de la imagen: si esta falla o tarda, se ve esto. */
function artNode(a, name) {
  const d = el('div', 'sf-art'); d.setAttribute('aria-hidden', 'true');
  d.style.setProperty('--from', a.from); d.style.setProperty('--to', a.to); d.style.setProperty('--angle', a.angle + 'deg');
  d.style.setProperty('--gx', a.gx + '%'); d.style.setProperty('--gy', a.gy + '%');
  d.append(icon(a.icon, 'sf-art-ico'));
  if (name || a.logo) {
    const src = el('span', 'sf-art-src');
    if (a.logo) src.append(extImg(a.logo, 'sf-art-logo'));
    if (name) src.append(el('b', '', name));
    d.append(src);
  }
  return d;
}
function mediaNode(art, name, url, credit) {
  const fig = el('figure', 'sf-media');
  fig.append(artNode(art, name));
  if (url) {
    const cap = credit ? el('figcaption', 'sf-credit', 'Foto: ' + credit) : null;
    fig.append(extImg(url, 'sf-img', () => cap && cap.remove()));
    if (cap) fig.append(cap);
  }
  return fig;
}
/** Avatar del medio: su logo sobre una esfera con la inicial (la inicial queda si el logo no carga). */
function avatarNode(name, logo, color) {
  const a = el('span', 'sf-avatar'); a.style.setProperty('--c', color); a.setAttribute('aria-hidden', 'true');
  a.append(el('b', '', outletInitial(name)));
  if (logo) a.append(extImg(logo, 'sf-av-logo'));
  return a;
}

export function createFeed(screen, { onFocus = noop, onScroll = noop, onOpenLink = noop, onRefresh = null } = {}) {
  const uid = ++UID, id = (s) => `sf${uid}-${s}`;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const now = () => performance.now();

  let disposed = false, state = 'loading';
  let data = null, live = false, filter = 'all', model = emptyModel();
  let itemsList = [], byId = new Map(), els = new Map();
  let focusedItem = null, tabKey = null, slideIdx = 0, openTrend = null, scale = 1;
  let userAt = -1e9, progUntil = 0, cause = 'scroll', causeUntil = 0;
  let v = 0, lastTop = 0, lastT = 0, raf = 0, pickRaf = 0, lastPick = 0, pickTimer = 0, clockTimer = 0, shownScore = new Map();
  const glides = { y: null, x: null }, counters = new Map(), gate = createFocusGate(STABLE_MS);

  // ------------------------------------------------------------------ esqueleto (plantilla fija: nada de datos de fuera aqui)
  const root = el('div', 'sf');
  root.dataset.nodrag = ''; root.dataset.state = 'loading';
  root.innerHTML = `
    <div class="sf-bar" aria-hidden="true">
      <time class="sf-clock"></time>
      <span class="sf-sys"><i class="sf-sig"><b></b><b></b><b></b><b></b></i><i class="ti ti-wifi"></i><i class="sf-batt"><b></b></i></span>
    </div>
    <div class="sf-scroll" tabindex="0" role="region" aria-label="Sentiment: qué se siente sobre Dr. Simi y Farmacias Similares" aria-busy="true">
      <div class="sf-col">
        <header class="sf-head">
          <div class="sf-brand">
            <span class="sf-logo" aria-hidden="true"><i class="ti ti-mood-heart"></i></span>
            <div class="sf-title"><h2>Sentiment</h2><p class="sf-live" role="status" data-live="false"><i aria-hidden="true"></i><b>Cargando…</b><small></small></p></div>
          </div>
          <button type="button" class="sf-icon-btn" data-act="refresh" aria-label="Actualizar datos" hidden><i class="ti ti-refresh" aria-hidden="true"></i></button>
        </header>
        <ul class="sf-stories" aria-label="Historias"></ul>
        <div class="sf-error" role="alert">
          <i class="ti ti-cloud-off" aria-hidden="true"></i>
          <h3>No se pudieron cargar los datos</h3>
          <p>Revisa la conexión e inténtalo de nuevo.</p>
          <button type="button" class="sf-btn" data-act="retry"><i class="ti ti-refresh" aria-hidden="true"></i>Reintentar</button>
        </div>
        <section class="sf-sec" id="${id('s-pulso')}" data-sec="pulso" aria-labelledby="${id('h-pulso')}">
          <div class="sf-sh"><h3 id="${id('h-pulso')}">Pulso</h3><small>Sentimiento neto · 30 días</small></div>
          <div class="sf-carousel" role="group" aria-roledescription="carrusel" aria-label="Pulso por tema" tabindex="0"></div>
          <div class="sf-pages" role="group" aria-label="Elegir tema"></div>
        </section>
        <section class="sf-sec" id="${id('s-top')}" data-sec="top" aria-labelledby="${id('h-top')}">
          <div class="sf-sh"><h3 id="${id('h-top')}">Top de búsquedas</h3><small>Hoy en México</small></div>
          <ol class="sf-trends"></ol>
        </section>
        <section class="sf-sec" id="${id('s-sienten')}" data-sec="sienten" aria-labelledby="${id('h-sienten')}">
          <div class="sf-sh"><h3 id="${id('h-sienten')}">Qué sienten</h3><small class="sf-emos-n"></small></div>
          <div class="sf-emos"></div>
        </section>
        <section class="sf-sec" id="${id('s-dicen')}" data-sec="dicen" aria-labelledby="${id('h-dicen')}">
          <div class="sf-sh"><h3 id="${id('h-dicen')}">Lo que se dice</h3><small class="sf-posts-n"></small></div>
          <div class="sf-chips" role="group" aria-label="Filtrar por tema"></div>
          <div class="sf-posts" role="feed" aria-labelledby="${id('h-dicen')}" aria-busy="true"></div>
          <div class="sf-empty"></div>
        </section>
        <footer class="sf-foot">
          <p>Fuentes: titulares de Google Noticias (30 días) y tendencias de Google México. Sentimiento neto = % de titulares positivos − % de negativos, leído por un léxico automático: es una lectura orientativa, no una encuesta.</p>
          <p>Las imágenes pertenecen a sus medios; esta app solo las enlaza.</p>
        </footer>
      </div>
    </div>
    <nav class="sf-tabs" role="tablist" aria-label="Secciones"></nav>
    <p class="sf-sr" aria-live="polite"></p>`;
  if (getComputedStyle(screen).position === 'static') screen.style.position = 'relative';   // .sf va con inset:0 sobre su pantalla
  screen.append(root);
  const $ = (s) => root.querySelector(s);
  const bar = $('.sf-bar'), scroller = $('.sf-scroll'), carousel = $('.sf-carousel'), tabs = $('.sf-tabs'), sr = $('.sf-sr');
  const secEls = Object.fromEntries(SECTIONS.map((k) => [k, $(`[data-sec="${k}"]`)]));
  const ui = {
    live: $('.sf-live'), refresh: $('[data-act="refresh"]'), stories: $('.sf-stories'), pages: $('.sf-pages'), trends: $('.sf-trends'),
    emos: $('.sf-emos'), emosN: $('.sf-emos-n'), chips: $('.sf-chips'), posts: $('.sf-posts'), postsN: $('.sf-posts-n'), empty: $('.sf-empty'), clock: $('.sf-clock'),
  };

  // pestanas
  const tabEls = SECTIONS.map((k, i) => {
    const b = el('button', 'sf-tab'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.sec = k;
    b.setAttribute('aria-selected', 'false'); b.setAttribute('aria-controls', id('s-' + k)); b.tabIndex = i ? -1 : 0;
    b.append(icon(TABS[k][1]), el('span', '', TABS[k][0]));
    b.addEventListener('click', () => { setCause('tap'); jump(k); });
    tabs.append(b);
    return b;
  });
  tabs.addEventListener('keydown', (e) => {
    const i = tabEls.indexOf(document.activeElement);
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabEls.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    const t = tabEls[(to + tabEls.length) % tabEls.length];
    for (const b of tabEls) b.tabIndex = b === t ? 0 : -1;
    t.focus();
  });
  tabs.addEventListener('wheel', (e) => { scroller.scrollTop += e.deltaY * (e.deltaMode === 1 ? 40 : 1); }, { passive: true });   // la barra flota sobre el feed: la rueda sobre ella tambien lo mueve

  // chips de filtro
  const chipEls = FILTERS.map(([key, label]) => {
    const b = el('button', 'sf-chip', label); b.type = 'button'; b.dataset.filter = key;
    b.addEventListener('click', () => { userAt = now(); setFilter(key, true); });
    ui.chips.append(b);
    return b;
  });

  // reloj de adorno; de paso el "hace N min" de la pastilla avanza igual que el de la cabecera de Simi (solo se escribe si cambia: es un role=status)
  const tick = () => {
    ui.clock.textContent = new Date().toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: false });
    if (!data || state !== 'ready') return;
    const small = ui.live.querySelector('small'), d = liveInfo(data, live).detail;
    if (small.textContent !== d) small.textContent = d;
  };
  tick(); clockTimer = setInterval(tick, 15000);

  // ------------------------------------------------------------------ geometria (en px de la pantalla del celular, no del viewport)
  // Se mide con offsetTop/offsetLeft (geometria de layout): no la afectan ni la inclinacion 3D del celular, ni su escala, ni las animaciones de entrada.
  const col = $('.sf-col');
  /** Posicion de un elemento dentro de la pantalla visible (px de la pantalla, ya descontado el scroll de la pagina y del carrusel). */
  function local(e) {
    let x = 0, y = 0, n = e;
    while (n && n !== col) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
    if (!n) { const r = e.getBoundingClientRect(), s = scroller.getBoundingClientRect(); return { left: r.left - s.left, right: r.right - s.left, top: r.top - s.top, bottom: r.bottom - s.top }; }
    if (carousel.contains(e)) x -= carousel.scrollLeft;
    const top = y - scroller.scrollTop;
    return { left: x, right: x + e.offsetWidth, top, bottom: top + e.offsetHeight };
  }
  /** Parte visible de la pantalla: bajo la barra de estado y sobre la barra de pestanas (ya incluyen los insets del celular). */
  function visible() {
    const W = scroller.clientWidth || 1, top = bar.offsetTop + bar.offsetHeight, bottom = Math.max(top + 40, tabs.offsetTop - 4 * scale);
    return { left: 0, right: W, top, bottom, cx: W / 2, cy: (top + bottom) / 2 };
  }
  const maxY = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  // un destino cuyo elemento ya no esta en el documento (render() o setFilter() lo reemplazaron) da NaN: el desplazamiento se aborta en vez de arrastrar el feed a un 0 falso
  const targetFor = (e) => { if (!e.isConnected) return NaN; const r = local(e), vis = visible(); return alignTarget({ top: r.top, bottom: r.bottom, viewTop: vis.top, viewBottom: vis.bottom, scrollTop: scroller.scrollTop, max: maxY(), margin: 12 * scale }); };
  function sectionTarget(key) {
    if (key === 'pulso') return 0;
    return clamp(scroller.scrollTop + local(secEls[key]).top - visible().top - 8 * scale, 0, maxY());
  }
  function applyScale() {
    scale = uiScale(scroller.clientWidth, scroller.clientHeight);
    root.style.setProperty('--s', scale.toFixed(4) + 'px');
  }

  // ------------------------------------------------------------------ desplazamiento suave (con aceleracion, cancelable)
  const isProg = () => now() < progUntil || !!glides.y || !!glides.x;
  function setCause(c, ms = 2500) { cause = c; causeUntil = now() + ms; }
  const viaNow = () => (now() < causeUntil ? cause : 'scroll');
  function setPos(axis, val) {
    const e = axis === 'y' ? scroller : carousel;
    progUntil = now() + 120;   // el evento 'scroll' llega despues: se reconoce como nuestro
    if (axis === 'y') e.scrollTop = val; else e.scrollLeft = val;
  }
  function cancelGlide(axis) { const g = glides[axis]; if (g) g.cancel(); }
  const cancelGlides = () => { cancelGlide('y'); cancelGlide('x'); };
  /** Lleva el eje a un destino que se recalcula en cada cuadro (el contenido puede moverse: filas que se expanden, imagenes que cargan). */
  function glide(axis, getTarget, { smooth = true, ms } = {}) {
    cancelGlide(axis);
    const e = axis === 'y' ? scroller : carousel, from = axis === 'y' ? e.scrollTop : e.scrollLeft, first = getTarget();
    if (!Number.isFinite(first)) return Promise.resolve(false);
    if (!smooth || reduce.matches || Math.abs(first - from) < 2) { setPos(axis, first); return Promise.resolve(true); }
    const dur = ms > 0 ? ms : scrollMs(first - from), t0 = now();
    if (axis === 'x') carousel.classList.add('gliding');   // sin snap mientras se anima: el snap pelearia con cada cuadro
    return new Promise((resolve) => {
      const g = { cancel() { cancelAnimationFrame(g.raf); finish(false); } };
      const finish = (okk) => { if (glides[axis] === g) glides[axis] = null; if (axis === 'x') carousel.classList.remove('gliding'); progUntil = now() + 120; kick(); resolve(okk); };
      glides[axis] = g;
      const step = (t) => {
        if (disposed) return finish(false);
        const p = clamp((t - t0) / dur, 0, 1), to = getTarget();
        if (!Number.isFinite(to)) return finish(false);
        setPos(axis, from + (to - from) * easeInOutCubic(p));
        if (p < 1) g.raf = requestAnimationFrame(step); else finish(true);
      };
      g.raf = requestAnimationFrame(step);
      kick();
    });
  }

  // ------------------------------------------------------------------ foco
  function emit(item, via) { focusedItem = item; onFocus(item, { via }); }
  const keyOf = (i) => (i.startsWith('emotion:') ? 'emotions' : i);   // tocar una emocion enfoca el bloque entero a efectos de la geometria
  /** Un toque enfoca de inmediato (sin esperar los 250 ms): la persona ya eligio. */
  function tapFocus(item) {
    if (!item) return;
    userAt = now();
    gate.force(keyOf(item.id), now());
    emit(item, 'tap');
  }
  function evaluate() {
    if (disposed || state !== 'ready' || !itemsList.length) return;
    clearTimeout(pickTimer); pickTimer = 0;
    if (glides.y || glides.x) return;   // durante un desplazamiento programatico solo cuenta la llegada (la anuncia scrollToItem o, al terminar, esta misma funcion)
    const vis = visible();
    const rects = itemsList.map((it) => { const r = local(it.el); return { id: it.id, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
    const fire = gate.update(pickFocus(rects, vis), now());
    if (fire && byId.has(fire)) emit(byId.get(fire), viaNow());
    const wait = gate.wait(now());
    if (wait >= 0) pickTimer = setTimeout(evaluate, wait + 8);
  }
  function schedulePick() {
    if (pickRaf || disposed) return;
    pickRaf = requestAnimationFrame(() => { pickRaf = 0; evaluate(); });
  }

  // ------------------------------------------------------------------ bucle de scroll: velocidad con signo, scrollspy y foco
  function kick() {
    if (raf || disposed) return;
    lastT = now() - 16;   // lastTop se conserva: un salto despues de estar quieto tambien cuenta como velocidad
    raf = requestAnimationFrame(loop);
  }
  function loop(t) {
    raf = 0;
    if (disposed) return;
    const top = scroller.scrollTop, dt = clamp((t - lastT) / 1000, 0.004, 0.1), moved = top !== lastTop;
    v = clamp(smoothVelocity(v, top - lastTop, dt), -MAX_V, MAX_V);
    lastTop = top; lastT = t;
    updateSpy(top);
    if (t - lastPick > 60) { lastPick = t; evaluate(); }
    if (moved || Math.abs(v) > 3 || glides.y) { onScroll({ top, max: maxY(), v }); raf = requestAnimationFrame(loop); }
    else { v = 0; onScroll({ top, max: maxY(), v: 0 }); evaluate(); }
  }
  function updateSpy(top) {
    const vis = visible();
    const tops = SECTIONS.map((k) => ({ key: k, top: local(secEls[k]).top }));
    const key = activeSection(tops, vis.top + (vis.bottom - vis.top) * 0.4, top >= maxY() - 2 && maxY() > 0);
    if (key === tabKey) return;
    tabKey = key;
    tabEls.forEach((b) => { const on = b.dataset.sec === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  }
  scroller.addEventListener('scroll', () => {
    if (!isProg() && now() - userAt < ACTIVE_MS) userAt = now();   // la inercia del dedo tambien cuenta como actividad
    kick();
  }, { passive: true });

  // ------------------------------------------------------------------ actividad del usuario
  const onInput = (e) => {
    userAt = now(); causeUntil = 0;
    if (e.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) return;
    cancelGlides();
  };
  for (const ev of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown']) root.addEventListener(ev, onInput, { capture: true, passive: true });

  // teclado: con el foco en el celular, flechas/avance de pagina/inicio/fin mueven el feed con suavidad
  scroller.addEventListener('keydown', (e) => {
    if (e.target !== scroller || e.altKey || e.ctrlKey || e.metaKey) return;
    const vh = visible().bottom - visible().top;
    const dy = { ArrowDown: vh * 0.34, ArrowUp: -vh * 0.34, PageDown: vh * 0.85, PageUp: -vh * 0.85 }[e.key];
    if (dy == null && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? maxY() : clamp(scroller.scrollTop + dy, 0, maxY());
    glide('y', () => to, { ms: 280 });
  });

  // ------------------------------------------------------------------ carrusel de Pulso
  const slideEls = () => [...carousel.children];
  const step = () => { const s = slideEls(); return s.length > 1 ? s[1].offsetLeft - s[0].offsetLeft : carousel.clientWidth || 1; };
  const slideX = (s) => (s.isConnected ? clamp(s.offsetLeft - (carousel.clientWidth - s.offsetWidth) / 2, 0, Math.max(0, carousel.scrollWidth - carousel.clientWidth)) : NaN);
  function syncPages() {
    const s = slideEls(), i = clamp(Math.round(carousel.scrollLeft / step()), 0, Math.max(0, s.length - 1));
    if (i === slideIdx) return;
    slideIdx = i;
    [...ui.pages.children].forEach((d, k) => { d.dataset.on = k === i ? '1' : '0'; if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    s.forEach((n, k) => n.classList.toggle('is-active', k === i));
    if (s[i]) countUp(s[i]);
  }
  carousel.addEventListener('scroll', () => {
    if (!isProg() && now() - userAt < ACTIVE_MS) userAt = now();
    syncPages(); schedulePick();
  }, { passive: true });
  function showSlide(i, smooth = true) {
    const s = slideEls()[clamp(i, 0, Math.max(0, slideEls().length - 1))];
    return s ? glide('x', () => slideX(s), { smooth, ms: 520 }) : Promise.resolve(false);
  }
  carousel.addEventListener('keydown', (e) => {
    if (e.target !== carousel || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    showSlide(slideIdx + (e.key === 'ArrowRight' ? 1 : -1));
  });
  // arrastre con el raton (con el dedo ya lo hace el navegador): mueve el carrusel y al soltar cae en el slide mas cercano
  let drag = null;
  carousel.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, left: carousel.scrollLeft, moved: false, k: carousel.getBoundingClientRect().width / (carousel.clientWidth || 1) || 1 };   // k: escala del celular (transform)
    cancelGlide('x');
  });
  addEventListener('pointermove', onDragMove);
  addEventListener('pointerup', onDragEnd);
  addEventListener('pointercancel', onDragEnd);
  function onDragMove(e) {
    if (!drag) return;
    const dx = (e.clientX - drag.x) / drag.k;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; carousel.classList.add('dragging'); }
    if (drag.moved) { progUntil = 0; carousel.scrollLeft = drag.left - dx; }
  }
  function onDragEnd() {
    if (!drag) return;
    const was = drag; drag = null;
    carousel.classList.remove('dragging');
    if (was.moved) { carousel.dataset.dragged = '1'; setTimeout(() => delete carousel.dataset.dragged, 0); showSlide(Math.round(carousel.scrollLeft / step())); }
  }
  carousel.addEventListener('click', (e) => { if (carousel.dataset.dragged) { e.preventDefault(); e.stopPropagation(); } }, true);

  // cuenta animada del neto
  function countUp(slide) {
    const num = slide.querySelector('.sf-num'), to = Number(slide.dataset.score), key = slide.dataset.id;
    if (!num) return;
    cancelAnimationFrame(counters.get(slide) || 0);
    if (slide.dataset.score === '' || !Number.isFinite(to)) { num.textContent = '—'; return; }
    const from = reduce.matches ? to : (shownScore.has(key) ? shownScore.get(key) : 0), t0 = now();
    shownScore.set(key, to);
    if (from === to || reduce.matches) { num.textContent = fmtScore(to); return; }
    const run = (t) => {
      if (disposed) return;
      const p = clamp((t - t0) / 900, 0, 1);
      num.textContent = fmtScore(countValue(from, to, p));
      if (p < 1) counters.set(slide, requestAnimationFrame(run)); else counters.delete(slide);
    };
    counters.set(slide, requestAnimationFrame(run));
  }

  // ------------------------------------------------------------------ pintar
  function setState(s) {
    state = s;
    root.dataset.state = s;
    scroller.setAttribute('aria-busy', String(s === 'loading'));
    if (s !== 'ready') { itemsList = []; byId = new Map(); els = new Map(); focusedItem = null; gate.reset(); }
  }
  function skeleton() {
    const sk = (cls) => el('div', 'sf-skel ' + cls);
    ui.stories.replaceChildren(...[0, 1, 2, 3].map(() => { const li = el('li', 'sf-st-sk'); li.append(sk('sk-ring'), sk('sk-line')); return li; }));
    carousel.replaceChildren(sk('sk-slide'));
    ui.pages.replaceChildren();
    ui.trends.replaceChildren(...[0, 1, 2, 3].map(() => { const li = el('li', 'sf-tr-sk'); li.append(sk('sk-thumb'), sk('sk-line')); return li; }));
    ui.emos.replaceChildren(sk('sk-card'));
    ui.posts.replaceChildren(...[0, 1].map(() => { const a = el('div', 'sf-post-sk'); a.append(sk('sk-line'), sk('sk-line short'), sk('sk-img')); return a; }));
    ui.empty.replaceChildren(); ui.emosN.textContent = ''; ui.postsN.textContent = '';
    ui.live.dataset.live = 'false'; ui.live.querySelector('b').textContent = 'Cargando…'; ui.live.querySelector('small').textContent = '';
  }
  function paintLive() {
    const L = liveInfo(data, live);
    ui.live.dataset.live = String(L.live);
    ui.live.querySelector('b').textContent = L.label;
    ui.live.querySelector('small').textContent = L.detail;
    ui.live.title = L.title;
  }
  function paintStories() {
    ui.stories.replaceChildren();
    for (const st of model.stories) {
      const li = el('li'), b = el('button', 'sf-story'); b.type = 'button'; b.style.setProperty('--c', st.color);
      b.setAttribute('aria-label', `${st.full}: ánimo ${emo(st.emotion).name.toLowerCase()}. Ver`);
      const ring = el('span', 'sf-ring'), av = el('span', 'sf-st-av'); av.append(icon(st.icon)); ring.append(av);
      b.append(ring, el('span', 'sf-st-l', st.label));
      b.addEventListener('click', () => {
        userAt = now(); setCause('tap');
        if (st.kind === 'trends') { jump('top'); return; }
        const i = model.slides.findIndex((s) => s.id === st.id);
        if (i >= 0) { showSlide(i); jump('pulso'); tapFocus(byId.get('pulse:' + st.id)); }
      });
      li.append(b); ui.stories.append(li);
    }
  }
  function sparkNode(s) {
    const box = el('div', 'sf-spark'); box.setAttribute('aria-hidden', 'true');
    if (!s.spark) { box.classList.add('empty'); box.append(el('small', '', 'Sin datos suficientes de los últimos 14 días')); return box; }
    const g = svg('svg', { viewBox: '0 0 160 48', preserveAspectRatio: 'none', class: 'sf-spark-svg' });
    const path = (d, cls) => { const p = svg('path', { d, class: cls }); p.setAttribute('vector-effect', 'non-scaling-stroke'); return p; };
    const zero = svg('line', { x1: 5, x2: 155, y1: s.spark.zero, y2: s.spark.zero, class: 'zero' }); zero.setAttribute('vector-effect', 'non-scaling-stroke');
    g.append(zero, path(s.spark.area, 'area'), path(s.spark.line, 'line'));
    const dot = el('i', 'sf-spark-dot'); dot.style.left = (s.spark.last.x / 160 * 100).toFixed(2) + '%'; dot.style.top = (s.spark.last.y / 48 * 100).toFixed(2) + '%';
    box.append(g, dot);
    return box;
  }
  function paintPulse() {
    const prevIdx = slideIdx;
    carousel.replaceChildren(); ui.pages.replaceChildren();
    const n = model.slides.length;
    model.slides.forEach((s, i) => {
      const E = emo(s.emotion);
      const a = el('article', 'sf-slide' + (i === prevIdx ? ' is-active' : '')); a.dataset.id = s.id; a.dataset.score = s.score == null ? '' : String(s.score);
      a.style.setProperty('--c', s.color); a.style.setProperty('--e', E.color);
      a.setAttribute('role', 'group'); a.setAttribute('aria-roledescription', 'diapositiva');
      a.setAttribute('aria-label', `${s.label}, ${i + 1} de ${n}: sentimiento neto ${s.scoreText}, ${s.mood}, ${s.deltaText}`);
      const top = el('div', 'sf-sl-top'), chip = el('span', 'sf-emo-chip'); chip.append(icon(E.icon), el('span', '', E.name));
      top.append(el('b', 'sf-sl-name', s.label), chip);
      const main = el('div', 'sf-sl-main'), left = el('div', 'sf-sl-score');
      const delta = el('span', 'sf-delta ' + s.deltaDir, s.deltaText); delta.title = s.base;
      left.append(el('b', 'sf-num', s.scoreText), el('span', 'sf-mood', s.mood), delta);
      const sph = el('span', 'sf-sphere'); sph.setAttribute('aria-hidden', 'true'); sph.append(icon(E.icon));
      main.append(left, sph);
      const cap = el('div', 'sf-sl-cap'); cap.append(el('small', '', '14 días'), el('small', '', 'hoy'));
      const foot = el('p', 'sf-sl-base', s.n ? `${plural(s.n, 'titular', 'titulares')} · ${s.windowDays} días` : 'Sin titulares en los últimos 30 días');
      const base = el('small', 'sf-sl-sub', s.base);
      const go = el('button', 'sf-link-btn'); go.type = 'button'; go.append(el('span', '', 'Ver lo que se dice'), icon('arrow-right'));
      go.addEventListener('click', () => { userAt = now(); setCause('tap'); setFilter(s.id, true); jump('dicen'); });
      a.append(top, main, sparkNode(s), cap, foot, base, go);
      a.addEventListener('click', (e) => { if (!e.target.closest('button, a')) tapFocus(byId.get('pulse:' + s.id)); });
      els.set('pulse:' + s.id, a);
      carousel.append(a);
      const d = el('button', 'sf-page'); d.type = 'button'; d.setAttribute('aria-label', `Tema ${i + 1} de ${n}: ${s.label}`); d.style.setProperty('--c', E.color);
      d.addEventListener('click', () => { userAt = now(); showSlide(i); });
      ui.pages.append(d);
    });
    slideIdx = -1;   // fuerza a syncPages a marcar y contar
    requestAnimationFrame(() => { if (disposed) return; carousel.scrollLeft = slideEls()[prevIdx] ? slideX(slideEls()[prevIdx]) : 0; syncPages(); });
  }

  function detailNode(t) {
    const inner = el('div', 'sf-tr-in'), n = t.notes[0];
    const art = artFor(t.emotion, t.id, n ? n.host : ''), name = n ? n.source : t.pictureSource;
    inner.append(mediaNode(art, name, t.image, null));
    if (n) {
      inner.append(el('p', 'sf-note-t', n.title));
      const who = el('p', 'sf-note-s');
      if (n.logo) who.append(avatarNode(n.source, n.logo, emo(t.emotion).color));
      who.append(el('span', '', [n.source, t.ago].filter(Boolean).join(' · ')));
      inner.append(who);
      if (n.link) inner.append(linkNode(n.link, `Abrir nota de ${n.source || 'la fuente'}: ${n.title}`, t.id));
      if (t.notes.length > 1) {
        const ul = el('ul', 'sf-more-notes');
        for (const m of t.notes.slice(1)) {
          const li = el('li');
          if (m.link) { const a = linkNode(m.link, `Abrir nota de ${m.source || 'la fuente'}: ${m.title}`, t.id, true); a.textContent = ''; a.append(el('span', '', m.title), el('small', '', m.source)); li.append(a); } else li.append(el('span', '', m.title));
          ul.append(li);
        }
        inner.append(ul);
      }
    } else inner.append(el('p', 'sf-note-t', 'Sin nota asociada'));
    return inner;
  }
  function setTrend(li, open) {
    const t = model.trends.find((x) => x.id === li.dataset.id), more = li.querySelector('.sf-tr-more'), btn = li.querySelector('.sf-tr-row');
    if (!t || !more) return;
    const clip = more.firstChild;
    if (open && !clip.firstChild) clip.append(detailNode(t));   // la imagen y las notas se arman al abrir: no se piden 10 fotos de golpe
    li.classList.toggle('on', open); btn.setAttribute('aria-expanded', String(open)); more.inert = !open;
  }
  function expandTrend(li) {
    if (!li) return;
    for (const o of ui.trends.children) if (o !== li && o.classList.contains('on')) setTrend(o, false);
    setTrend(li, true); openTrend = li.dataset.id;
  }
  function paintTrends() {
    ui.trends.replaceChildren();
    if (!model.trends.length) { ui.trends.append(el('li', 'sf-note-empty', 'Las tendencias de hoy no están disponibles ahora.')); return; }
    for (const t of model.trends) {
      const E = emo(t.emotion);
      const li = el('li', 'sf-tr'); li.dataset.id = t.id; li.style.setProperty('--c', E.color); li.style.setProperty('--w', t.w.toFixed(3));
      const b = el('button', 'sf-tr-row'); b.type = 'button'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', id('d-' + t.rank));
      const n = t.notes[0];
      b.setAttribute('aria-label', `${t.rank}. ${t.label}${t.trafficLabel ? ', ' + t.trafficLabel + ' búsquedas' : ''}, ${E.name.toLowerCase()}${t.related ? ', tema de salud o de Simi' : ''}${n ? '. Nota: ' + n.title : ''}`);
      const thumb = el('span', 'sf-thumb'); thumb.setAttribute('aria-hidden', 'true'); thumb.append(icon(E.icon));
      if (t.picture) thumb.append(extImg(t.picture, 'sf-thumb-img'));
      const tx = el('span', 'sf-tr-tx');
      const sub = [t.trafficLabel ? t.trafficLabel + ' búsquedas' : '', E.name].filter(Boolean).join(' · ');
      tx.append(el('b', '', t.label), el('small', '', sub));
      b.append(el('span', 'sf-rank', String(t.rank)), thumb, tx);
      if (t.related) b.append(el('span', 'sf-tag', 'Salud · Simi'));
      const dot = el('i', 'sf-edot'); dot.setAttribute('aria-hidden', 'true');
      b.append(dot, icon('chevron-down', 'sf-chev'));
      const more = el('div', 'sf-tr-more'); more.id = id('d-' + t.rank); more.inert = true; more.append(el('div', 'sf-tr-clip'));
      li.append(b, more, el('i', 'sf-vol'));
      b.addEventListener('click', () => {
        userAt = now();
        const open = li.classList.contains('on');
        if (open) { setTrend(li, false); openTrend = null; } else expandTrend(li);
        tapFocus(byId.get(t.id));
      });
      els.set(t.id, li);
      ui.trends.append(li);
    }
  }

  function paintEmotions() {
    const P = model.panel;
    ui.emos.replaceChildren();
    ui.emosN.textContent = P && P.n ? `${P.scope} · ${plural(P.n, 'titular', 'titulares')}` : 'Sin titulares';
    if (!P) return;
    const card = el('article', 'sf-emos-card'); card.setAttribute('aria-label', 'Emociones de los titulares');
    card.append(el('p', 'sf-phrase', P.phrase));
    const ul = el('ul', 'sf-emo-list');
    for (const r of P.rows) {
      const li = el('li'), b = el('button', 'sf-emo-row' + (r.dominant ? ' dom' : '')); b.type = 'button'; b.style.setProperty('--c', r.color); b.style.setProperty('--w', r.w.toFixed(3));
      b.setAttribute('aria-label', `${r.name}: ${r.pct == null ? 'sin datos' : r.pct + '%'} de los titulares${r.dominant ? ', la que más se siente' : ''}`);
      const ico = el('span', 'sf-ico'); ico.append(icon(r.icon));
      const track = el('span', 'sf-meter'); track.setAttribute('aria-hidden', 'true'); track.append(el('i'));
      b.append(ico, el('span', 'sf-en', r.name), track, el('b', 'sf-pct', r.pct == null ? '—' : r.pct + '%'));
      b.addEventListener('click', () => {
        const base = byId.get('emotions');
        tapFocus({
          id: 'emotion:' + r.id, kind: 'emotions', emotion: r.id, intensity: clamp(r.w * 0.9 + 0.1, 0.1, 1),
          why: `${r.pct == null ? '—' : r.pct + '%'} de los titulares se sienten así`, line: base && base.emotion === r.id ? base.line : undefined, el: b,
        });
      });
      li.append(b); ul.append(li);
    }
    card.append(ul);
    if (P.neutralPct != null) card.append(el('p', 'sf-neutral', `${P.neutralPct}% de los titulares no tiene carga emocional.`));
    ui.emos.append(card);
    els.set('emotions', card);
    card.classList.toggle('in', reduce.matches);
    if (!reduce.matches) observeIn(card);
  }
  let io = null;
  function observeIn(target) {
    if (!('IntersectionObserver' in window)) { target.classList.add('in'); return; }
    io = io || new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }, { root: scroller, threshold: 0.2 });
    io.observe(target);
  }

  function linkNode(url, label, itemId, plain) {
    const href = safeUrl(url);
    const a = el('a', plain ? 'sf-plain-link' : 'sf-open');
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.setAttribute('aria-label', label); a.title = 'Se abre en una pestaña nueva';
    if (!plain) a.append(el('span', '', 'Abrir nota'), icon('external-link'));
    a.addEventListener('click', (e) => { userAt = now(); if (onOpenLink(href, byId.get(itemId) || null) === false) e.preventDefault(); });
    return a;
  }
  function postNode(p, i, n) {
    const E = emo(p.emotion), who = p.source || p.host || 'Medio';
    const a = el('article', 'sf-post'); a.setAttribute('role', 'article'); a.tabIndex = -1; a.dataset.id = p.id; a.style.setProperty('--c', E.color);
    a.setAttribute('aria-posinset', String(i + 1)); a.setAttribute('aria-setsize', String(n)); a.setAttribute('aria-labelledby', id('pt-' + i));
    const head = el('header', 'sf-p-head'), name = el('div', 'sf-p-who'), time = el('time', '', p.ago);
    if (p.ts) time.dateTime = p.ts;
    const sub = el('small'); sub.append(time, document.createTextNode(' · ' + p.brandShort));
    name.append(el('b', '', who), sub);
    head.append(avatarNode(who, p.logo, E.color), name);
    const title = el('h4', 'sf-p-title', p.title); title.id = id('pt-' + i);
    const art = artFor(p.emotion, p.id, p.host);
    const chips = el('div', 'sf-p-chips'), chip = el('span', 'sf-emo-chip'); chip.append(icon(E.icon), el('span', '', E.name));
    const pill = el('span', 'sf-pill ' + p.pill.id); pill.append(icon(p.pill.id === 'pos' ? 'trending-up' : p.pill.id === 'neg' ? 'trending-down' : 'minus'), el('span', '', p.pill.label));
    chips.append(chip, pill);
    const lvl = clamp(Math.ceil(p.intensity * 5), 1, 5);
    const react = el('div', 'sf-react'), sph = el('span', 'sf-sphere-s'); sph.setAttribute('aria-hidden', 'true'); sph.append(icon(E.icon));
    const rt = el('span', 'sf-react-t'); rt.append(el('b', '', E.name), el('small', '', 'intensidad ' + LEVELS[lvl - 1]));
    const pips = el('span', 'sf-pips'); pips.setAttribute('role', 'img'); pips.setAttribute('aria-label', `Intensidad ${lvl} de 5`);
    for (let k = 0; k < 5; k++) pips.append(el('i', k < lvl ? 'on' : ''));
    react.append(sph, rt, pips);
    const foot = el('div', 'sf-p-foot'); foot.append(react);
    a.append(head, title, mediaNode(art, who, p.image, p.credit), chips, foot);
    if (p.link) foot.append(linkNode(p.link, `Abrir nota de ${who}: ${p.title}`, 'post:' + p.id));
    a.addEventListener('click', (e) => { if (!e.target.closest('a, button')) tapFocus(byId.get('post:' + p.id)); });
    els.set('post:' + p.id, a);
    return a;
  }
  function paintChips() { chipEls.forEach((b) => { const on = b.dataset.filter === filter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }
  function paintPosts() {
    ui.posts.replaceChildren(); ui.empty.replaceChildren();
    const posts = model.posts, f = FILTERS.find(([k]) => k === filter);
    ui.postsN.textContent = posts.length ? plural(posts.length, 'publicación', 'publicaciones') : '';
    ui.posts.setAttribute('aria-busy', 'false');
    paintChips();
    if (!posts.length) {
      ui.empty.append(icon('message-off'), el('p', '', filter === 'all' ? 'Todavía no hay publicaciones.' : `Todavía no hay publicaciones de ${f ? f[1] : 'este tema'}.`));
      if (filter !== 'all') { const b = el('button', 'sf-btn', 'Ver todo'); b.type = 'button'; b.addEventListener('click', () => { userAt = now(); setFilter('all', true); }); ui.empty.append(b); }
      return;
    }
    const frag = document.createDocumentFragment();
    posts.forEach((p, i) => frag.append(postNode(p, i, posts.length)));
    ui.posts.append(frag);
  }

  /** Une los datos puros de buildFocusItems con los elementos pintados. */
  function attachItems() {
    itemsList = buildFocusItems(model).map((it) => ({ ...it, el: els.get(it.id) })).filter((it) => it.el);
    byId = new Map(itemsList.map((it) => [it.id, it]));
  }

  // ------------------------------------------------------------------ datos y filtro
  /** El foco de teclado vive en nodos que render() reemplaza: se anota donde estaba (contenedor, tipo y posicion) para devolverlo al equivalente. */
  function focusMark() {
    const a = document.activeElement;
    if (!a || a === scroller || !root.contains(a) || !a.classList || !a.classList.length) return null;
    const host = a.closest('[data-id], .sf-stories, .sf-pages, .sf-emos, .sf-empty');
    if (!host || !root.contains(host) || !host.classList.length) return null;
    const sel = a === host ? '' : a.tagName.toLowerCase() + '.' + a.classList[0];
    return { id: host.dataset.id ?? null, cls: host.classList[0], sel, i: sel ? [...host.querySelectorAll(sel)].indexOf(a) : 0 };
  }
  function focusBack(m) {
    if (!m || m.i < 0 || (document.activeElement && document.activeElement !== document.body && root.contains(document.activeElement))) return;
    const host = [...root.querySelectorAll('.' + m.cls)].find((n) => (n.dataset.id ?? null) === m.id);
    const n = host && (m.sel ? host.querySelectorAll(m.sel)[m.i] : host);
    if (n) n.focus({ preventScroll: true });
  }

  /** Rehace el feed. Si ya habia contenido, mantiene el lugar: la misma publicacion queda donde estaba, el slide y la fila abierta tambien. */
  function render() {
    const keep = focusedItem && state === 'ready' ? { id: focusedItem.id, y: local(focusedItem.el).top } : null;
    const hadScroll = scroller.scrollTop > 0;
    const mark = focusMark();
    cancelGlides();   // un desplazamiento en curso apunta a nodos que se van a reemplazar
    applyScale();
    els = new Map(); io && io.disconnect();
    model = buildFeedModel(data, filter);
    paintLive(); paintStories(); paintPulse(); paintTrends(); paintEmotions(); paintPosts();
    attachItems();
    const open = openTrend && els.get(openTrend) ? els.get(openTrend) : ui.trends.firstElementChild;
    if (open && open.classList.contains('sf-tr')) { setTrend(open, true); openTrend = open.dataset.id; }
    setState('ready');
    if (keep && hadScroll && byId.has(keep.id)) {
      setPos('y', clamp(scroller.scrollTop + local(byId.get(keep.id).el).top - keep.y, 0, maxY()));
    }
    lastTop = scroller.scrollTop;
    focusedItem = keep && byId.has(keep.id) ? byId.get(keep.id) : null;
    if (focusedItem) gate.force(keyOf(focusedItem.id), now()); else gate.reset();
    focusBack(mark);
    kick(); schedulePick();
  }
  function setData(arg, meta = {}) {
    if (disposed) return;
    let d = arg, lv = meta && meta.live;
    if (arg && !Array.isArray(arg.topics) && arg.data) { d = arg.data; lv = arg.live; }   // acepta el resultado completo de loadSentiment()
    if (!d || !Array.isArray(d.topics)) { fail(); return; }
    data = d; live = lv != null ? !!lv : d.source === 'live';
    render();
  }
  function fail() { if (data) return; skeleton(); setState('error'); }   // con datos ya pintados, un fallo no los borra
  function setFilter(f, fromUser = false) {
    const next = normFilter(f);
    if (next === filter && model.posts.length) return;
    filter = next;
    if (!data) { paintChips(); return; }
    const before = scroller.scrollTop, secTop = sectionTarget('dicen');
    model = buildFeedModel(data, filter);
    for (const k of [...els.keys()]) if (k.startsWith('post:') || k === 'emotions') els.delete(k);
    paintEmotions(); paintPosts(); attachItems();
    focusedItem = null; gate.reset();
    if (fromUser && before > secTop) setPos('y', Math.min(secTop, maxY()));   // la lista cambia de largo: se vuelve al inicio de las publicaciones
    const label = (FILTERS.find(([k]) => k === filter) || [])[1];
    sr.textContent = model.posts.length ? `Mostrando ${plural(model.posts.length, 'publicación', 'publicaciones')}${filter === 'all' ? '' : ' de ' + label}.` : 'No hay publicaciones de este tema.';
    kick(); schedulePick();
  }

  // ------------------------------------------------------------------ API publica
  function scrollToItem(item, { smooth = true, ms } = {}) {
    const it = item && (byId.get(item.id) || item);
    if (disposed || !it || !it.el || !it.el.isConnected) return Promise.resolve(false);
    setCause('auto');
    cancelGlides();
    if (it.kind === 'trend') expandTrend(it.el);
    const jobs = [glide('y', () => targetFor(it.el), { smooth, ms })];
    if (it.kind === 'pulse') jobs.push(glide('x', () => slideX(it.el), { smooth, ms: 520 }));
    return Promise.all(jobs).then((r) => {
      const done = r.every(Boolean);
      if (done && !disposed) { gate.force(keyOf(it.id), now()); emit(byId.get(it.id) || it, 'auto'); }
      return done;
    });
  }
  function jump(key, { smooth = true } = {}) {
    if (!SECTIONS.includes(key) || disposed) return Promise.resolve(false);
    cancelGlide('y');
    return glide('y', () => sectionTarget(key), { smooth });
  }
  function setInsets({ top = 0, bottom = 0 } = {}) {
    const f = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);
    root.style.setProperty('--sf-top', f(top) + 'px'); root.style.setProperty('--sf-bottom', f(bottom) + 'px');
    kick(); schedulePick();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelGlides();
    cancelAnimationFrame(raf); cancelAnimationFrame(pickRaf); clearTimeout(pickTimer); clearInterval(clockTimer);
    for (const r of counters.values()) cancelAnimationFrame(r);
    counters.clear();
    ro && ro.disconnect(); io && io.disconnect();
    removeEventListener('pointermove', onDragMove); removeEventListener('pointerup', onDragEnd); removeEventListener('pointercancel', onDragEnd);
    root.remove();
    itemsList = []; byId = new Map(); els = new Map(); focusedItem = null;
  }

  // estados con boton
  const refresh = () => { userAt = now(); ui.refresh.classList.add('spin'); Promise.resolve(onRefresh && onRefresh()).catch(noop).finally(() => ui.refresh.classList.remove('spin')); root.dispatchEvent(new CustomEvent('sf-refresh', { bubbles: true })); };
  $('[data-act="retry"]').addEventListener('click', () => { setState('loading'); skeleton(); refresh(); });
  ui.refresh.hidden = !onRefresh;
  ui.refresh.addEventListener('click', refresh);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { applyScale(); schedulePick(); }) : null;
  ro && ro.observe(root);
  applyScale(); skeleton(); setState('loading'); paintChips();

  return {
    setData, setFilter: (f) => setFilter(f, false), items: () => itemsList.slice(), scrollToItem, jump, focused: () => focusedItem,
    userActive: () => isActive(userAt, now()), setInsets, dispose,
    setState: (s) => { if (disposed) return; if (s === 'error') { if (!data) fail(); else sr.textContent = 'No se pudieron actualizar los datos.'; } else if (s === 'loading' && !data) { skeleton(); setState('loading'); } },
    el: root,
  };
}
