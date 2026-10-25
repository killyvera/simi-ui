// summary.js: resumen ejecutivo en pila (panel de report-panel.js) con los datos reales de unidades y entidades.
//   izquierda  puntos planos y carta plana
//   arriba     iconos 3D a la izquierda (icon3d.js) y la carta activa con relieve
// El contenido sale del contrato de datos (report-data.js) y de los componentes de viz.js; ver report-sections.js.
import { createReportPanel } from './report-panel.js';
import { RESUMEN } from './report-sections.js';

export function createSummary(simi, { onLayout = () => {} } = {}) {
  return createReportPanel(simi, {
    label: 'Resumen ejecutivo',
    intro: '[feliz] Este es el resumen con los datos reales de las unidades. Desliza para avanzar, o sube para verlo en 3D.',
    sections: RESUMEN,
    onLayout,
  });
}
