// summary.js: "Resumen" (version demo) en TRES ventanas separadas en la mitad derecha: indicadores animados,
// grafica por region y reporte en texto. Simi se centra en la mitad izquierda (onLayout('side')).
import { KPIS, PERIOD, REPORT } from './kpi-data.js';
import { kpiCard, regionChart } from './kpi.js';
import { getPane } from './stage.js';

export function createSummary(simi, { onLayout = () => {} } = {}) {
  const pane = getPane();
  let wins = [], isOpen = false, timers = [];

  const li = (items, i0) => items.map(([b, t], i) => `<li style="--d:${(i0 + i) * 70}ms"><b>${b}</b> ${t}</li>`).join('');

  function makeWin(cls, titleHtml, bodyNode, delay) {
    const w = document.createElement('section');
    w.className = 'win sumWin ' + cls;
    w.style.setProperty('--wd', delay + 'ms');
    w.innerHTML = `<header>${titleHtml}<button type="button" class="x" aria-label="Cerrar ventana">✕</button></header><div class="winBody"></div>`;
    w.querySelector('.winBody').appendChild(bodyNode);
    w.querySelector('.x').addEventListener('click', () => { w.remove(); wins = wins.filter((x) => x !== w); if (!wins.length) close(); });
    pane.appendChild(w);
    wins.push(w);
    requestAnimationFrame(() => w.classList.add('open'));
    return w;
  }

  function reportNode() {
    const el = document.createElement('div');
    el.innerHTML = `<article class="report">
        <h3 style="--d:0ms">Panorama</h3>
        <p class="lead" style="--d:80ms">${REPORT.lead}</p>
        <h3 style="--d:160ms">Hallazgos clave</h3>
        <ul class="find">${li(REPORT.findings, 3)}</ul>
        <h3 style="--d:480ms">Riesgos y alertas</h3>
        <ul class="risk">${li(REPORT.risks, 8)}</ul>
        <h3 style="--d:800ms">Recomendaciones</h3>
        <ol>${REPORT.actions.map((a, i) => `<li style="--d:${(12 + i) * 70}ms">${a}</li>`).join('')}</ol>
        <h3 style="--d:1100ms">Próximos pasos</h3>
        <table class="next"><thead><tr><th>Acción</th><th>Responsable</th><th>Fecha</th></tr></thead><tbody>
          ${REPORT.next.map(([a, r, d], i) => `<tr style="--d:${(16 + i) * 70}ms"><td>${a}</td><td>${r}</td><td>${d}</td></tr>`).join('')}
        </tbody></table>
        <footer>Datos ilustrativos generados para la demostración. Reporte preparado por Dr. Simi.</footer>
      </article>
      <div class="actions"><button type="button" class="replay">↻ Repetir animación</button><button type="button" class="copy">⧉ Copiar texto</button></div>`;
    el.querySelector('.replay').addEventListener('click', () => { clearWins(); build(); });
    el.querySelector('.copy').addEventListener('click', (e) => copy(e.currentTarget));
    return el;
  }

  function reportText() {
    const r = REPORT;
    return [`${r.title} · ${PERIOD} (versión demo)`, '', r.lead, '', 'Hallazgos clave', ...r.findings.map(([b, t]) => `- ${b} ${t}`), '',
      'Riesgos y alertas', ...r.risks.map(([b, t]) => `- ${b}: ${t}`), '', 'Recomendaciones', ...r.actions.map((a, i) => `${i + 1}. ${a}`), '',
      'Próximos pasos', ...r.next.map(([a, w, d]) => `- ${a} · ${w} · ${d}`)].join('\n');
  }
  async function copy(btn) {
    try { await navigator.clipboard.writeText(reportText()); btn.textContent = '✓ Copiado'; } catch (e) { btn.textContent = 'No se pudo copiar'; }
    timers.push(setTimeout(() => { btn.textContent = '⧉ Copiar texto'; }, 1800));
  }

  function build() {
    const grid = document.createElement('div');
    grid.className = 'kpi-grid';
    KPIS.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: 250 + i * 130 })));
    makeWin('w-kpi', `<div><h2>Indicadores clave</h2><p>${PERIOD} · Dr. Simi</p></div><span class="badge">Versión demo</span>`, grid, 0);
    makeWin('w-reg', '<div><h2>Ventas por región</h2><p>Millones de pesos · variación mensual</p></div>', regionChart(), 150);
    makeWin('w-rep', `<div><h2>${REPORT.title}</h2><p>Panorama, riesgos y próximos pasos</p></div>`, reportNode(), 300);
  }
  const clearWins = () => { wins.forEach((w) => w.remove()); wins = []; };

  function open() {
    if (isOpen) return;
    isOpen = true;
    build();
    simi.expr('feliz', 1.5);
    onLayout('side');
    timers.push(setTimeout(() => simi.say('[feliz] Aquí tienes el resumen de octubre. Todo va en positivo.', () => simi.expr('neutro')), 700));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    timers.forEach(clearTimeout); timers = [];
    simi.stop(); simi.expr('neutro');
    clearWins();
    onLayout('center');
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}
