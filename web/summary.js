// summary.js: panel "Resumen" (version demo): KPIs animados, grafica por region y texto en formato reporte.
// Simi se hace a un lado (onLayout('side')) igual que con el chat; el panel entra por la derecha (abajo en vertical).
import { KPIS, PERIOD, REPORT } from './kpi-data.js';
import { kpiCard, regionChart } from './kpi.js';

export function createSummary(simi, { onLayout = () => {} } = {}) {
  const win = document.createElement('section');
  win.className = 'sumWin';
  document.body.appendChild(win);
  let isOpen = false, timers = [];

  const li = (items, i0) => items.map(([b, t], i) => `<li style="--d:${(i0 + i) * 70}ms"><b>${b}</b> ${t}</li>`).join('');

  function render() {
    win.innerHTML = `
      <header><div><h2>${REPORT.title}</h2><p>${PERIOD} · Dr. Simi</p></div>
        <span class="badge">Versión demo</span><button type="button" class="x" aria-label="Cerrar resumen">✕</button></header>
      <div class="body">
        <div class="kpi-grid"></div>
        <div class="reg"></div>
        <article class="report">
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
      </div>
      <div class="actions"><button type="button" class="replay">↻ Repetir animación</button><button type="button" class="copy">⧉ Copiar texto</button></div>`;
    const grid = win.querySelector('.kpi-grid');
    KPIS.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: 200 + i * 130 })));
    win.querySelector('.reg').appendChild(regionChart());
    win.querySelector('.x').addEventListener('click', close);
    win.querySelector('.replay').addEventListener('click', () => { render(); win.classList.add('open'); win.querySelector('.body').scrollTop = 0; });
    win.querySelector('.copy').addEventListener('click', copy);
  }

  function reportText() {
    const r = REPORT;
    return [`${r.title} · ${PERIOD} (versión demo)`, '', r.lead, '', 'Hallazgos clave', ...r.findings.map(([b, t]) => `- ${b} ${t}`), '',
      'Riesgos y alertas', ...r.risks.map(([b, t]) => `- ${b}: ${t}`), '', 'Recomendaciones', ...r.actions.map((a, i) => `${i + 1}. ${a}`), '',
      'Próximos pasos', ...r.next.map(([a, w, d]) => `- ${a} · ${w} · ${d}`)].join('\n');
  }
  async function copy() {
    const btn = win.querySelector('.copy');
    try { await navigator.clipboard.writeText(reportText()); btn.textContent = '✓ Copiado'; } catch (e) { btn.textContent = 'No se pudo copiar'; }
    timers.push(setTimeout(() => { btn.textContent = '⧉ Copiar texto'; }, 1800));
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    render();
    simi.expr('feliz', 1.5);
    onLayout('side');
    requestAnimationFrame(() => win.classList.add('open'));
    timers.push(setTimeout(() => simi.say('[feliz] Aquí tienes el resumen de octubre. Todo va en positivo.', () => simi.expr('neutro')), 700));
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    timers.forEach(clearTimeout); timers = [];
    simi.stop(); simi.expr('neutro');
    win.classList.remove('open');
    onLayout('center');
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (isOpen ? close() : open()), get isOpen() { return isOpen; } };
}
