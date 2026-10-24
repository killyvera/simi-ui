// summary.js: resumen ejecutivo en pila (deck.js, layout 'stack').
//   izquierda  puntos planos y carta plana
//   arriba     iconos 3D a la izquierda (icon3d.js, SVG de Tabler por CDN) y la carta activa con relieve
// La activa va a color pleno, separada del mazo. Las siguientes se apilan debajo: el borde se adelgaza y la
// opacidad baja segun la distancia. El contenido de cada carta entra por tiempos, para dejar esperar el siguiente grafico.
import { KPIS, REGIONS, PERIOD, REPORT } from './kpi-data.js';
import { kpiCard } from './kpi.js';
import { createDeck } from './deck.js';
import { createIcons3D } from './icon3d.js';
import { getPane } from './stage.js';

const NS = 'http://www.w3.org/2000/svg';
const SECTIONS = [
  { icon: 'chart-bar', kicker: 'Indicadores', title: 'El mes, en seis cifras', sub: 'Todo avanza frente a septiembre.' },
  { icon: 'chart-pie', kicker: 'Composición', title: 'Dónde está la venta', sub: 'Dos plazas concentran la mitad.' },
  { icon: 'eye', kicker: 'Lectura', title: 'Lo que explica el mes', sub: PERIOD + '.' },
  { icon: 'alert-triangle', kicker: 'Atención', title: 'Tres riesgos a vigilar', sub: 'El primero pide decisión en noviembre.' },
  { icon: 'list-check', kicker: 'Decisión', title: 'Cuatro movimientos', sub: 'Cortos, con dueño y fecha.' },
  { icon: 'calendar-event', kicker: 'Agenda', title: 'Lo que sigue', sub: 'Hasta la revisión de cierre.' },
];
// cadencia: cada pieza espera un poco mas que la anterior
const beat = (i) => `class="beat" style="--d:${[0, 280, 560, 880, 1180, 1500, 1820][Math.min(i, 6)]}ms"`;

function donut(parts) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 42 42');
  svg.setAttribute('class', 'donut');
  const total = parts.reduce((s, p) => s + p.v, 0);
  const circ = 2 * Math.PI * 15.2;
  let off = 0;
  parts.forEach((p) => {
    const len = (p.v / total) * circ * 0.985;
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', '21'); c.setAttribute('cy', '21'); c.setAttribute('r', '15.2');
    c.setAttribute('fill', 'none'); c.setAttribute('stroke', p.color); c.setAttribute('stroke-width', '4.2');
    c.setAttribute('stroke-linecap', 'butt');
    c.setAttribute('stroke-dasharray', `${len} ${circ - len}`);
    c.setAttribute('stroke-dashoffset', String(-off));
    svg.appendChild(c);
    off += (p.v / total) * circ;
  });
  return svg;
}

