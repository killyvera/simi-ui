// datos-tarjeta-html.js: el HTML de la tarjeta de ventas, sin tocar el DOM. Lo usan map-datos-card.js (la tarjeta sobre el mapa
// de la pantalla) y el celular del control remoto, así la tarjeta se ve igual en los dos lados.
//   tarjetaHtml(t) → la tarjeta lista (formato de tarjeta-core.mjs); cargandoHtml(pregunta, { lento }) → "Consultando…".
import { formatMoney, moneyHtml } from './money.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const importe = (x) => (x && Number.isFinite(x.valor) ? moneyHtml(formatMoney(x.valor, x.moneda || 'MXN')) : '—');

const marco = (cuerpo, { titulo = '', periodo = '', kicker = 'Ventas' } = {}) => `
  <header>
    <div><span class="datos-kicker">${esc(kicker)}</span><h3>${esc(titulo)}</h3>${periodo ? `<small>${esc(periodo)}</small>` : ''}</div>
    <button type="button" class="datos-x" aria-label="Cerrar la respuesta" title="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>
  </header>${cuerpo}`;

/** "Consultando…" con lo que se preguntó. */
export function cargandoHtml(pregunta, { lento = false } = {}) {
  return marco(`<p class="datos-pregunta">«${esc(pregunta)}»</p>
    <p class="datos-espera"><span class="datos-pulso" aria-hidden="true"></span>${lento ? 'Consultando a Simi… puede tardar unos segundos' : 'Consultando…'}</p>`, { titulo: 'Consultando' });
}

/** La tarjeta t (formato de tarjeta-core.mjs) como HTML. */
export function tarjetaHtml(t) {
  const partes = [];
  if (t.cifra) {
    partes.push(`<div class="datos-cifra"><small>${esc(t.cifra.etiqueta || 'Venta')}</small><strong>${importe(t.cifra)}</strong></div>`);
  }
  if (t.secundarias?.length) {
    partes.push(`<dl class="datos-sec">${t.secundarias.map((s) => `<div><dt>${esc(s.etiqueta)}</dt><dd>${importe(s)}</dd></div>`).join('')}</dl>`);
  }
  if (t.tabla?.filas?.length) {
    const { columnas, filas, total } = t.tabla;
    partes.push(`<div class="datos-tabla"><table><thead><tr>${columnas.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${filas.map((f) => `<tr>${f.map((v) => `<td${/\$|\d,\d{3}/.test(v) ? ' class="num"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${total > filas.length ? `<small>Los primeros ${filas.length} de ${total}.</small>` : ''}</div>`);
  }
  if (t.nota) partes.push(`<p class="datos-nota">${esc(t.nota)}</p>`);
  if (!t.cifra && !t.tabla?.filas?.length) partes.push(`<p class="datos-texto">${esc(t.texto || t.voz || '')}</p>`);
  if (t.chart && /^https:\/\//.test(t.chart)) partes.push(`<img class="datos-chart" src="${esc(t.chart)}" alt="Gráfica de ${esc(t.titulo)}" loading="lazy">`);
  const fuente = t.fuente === 'sql' ? 'Ventas · directo' : t.fuente === 'n8n' ? 'Ventas · Simi' : 'Ventas';
  return marco(partes.join(''), { titulo: t.titulo || 'Respuesta', periodo: t.periodo, kicker: fuente });
}
