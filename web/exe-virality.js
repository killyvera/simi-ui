// exe-virality.js: matriz 5×5 Probabilidad × Importancia → color de viralidad de ExE diagnósticos.
// Porte de exeVirality.js de Digital Room: misma clasificación (quintil por rango + % del total, adaptativo con más de 40
// entidades). La matriz guarda el índice del color (0 verde … 3 rojo); el color sale del token --data-exe-risk-N.
import { token } from './theme-tokens.js';

// filas: Probabilidad 0 (Improbable) … 4 (Constante); columnas: Importancia 0 (Muy baja) … 4 (Muy alta)
export const RISK_MATRIX = [
  [0, 0, 0, 1, 2],
  [0, 0, 1, 1, 2],
  [0, 1, 1, 2, 3],
  [0, 1, 2, 3, 3],
  [2, 2, 3, 3, 3],
];
export const PROB_LABELS = ['Improbable', 'Posible', 'Ocasional', 'Moderado', 'Constante'];
export const IMP_LABELS = ['Muy baja', 'Baja', 'Media', 'Alta', 'Muy alta'];
export const RISK_LABELS = ['Baja', 'Media', 'Alta', 'Muy alta'];

const clamp4 = (n) => Math.max(0, Math.min(4, n | 0));

/** Índice de color (0-3) de una celda. */
export const riskIndex = (prob, imp) => RISK_MATRIX[clamp4(prob)][clamp4(imp)];

/** Color de una celda: var(--data-exe-risk-N) para CSS; con `resolved` el valor real (Mapbox no lee variables CSS). */
export function riskColor(index, resolved = false) {
  const name = '--data-exe-risk-' + Math.max(0, Math.min(3, index | 0));
  return resolved ? token(name) : `var(${name})`;
}

export function computeScale(rows, valueKey) {
  const values = (rows || []).map((r) => Number(r[valueKey] ?? 0));
  if (!values.length) return { min: 0, max: 0, avg: 0, total: 0, count: 0 };
  let min = values[0], max = values[0], sum = 0;
  for (const v of values) { if (v < min) min = v; if (v > max) max = v; sum += v; }
  return { min, max, avg: sum / values.length, total: sum, count: values.length };
}

/** Importancia por % de participación: absoluta con pocas entidades (país), relativa a la cuota justa 100/n con más de 40. */
export function shareToLevel(pct, entityCount) {
  const n = entityCount || 0;
  if (n > 40) {
    const fair = 100 / n;
    if (pct < fair * 0.5) return 0;
    if (pct < fair) return 1;
    if (pct < fair * 2) return 2;
    if (pct < fair * 4) return 3;
    return 4;
  }
  if (pct < 1) return 0;
  if (pct < 2.5) return 1;
  if (pct < 5) return 2;
  if (pct < 10) return 3;
  return 4;
}

/**
 * Anota cada fila con `_viralidad` { nombre, casos, pctDelTotal, pctProb, probLevel, impLevel, probLabel, impLabel, risk, scale,
 * classification }. Probabilidad = quintil por rango entre entidades; Importancia = % del total (shareToLevel).
 */
export function annotateEntities(rows, valueKey = 'casos', nameKey = 'estadoinegi') {
  if (!rows || !rows.length) return [];
  const scale = computeScale(rows, valueKey);
  const sorted = rows.map((r) => Number(r[valueKey] ?? 0)).sort((a, b) => a - b);
  const n = sorted.length;
  const bound = (v, strict) => {
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (strict ? sorted[mid] < v : sorted[mid] <= v) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const percentileFor = (v) => {
    if (n <= 1) return 0.5;
    const below = bound(v, true);
    const equal = bound(v, false) - below;
    return (below + Math.max(0, equal - 1) / 2) / (n - 1);
  };
  return rows.map((r) => {
    const casos = Number(r[valueKey] ?? 0);
    const pctDelTotal = scale.total > 0 ? (casos / scale.total) * 100 : 0;
    const percentile = percentileFor(casos);
    const probLevel = Math.min(4, Math.floor(percentile * 5));
    const impLevel = shareToLevel(pctDelTotal, n);
    return {
      ...r,
      _viralidad: {
        nombre: r[nameKey], casos, pctDelTotal, pctProb: percentile * 100, probLevel, impLevel,
        probLabel: PROB_LABELS[probLevel], impLabel: IMP_LABELS[impLevel], risk: riskIndex(probLevel, impLevel), scale,
        classification: n > 40 ? 'local-quantile-share-adaptive' : 'national-quantile-share',
      },
    };
  });
}

/** "Mín 12 · Prom 340 · Máx 9,876" (enteros, para no confundir el punto decimal con miles). */
export function formatScaleLine(scale) {
  if (!scale || !scale.count) return '';
  const f = (v) => Math.round(Number(v) || 0).toLocaleString('es-MX');
  return `Mín ${f(scale.min)} · Prom ${f(scale.avg)} · Máx ${f(scale.max)}`;
}