export function createSummary(simi, { onLayout = () => {} } = {}) {
  const pane = getPane();
  let win = null, deck = null, icons = null, isOpen = false, timers = [];

  function mixParts() {
    const top = REGIONS.slice(0, 4);
    const rest = REGIONS.slice(4).reduce((s, r) => s + r.v, 0);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4cc9ff';
    const shades = [accent, '#2f7fe0', '#9ec4ff', '#1d4e96', '#6e86a8'];
    return [...top.map((r, i) => ({ name: r.name, v: r.v, color: shades[i] })), { name: 'Resto', v: rest, color: shades[4] }];
  }

  function cards() {
    const r = REPORT;
    const two = REGIONS[0].v + REGIONS[1].v;
    const share = Math.round(two / REGIONS.reduce((s, x) => s + x.v, 0) * 100);
    return [
      { kicker: SECTIONS[0].kicker, title: SECTIONS[0].title, sub: SECTIONS[0].sub, render(host) {
        const grid = document.createElement('div');
        grid.className = 'kpi-grid ex-kpis';
        KPIS.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: 420 + i * 180 })));
        host.appendChild(grid);
      } },
      { kicker: SECTIONS[1].kicker, title: SECTIONS[1].title, sub: SECTIONS[1].sub, render(host) {
        const parts = mixParts();
        const wrap = document.createElement('div');
        wrap.className = 'mix';
        wrap.innerHTML = `<div class="mix-pie beat" style="--d:200ms"><b>${share}%</b><small>en dos plazas</small></div>
          <div class="mix-bars">${REGIONS.map((rg, i) => `<div class="rg beat" style="--d:${480 + i * 140}ms"><span class="rg-n">${rg.name}</span><span class="rg-bar"><i style="--w:${(rg.v / REGIONS[0].v) * 100}%"></i></span><span class="rg-v">$${rg.v.toFixed(1)}<small>+${rg.d}%</small></span></div>`).join('')}</div>
          <p class="ex-note beat" style="--d:1500ms">CDMX y Nuevo León suman $${two.toFixed(1)} M.</p>`;
        wrap.querySelector('.mix-pie').appendChild(donut(parts));
        host.appendChild(wrap);
      } },
      { kicker: SECTIONS[2].kicker, title: SECTIONS[2].title, sub: SECTIONS[2].sub, render(host) {
        host.innerHTML = `<p class="ex-lead beat" style="--d:80ms">${r.lead}</p>
          <ul class="finds">${r.findings.map(([b, t], i) => `<li ${beat(i + 2)}><b>${b}</b>${t}</li>`).join('')}</ul>`;
      } },
      { kicker: SECTIONS[3].kicker, title: SECTIONS[3].title, sub: SECTIONS[3].sub, render(host) {
        host.innerHTML = `<ul class="risks">${r.risks.map(([b, t, lvl], i) => `<li ${beat(i + 1)}><span class="lvl ${lvl.toLowerCase()}">${lvl}</span><b>${b}</b>${t}</li>`).join('')}</ul>`;
      } },
      { kicker: SECTIONS[4].kicker, title: SECTIONS[4].title, sub: SECTIONS[4].sub, render(host) {
        host.innerHTML = `<ol class="steps">${r.actions.map((a, i) => `<li ${beat(i + 1)}>${a}</li>`).join('')}</ol>`;
      } },
      { kicker: SECTIONS[5].kicker, title: SECTIONS[5].title, sub: SECTIONS[5].sub, render(host) {
        host.innerHTML = `<table class="nexttbl"><thead><tr><th>Acción</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>
          ${r.next.map(([a, w, d], i) => `<tr ${beat(i + 1)}><td>${a}</td><td>${w}</td><td>${d}</td></tr>`).join('')}</tbody></table>
          <div class="actions beat" style="--d:1500ms"><button type="button" class="copy"><i class="ti ti-copy" aria-hidden="true"></i> Copiar</button><button type="button" class="replay"><i class="ti ti-arrow-back-up" aria-hidden="true"></i> Al inicio</button></div>
          <footer class="beat" style="--d:1760ms">Cifras ilustrativas. Preparado por Dr. Simi.</footer>`;
        host.querySelector('.copy').addEventListener('click', (e) => copy(e.currentTarget));
        host.querySelector('.replay').addEventListener('click', () => { deck.setMode('flat'); deck.goTo(0); });
      } },
    ];
  }

  function reportText() {
    const r = REPORT;
    return [`${r.title} · ${PERIOD}`, '', r.lead, '', ...r.findings.map(([b, t]) => `${b}. ${t}`), '',
      'Riesgos', ...r.risks.map(([b, t, l]) => `${b} (${l}). ${t}`), '',
      'Movimientos', ...r.actions.map((a, i) => `${i + 1}. ${a}`), '',
      'Agenda', ...r.next.map(([a, w, d]) => `${a} · ${w} · ${d}`)].join('\n');
  }
  async function copy(btn) {
    try { await navigator.clipboard.writeText(reportText()); btn.innerHTML = '<i class="ti ti-check" aria-hidden="true"></i> Copiado'; } catch (e) { btn.innerHTML = '<i class="ti ti-alert-triangle" aria-hidden="true"></i> No se pudo copiar'; }
    timers.push(setTimeout(() => { btn.innerHTML = '<i class="ti ti-copy" aria-hidden="true"></i> Copiar'; }, 1800));
  }

  function build() {
    win = document.createElement('section');
    win.className = 'sumPanel';
    const rail = document.createElement('aside');
    rail.className = 'sum-rail';
    rail.setAttribute('aria-label', 'Secciones en 3D');
    const canvas = document.createElement('canvas');
    canvas.className = 'sum-icons3d';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const slots = SECTIONS.map((s, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sum-slot'; b.style.setProperty('--i', i);
      b.innerHTML = `<span class="sum-ic"><i class="ti ti-${s.icon}" aria-hidden="true"></i></span><span class="sum-lb"></span>`;
      b.querySelector('.sum-lb').textContent = s.kicker;
      b.addEventListener('click', () => { deck.setMode('3d'); deck.goTo(i); });
      rail.appendChild(b);
      return b.querySelector('.sum-ic');
    });
    let want3d = false;
    deck = createDeck({
      label: 'Resumen ejecutivo', cards: cards(), peek: 0, nav: 'dots', layout: 'stack', renderAt: 0.42, onClose: close,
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
    pane.appendChild(win);
    requestAnimationFrame(() => win.classList.add('open'));
    try {
      icons = createIcons3D(canvas, slots.map((el, i) => ({ el, name: SECTIONS[i].icon, hover: () => el.parentElement.classList.contains('on') || el.parentElement.matches(':hover') })));
      icons.ready.then(() => { rail.classList.add('icons3d'); if (want3d) icons.start({ delay: 0.05, stagger: 0.07, dur: 0.6 }); }, () => { icons = null; });
    } catch (e) { icons = null; }
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    build();
    simi.expr('feliz', 1.5);
    onLayout('side');
    timers.push(setTimeout(() => simi.say('[feliz] Resumen de octubre. Desliza para avanzar, o sube para verlo en 3D.', () => simi.expr('neutro')), 700));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    timers.forEach(clearTimeout); timers = [];
    simi.stop(); simi.expr('neutro');
    icons?.stop();
    document.querySelector('.sum-icons3d')?.remove();
    if (deck) deck.destroy();
    if (win) win.remove();
    win = deck = icons = null;
    onLayout('center');
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}
