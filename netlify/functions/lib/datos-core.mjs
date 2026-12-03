// datos-core.mjs: consultas de venta por voz (atajo del NLU, web/voice-datos.js). Igual que ExE: el navegador pide una consulta
// por NOMBRE ({ q, params }), los parámetros pasan por lista blanca y el SQL se arma aquí; viaja al webhook n8n de ExE.
// Reglas tomadas del contexto del negocio de SimiBot (flujo SIMIBOT WHATSAPP, nodo "Contextos por Scope"):
//   - periodo actual = MAX(periodo) de la tabla, sin pasar del mes calendario (el mes nuevo sin datos no cuenta)
//   - "venta" = proyectada (impproy); acumulado = impacum (ventas_usa: imp; ventas_simipet: total_acum)
//   - México, Colombia y Chile en ventas_sucursales por pais; Colombia, Chile y USA en USD
//   - USA (ventas_usa) por canal; en la PROYECCIÓN del mes vivo el canal EVENTO no entra al total
//   - cuota alcanzada = proyección de México contra los umbrales baja / media / alta / super de public.cuotas
import { postExeQuery, getCalendarioPeriodoActual } from './exe-core.mjs';

export const ESTADOS = ['AGUASCALIENTES', 'BAJA CALIFORNIA', 'BAJA CALIFORNIA SUR', 'CAMPECHE', 'CHIAPAS', 'CHIHUAHUA',
  'CIUDAD DE MEXICO', 'COAHUILA', 'COLIMA', 'DURANGO', 'ESTADO DE MEXICO', 'GUANAJUATO', 'GUERRERO', 'HIDALGO', 'JALISCO',
  'MICHOACAN', 'MORELOS', 'NAYARIT', 'NUEVO LEON', 'OAXACA', 'PUEBLA', 'QUERETARO', 'QUINTANA ROO', 'SAN LUIS POTOSI', 'SINALOA',
  'SONORA', 'TABASCO', 'TAMAULIPAS', 'TLAXCALA', 'VERACRUZ', 'YUCATAN', 'ZACATECAS'];

/** Negocio → tabla, filtro y columnas. moneda: la que se dice al hablar. */
export const NEGOCIOS = {
  MEX: { tabla: 'public.ventas_sucursales', filtro: "pais = 'MEX'", proy: 'impproy', acum: 'impacum', moneda: 'MXN' },
  COL: { tabla: 'public.ventas_sucursales', filtro: "pais = 'COL'", proy: 'impproy', acum: 'impacum', moneda: 'USD' },
  CHL: { tabla: 'public.ventas_sucursales', filtro: "pais = 'CHL'", proy: 'impproy', acum: 'impacum', moneda: 'USD' },
  FRANQUICIAS: { tabla: 'public.ventas_sucursales', filtro: "pais = 'MEX' AND cvedivision = 'FRA'", proy: 'impproy', acum: 'impacum', moneda: 'MXN' },
  SUCURSALES: { tabla: 'public.ventas_sucursales', filtro: "pais = 'MEX' AND cvedivision = 'SUC'", proy: 'impproy', acum: 'impacum', moneda: 'MXN' },
  USA: { tabla: 'public.ventas_usa', filtro: 'TRUE', proy: 'impproy', acum: 'imp', moneda: 'USD', usa: true },
  SIMIPET: { tabla: 'public.ventas_simipet', filtro: 'TRUE', proy: 'impproy', acum: 'total_acum', moneda: 'MXN' },
  SIMICAFE: { tabla: 'public.simicafe', filtro: 'TRUE', proy: 'impproy', acum: 'impacum', moneda: 'MXN' },
  SSS: { tabla: 'public.ventas_sss', filtro: 'TRUE', proy: 'impproy', acum: 'impacum', moneda: 'MXN' },
};
const DESGLOSES = ['estado', 'pais', 'division', 'canal'];
const TOPS = ['estado', 'unidad'];

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/** 'actual' | 'anterior' | AAAAMM (entre 202001 y el mes calendario). */
export function sanitizePeriodo(v, techo) {
  if (v == null || v === '' || v === 'actual') return 'actual';
  if (v === 'anterior') return 'anterior';
  const n = Number(v);
  if (!Number.isInteger(n) || n < 202001 || n > techo || n % 100 < 1 || n % 100 > 12) throw badRequest('periodo no válido');
  return n;
}

