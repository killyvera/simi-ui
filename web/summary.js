// summary.js: "Resumen" (version demo) como un mazo de tarjetas deslizables en la mitad derecha (ver deck.js):
// indicadores, ventas por region y el reporte repartido en tarjetas cortas que caben sin scroll.
// Simi se centra en la mitad izquierda (onLayout('side')).
import { KPIS, PERIOD, REPORT } from './kpi-data.js';
import { kpiCard, regionChart } from './kpi.js';
import { createDeck } from './deck.js';
import { getPane } from './stage.js';

export function createSummary(simi, { onLayout = () => {} } = {}) {
  const pane = getPane();
  let win = null, deck = null, isOpen = false, timers = [];

  // la fila de texto aparece escalonada (clase .stag + --d) al llegar a la tarjeta
  const stag = (i) => `class="stag" style="--d:${i * 90}ms"`;

  function cards() {
    const r = REPORT;
    return [
      { title: 'Indicadores clave', render: (host) => {
        const grid = document.createElement('div');
        grid.className = 'kpi-grid';
        KPIS.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: 120 + i * 110 })));
        host.appendChild(grid);
      } },
      { title: 'Ventas por región', render: (host) => host.appendChild(regionChart()) },
      { title: 'Panorama y hallazgos', render: (host) => {
        host.innerHTML = `<div class="report-card"><p class="lead stag" style="--d:0ms">${r.lead}</p>
          <ul class="finds">${r.findings.map(([b, t], i) => `<li ${stag(i + 1)}><b>${b}</b>${t}</li>`).join('')}</ul></div>`;
      } },
      { title: 'Riesgos y alertas', render: (host) => {
        host.innerHTML = `<div class="report-card"><ul class="risks">${r.risks.map(([b, t, lvl], i) =>
          `<li ${stag(i)}><span class="lvl ${lvl.toLowerCase()}">${lvl}</span><b>${b}</b>${t}</li>`).join('')}</ul></div>`;
      } },
      { title: 'Recomendaciones', render: (host) => {
        host.innerHTML = `<div class="report-card"><ol class="steps">${r.actions.map((a, i) => `<li ${stag(i)}>${a}</li>`).join('')}</ol></div>`;
      } },
      { title: 'Próximos pasos', render: (host) => {
        host.innerHTML = `<div class="report-card"><table class="nexttbl"><thead><tr><th>Acción</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>
          ${r.next.map(([a, w, d], i) => `<tr ${stag(i)}><td>${a}</td><td>${w}</td><td>${d}</td></tr>`).join('')}</tbody></table>
          <div class="actions stag" style="--d:420ms"><button type="button" class="copy"><i class="ti ti-copy" aria-hidden="true"></i> Copiar resumen</button><button type="button" class="replay"><i class="ti ti-arrow-back-up" aria-hidden="true"></i> Volver al inicio</button></div>
          <footer class="stag" style="--d:500ms">Datos ilustrativos generados para la demostración. Reporte preparado por Dr. Simi.</footer></div>`;
        host.querySelector('.copy').addEventListener('click', (e) => copy(e.currentTarget));
        host.querySelector('.replay').addEventListener('click', () => deck.goTo(0));
      } },
    ];
  }

  function reportText() {
    const r = REPORT;
    return [`${r.title} · ${PERIOD} (versión demo)`, '', r.lead, '', 'Hallazgos clave', ...r.findings.map(([b, t]) => `- ${b} ${t}`), '',
      'Riesgos y alertas', ...r.risks.map(([b, t, l]) => `- ${b} (${l}): ${t}`), '', 'Recomendaciones', ...r.actions.map((a, i) => `${i + 1}. ${a}`), '',
      'Próximos pasos', ...r.next.map(([a, w, d]) => `- ${a} · ${w} · ${d}`)].join('\n');
  }
  async function copy(btn) {
    try { await navigator.clipboard.writeText(reportText()); btn.innerHTML = '<i class="ti ti-check" aria-hidden="true"></i> Copiado'; } catch (e) { btn.innerHTML = '<i class="ti ti-alert-triangle" aria-hidden="true"></i> No se pudo copiar'; }
    timers.push(setTimeout(() => { btn.innerHTML = '<i class="ti ti-copy" aria-hidden="true"></i> Copiar resumen'; }, 1800));
  }

  function build() {
    win = document.createElement('section');
    win.className = 'win deckWin sumWin';
    win.innerHTML = `<header><div><h2>${REPORT.title}</h2><p>${PERIOD} · Dr. Simi</p></div><span class="badge">Versión demo</span>
      <button type="button" class="x" aria-label="Cerrar resumen"><i class="ti ti-x" aria-hidden="true"></i></button></header>`;
    deck = createDeck({ label: 'Resumen ejecutivo', cards: cards() });
    win.appendChild(deck.el);
    win.querySelector('.x').addEventListener('click', close);
    pane.appendChild(win);
    requestAnimationFrame(() => win.classList.add('open'));
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    build();
    simi.expr('feliz', 1.5);
    onLayout('side');
    timers.push(setTimeout(() => simi.say('[feliz] Aquí tienes el resumen de octubre. Desliza las tarjetas para verlo todo.', () => simi.expr('neutro')), 700));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    timers.forEach(clearTimeout); timers = [];
    simi.stop(); simi.expr('neutro');
    if (deck) deck.destroy();
    if (win) win.remove();
    win = deck = null;
    onLayout('center');
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}
