// viz.js: componentes de datos reutilizables (tarjeta de cifra, anillo, barras, Pareto, cuadrante, tabla, medidor, nota).
// Reciben datos del contrato (report-data.js): el TEXTO final ya viene formateado y las animaciones solo llegan a el.
// Cada pieza usa class="vz-…" y se anima por tiempos con --d; las animaciones arrancan cuando la tarjeta se renderiza.
import { NA } from './report-data.js';
import { moneyHtml } from './money.js';

const NS = 'http://www.w3.org/2000/svg';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Tonos de las graficas desde tokens.css. Son referencias var(--x), no valores: el estilo en linea que las usa (--tone, stroke,
// background) se repinta solo al cambiar de tema o de modo. Solo sirven en CSS (no en canvas ni en calculos de color).
export function tone() {
  return { good: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--info)', mute: 'var(--ink-muted)' };
}

function node(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
function svg(tag, attrs = {}) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

/** El numero sube de 0 a v con el mismo formateador del contrato; al terminar muestra exactamente format(v). */
export function countTo(target, v, format, { ms = 1000, delay = 0 } = {}) {
  if (v == null || !Number.isFinite(v)) { target.textContent = NA; return; }
  // moneyHtml escapa y, si la cifra es dinero, pinta su codigo (MXN, USD...) chico y tenue
  const paint = (x) => { target.innerHTML = moneyHtml(format(x)); };
  if (REDUCED.matches || ms <= 0) { paint(v); return; }
  paint(0);
  setTimeout(() => {
    const t0 = performance.now();
    const step = (now) => {
      if (!target.isConnected) return;
      const k = Math.min(1, (now - t0) / ms);
      paint(k >= 1 ? v : v * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, delay);
}

/** Cifra: etiqueta, valor que cuenta, nota y barra opcional de avance. */
export function tile({ label, icon, v, format, text, sub, tone: toneName = 'info', bar = null, delay = 0 }) {
  const t = node('article', 'vz-tile beat');
  t.style.setProperty('--d', delay + 'ms');
  t.style.setProperty('--tone', tone()[toneName] || toneName);
  t.innerHTML = `<div class="vz-top">${icon ? `<i class="ti ti-${icon}" aria-hidden="true"></i>` : ''}<span>${esc(label)}</span></div>
    <div class="vz-val" aria-label="${esc(label)}: ${esc(text)}">${esc(v == null ? NA : '')}</div>
    <div class="vz-sub">${esc(sub || '')}</div>${bar ? '<span class="vz-meter" aria-hidden="true"><i></i><b></b></span>' : ''}`;
  const val = t.querySelector('.vz-val');
  if (v == null) val.textContent = NA;
  else countTo(val, v, format, { delay: delay + 200 });
  if (bar) {
    const m = t.querySelector('.vz-meter');
    m.style.setProperty('--w', clamp(bar.ratio / (bar.max || 1.1), 0, 1) * 100 + '%');
    m.style.setProperty('--mk', (1 / (bar.max || 1.1)) * 100 + '%');
    m.style.setProperty('--c', bar.color || 'var(--tone)');
  }
  return t;
}

/** Medidor semicircular: avance contra una referencia (por defecto 100 %). */
export function gauge({ ratio, text, format, label, color = tone().info, max = 1.2, delay = 0 }) {
  const g = node('div', 'vz-gauge beat');
  g.style.setProperty('--d', delay + 'ms');
  const R = 42, cx = 50, cy = 50;
  const arc = `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`;
  const s = svg('svg', { viewBox: '0 0 100 58', class: 'vz-gauge-svg', role: 'img', 'aria-label': `${label}: ${text}` });
  s.appendChild(svg('path', { d: arc, class: 'vz-g-track', pathLength: 1 }));
  const val = svg('path', { d: arc, class: 'vz-g-val', pathLength: 1 });
  val.style.setProperty('--to', ratio == null ? 0 : clamp(ratio / max, 0, 1));
  val.style.stroke = color;
  s.appendChild(val);
  const a = Math.PI * (1 - 1 / max);   // marca de la referencia (100 %)
  const x1 = cx + (R - 6) * Math.cos(a), y1 = cy - (R - 6) * Math.sin(a), x2 = cx + (R + 6) * Math.cos(a), y2 = cy - (R + 6) * Math.sin(a);
  s.appendChild(svg('line', { x1, y1, x2, y2, class: 'vz-g-mark' }));
  g.appendChild(s);
  const c = node('div', 'vz-g-c', `<b></b><small>${esc(label)}</small>`);
  g.appendChild(c);
  if (ratio == null) c.querySelector('b').textContent = NA; else countTo(c.querySelector('b'), ratio, format, { delay: delay + 300, ms: 1200 });
  return g;
}

/** Anillo de partes con leyenda tocable (una parte resalta al tocar su fila). segments: [{label, n, text, share, color}] */
export function donut({ segments, center, delay = 0 }) {
  const wrap = node('div', 'vz-donut');
  const total = segments.reduce((s, p) => s + p.n, 0);
  const box = node('div', 'vz-ring beat');
  box.style.setProperty('--d', delay + 'ms');
  const s = svg('svg', { viewBox: '0 0 42 42', class: 'vz-ring-svg', role: 'img', 'aria-label': center ? `${center.label}: ${center.text}` : 'Distribución' });
  const circ = 2 * Math.PI * 15.2;
  let off = 0;
  segments.forEach((p, i) => {
    if (!p.n || !total) return;
    const len = Math.max(0.01, (p.n / total) * circ - 0.5);
    const c = svg('circle', { cx: 21, cy: 21, r: 15.2, fill: 'none', 'stroke-width': 4.4, class: 'vz-seg', 'data-i': i });
    c.style.stroke = p.color;
    c.style.strokeDashoffset = String(-off);
    c.style.setProperty('--len', len.toFixed(3));
    c.style.setProperty('--circ', circ.toFixed(3));
    c.style.setProperty('--d', delay + 250 + i * 140 + 'ms');
    s.appendChild(c);
    off += (p.n / total) * circ;
  });
  box.appendChild(s);
  if (center) box.appendChild(node('div', 'vz-ring-c', `<b>${esc(center.text)}</b><small>${esc(center.label)}</small>`));
  const leg = node('div', 'vz-legend');
  segments.forEach((p, i) => {
    const b = node('button', 'vz-leg beat', `<i style="background:${p.color}"></i><span class="vz-leg-n">${esc(p.label)}</span><b>${esc(p.text)}</b><small>${esc(p.share || '')}</small>`);
    b.type = 'button';
    b.style.setProperty('--d', delay + 400 + i * 110 + 'ms');
    b.addEventListener('click', () => {
      const on = wrap.dataset.hl === String(i);
      if (on) delete wrap.dataset.hl; else wrap.dataset.hl = String(i);
      leg.querySelectorAll('.vz-leg').forEach((x, j) => x.classList.toggle('on', !on && j === i));
    });
    leg.appendChild(b);
  });
  wrap.append(box, leg);
  const outer = node('div', 'vz-dwrap');
  outer.appendChild(wrap);
  return outer;
}

/** Barras horizontales. rows: [{label, ratio, text, sub, color}]; ratio se dibuja contra scaleMax; mark = valor de referencia. */
export function bars({ rows, scaleMax = 1.1, mark = null, delay = 0, gap = false }) {
  const w = node('div', 'vz-bars' + (gap ? ' gap' : ''));
  rows.forEach((r, i) => {
    if (r.sep) { w.appendChild(node('div', 'vz-sep beat', esc(r.sep))); return; }
    const row = node('div', 'vz-row beat', `<span class="vz-rl" title="${esc(r.label)}">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span>
      <span class="vz-track"><i></i>${mark != null ? '<u></u>' : ''}</span><b class="vz-rv">${esc(r.text)}</b>`);
    row.style.setProperty('--d', delay + i * 110 + 'ms');
    const fill = row.querySelector('.vz-track i');
    fill.style.setProperty('--w', clamp((r.ratio ?? 0) / scaleMax, 0, 1) * 100 + '%');
    fill.style.background = r.color || tone().info;
    if (mark != null) row.querySelector('.vz-track u').style.left = clamp(mark / scaleMax, 0, 1) * 100 + '%';
    w.appendChild(row);
  });
  return w;
}

/** Curva acumulada (Pareto): points [{k, share}] con k = unidades y share 0..1; marks resalta puntos con texto. */
export function pareto({ points, n, marks = [], delay = 0, xLabel = '', yLabel = '' }) {
  const W = 260, H = 112, L = 26, B = 22, T = 8, Rg = 8;
  const px = (k) => L + (k / n) * (W - L - Rg);
  const py = (v) => H - B - v * (H - B - T);
  const wrap = node('div', 'vz-pareto beat');
  wrap.style.setProperty('--d', delay + 'ms');
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vz-pareto-svg', role: 'img', 'aria-label': `${yLabel} acumulado por ${xLabel}` });
  for (const g of [0, 0.5, 1]) {
    s.appendChild(svg('line', { x1: L, x2: W - Rg, y1: py(g), y2: py(g), class: 'vz-grid' }));
    const t = svg('text', { x: L - 4, y: py(g) + 2.6, class: 'vz-axis', 'text-anchor': 'end' });
    t.textContent = Math.round(g * 100) + '%';
    s.appendChild(t);
  }
  const d = points.map((p, i) => (i ? 'L' : 'M') + px(p.k).toFixed(1) + ' ' + py(p.share).toFixed(1)).join(' ');
  const last = points[points.length - 1];
  s.appendChild(svg('path', { d: `${d} L${px(last.k).toFixed(1)} ${py(0)} L${px(points[0].k).toFixed(1)} ${py(0)} Z`, class: 'vz-p-area' }));
  s.appendChild(svg('path', { d, class: 'vz-p-line', pathLength: 1 }));
  marks.forEach((m, i) => {
    const g = svg('g', { class: 'vz-p-mark' });
    g.style.setProperty('--d', delay + 900 + i * 200 + 'ms');
    g.appendChild(svg('line', { x1: px(m.k), x2: px(m.k), y1: py(m.share), y2: py(0), class: 'vz-p-drop' }));
    g.appendChild(svg('circle', { cx: px(m.k), cy: py(m.share), r: 2.8 }));
    const t = svg('text', { x: clamp(px(m.k), L + 14, W - 22), y: py(m.share) - 5, class: 'vz-p-t', 'text-anchor': 'middle' });
    t.textContent = m.text;
    g.appendChild(t);
    s.appendChild(g);
  });
  const x0 = svg('text', { x: L, y: H - 8, class: 'vz-axis' });
  x0.textContent = '0';
  const x1 = svg('text', { x: W - Rg, y: H - 8, class: 'vz-axis', 'text-anchor': 'end' });
  x1.textContent = `${xLabel}: ${n.toLocaleString('es-MX')}`;
  s.append(x0, x1);
  wrap.appendChild(s);
  return wrap;
}

/** Cuadrante 2x2. cells en orden [arriba-izq, arriba-der, abajo-izq, abajo-der]: {v, format, label, sub, tone}. */
export function quad({ cells, xLabel, yLabel, delay = 0 }) {
  const w = node('div', 'vz-quad');
  w.innerHTML = `<span class="vz-qy">${esc(yLabel)}</span><div class="vz-qg"></div><span class="vz-qx">${esc(xLabel)}</span>`;
  const g = w.querySelector('.vz-qg');
  cells.forEach((c, i) => {
    const cell = node('div', 'vz-qc beat', `<b></b><span>${esc(c.label)}</span><small>${esc(c.sub || '')}</small>`);
    cell.style.setProperty('--d', delay + i * 160 + 'ms');
    cell.style.setProperty('--tone', tone()[c.tone] || c.tone || tone().info);
    countTo(cell.querySelector('b'), c.v, c.format, { delay: delay + i * 160 + 200 });
    g.appendChild(cell);
  });
  return w;
}

/** Tabla compacta. cols: [{key, label, align}], rows: [{key: texto}] (texto ya formateado). */
export function table({ cols, rows, delay = 0 }) {
  const fixed = cols.some((c) => c.w);
  const t = node('table', 'vz-table' + (fixed ? ' fixed' : ''));
  t.innerHTML = `${fixed ? `<colgroup>${cols.map((c) => `<col style="width:${c.w || 'auto'}">`).join('')}</colgroup>` : ''}<thead><tr>${cols.map((c) => `<th class="${c.align || ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody>`;
  const tb = t.querySelector('tbody');
  rows.forEach((r, i) => {
    const tr = node('tr', 'beat', cols.map((c) => `<td class="${c.align || ''}${c.wrap ? ' wrap' : ''}${c.cls ? ' ' + c.cls(r) : ''}">${esc(r[c.key])}${c.sub ? `<small>${esc(r[c.sub])}</small>` : ''}</td>`).join(''));
    tr.style.setProperty('--d', delay + i * 100 + 'ms');
    tb.appendChild(tr);
  });
  return t;
}

/** Nota con etiqueta: 'dato' (hecho, con su fuente), 'idea' (sugerencia) o 'alerta'. */
export function callout({ kind = 'dato', title, text, delay = 0 }) {
  const icon = { dato: 'database', idea: 'bulb', alerta: 'alert-triangle' }[kind] || 'info-circle';
  const n = node('p', `vz-note ${kind} beat`, `<i class="ti ti-${icon}" aria-hidden="true"></i><span>${title ? `<b>${esc(title)}</b> ` : ''}${esc(text)}</span>`);
  n.style.setProperty('--d', delay + 'ms');
  return n;
}

/** Lista de pasos / hallazgos con nivel opcional. items: [{title, text, level}] */
export function list({ items, delay = 0, numbered = false }) {
  const ul = node(numbered ? 'ol' : 'ul', 'vz-list' + (numbered ? ' num' : ''));
  items.forEach((it, i) => {
    const li = node('li', 'beat', `${it.level ? `<span class="vz-lvl ${it.level.toLowerCase()}">${esc(it.level)}</span>` : ''}<b>${esc(it.title)}</b>${it.text ? `<span>${esc(it.text)}</span>` : ''}`);
    li.style.setProperty('--d', delay + i * 130 + 'ms');
    ul.appendChild(li);
  });
  return ul;
}
