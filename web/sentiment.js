// sentiment.js: la sala de emociones de Dr. Simi. Panel a pantalla completa (z 29, por debajo del canvas de Simi, igual que el inicio
// Asistente) pensado para una pantalla grande:
//   Simi         ocupa su hueco a la izquierda y CAMBIA DE EXPRESION SOLA segun la emocion de lo que se muestra
//   pasarela     cartas de titulares en perspectiva que avanzan solas; cada carta que llega al centro dirige a Simi, al color del ambiente
//                y a las particulas (confeti, brasas, gotas...)
//   tendencias   top diario de busquedas de Mexico, con el animo de cada una
//   pulso        tres orbes de plasma (Dr. Simi, Farmacias Similares, sector) con su sentimiento neto
//   emociones    siete columnas 3D; tocar una hace que Simi la actue
// Los datos salen de sentiment-data.js (/api/sentimiento o la foto demo); los componentes WebGL, de sentiment-3d.js.
//
//   const sn = createSentiment(simi, { onLayout });   sn.open() / close() / toggle() / isOpen / slot()
import { createIcons3D } from './icon3d.js';
import { createOrb, createColumns } from './sentiment-3d.js';
import { createMoodFx } from './sentiment-fx.js';
import {
  EMOTIONS, EMO_ORDER, emo, moodName, scoreColor, fmtScore, timeAgo, loadSentiment,
  focusTopics, focusTotals, buildRunway, greeting, sparkPath,
} from './sentiment-data.js';

const DWELL = 8000;           // cuanto se queda cada carta en el centro
const RESUME = 20000;         // tras tocar algo, la pasarela espera esto antes de seguir sola
const REFRESH = 10 * 60e3;    // la sala se actualiza sola mientras esta abierta
const FACE_IDS = [...EMO_ORDER, 'neutral'];
const SHORT = { drsimi: 'Dr. Simi', similares: 'Similares', sector: 'Sector' };   // para los filtros: caben en una sola fila
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const icon = (name) => { const i = el('i', 'ti ti-' + name); i.setAttribute('aria-hidden', 'true'); return i; };
const nf = new Intl.NumberFormat('es-MX');

