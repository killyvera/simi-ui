// map-datos-card.js: tarjeta de ventas sobre el mapa. Muestra lo que contestó una pregunta de ventas por voz, venga del atajo SQL
// (voice-datos.js → datosATarjeta) o de n8n (SIMIBOT-UI → netlify/functions/lib/tarjeta-core.mjs): el formato es el mismo.
// Vive en #globe, arriba a la izquierda bajo la ruta del mapa; ✕ la cierra y la siguiente pregunta la reemplaza.
//   cargando(pregunta) → muestra "Consultando…" y devuelve un turno; mostrar(t, turno) pinta la tarjeta si el turno sigue
//   vigente (una respuesta vieja nunca pisa a una nueva); cerrar().
import { formatMoney, moneyHtml } from './money.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const importe = (x) => (x && Number.isFinite(x.valor) ? moneyHtml(formatMoney(x.valor, x.moneda || 'MXN')) : '—');

let el = null;
let turno = 0;

function montar() {
  const globe = document.getElementById('globe');
  if (!globe) return null;
  if (el) { if (!globe.contains(el)) globe.appendChild(el); return el; }
  el = document.createElement('section');
  el.className = 'datos-card';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Respuesta de ventas');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  el.addEventListener('click', (e) => { if (e.target.closest('.datos-x')) cerrar(); });
  globe.appendChild(el);
  return el;
}

const marco = (cuerpo, { titulo = '', periodo = '', kicker = 'Ventas' } = {}) => `
  <header>
    <div><span class="datos-kicker">${esc(kicker)}</span><h3>${esc(titulo)}</h3>${periodo ? `<small>${esc(periodo)}</small>` : ''}</div>
    <button type="button" class="datos-x" aria-label="Cerrar la respuesta" title="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>
  </header>${cuerpo}`;

/** "Consultando…" con lo que se preguntó. Devuelve el turno que mostrar() debe traer. */
export function cargando(pregunta, { lento = false } = {}) {
  const c = montar();
  turno += 1;
  if (!c) return turno;
  c.dataset.estado = 'cargando';
  c.innerHTML = marco(`<p class="datos-pregunta">«${esc(pregunta)}»</p>
    <p class="datos-espera"><span class="datos-pulso" aria-hidden="true"></span>${lento ? 'Consultando a Simi… puede tardar unos segundos' : 'Consultando…'}</p>`, { titulo: 'Consultando' });
  c.hidden = false;
  return turno;
}

/** Pinta la tarjeta t (formato de tarjeta-core.mjs). Con un turno viejo no hace nada. */
export function mostrar(t, suTurno = turno) {
  if (suTurno !== turno || !t) return false;
  const c = montar();
  if (!c) return false;
  c.dataset.estado = t.ok === false ? 'error' : 'listo';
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
  c.innerHTML = marco(partes.join(''), { titulo: t.titulo || 'Respuesta', periodo: t.periodo, kicker: fuente });
  c.hidden = false;
  return true;
}

export function cerrar() {
  turno += 1;   // lo que siga en camino ya no se pinta
  if (el) { el.hidden = true; el.innerHTML = ''; }
}
