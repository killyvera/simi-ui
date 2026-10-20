// kpi.js: tarjetas de KPI animadas (numero que cuenta, grafica que se dibuja) y respuestas de la demo de KPI.
import { KPIS, REGIONS, PERIOD, fmt, fmtDelta, isGood } from './kpi-data.js';

const NS = 'http://www.w3.org/2000/svg';

export function sparkline(series, w = 120, h = 36) {
  const min = Math.min(...series), max = Math.max(...series), pad = 3;
  const pts = series.map((v, i) => [pad + (i / (series.length - 1)) * (w - 2 * pad), h - pad - ((v - min) / (max - min || 1)) * (h - 2 * pad)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('class', 'spark');
  svg.innerHTML = `<path class="area" d="${d} L${pts[pts.length - 1][0]} ${h} L${pts[0][0]} ${h} Z"/><path class="line" d="${d}" pathLength="1"/><circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="2.6"/>`;
  return svg;
}

// el numero sube desde 0 con una curva suave
export function countUp(el, k, ms = 1100) {
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(k, k.value * e);
    if (p < 1) requestAnimationFrame(step);
  };
  el.textContent = fmt(k, 0);
  requestAnimationFrame(step);
}

export function kpiCard(k, { delay = 0 } = {}) {
  const el = document.createElement('article');
  el.className = 'kpi';
  el.style.setProperty('--d', delay + 'ms');
  el.innerHTML = `<div class="kpi-top"><span class="kpi-ic"><i class="${k.icon}" aria-hidden="true"></i></span><span class="kpi-lb">${k.label}</span></div>
    <div class="kpi-val">${fmt(k, 0)}</div>
    <div class="kpi-foot"><span class="delta ${isGood(k) ? 'good' : 'bad'}"><i class="ti ti-arrow-${k.delta > 0 ? 'up' : 'down'}-right" aria-hidden="true"></i> ${fmtDelta(k)}</span><span class="vs">vs. mes anterior</span></div>`;
  el.appendChild(sparkline(k.series));
  setTimeout(() => countUp(el.querySelector('.kpi-val'), k), delay + 150);
  return el;
}

// barras horizontales por region que crecen al aparecer
export function regionChart() {
  const el = document.createElement('div');
  el.className = 'regions';
  const max = REGIONS[0].v;
  el.innerHTML = '<div class="rg-title">Ventas por región · millones de pesos</div>' + REGIONS.map((r, i) =>
    `<div class="rg" style="--d:${i * 90}ms"><span class="rg-n">${r.name}</span><span class="rg-bar"><i style="--w:${(r.v / max) * 100}%"></i></span><span class="rg-v">$${r.v.toFixed(1)}<small>+${r.d}%</small></span></div>`).join('');
  return el;
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const KPI_CHIPS = ['¿Cómo van las ventas?', '¿Cuál es el NPS?', 'Tiempo de respuesta', 'Ventas por región', 'Dame todos los KPI'];

/** Respuesta de la demo: elige el KPI por palabras clave y devuelve texto (con [expresion]) y una tarjeta. */
export async function kpiRespond(history, q) {
  await new Promise((r) => setTimeout(r, 900 + Math.random() * 600));   // se siente como pensar
  const t = norm(q);
  if (/region|estado|mapa|donde|zona|cdmx|jalisco|leon|yucatan/.test(t)) {
    const top = REGIONS[0];
    return { reply: `[feliz] Las ventas por región: ${top.name} lidera con ${top.v} millones, y Yucatán crece más rápido, ${REGIONS[5].d} por ciento. Te lo muestro en una ventana.`, data: { title: 'Ventas por región', node: regionChart() } };
  }
  if (/todos|resumen|general|panorama|kpis?$|indicadores/.test(t)) {
    const grid = document.createElement('div');
    grid.className = 'kpi-grid';
    KPIS.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: i * 120 })));
    return { reply: `[feliz] Este es el panorama de ${PERIOD}: todo va en positivo. Los indicadores están en su ventana; para el reporte completo abre Resumen en el menú.`, data: { title: `Indicadores clave · ${PERIOD}`, node: grid } };
  }
  const hits = KPIS.filter((k) => k.words.some((w) => t.includes(w)));
  if (hits.length) {
    const grid = document.createElement('div');
    grid.className = hits.length > 1 ? 'kpi-grid' : 'kpi-grid one';
    hits.forEach((k, i) => grid.appendChild(kpiCard(k, { delay: i * 120 })));
    const k = hits[0];
    return { reply: `[${isGood(k) ? 'feliz' : 'pensativo'}] ${k.say}`, data: { title: hits.map((h) => h.label).join(' · '), node: grid } };
  }
  return { reply: '[pensativo] Ese KPI no está en la demo. Prueba con ventas, clientes, NPS, conversión, tiempo de respuesta, tickets o regiones.' };
}
