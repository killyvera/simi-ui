// report-data.js: contrato de datos de Resumen, Estrategias y Chat. Todo numero que se pinta sale de aqui.
//
// Fuentes (las mismas del mapa, ya unidas desde Digital Room):
//   /map/paises-data.json     cifras OFICIALES por pais (farmacias, importe proyectado, meta, cumplimiento, crecimiento...)
//   /map/entidades.geojson    cifras OFICIALES por estado / region / departamento
//   /map/unidades.geojson     una fila por unidad (sucursal o franquicia)
//
// Reglas del contrato (la parte que no se negocia):
//   1. Cumplimiento de meta = importe proyectado / meta. El oficial (pais, entidad) viene de Digital Room y NO se recalcula.
//      El de unidades se calcula solo sobre unidades CON meta (meta > 0): suma de importe / suma de meta.
//      Por eso el de unidades puede diferir del oficial: el oficial cuenta el importe de unidades sin meta. Se dice siempre cual es cual.
//   2. Un dato ausente es null y se pinta "—"; nunca 0 ni un valor inventado. Si no hay dato, no se dibuja la grafica.
//   3. Las graficas reciben texto ya formateado (fmt.*) y solo animan hacia ese mismo texto: lo que se ve al final de la animacion
//      es exactamente lo que dice el contrato. Nada se redondea dos veces.
//   4. Las bandas son las del mapa (BANDS): >=105, 103, 100, 97 y <97 %. Una unidad cae en la primera que cumple.
//   5. Dinero: pesos mexicanos, chilenos o colombianos segun el pais; sin conversion. Desde un millon se muestra en M.
//      Todo importe lleva su codigo (MXN, CLP, COP): lo pone money.js, la gobernanza de moneda de toda la app.
//   6. Un porcentaje de unidades siempre dice su base ("de 10 211 con meta").
import { BANDS, bandOf } from './map-unidades.js';
import { getJson } from './assets.js';
import { formatMoney, currencyOf } from './money.js';

export const COUNTRIES = [
  { iso: 'MX', name: 'México', currency: 'MXN', level: 'Estado', levelPl: 'Estados' },
  { iso: 'CL', name: 'Chile', currency: 'CLP', level: 'Región', levelPl: 'Regiones' },
  { iso: 'CO', name: 'Colombia', currency: 'COP', level: 'Departamento', levelPl: 'Departamentos' },
];
export { BANDS };

