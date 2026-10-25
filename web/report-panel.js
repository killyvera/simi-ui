// report-panel.js: panel de cartas apiladas con riel de iconos 3D (el "metodo" de Resumen) como fabrica reutilizable.
//   izquierda  puntos y carta plana        arriba  iconos 3D a la izquierda y carta con relieve
// Resumen, Estrategias y el panel de datos del Chat lo usan con sus propias secciones. Los datos salen de report-data.js.
//
//   const panel = createReportPanel(simi, {
//     label, intro, onLayout, mount,                    mount: nodo donde se agrega (por defecto #pane)
//     sections: [{ icon, kicker, title, sub: (S) => '…', build(host, S, ctx) }],
//   });
//   panel.open() / close() / toggle() / goTo(i, params) / isOpen
//   ctx = { params, scope }  params lo fija panel.goTo(i, params) (p. ej. la entidad que pregunto el chat)
import { createDeck } from './deck.js';
import { createIcons3D } from './icon3d.js';
import { getPane } from './stage.js';
import { COUNTRIES, getScopeIso, setScopeIso, onScope, loadReport, check } from './report-data.js';

const FLAG = (iso) => `https://flagcdn.com/w80/${iso.toLowerCase()}.png`;

export function createReportPanel(simi, { label, intro = '', sections, onLayout = () => {}, mount = null, onOpen = () => {}, onClose = () => {}, onDismiss = null, escape = true }) {
  let win = null, deck = null, icons = null, canvas = null, rail = null, isOpen = false, timers = [], offScope = null;
  let report = null;                 // { MX, CL, CO } cuando carga
  const hosts = new Map();           // index -> { host, params }
  const params = new Map();          // index -> parametros pedidos (chat)

  const subOf = (sec, S) => (typeof sec.sub === 'function' ? sec.sub(S) : sec.sub || '');

  function flagButtons() {
    const w = document.createElement('div');
    w.className = 'rp-scope';
    w.setAttribute('role', 'group');
    w.setAttribute('aria-label', 'País');
    for (const c of COUNTRIES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rp-flag' + (c.iso === getScopeIso() ? ' on' : '');
      b.dataset.iso = c.iso;
      b.style.backgroundImage = `url(${FLAG(c.iso)})`;
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.setAttribute('aria-pressed', String(c.iso === getScopeIso()));
      b.addEventListener('click', (e) => { e.stopPropagation(); setScopeIso(c.iso); });
      w.appendChild(b);
    }
    return w;
  }

  function mountBody(i) {
    const entry = hosts.get(i);
    if (!entry) return;
    const { host } = entry;
    const sec = sections[i];
    host.replaceChildren();
    const body = document.createElement('div');
    body.className = 'rp-body';
    host.appendChild(body);
    const header = host.closest('.deck-card')?.querySelector('header');
    if (!report) { body.innerHTML = '<p class="rp-loading"><i class="ti ti-loader-2 rp-spin" aria-hidden="true"></i> Cargando datos…</p>'; return; }
    const S = report[getScopeIso()];
    const sub = header?.querySelector('.ex-sub');
    if (sub) sub.textContent = subOf(sec, S);
    const h3 = header?.querySelector('h3');
    if (h3 && typeof sec.title === 'function') h3.textContent = sec.title(S);
    try {
      sec.build(body, S, { params: params.get(i) || {}, scope: S, issues: check(S) });
    } catch (err) {
      console.error('[simi] ' + label + ': ' + sec.title, err);
      body.innerHTML = '<p class="rp-error">No se pudo armar esta carta con los datos.</p>';
    }
    // pie: selector de pais (circulos tactiles) junto a la fuente de la carta
    // en cartas altas el contenido se centra entre el encabezado y el pie
    if (!body.classList.contains('rp-chat')) {
      const sp = () => { const s = document.createElement('i'); s.className = 'rp-sp'; return s; };
      body.insertBefore(sp(), body.firstChild);
      body.appendChild(sp());
    }
    const foot = document.createElement('div');
    foot.className = 'rp-foot';
    foot.appendChild(flagButtons());
    const srcNote = body.querySelector('.rp-src');
    if (srcNote) foot.appendChild(srcNote);
    body.appendChild(foot);
  }

  function replay(i) {
    const card = hosts.get(i)?.host.closest('.deck-card');
    if (!card) return;
    card.classList.remove('rendered');
    void card.offsetWidth;
    card.classList.add('rendered');
  }

  function remountAll() {
    for (const i of hosts.keys()) { mountBody(i); replay(i); }
  }

  function cards() {
    return sections.map((sec, i) => ({
      kicker: sec.kicker, title: typeof sec.title === 'function' ? sec.kicker : sec.title, sub: sec.sub && typeof sec.sub !== 'function' ? sec.sub : '…',
      render(host) { hosts.set(i, { host }); mountBody(i); },
    }));
  }

  function build() {
    win = document.createElement('section');
    win.className = 'sumPanel';
    rail = document.createElement('aside');
    rail.className = 'sum-rail';
    rail.setAttribute('aria-label', label + ': secciones en 3D');
    canvas = document.createElement('canvas');
    canvas.className = 'sum-icons3d';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const slots = sections.map((s, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sum-slot'; b.style.setProperty('--i', i);
      b.setAttribute('aria-label', s.kicker + ': ' + s.title);
      b.innerHTML = '<span class="sum-ic"><i class="ti ti-' + s.icon + '" aria-hidden="true"></i></span><span class="sum-lb"></span>';
      b.querySelector('.sum-lb').textContent = s.kicker;
      b.addEventListener('click', () => { deck.setMode('3d'); deck.goTo(i); if (s.onPick) s.onPick(i); });
      rail.appendChild(b);
      return b.querySelector('.sum-ic');
    });
    let want3d = false;
    deck = createDeck({
      label, cards: cards(), peek: 0, nav: 'dots', layout: 'stack', renderAt: 0.42, onClose: onDismiss || close,
      onMode: (m) => {
        want3d = m === '3d';
        win.classList.toggle('is-3d', want3d);
        if (want3d && rail.classList.contains('icons3d')) icons?.start();
        else icons?.stop();
      },
      onPose: (dist) => slots.forEach((el, i) => {
        const b = el.parentElement, ad = Math.abs(dist[i] ?? 0);
        b.style.setProperty('--dist', ad.toFixed(3));
        b.classList.toggle('on', ad < 0.45);
      }),
    });
    win.append(rail, deck.el);
    (mount || getPane()).appendChild(win);
    requestAnimationFrame(() => win && win.classList.add('open'));
    try {
      icons = createIcons3D(canvas, slots.map((el, i) => ({ el, name: sections[i].icon, hover: () => el.parentElement.classList.contains('on') || el.parentElement.matches(':hover') })));
      icons.ready.then(() => { rail.classList.add('icons3d'); if (want3d) icons.start({ delay: 0.05, stagger: 0.07, dur: 0.6 }); }, () => { icons = null; });
    } catch (e) { icons = null; }
    offScope = onScope(() => {
      win?.querySelectorAll('.rp-flag').forEach((b) => { const on = b.dataset.iso === getScopeIso(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      remountAll();
    });
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    build();
    loadReport().then((r) => { report = r; if (isOpen) remountAll(); }, () => {
      report = null;
      for (const { host } of hosts.values()) host.innerHTML = '<p class="rp-error">No se pudieron cargar los datos.</p>';
    });
    simi.expr('feliz', 1.5);
    onLayout('side');
    onOpen();
    if (intro) timers.push(setTimeout(() => simi.say(intro, () => simi.expr('neutro')), 700));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    timers.forEach(clearTimeout); timers = [];
    simi.stop(); simi.expr('neutro');
    icons?.stop();
    canvas?.remove();
    offScope?.(); offScope = null;
    if (deck) deck.destroy();
    if (win) win.remove();
    win = deck = icons = canvas = rail = null;
    hosts.clear();
    onLayout('center');
    onClose();
  }
  /** Lleva la vista a una carta; con params la reconstruye (el chat pide una entidad o un tema). */
  function goTo(i, p) {
    if (!isOpen) return;
    if (p !== undefined) { params.set(i, p); if (hosts.has(i)) { mountBody(i); replay(i); } }
    deck.setMode('3d');
    deck.goTo(i);
  }
  if (escape) addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), goTo, get isOpen() { return isOpen; } };
}
