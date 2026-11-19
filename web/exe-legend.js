// exe-legend.js: leyenda del modo ExE abajo a la izquierda, con la pieza de la leyenda de cumplimiento (cl-card):
// una tira con los 4 niveles de viralidad (Baja · Media · Alta · Muy alta) y la escala Mín · Prom · Máx del corte.
// En el mapa de calor la tira cambia por la barra de densidad.
import { RISK_LABELS, riskColor, formatScaleLine } from './exe-virality.js';

export function createExeLegend() {
  const el = document.createElement('aside');
  el.className = 'cump-legend exe-legend';
  el.setAttribute('aria-label', 'Leyenda de viralidad ExE');
  el.innerHTML = `
    <div class="cl-card">
      <span class="cl-sheen" aria-hidden="true"></span>
      <header><div><span class="cl-kicker">ExE · Viralidad</span><h4>Casos por estado</h4></div></header>
      <ul class="exe-strip" aria-label="Niveles de viralidad">${RISK_LABELS.map((l, i) => `<li style="--c:${riskColor(i)}">${l}</li>`).join('')}</ul>
      <div class="exe-heatbar" hidden><i aria-hidden="true"></i><p><span>Menos casos</span><span>Más casos</span></p></div>
      <p class="cl-status"></p>
    </div>`;
  const status = el.querySelector('.cl-status');
  const h4 = el.querySelector('h4');
  return {
    el,
    show(on) { el.classList.toggle('on', on); },
    setTitle(text) { h4.textContent = text; },
    /** 'matriz' (polígonos y círculos: la tira de niveles) o 'calor' (barra de densidad). */
    setMode(mode) {
      const heat = mode === 'calor';
      el.querySelector('.exe-strip').hidden = heat;
      el.querySelector('.exe-heatbar').hidden = !heat;
    },
    setScale(scale) { status.textContent = formatScaleLine(scale); },
    setStatus(text) { status.textContent = text; },
  };
}
