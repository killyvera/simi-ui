// exe-legend.js: leyenda del modo ExE abajo a la izquierda, con la pieza de la leyenda de cumplimiento (cl-card):
// la matriz de viralidad 5×5 (Probabilidad × Importancia), los 4 niveles de color y la escala Mín · Prom · Máx del corte.
import { RISK_MATRIX, RISK_LABELS, PROB_LABELS, IMP_LABELS, riskColor, formatScaleLine } from './exe-virality.js';

export function createExeLegend() {
  const el = document.createElement('aside');
  el.className = 'cump-legend exe-legend';
  el.setAttribute('aria-label', 'Leyenda de viralidad ExE');
  // filas de arriba hacia abajo: Constante (4) … Improbable (0), como la mini matriz del legado
  const cells = [4, 3, 2, 1, 0].map((p) => RISK_MATRIX[p].map((risk, i) =>
    `<i style="--c:${riskColor(risk)}" title="${PROB_LABELS[p]} · ${IMP_LABELS[i]}"></i>`).join('')).join('');
  el.innerHTML = `
    <div class="cl-card">
      <span class="cl-sheen" aria-hidden="true"></span>
      <header><div><span class="cl-kicker">ExE · Viralidad</span><h4>Casos por estado</h4></div></header>
      <div class="exe-mx">
        <span class="exe-mx-y" aria-hidden="true">Probabilidad</span>
        <div class="exe-mx-grid" role="img" aria-label="Matriz de probabilidad por importancia">${cells}</div>
        <span class="exe-mx-x" aria-hidden="true">Importancia</span>
      </div>
      <ul class="exe-mx-levels">${RISK_LABELS.map((l, i) => `<li><i style="--c:${riskColor(i)}" aria-hidden="true"></i>${l}</li>`).join('')}</ul>
      <div class="exe-heatbar" hidden><i aria-hidden="true"></i><p><span>Menos casos</span><span>Más casos</span></p></div>
      <p class="cl-status"></p>
    </div>`;
  const status = el.querySelector('.cl-status');
  const h4 = el.querySelector('h4');
  return {
    el,
    show(on) { el.classList.toggle('on', on); },
    setTitle(text) { h4.textContent = text; },
    /** 'matriz' (polígonos y círculos) o 'calor' (barra de densidad en lugar de la matriz). */
    setMode(mode) {
      const heat = mode === 'calor';
      el.querySelector('.exe-mx').hidden = heat;
      el.querySelector('.exe-mx-levels').hidden = heat;
      el.querySelector('.exe-heatbar').hidden = !heat;
    },
    setScale(scale) { status.textContent = formatScaleLine(scale); },
    setStatus(text) { status.textContent = text; },
  };
}