/** Parámetros de la consulta `q` por lista blanca: solo lo que esa consulta usa, con sus valores permitidos. */
export function sanitizeDatosParams(q, raw = {}, techo = getCalendarioPeriodoActual()) {
  const p = { periodo: sanitizePeriodo(raw.periodo, techo) };
  if (q === 'venta') {
    p.negocio = raw.negocio || 'MEX';
    if (!NEGOCIOS[p.negocio]) throw badRequest('negocio no válido');
    if (raw.estado) {
      if (!ESTADOS.includes(raw.estado)) throw badRequest('estado no válido');
      if (p.negocio !== 'MEX' && p.negocio !== 'FRANQUICIAS' && p.negocio !== 'SUCURSALES') throw badRequest('el estado solo aplica a México');
      p.estado = raw.estado;
    }
  } else if (q === 'desglose') {
    if (!DESGLOSES.includes(raw.por)) throw badRequest('desglose no válido');
    p.por = raw.por;
  } else if (q === 'top') {
    if (!TOPS.includes(raw.por)) throw badRequest('top no válido');
    p.por = raw.por;
    const n = raw.n == null ? 5 : Number(raw.n);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw badRequest('n no válido');
    p.n = n;
  } else if (q !== 'cuota') throw badRequest('consulta desconocida');
  return p;
}

/** Expresión SQL del periodo pedido sobre `tabla` (con su filtro): el vivo, el anterior al vivo o uno fijo. */
function periodoSql(periodo, tabla, filtro, techo) {
  const vivo = `(SELECT MAX(periodo::int) FROM ${tabla} WHERE ${filtro} AND periodo::int <= ${techo})`;
  if (periodo === 'actual') return vivo;
  if (periodo === 'anterior') return `to_char(to_date(${vivo}::text, 'YYYYMM') - INTERVAL '1 month', 'YYYYMM')::int`;
  return String(periodo);
}

/** SQL de la consulta ya validada. Cada fila trae periodo, etiqueta, proyeccion y acumulado (cuota: lo suyo). */
export function buildDatosSql(q, p, techo = getCalendarioPeriodoActual()) {
  if (q === 'venta') {
    const n = NEGOCIOS[p.negocio];
    const filtro = n.filtro + (p.estado ? ` AND estadoinegi = '${p.estado}'` : '');
    const per = periodoSql(p.periodo, n.tabla, n.filtro, techo);
    // USA: en la proyección del mes vivo el canal EVENTO no entra (pocos días de transmisión)
    const proy = n.usa
      ? `SUM(CASE WHEN t.canal = 'EVENTO' AND t.periodo::int = (SELECT MAX(u.periodo::int) FROM ${n.tabla} u WHERE u.periodo::int <= ${techo}) THEN 0 ELSE t.impproy END)`
      : `SUM(t.${n.proy})`;
    return `WITH p AS (SELECT ${per} AS periodo) SELECT p.periodo, ${proy}::numeric(18,2) AS proyeccion, SUM(t.${n.acum})::numeric(18,2) AS acumulado`
      + `, COUNT(*) AS filas FROM p LEFT JOIN ${n.tabla} t ON t.periodo::int = p.periodo AND ${filtro.replace(/\b(pais|cvedivision|estadoinegi)\b/g, 't.$1')} GROUP BY p.periodo`;
  }
  if (q === 'desglose') {
    if (p.por === 'canal') {
      const t = 'public.ventas_usa';
      const per = periodoSql(p.periodo, t, 'TRUE', techo);
      return `WITH p AS (SELECT ${per} AS periodo), vivo AS (SELECT MAX(periodo::int) AS v FROM ${t} WHERE periodo::int <= ${techo}) `
        + `SELECT p.periodo, canal AS etiqueta, CASE WHEN canal = 'EVENTO' AND p.periodo = vivo.v THEN NULL ELSE SUM(impproy) END::numeric(18,2) AS proyeccion, `
        + `SUM(imp)::numeric(18,2) AS acumulado FROM p CROSS JOIN vivo JOIN ${t} u ON u.periodo::int = p.periodo GROUP BY p.periodo, canal, vivo.v ORDER BY SUM(impproy) DESC NULLS LAST`;
    }
    const t = 'public.ventas_sucursales';
    const col = { estado: 'estadoinegi', pais: 'pais', division: 'cvedivision' }[p.por];
    const filtro = p.por === 'pais' ? "pais IN ('MEX', 'COL', 'CHL')" : "pais = 'MEX'";
    // por país, cada uno con SU periodo vivo (Colombia y Chile pueden ir un día detrás, no un mes)
    const per = periodoSql(p.periodo, t, "pais = 'MEX'", techo);
    return `WITH p AS (SELECT ${per} AS periodo) SELECT p.periodo, ${col} AS etiqueta, SUM(impproy)::numeric(18,2) AS proyeccion, SUM(impacum)::numeric(18,2) AS acumulado `
      + `FROM p JOIN ${t} s ON s.periodo::int = p.periodo AND s.${filtro} GROUP BY p.periodo, ${col} ORDER BY SUM(impproy) DESC NULLS LAST`;
  }
  if (q === 'top') {
    const t = 'public.ventas_sucursales';
    const per = periodoSql(p.periodo, t, "pais = 'MEX'", techo);
    const col = p.por === 'estado' ? 'estadoinegi' : "cveunidad || ' ' || MAX(unidad)";
    const grupo = p.por === 'estado' ? 'estadoinegi' : 'cveunidad';
    return `WITH p AS (SELECT ${per} AS periodo) SELECT p.periodo, ${col} AS etiqueta, SUM(impproy)::numeric(18,2) AS proyeccion, SUM(impacum)::numeric(18,2) AS acumulado `
      + `FROM p JOIN ${t} s ON s.periodo::int = p.periodo AND s.pais = 'MEX' GROUP BY p.periodo, ${grupo} ORDER BY SUM(impproy) DESC NULLS LAST LIMIT ${p.n}`;
  }
  if (q === 'cuota') {
    const per = periodoSql(p.periodo, 'public.ventas_sucursales', "pais = 'MEX'", techo);
    return `WITH p AS (SELECT ${per} AS periodo), v AS (SELECT SUM(s.impproy) AS proy FROM p JOIN public.ventas_sucursales s ON s.periodo::int = p.periodo AND s.pais = 'MEX') `
      + `SELECT p.periodo, v.proy::numeric(18,2) AS proyeccion, c.baja, c.media, c.alta, c.super FROM p CROSS JOIN v `
      + `LEFT JOIN public.cuotas c ON c.pais = 'MEX' AND c.periodo = p.periodo::text`;
  }
  throw badRequest('consulta desconocida');
}

