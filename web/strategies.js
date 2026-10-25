// strategies.js: estrategias sugeridas en pila (panel de report-panel.js). Cada carta cruza los datos reales de unidades y entidades
// y separa el "dato" de la "sugerencia". Ver report-sections.js.
import { createReportPanel } from './report-panel.js';
import { ESTRATEGIAS } from './report-sections.js';

export function createStrategies(simi, { onLayout = () => {} } = {}) {
  return createReportPanel(simi, {
    label: 'Estrategias',
    intro: '[feliz] Estas son las estrategias que salen de los datos: unidades cerca de la meta, dónde se concentra la brecha y qué territorio atender primero.',
    sections: ESTRATEGIAS,
    onLayout,
  });
}