export function createSentiment(simi, { onLayout = () => {} } = {}) {
  let root = null, isOpen = false, gen = 0;
  let data = null, live = false, focus = 'all';
  let runway = [], cards = [], idx = 0, auto = !reduced;
  let tAuto = 0, tHold = 0, tTrend = 0, tRefresh = 0, tClock = 0, trendIdx = 0, hoverEmo = -1, curEmo = 'neutral';
  let icons = null, cols = null, fx = null, ui = {};
  const orbs = new Map();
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
        <div class="sn-title">
          <span class="sn-mark" aria-hidden="true"><i class="ti ti-mood-heart"></i></span>
          <div><h2>Sentiment</h2><p>Qué se siente sobre Dr. Simi y Farmacias Similares</p></div>
        </div>
        <div class="sn-tools">
          <span class="sn-live" role="status"><i aria-hidden="true"></i><b>Cargando…</b><small></small></span>
          <button type="button" class="sn-btn" data-act="play" aria-label="Pausar la pasarela"><i class="ti ti-player-pause" aria-hidden="true"></i></button>
          <button type="button" class="sn-btn" data-act="refresh" aria-label="Actualizar datos"><i class="ti ti-refresh" aria-hidden="true"></i></button>
          <button type="button" class="sn-btn" data-act="close" aria-label="Cerrar Sentiment"><i class="ti ti-x" aria-hidden="true"></i></button>
        </div>
      </header>
      <div class="sn-grid">
        <div class="sn-simi">
          <div class="sn-avatar" aria-hidden="true"><i class="sn-pedestal"></i></div>
          <div class="sn-plaque" aria-live="off">
            <span class="sn-pl-k">Simi se siente</span>
            <b class="sn-pl-emo">—</b>
            <span class="sn-pl-meter" aria-hidden="true"><i></i></span>
            <p class="sn-pl-why"></p>
          </div>
        </div>
        <div class="sn-cell sn-c-runway"><article class="sn-card sn-runway" aria-label="Pasarela de titulares">
          <div class="sn-card-head"><h3><i class="ti ti-news" aria-hidden="true"></i>Lo que se dice</h3><div class="sn-chips" role="group" aria-label="Filtrar por tema"></div></div>
          <div class="sn-stage">
            <button type="button" class="sn-nav prev" aria-label="Titular anterior"><i class="ti ti-chevron-left" aria-hidden="true"></i></button>
            <div class="sn-track"></div>
            <button type="button" class="sn-nav next" aria-label="Titular siguiente"><i class="ti ti-chevron-right" aria-hidden="true"></i></button>
          </div>
          <div class="sn-dots" role="group" aria-label="Titulares"></div>
        </article></div>
        <div class="sn-cell sn-c-trends"><article class="sn-card sn-trends" aria-label="Top de búsquedas en México">
          <div class="sn-card-head"><h3><i class="ti ti-flame" aria-hidden="true"></i>Top de búsquedas</h3><small>Tendencias de hoy · México</small></div>
          <ol class="sn-tr-list"></ol>
        </article></div>
        <div class="sn-cell sn-c-emos"><article class="sn-card sn-emos" aria-label="Emociones">
          <div class="sn-card-head"><h3><i class="ti ti-chart-bar" aria-hidden="true"></i>Qué sienten</h3><small class="sn-emos-n"></small></div>
          <div class="sn-cols"><canvas class="sn-cols-gl" aria-hidden="true"></canvas><div class="sn-cols-row"></div></div>
          <p class="sn-emos-neutral"></p>
        </article></div>
        <div class="sn-cell sn-c-pulse"><article class="sn-card sn-pulse" aria-label="Pulso: sentimiento neto">
          <div class="sn-card-head"><h3><i class="ti ti-heartbeat" aria-hidden="true"></i>Pulso</h3><small>Sentimiento neto · últimos 30 días</small></div>
          <div class="sn-orbs"></div>
        </article></div>
      </div>
      <footer class="sn-foot">
        <span>Fuentes: titulares de Google Noticias (30 días) y tendencias de Google México. Sentimiento neto = % de titulares positivos − % de negativos, leído por un léxico automático: es una lectura orientativa, no una encuesta.</span>
      </footer>`;
    document.body.appendChild(root);

    const $ = (s) => root.querySelector(s);
    ui = {
      live: $('.sn-live'), play: $('[data-act="play"]'), chips: $('.sn-chips'), track: $('.sn-track'), dots: $('.sn-dots'),
      trList: $('.sn-tr-list'), emosN: $('.sn-emos-n'), colsRow: $('.sn-cols-row'), emosNeutral: $('.sn-emos-neutral'), orbs: $('.sn-orbs'),
      plEmo: $('.sn-pl-emo'), plWhy: $('.sn-pl-why'), plMeter: $('.sn-pl-meter i'), avatar: $('.sn-avatar'), mark: $('.sn-mark'), colsCanvas: $('.sn-cols-gl'),
      runway: $('.sn-runway'),
    };

    ui.track.addEventListener('focusin', () => hold());   // con el foco de teclado en una carta la pasarela espera

    // mientras llegan los datos (Google puede tardar unos segundos)
    ui.track.append(el('p', 'sn-empty', 'Escuchando lo que se dice…'));
    ui.trList.append(el('li', 'sn-empty', 'Buscando las tendencias de hoy…'));

    // controles
    root.querySelector('[data-act="close"]').addEventListener('click', close);
    root.querySelector('[data-act="refresh"]').addEventListener('click', () => refresh(true));
    ui.play.addEventListener('click', () => setAuto(!auto));
    root.querySelector('.sn-nav.prev').addEventListener('click', () => go(idx - 1, true));
    root.querySelector('.sn-nav.next').addEventListener('click', () => go(idx + 1, true));

    // cada tarjeta se inclina un poco hacia el puntero (la perspectiva va en .sn-cell: asi las de los bordes no se deforman)
    for (const cell of root.querySelectorAll('.sn-cell')) {
      const card = cell.firstElementChild;
      cell.addEventListener('pointermove', (e) => {
        if (reduced || e.pointerType === 'touch') return;
        const r = cell.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        card.style.setProperty('--ry', (x * 5).toFixed(2) + 'deg'); card.style.setProperty('--rx', (-y * 4).toFixed(2) + 'deg'); card.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
      });
      cell.addEventListener('pointerleave', () => { for (const k of ['--ry', '--rx', '--mx']) card.style.removeProperty(k); });
    }

    // icono 3D propio: la carita cambia de emocion (la dirige actuate) y de color
    try {
      icons = createIcons3D(root.querySelector('.sn-icons3d'), [{
        el: ui.mark, names: FACE_IDS.map((id) => EMOTIONS[id].icon), colors: FACE_IDS.map((id) => EMOTIONS[id].color), every: 0, name: 'mood-heart',
        hover: () => ui.mark.matches(':hover'),
      }]);
      const mine = icons;
      mine.ready.then(() => { if (root && icons === mine) { root.classList.add('icons3d'); mine.start({ delay: 0.2, stagger: 0, dur: 0.8 }); } }, () => { mine.dispose(); if (icons === mine) icons = null; });
    } catch (e) { icons = null; }

    fx = createMoodFx(root.querySelector('.sn-fx'));
    fx.setEmotion('dust', EMOTIONS.neutral.color);
    cols = createColumns(ui.colsCanvas);
    if (!cols) root.classList.add('no-gl');
    requestAnimationFrame(() => requestAnimationFrame(() => root && root.classList.add('on')));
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
  /** Simi actua una emocion: cara, boca, color del ambiente, particulas, icono y columna. */
  function actuate(id, { line, why = '', intensity = 0.6, burst = true } = {}) {
    const E = emo(id);
    curEmo = E.id;
    root.style.setProperty('--emo', E.color);
    ui.plEmo.textContent = E.name;
    ui.plWhy.textContent = why;
    ui.plMeter.style.setProperty('--v', Math.max(0.12, Math.min(1, intensity)).toFixed(2));
    fx.setEmotion(E.fx, E.color); placeFx(); if (burst) fx.burst();
    icons?.setFace(0, FACE_IDS.indexOf(E.id));
    cols?.highlight(hoverEmo >= 0 ? hoverEmo : EMO_ORDER.indexOf(E.id));
    simi.say(line || nextLine(E.id));
    simi.expr(E.expr, 0);   // despues de say(): la cara se queda hasta la siguiente emocion
  }

  // ------------------------------------------------------------------ pasarela
  const pips = (v) => Math.max(1, Math.min(5, Math.ceil((Number(v) || 0) * 5)));
  function card(h, i) {
    const E = emo(h.emotion);
    const a = el('article', 'sn-hl');
    a.style.setProperty('--c', E.color);
    a.dataset.emo = E.id;
    const head = el('header');
    head.append(el('span', 'sn-brand', h.brand), el('time', '', [timeAgo(h.ts), h.source].filter(Boolean).join(' · ')));
    const body = el('div', 'sn-hl-body');
    const badge = el('span', 'sn-badge'); badge.append(icon(E.icon));
    body.append(badge, el('h4', '', h.title));
    const foot = el('footer');
    const meter = el('span', 'sn-pips'); meter.setAttribute('role', 'img'); meter.setAttribute('aria-label', `Intensidad ${pips(h.intensity)} de 5`);
    for (let k = 0; k < 5; k++) { const p = el('i'); if (k < pips(h.intensity)) p.className = 'on'; meter.append(p); }
    foot.append(el('span', 'sn-emo-name', E.name), meter);
    if (h.url) {
      const open = el('a', 'sn-open', 'Abrir nota'); open.href = h.url; open.target = '_blank'; open.rel = 'noopener noreferrer'; open.append(icon('external-link'));
      open.addEventListener('click', () => hold());
      foot.append(open);
    }
    const prog = el('i', 'sn-progress'); prog.setAttribute('aria-hidden', 'true');
    a.append(head, body, foot, prog);
    a.addEventListener('click', (e) => { if (e.target.closest('a')) return; if (cards.indexOf(a) !== idx) go(cards.indexOf(a), true); });
    return a;
  }

  function renderRunway() {
    runway = buildRunway(data, focus);
    idx = 0;
    ui.track.replaceChildren();
    ui.dots.replaceChildren();
    cards = runway.map(card);
    cards.forEach((c, i) => {
      ui.track.append(c);
      const d = el('button', 'sn-dot'); d.type = 'button'; d.style.setProperty('--c', emo(runway[i].emotion).color);
      d.setAttribute('aria-label', `Titular ${i + 1}: ${emo(runway[i].emotion).name}`);
      d.addEventListener('click', () => go(i, true));
      ui.dots.append(d);
    });
    if (!cards.length) ui.track.append(el('p', 'sn-empty', 'Todavía no hay titulares para este tema.'));
    layout();
  }
  function layout() {
    const n = cards.length;
    cards.forEach((c, i) => {
      let o = i - idx;
      if (n > 5) o = ((o + n + n / 2) % n) - n / 2;   // da la vuelta: la ultima carta queda junto a la primera
      const a = Math.abs(o);
      c.style.setProperty('--o', String(o));
      c.style.setProperty('--a', String(Math.min(a, 3)));
      c.classList.toggle('is-on', i === idx);
      c.dataset.vis = a <= 2 ? '1' : '0';
      c.setAttribute('aria-hidden', String(i !== idx));
      const open = c.querySelector('a'); if (open) open.tabIndex = i === idx ? 0 : -1;   // solo la carta del centro tiene enlace alcanzable con teclado
    });
    [...ui.dots.children].forEach((d, i) => {
      d.classList.toggle('on', i === idx);
      if (i === idx) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
    });
    if (cards[idx]) cards[idx].setAttribute('aria-label', `Titular ${idx + 1} de ${n}`);
    root.querySelector('.sn-nav.prev').disabled = root.querySelector('.sn-nav.next').disabled = n < 2;
  }
  function go(i, manual = false) {
    const n = cards.length;
    if (!n) return;
    idx = ((i % n) + n) % n;
    layout();
    const h = runway[idx];
    actuate(h.emotion, { why: '«' + h.title + '»', intensity: h.intensity });
    if (manual) hold(); else schedule();
  }
  function schedule() {
    clearTimeout(tAuto);
    root.style.setProperty('--dwell', DWELL + 'ms');
    root.classList.toggle('auto', auto);
    if (!auto || !cards.length) return;
    // reinicia la barra de avance de la carta activa
    const on = cards[idx]; if (on) { const p = on.querySelector('.sn-progress'); p.style.animation = 'none'; void p.offsetWidth; p.style.animation = ''; }
    // con el foco de teclado dentro de una carta no se avanza: se perderia el elemento enfocado (hold() lo reintenta mas tarde)
    tAuto = setTimeout(() => (ui.track.contains(document.activeElement) ? hold() : go(idx + 1)), DWELL);
  }
  /** Una interaccion pausa la pasarela y la reanuda sola pasado un rato. */
  function hold() {
    clearTimeout(tAuto); clearTimeout(tHold);
    root.classList.remove('auto');
    if (auto) tHold = setTimeout(schedule, RESUME);
  }
  function setAuto(v) {
    auto = v;
    ui.play.classList.toggle('paused', !v);   // la etiqueta ya dice la accion contraria, asi que no lleva aria-pressed
    ui.play.setAttribute('aria-label', v ? 'Pausar la pasarela' : 'Reanudar la pasarela');
    ui.play.firstElementChild.className = 'ti ti-player-' + (v ? 'pause' : 'play');
    clearTimeout(tHold);
    if (v) schedule(); else { clearTimeout(tAuto); root.classList.remove('auto'); }
  }

  // ------------------------------------------------------------------ filtros (todo / un tema)
  function renderChips() {
    ui.chips.replaceChildren();
    const fixed = data.topics.filter((t) => t.id !== 'custom');
    for (const [id, label] of [['all', 'Todo'], ...fixed.map((t) => [t.id, SHORT[t.id] || t.label])]) {
      const b = el('button', 'sn-chip' + (id === focus ? ' on' : ''), label);
      b.type = 'button'; b.setAttribute('aria-pressed', String(id === focus));
      b.addEventListener('click', () => setFocus(id));
      ui.chips.append(b);
    }
  }
  function setFocus(id) {
    focus = id === focus ? 'all' : id;
    renderChips(); renderRunway(); renderEmos(); markOrbs();
    if (cards.length) go(0, false);
    else actuate('neutral', { line: 'De este tema no encontré titulares.', why: 'Sin titulares en los últimos 30 días.', intensity: 0.15 });
  }

  // ------------------------------------------------------------------ tendencias
  // cada fila es una busqueda del dia; la activa se expande y muestra la nota que la explica (la fila activa va rotando sola)
  function renderTrends() {
    ui.trList.replaceChildren();
    clearInterval(tTrend);
    const items = data.trends?.items || [];
    if (!items.length) { ui.trList.append(el('li', 'sn-empty', 'Las tendencias de hoy no están disponibles ahora.')); return; }
    const top = Math.log10(Math.max(10, ...items.map((x) => x.traffic || 10)));
    items.forEach((x, i) => {
      const E = emo(x.emotion), n = x.news?.[0];
      const li = el('li'), b = el('button', 'sn-tr'); b.type = 'button';
      b.style.setProperty('--c', E.color);
      b.style.setProperty('--w', Math.max(0.1, Math.log10(Math.max(10, x.traffic || 10)) / top).toFixed(3));
      b.setAttribute('aria-label', `${x.rank ?? i + 1}. ${x.term}${x.trafficLabel ? ', ' + x.trafficLabel + ' búsquedas' : ''}, ${E.name}${x.related ? ', tema de salud o de Simi' : ''}${n ? '. Nota: ' + n.title + (n.source ? ' (' + n.source + ')' : '') : ''}. Tocar para que Simi la actúe`);
      const sph = el('span', 'sn-sph'); sph.append(icon(E.icon));
      const line = el('span', 'sn-tr-line');
      line.append(el('span', 'sn-rank', String(x.rank ?? i + 1)), sph, el('b', '', x.term));
      if (x.related) line.append(el('span', 'sn-tag', 'Salud · Simi'));
      line.append(el('small', '', x.trafficLabel || ''));
      const more = el('span', 'sn-tr-more');
      if (x.picture) { const im = el('img'); im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.src = x.picture; im.addEventListener('error', () => im.remove()); more.append(im); }
      const tx = el('span', 'sn-tr-tx'); tx.append(el('b', '', n ? n.title : 'Sin nota asociada'), el('small', '', [n?.source, timeAgo(x.ts)].filter(Boolean).join(' · ')));
      more.append(tx);
      b.append(line, more, el('i', 'sn-tbar'));
      b.addEventListener('click', () => { trendIdx = i; showTrend(true); });
      li.append(b); ui.trList.append(li);
    });
    trendIdx = 0; showTrend(false);
    if (!reduced) tTrend = setInterval(() => { trendIdx = (trendIdx + 1) % items.length; showTrend(false); }, 5500);
  }
  function showTrend(manual) {
    const x = (data.trends?.items || [])[trendIdx];
    if (!x) return;
    [...ui.trList.querySelectorAll('.sn-tr')].forEach((b, i) => {
      b.classList.toggle('on', i === trendIdx);
      if (i === trendIdx) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    if (manual) { hold(); actuate(x.emotion, { why: 'Se busca: «' + x.term + '»', intensity: x.intensity }); }
  }

  // ------------------------------------------------------------------ emociones
  function renderEmos() {
    const T = focusTotals(data, focus), n = T.n;
    const label = focus === 'all' ? 'Todo' : (data.topics.find((t) => t.id === focus)?.label || '');
    ui.emosN.textContent = n ? `${label} · ${nf.format(n)} titulares` : 'Sin titulares';
    const max = Math.max(1, ...EMO_ORDER.map((k) => T.counts[k]));
    ui.colsRow.replaceChildren();
    EMO_ORDER.forEach((k, i) => {
      const E = EMOTIONS[k], c = T.counts[k], pct = n ? Math.round((c / n) * 100) : null;
      const b = el('button', 'sn-col'); b.type = 'button'; b.style.setProperty('--c', E.color); b.style.setProperty('--h', (c / max).toFixed(3));
      b.setAttribute('aria-label', `${E.name}: ${pct == null ? 'sin datos' : pct + '%'} de los titulares. Tocar para que Simi la actúe`);
      b.classList.toggle('dom', k === T.dominant && c > 0);
      const bar = el('i', 'sn-colbar'); bar.setAttribute('aria-hidden', 'true');
      const lb = el('span', 'sn-col-lb'); lb.append(icon(E.icon), el('small', '', E.name), el('b', '', pct == null ? '—' : pct + '%'));
      b.append(bar, lb);
      b.addEventListener('pointerenter', () => { hoverEmo = i; cols?.highlight(i); });
      b.addEventListener('pointerleave', () => { hoverEmo = -1; cols?.highlight(EMO_ORDER.indexOf(curEmo)); });
      b.addEventListener('click', () => {
        hold(); hoverEmo = -1;
        actuate(k, { why: `${pct == null ? '—' : pct + '%'} de los titulares se sienten así`, intensity: n ? Math.min(1, (c / max) * 0.9 + 0.1) : 0.2 });
      });
      ui.colsRow.append(b);
    });
    const neutro = n ? Math.round((T.counts.neutral / n) * 100) : null;
    ui.emosNeutral.textContent = neutro == null ? '' : `${neutro}% de los titulares no tiene carga emocional.`;
    cols?.setValues(EMO_ORDER.map((k) => T.counts[k] / max), EMO_ORDER.indexOf(T.dominant));
  }

  // ------------------------------------------------------------------ pulso (orbes)
  // las celdas (y sus contextos WebGL) se crean una vez; al actualizar solo se cambian textos y datos del orbe
  function fillPulse(cell, t) {
    cell.style.setProperty('--c', scoreColor(t.score));
    const dd = t.delta == null ? 'sin comparación con el periodo anterior' : `${t.delta > 0 ? 'sube ' : t.delta < 0 ? 'baja ' : 'igual, '}${Math.abs(t.delta)} puntos en 7 días frente a los 23 anteriores`;
    cell.setAttribute('aria-label', `${t.label}: sentimiento neto ${fmtScore(t.score)}, ${t.n ? moodName(t.mood) + ', ' + dd : 'sin titulares'}. Tocar para filtrar`);
    cell.querySelector('.sn-score').textContent = fmtScore(t.score);
    cell.querySelector('.sn-orb-name').textContent = t.label;
    cell.querySelector('.sn-orb-mood').textContent = t.n ? `${moodName(t.mood)} · ${nf.format(t.n)} titulares` : 'Sin titulares';
    const d = t.delta, delta = cell.querySelector('.sn-orb-delta');
    delta.className = 'sn-orb-delta' + (d == null ? '' : d > 0 ? ' up' : d < 0 ? ' down' : '');
    delta.textContent = d == null ? 'sin comparación' : (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '= ') + Math.abs(d) + ' pts';
    cell.querySelector('.sn-spark').replaceWith(spark(t));
    orbs.get(t.id)?.setData({ score: t.score, emotions: t.emotions, n: t.n });
  }
  function renderPulse() {
    const fixed = data.topics.filter((t) => t.id !== 'custom');
    fixed.forEach((t, i) => {
      let cell = ui.orbs.querySelector(`[data-topic="${t.id}"]`);
      if (!cell) {
        cell = el('button', 'sn-orbcell'); cell.type = 'button'; cell.dataset.topic = t.id; cell.style.setProperty('--i', i);
        const box = el('div', 'sn-orbbox');
        const cv = el('canvas', 'sn-orb-gl'); cv.setAttribute('aria-hidden', 'true');
        const css = el('span', 'sn-orb-css'); css.setAttribute('aria-hidden', 'true');
        box.append(css, cv, el('b', 'sn-score'));
        const delta = el('span', 'sn-orb-delta'); delta.title = 'Últimos 7 días contra los 23 anteriores';
        const row = el('span', 'sn-orb-row'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'sn-spark');
        row.append(delta, svg);
        cell.append(box, el('span', 'sn-orb-name'), el('span', 'sn-orb-mood'), row);
        cell.addEventListener('click', () => setFocus(t.id));
        cell.addEventListener('pointermove', (e) => { if (reduced) return; const r = box.getBoundingClientRect(); orbs.get(t.id)?.setPointer(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2); });
        cell.addEventListener('pointerleave', () => orbs.get(t.id)?.setPointer(0, 0));
        ui.orbs.append(cell);
        const orb = createOrb(cv);
        if (orb) { orb.reveal(500 + i * 220); orbs.set(t.id, orb); } else cell.classList.add('no-gl');
      }
      fillPulse(cell, t);
    });
    markOrbs();
  }
  function markOrbs() {
    for (const c of ui.orbs.children) { const on = focus !== 'all' && c.dataset.topic === focus; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); }
  }
  function spark(t) {
    const s = sparkPath(t.series);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 120 36'); svg.setAttribute('class', 'sn-spark'); svg.setAttribute('aria-hidden', 'true');
    if (!s) { svg.classList.add('empty'); return svg; }
    const mk = (tag, attrs) => { const n = document.createElementNS(svg.namespaceURI, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
    svg.append(mk('line', { x1: 4, x2: 116, y1: s.zero, y2: s.zero, class: 'zero' }), mk('path', { d: s.area, class: 'area' }), mk('path', { d: s.line, class: 'line' }), mk('circle', { cx: s.last.x, cy: s.last.y, r: 3, class: 'dot' }));
    return svg;
  }

  // ------------------------------------------------------------------ datos
  function setLive() {
    const t = data.generatedAt || data.capturedAt;
    ui.live.dataset.live = String(live);
    ui.live.querySelector('b').textContent = live ? (data.stale ? 'En vivo (copia reciente)' : 'En vivo') : 'Datos de ejemplo';
    ui.live.querySelector('small').textContent = live ? timeAgo(data.generatedAt) : (data.capturedAt ? 'corte ' + new Date(data.capturedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
    ui.live.title = live ? 'Datos reales de Google Noticias y Google Tendencias' : 'Sin conexión con el servidor: se muestra una foto guardada de ' + (t ? new Date(t).toLocaleDateString('es-MX') : 'un día anterior');
  }
  function paint() {
    setLive(); renderChips(); renderRunway(); renderTrends(); renderEmos(); renderPulse();
  }
  async function refresh(manual = false) {
    const g = gen, btn = root?.querySelector('[data-act="refresh"]');
    btn?.classList.add('spin');
    try {
      const r = await loadSentiment();
      if (g !== gen || !root) return;
      // un corte de red no debe cambiar datos en vivo por la foto vieja: se quedan los que ya estaban
      if (data && live && !r.live) { if (manual) ui.live.querySelector('small').textContent = 'no se pudo actualizar'; return; }
      const first = !data;
      data = r.data; live = r.live;
      if (first) paint();
      else {
        const keep = runway[idx]?.id;
        setLive(); renderTrends(); renderEmos(); renderPulse(); renderRunway();
        const k = runway.findIndex((h) => h.id === keep);
        // si el titular activo sigue, no se toca nada mas (ni sus temporizadores); si ya no esta, Simi actua la primera carta
        if (k >= 0) { idx = k; layout(); } else go(0, false);
      }
      if (first) begin();
    } catch (e) {
      if (g !== gen || !root) return;
      console.warn('[simi] sentiment', e);
      if (!data) { ui.live.dataset.live = 'false'; ui.live.querySelector('b').textContent = 'Sin datos'; ui.track.replaceChildren(el('p', 'sn-empty', 'No se pudieron cargar los datos. Intenta actualizar.')); }
      else if (manual) ui.live.querySelector('small').textContent = 'no se pudo actualizar';
    } finally { btn?.classList.remove('spin'); }
  }
  /** Primera entrada: Simi saluda segun el animo general y despues arranca la pasarela. */
  function begin() {
    const g = greeting(data);
    actuate(g.emotion, { line: g.line, why: runway.length ? 'Te leo lo más fuerte de hoy.' : '', intensity: 0.7 });
    const secs = Math.min(20, Math.max(1.2, g.line.length * 0.065));   // lo que tarda simi.say en hablar
    const gg = gen;
    tAuto = setTimeout(() => { if (gg === gen && root) go(0, false); }, Math.max(1800, secs * 1000 + 600));
  }

  // ------------------------------------------------------------------ ciclo de vida
  function onKey(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { go(idx + 1, true); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { go(idx - 1, true); e.preventDefault(); }
    else if (e.key === ' ' && !e.target.closest?.('button, a')) { setAuto(!auto); e.preventDefault(); }
  }
  addEventListener('keydown', onKey);
  addEventListener('resize', () => { if (isOpen) placeFx(); });

  function open() {
    if (isOpen) return;
    isOpen = true; gen++;
    build();
    setAuto(auto);
    simi.expr('feliz', 1.5);
    onLayout('side');
    fx.start();
    refresh();
    tRefresh = setInterval(() => refresh(false), REFRESH);
    tClock = setInterval(() => { if (data && live) ui.live.querySelector('small').textContent = timeAgo(data.generatedAt); }, 30000);
    cols?.reveal(900);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; gen++;
    for (const t of [tAuto, tHold]) clearTimeout(t);
    for (const t of [tTrend, tRefresh, tClock]) clearInterval(t);
    simi.stop(); simi.expr('neutro');
    fx?.stop(); icons?.dispose(); cols?.dispose();
    for (const o of orbs.values()) o?.dispose();
    orbs.clear();
    root?.remove();
    root = null; data = null; cards = []; runway = []; icons = cols = fx = null; ui = {}; hoverEmo = -1; curEmo = 'neutral';
    focus = 'all'; auto = !reduced;   // cada apertura empieza limpia: todo, y la pasarela en marcha
    onLayout('center');
  }

  return {
    open, close, toggle: () => (isOpen ? close() : open()),
    /** Hueco de Simi en pantalla (px); home.html la coloca ahi. */
    slot: () => (ui.avatar ? ui.avatar.getBoundingClientRect() : new DOMRect(0, 0, 0, 0)),
    get isOpen() { return isOpen; },
  };
}
