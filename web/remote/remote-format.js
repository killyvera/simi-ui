// Formato del indicador para el celular. Módulo puro (sin DOM): lo usan remote.js y las pruebas.
import { formatMoney } from '../money.js';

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
