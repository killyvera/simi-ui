// Formato del indicador para el celular. Módulo puro (sin DOM): lo usan remote.js y las pruebas.
import { formatMoney } from '../money.js';
import { tarjetaHtml, cargandoHtml } from '../datos-tarjeta-html.js';

const DASH = '—';
const MINUS = '−';
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const money = (v, cur, sign) => formatMoney(v, cur || 'MXN', { compact: true, sign });

// Igual que pctRatio de map-entidades.js: razón a porcentaje con un decimal, formato es-MX ("96.6%").
function pct(v, sign) {
  const n = num(v);
  if (n == null) return DASH;
  const body = Math.abs(n * 100).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const rounded = Math.round(Math.abs(n) * 1000) !== 0;
  return `${n < 0 && rounded ? MINUS : sign && n > 0 ? '+' : ''}${body}%`;
}

/** Cadenas listas para mostrar a partir del payload 'indicator'. gap = projected - goal (el celular lo calcula). */
export function formatIndicator(ind) {
  const i = ind || {};
  const projected = num(i.projected);
  const goal = num(i.goal);
  return {
    title: i.title || '',
    projected: money(projected, i.currency, false) || DASH,
    goal: money(goal, i.currency, false) || DASH,
    cumpPct: pct(i.cump, false),
    gap: projected == null || goal == null ? DASH : money(projected - goal, i.currency, true) || DASH,
    vsPrev: pct(i.vsPrev, true),
  };
}

/** Qué parte de la tarjeta del indicador se ve: el aviso de vacío, el cuerpo o la nota de ExE (una sola a la vez). */
export function kpiView({ exe, hasIndicator }) {
  if (exe) return { empty: false, body: false, exeNote: true };
  return { empty: !hasIndicator, body: !!hasIndicator, exeNote: false };
}

// ---- tarjeta de la consulta (mensaje 'tarjeta' de la pantalla) ----
// Vigencia: solo vale la tarjeta del último query enviado (ref). Una tarjeta vieja que llega tarde no pisa a la actual.
// anuncio: lo único que lee la zona aria-live (no se vuelve a leer la tabla entera).
export const TARJETA_VACIA = Object.freeze({ ref: null, estado: 'vacia', html: '', anuncio: '' });

/** Estado nuevo de la zona de tarjeta al llegar `msg` ({ ref, estado, pregunta?, lento?, tarjeta? }).
 *  ultimoRef = id del último query enviado desde este celular; null (recién recargado) adopta el de la pantalla. */
export function aplicarTarjeta(estadoActual, msg, ultimoRef) {
  const actual = estadoActual || TARJETA_VACIA;
  if (!msg || typeof msg.ref !== 'string') return actual;
  if (ultimoRef != null && msg.ref !== ultimoRef) return actual;
  if (msg.estado === 'cargando') {
    return { ref: msg.ref, estado: 'cargando', html: cargandoHtml(msg.pregunta || '', { lento: !!msg.lento }), anuncio: 'Consultando…' };
  }
  if (msg.estado === 'lista' && msg.tarjeta && typeof msg.tarjeta === 'object') {
    return { ref: msg.ref, estado: 'lista', html: tarjetaHtml(msg.tarjeta), anuncio: msg.tarjeta.titulo || 'Respuesta' };
  }
  return actual;
}

/** La consulta `ref` terminó (exec done/error o sin respuesta): si seguía en "Consultando…" y no llegó tarjeta, la zona se vacía. */
export function terminarConsulta(estadoActual, ref) {
  const actual = estadoActual || TARJETA_VACIA;
  return actual.estado === 'cargando' && actual.ref === ref ? TARJETA_VACIA : actual;
}