const num = (v) => (v == null || v === '' ? null : Number(v));

/** Cuota alcanzada y avance hacia la siguiente (guarda: umbrales incoherentes → sin porcentaje). */
export function cuotaAlcanzada({ proyeccion, baja, media, alta, super: sup }) {
  const v = num(proyeccion);
  const u = [num(baja), num(media), num(alta), num(sup)];
  if (v == null || u.some((x) => x == null || !(x > 0))) return { nivel: null, siguiente: null, pct: null, coherente: false };
  const coherente = u[0] < u[1] && u[1] < u[2] && u[2] < u[3] && u[3] / u[2] < 2;
  const nombres = ['BAJA', 'MEDIA', 'ALTA', 'SUPER'];
  let i = -1;
  while (i < 3 && v >= u[i + 1]) i++;
  const nivel = i < 0 ? 'SIN CUOTA' : nombres[i];
  const siguiente = i < 3 ? nombres[i + 1] : null;
  const pct = siguiente && coherente ? Math.round((v / u[i + 1]) * 1000) / 10 : null;
  return { nivel, siguiente, pct, coherente, falta: siguiente ? u[i + 1] - v : 0 };
}

/** Corre la consulta `q`: valida, arma el SQL, lo manda al webhook y devuelve { rows, meta }. */
export async function runDatosQuery(q, rawParams, { url, fetchImpl, timeoutMs, now } = {}) {
  const techo = getCalendarioPeriodoActual(now ? { now } : undefined);
  const p = sanitizeDatosParams(q, rawParams || {}, techo);
  const sql = buildDatosSql(q, p, techo);
  const rows = (await postExeQuery(sql, { url, fetchImpl, timeoutMs })).map((r) => ({
    ...r, periodo: num(r.periodo), proyeccion: num(r.proyeccion), acumulado: num(r.acumulado),
  }));
  const meta = { q, params: p, moneda: q === 'venta' ? NEGOCIOS[p.negocio].moneda : q === 'desglose' && p.por === 'canal' ? 'USD' : 'MXN' };
  if (q === 'cuota' && rows[0]) meta.cuota = cuotaAlcanzada(rows[0]);
  return { rows, meta };
}