export const NA = '—';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const nfs = {};
const nf = (d) => nfs[d] || (nfs[d] = new Intl.NumberFormat('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));

/** Unico lugar donde un numero se vuelve texto. */
export const fmt = {
  int: (v) => (isNum(v) ? nf(0).format(Math.round(v)) : NA),
  // dinero en la moneda del pais elegido (scope): compacto en M desde un millon, entero o con d decimales, o con signo
  money: (v) => formatMoney(isNum(v) ? v : null, currencyOf(scopeIso), { compact: true }) ?? NA,
  moneyFull: (v, d = 0) => formatMoney(isNum(v) ? v : null, currencyOf(scopeIso), { digits: d }) ?? NA,
  moneySigned: (v) => formatMoney(isNum(v) ? v : null, currencyOf(scopeIso), { sign: true }) ?? NA,
  pct: (v, d = 1) => (isNum(v) ? nf(d).format(v * 100) + '%' : NA),
  signedPct: (v, d = 1) => (isNum(v) ? (v > 0 ? '+' : '') + nf(d).format(v * 100) + '%' : NA),
  pp: (v, d = 1) => (isNum(v) ? (v > 0 ? '+' : '') + nf(d).format(v * 100) + ' pp' : NA),
  dec: (v, d = 1) => (isNum(v) ? nf(d).format(v) : NA),
};

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function periodoText(p) {
  const s = String(p || '');
  return /^\d{6}$/.test(s) ? `${MONTHS[Number(s.slice(4)) - 1] || s.slice(4)} ${s.slice(0, 4)}` : s;
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
export const normName = norm;

const num = (v) => (isNum(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
const ratio = (a, b) => (isNum(a) && isNum(b) && b > 0 ? a / b : null);

function unitRow(p) {
  const meta = num(p.meta);
  const imp = num(p.imp);
  return {
    cve: p.cve, name: p.name || p.cve, div: p.div || null, estado: p.estado || '', mun: p.mun || '',
    imp, meta: meta && meta > 0 ? meta : null, cump: meta && meta > 0 && p.cump != null ? Number(p.cump) : null,
    crec: num(p.crec), pxn: num(p.pxn),
    lon: num(p.lon), lat: num(p.lat),
  };
}

function aggregate(list) {
  const withMeta = list.filter((u) => u.meta != null && u.cump != null);
  const imp = sum(withMeta, (u) => u.imp || 0);
  const meta = sum(withMeta, (u) => u.meta);
  const withCrec = withMeta.filter((u) => u.crec != null);
  return {
    n: list.length,
    nMeta: withMeta.length,
    nSinMeta: list.length - withMeta.length,
    imp, meta,
    cumpl: ratio(imp, meta),
    enMeta: withMeta.filter((u) => u.cump >= 1).length,
    nCrec: withCrec.length,
    crecen: withCrec.filter((u) => u.crec >= 0).length,
  };
}

function buildScope(c, unitsRaw, entsRaw, pais) {
  const units = unitsRaw.map(unitRow);
  const withMeta = units.filter((u) => u.meta != null && u.cump != null);
  const sinMeta = units.filter((u) => u.meta == null || u.cump == null);
  const bands = BANDS.map((b, i) => {
    const list = withMeta.filter((u) => bandOf(u.cump) === i);
    return { i, label: b.label, note: b.note, color: b.color, n: list.length, share: ratio(list.length, withMeta.length) };
  });
  const gapOf = (u) => u.meta - (u.imp || 0);
  const near = withMeta.filter((u) => u.cump >= 0.97 && u.cump < 1).sort((a, b) => gapOf(b) - gapOf(a));
  const below = withMeta.filter((u) => u.cump < 0.97).sort((a, b) => gapOf(b) - gapOf(a));
  const over = withMeta.filter((u) => u.cump >= 1);
  const belowGap = sum(below, gapOf);
  let acc = 0;
  const cum = below.map((u) => (acc += gapOf(u)) / (belowGap || 1));
  const quadBase = withMeta.filter((u) => u.crec != null);
  const quad = quadBase.length ? {
    n: quadBase.length,
    upMeta: quadBase.filter((u) => u.crec >= 0 && u.cump >= 1).length,
    upBelow: quadBase.filter((u) => u.crec >= 0 && u.cump < 1).length,
    downMeta: quadBase.filter((u) => u.crec < 0 && u.cump >= 1).length,
    downBelow: quadBase.filter((u) => u.crec < 0 && u.cump < 1).length,
  } : null;

  // entidades oficiales; cuenta de unidades por entidad para los cruces
  const byEnt = new Map();
  for (const u of units) {
    const k = norm(u.estado);
    if (!byEnt.has(k)) byEnt.set(k, []);
    byEnt.get(k).push(u);
  }
  const ents = entsRaw.map((e) => {
    const list = byEnt.get(norm(e.nombre)) || [];
    const imp = num(e.Imp);
    const meta = num(e.Meta);
    const has = e.hasData !== false && imp != null && meta != null && meta > 0;
    const agg = aggregate(list);
    return {
      nombre: e.nombre, abr: e.abr || '', has,
      cumpl: has ? ratio(imp, meta) : null, // = CumpMeta oficial (se verifica en check())
      cumplOficial: num(e.CumpMeta), imp, meta, gap: has ? meta - imp : null,
      farmacias: num(e.NoFar), crec: num(e.CrecTodas), color: e.color,
      unidades: agg, near: list.filter((u) => u.cump != null && u.cump >= 0.97 && u.cump < 1).length,
      below: list.filter((u) => u.cump != null && u.cump < 0.97).length,
      list,
    };
  });
  const knownEnts = new Set(ents.map((e) => norm(e.nombre)));
  const huerfanas = units.filter((u) => !knownEnts.has(norm(u.estado)));

  const o = pais || {};
  const official = {
    farmacias: num(o.NoFar), importe: num(o.Imp), meta: num(o.Meta), cumpl: num(o.CumpMeta), crec: num(o.CrecTodas),
    tickets: num(o.Tick), pxn: num(o.PxN), pxf: num(o.PxF), nuevas: num(o.NoFarNueva),
  };
  const entsWith = ents.filter((e) => e.has);
  const unitsImp = sum(units, (u) => u.imp || 0);
  const unitsMeta = sum(units, (u) => u.meta || 0);
  const formats = {};
  for (const d of ['SUC', 'FRA']) {
    const list = units.filter((u) => u.div === d);
    if (list.length) formats[d] = { code: d, name: d === 'SUC' ? 'Sucursales' : 'Franquicias', ...aggregate(list) };
  }

  return {
    ...c,
    periodo: periodoText(o.Periodo),
    official,
    all: units,
    units: {
      n: units.length, nMeta: withMeta.length, nSinMeta: sinMeta.length,
      imp: unitsImp, meta: unitsMeta, impConMeta: sum(withMeta, (u) => u.imp || 0), metaConMeta: sum(withMeta, (u) => u.meta),
      cumpl: ratio(sum(withMeta, (u) => u.imp || 0), sum(withMeta, (u) => u.meta)),
      enMeta: over.length, surplus: sum(over, (u) => (u.imp || 0) - u.meta),
      sinMetaImp: sum(sinMeta, (u) => u.imp || 0),
      bands, near, nearGap: sum(near, gapOf), below, belowGap, cum, quad, formats,
      huerfanas: huerfanas.length,
    },
    ents,
    entsWith,
    entsSinDato: ents.filter((e) => !e.has),
    entsCover: ratio(sum(entsWith, (e) => e.imp), official.importe),
    // lectura rapida para el chat y las reglas
    gapOfficial: isNum(official.meta) && isNum(official.importe) ? official.meta - official.importe : null,
    gapOf,
  };
}

export function buildScopes(raw) {
  const out = {};
  for (const c of COUNTRIES) {
    out[c.iso] = buildScope(
      c,
      raw.units.filter((u) => u.pais === c.iso),
      raw.ents.filter((e) => e.iso === c.iso),
      raw.paises.find((p) => p.iso === c.iso),
    );
  }
  return out;
}

/** Comprobaciones que el contrato exige; el reporte las muestra en la tarjeta de cobertura. */
export function check(s) {
  const issues = [];
  const bandSum = sum(s.units.bands, (b) => b.n);
  if (bandSum !== s.units.nMeta) issues.push(`bandas ${bandSum} ≠ unidades con meta ${s.units.nMeta}`);
  for (const e of s.entsWith) {
    if (isNum(e.cumplOficial) && Math.abs(e.cumplOficial - e.cumpl) > 1e-6) issues.push(`${e.nombre}: cumplimiento ≠ importe/meta`);
  }
  const o = s.official;
  if (isNum(o.cumpl) && isNum(o.importe) && isNum(o.meta) && Math.abs(o.importe / o.meta - o.cumpl) > 1e-6) issues.push('país: cumplimiento ≠ importe/meta');
  return issues;
}

let cache = null;
export function loadReport() {
  if (cache) return cache;
  const get = getJson;   // registro compartido (assets.js): el mismo JSON que ya analizo el mapa, sin segunda descarga
  cache = Promise.all([get('/map/unidades.geojson'), get('/map/entidades.geojson'), get('/map/paises-data.json')])
    .then(([u, e, paises]) => buildScopes({ units: u.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })), ents: e.features.map((f) => f.properties), paises }));
  cache.catch(() => { cache = null; });
  return cache;
}

// ---- pais activo, compartido por Resumen, Estrategias y Chat ----
let scopeIso = 'MX';
const listeners = new Set();
export const getScopeIso = () => scopeIso;
export function setScopeIso(iso) {
  if (!COUNTRIES.some((c) => c.iso === iso) || iso === scopeIso) return;
  scopeIso = iso;
  for (const f of listeners) f(iso);
}
export function onScope(f) { listeners.add(f); return () => listeners.delete(f); }
