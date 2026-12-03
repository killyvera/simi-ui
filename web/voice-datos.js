// voice-datos.js: atajo de voz para consultas de venta. Lo que el NLU clasifica como datos.* (voice-nlu-datos.js) y se puede
// contestar con certeza se pide a /api/datos (consultas con nombre: netlify/functions/lib/datos-core.mjs) y Simi lo dice, sin
// pasar por el LLM. Si la pregunta trae algo que el atajo no sabe (una unidad, un producto, "ayer", "año anterior"…) el plan es
// null y la pregunta va a n8n (SIMIBOT-UI, vía /api/simibot): mejor tardar que contestar otra cosa. Las dos rutas dan la misma tarjeta.
//   planDatos(u, prev)   → { q, params, sujeto… } | null        (puro: lo que se va a pedir)
//   hablarDatos(plan, r) → texto para Simi                       (puro: cifras como se dicen)
//   datosATarjeta(plan, r) → tarjeta del mapa                     (puro: map-datos-card.js)
//   datosCommand(alts)   → { reply, tarjeta } | null             (understand + fetch; lo que el atajo no sabe va a n8n SIMIBOT-UI)
import { DATOS_ENTIDADES } from './voice-nlu-datos.js';
import { ESTADO_ALIAS, PAIS_ALIAS, FILLER } from './voice-nlu-corpus.js';
import { entidadHablada } from './voice-speech.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const palabras = (list) => list.flatMap((t) => norm(t).split(' ')).filter(Boolean);

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NUMEROS = { uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };

// Palabras que el atajo entiende. Cualquier otra en lo dictado ("holbox", "paracetamol", "ayer") manda la pregunta al chat.
const COMUNES = palabras([
  ...FILLER, 'dame dime me das da pasame muestrame ensename quiero ver saber cual cuales es son cuanto cuanta como va van vamos lleva',
  'llevamos llevan vendimos vendio vende venden vendido hemos se la el lo los las de del en por y a al que con su sus oye simi doctor dr',
  'favor puedes podrias decir dar hola venta ventas proyectada proyectado proyeccion acumulada acumulado real total mes actual periodo',
  'este esta pasado anterior ahora solo nada mas cifra general dato datos tenemos tengo hay resumen cerrar cerramos cerro',
  'top mejores primeros ranking unidades unidad farmacias farmacia sucursales tiendas tienda estados estado paises pais republica',
  'cuota cuotas alcanzamos alcanzo alcanzada nivel cumplimiento meta metas falta faltan siguiente administrativa administrativas',
  'compara comparalo comparala comparado contra versus vs crecimos crecio crecimiento diferencia variacion canal canales division divisiones',
  'mexico chile colombia usa eua estados unidos franquicias sucursales', ...MESES,
]);
const ENTIDAD = palabras([
  ...Object.values(DATOS_ENTIDADES.negocio).flat(), ...Object.values(DATOS_ENTIDADES.desglose).flat(), ...Object.values(DATOS_ENTIDADES.canal).flat(),
  ...Object.values(DATOS_ENTIDADES.medida).flat().filter((t) => !/pieza|unidades vendidas/.test(t)),
  ...Object.keys(ESTADO_ALIAS), ...Object.values(ESTADO_ALIAS).flat(), ...Object.values(PAIS_ALIAS).flat(),
  'aguascalientes baja california sur campeche chiapas chihuahua ciudad coahuila colima durango guanajuato guerrero hidalgo jalisco',
  'michoacan morelos nayarit nuevo leon oaxaca puebla queretaro quintana roo san luis potosi sinaloa sonora tabasco tamaulipas',
  'tlaxcala veracruz yucatan zacatecas cdmx edomex',
]);
// lo que el atajo NO contesta aunque esté en el vocabulario de arriba (va al chat)
const NO_SOPORTA = new Set(['hoy', 'ayer', 'semana', 'dia', 'dias', 'piezas', 'pieza', 'producto', 'productos', 'linea', 'familia',
  'ano', 'anual', 'anio', 'acumulados', 'evento', 'cvs', 'shopify', 'amazon', 'similandia', 'fuerza', 'gerencia', 'supervision',
  'direccion', 'zona', 'porcentaje', 'sin', 'excel', 'grafica', 'csv', 'diagnosticos', 'rentabilidad', 'ticket', 'tickets']);
const VOCAB = new Set([...COMUNES, ...ENTIDAD].filter((w) => !NO_SOPORTA.has(w)));

/** Periodo calendario (AAAAMM) en la hora de México. */
export function periodoCalendario(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' }).formatToParts(now);
  return Number(p.find((x) => x.type === 'year').value) * 100 + Number(p.find((x) => x.type === 'month').value);
}

/** Periodo pedido en las palabras: 'anterior', AAAAMM (mes nombrado, con año dicho o el actual) o undefined (el vivo). */
function periodoDe(ws, techo) {
  const mes = MESES.findIndex((m) => ws.includes(m));
  if (mes >= 0) {
    const anio = Number(ws.find((w) => /^20\d\d$/.test(w))) || Math.floor(techo / 100);
    return anio * 100 + mes + 1;
  }
  if ((ws.includes('anterior') || ws.includes('pasado')) && (ws.includes('mes') || ws.includes('periodo'))) return 'anterior';
  return undefined;
}

const NEGOCIO_DE_PAIS = { MX: 'MEX', CL: 'CHL', CO: 'COL' };
export const SUJETOS = {
  MEX: 'México', COL: 'Colombia', CHL: 'Chile', USA: 'Estados Unidos', SIMIPET: 'SimiPet', SIMICAFE: 'Simi Café', SSS: 'Sistemas de Salud',
  FRANQUICIAS: 'las franquicias', SUCURSALES: 'las sucursales', SIMICOMBI: 'Simi Combi',
};

/**
 * Qué pedir para lo que entendió el NLU (understand() de voice-nlu.js). prev: el plan de la pregunta anterior (para "y de Chile",
 * "del mes anterior"…). null = el atajo no la contesta.
 */
export function planDatos(u, prev = null, techo = periodoCalendario()) {
  if (!u || !u.intent?.startsWith('datos.')) return null;
  const ws = norm(u.dictado || u.text).split(' ').filter(Boolean);
  const esTop = u.intent === 'datos.top';
  const fuera = ws.filter((w) => !VOCAB.has(w) && !/^20\d\d$/.test(w) && !(esTop && /^\d{1,2}$/.test(w)) && !(esTop && NUMEROS[w]));
  if (fuera.length) return null;
  const d = u.datos || {};
  const periodo = periodoDe(ws, techo);
  if (typeof periodo === 'number' && periodo > techo) return null;   // un mes que aún no llega
  // negocio: el que se nombró, o el país (México, Chile, Colombia), o el estado (de México)
  let negocio = d.negocio;
  if (negocio === 'RED_FRIA' || negocio === 'SIMICOMBI' || negocio === 'SIMILANDIA' || negocio === 'INTERNACIONAL') return null;
  const paisNeg = NEGOCIO_DE_PAIS[u.pais];
  if (paisNeg && negocio && negocio !== paisNeg) return null;
  negocio ||= paisNeg;
  let estado = u.estadoIso === 'MX' ? u.estado : '';
  if (u.estado && u.estadoIso !== 'MX') return null;   // regiones de Chile, departamentos de Colombia: no en este atajo
  if (estado && negocio && !['MEX', 'FRANQUICIAS', 'SUCURSALES'].includes(negocio)) return null;
  const params = (q, extra) => ({ q, params: Object.fromEntries(Object.entries({ periodo, ...extra }).filter(([, v]) => v != null && v !== '')) });

  switch (u.intent) {
    case 'datos.venta':
    case 'datos.venta_desglose': {
      const por = d.desglose || (u.intent === 'datos.venta_desglose' ? null : undefined);
      if (por === null) return null;   // "desglósalo" sin decir cómo
      if (por) {
        if (por === 'canal' && (!negocio || negocio === 'USA') && !estado) return params('desglose', { por: 'canal' });
        if (['estado', 'pais', 'division'].includes(por) && (!negocio || negocio === 'MEX') && !estado) return params('desglose', { por });
        return null;
      }
      return params('venta', { negocio: negocio || 'MEX', estado });
    }
    case 'datos.top': {
      const por = ws.some((w) => /^estados?$/.test(w)) ? 'estado'
        : ws.some((w) => /^(unidad(es)?|farmacias?|sucursal(es)?|tiendas?)$/.test(w)) ? 'unidad' : null;
      if (!por || (negocio && negocio !== 'MEX') || estado) return null;
      const n = Number(ws.find((w) => /^\d{1,2}$/.test(w))) || NUMEROS[ws.find((w) => NUMEROS[w])] || 5;
      if (n > 10) return null;
      return params('top', { por, n });
    }
    case 'datos.cuota':
      if ((negocio && negocio !== 'MEX') || estado || ws.includes('meta') || ws.includes('metas')) return null;   // metas ≠ cuotas
      return params('cuota', {});
    case 'datos.comparar': {
      // solo contra el mes anterior (año contra año, mismas tiendas, etc. van al chat)
      if (!(ws.includes('anterior') || ws.includes('pasado')) || !(ws.includes('mes') || ws.includes('periodo'))) return null;
      if (d.desglose) return null;
      const base = prev?.q === 'venta' && !negocio && !estado ? prev.params : { negocio: negocio || 'MEX', estado };
      return { q: 'comparar', params: { ...Object.fromEntries(Object.entries(base).filter(([k, v]) => k !== 'periodo' && v)) } };
    }
    case 'datos.refinar': {
      if (!prev || prev.q === 'comparar') return null;
      const p = { ...prev.params };
      if (periodo !== undefined) p.periodo = periodo;
      if (prev.q === 'venta') {
        if (negocio) { p.negocio = negocio; delete p.estado; }
        if (estado) { p.estado = estado; p.negocio = 'MEX'; }
      } else if (negocio || estado) return null;
      if (d.desglose && prev.q === 'venta' && !p.estado) {
        if (!['estado', 'pais', 'division', 'canal'].includes(d.desglose)) return null;
        return { q: 'desglose', params: p.periodo ? { periodo: p.periodo, por: d.desglose } : { por: d.desglose } };
      }
      if (JSON.stringify(p) === JSON.stringify(prev.params)) return null;
      return { q: prev.q, params: p };
    }
    default:
      return null;
  }
}

// ---- cifras como se dicen ----
const fmt = (v, d = 0) => v.toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: d });
/** 7564000183 → "7,564 millones de pesos"; 42534763 → "42.5 millones de dólares"; 870853 → "871 mil dólares". */
export function dinero(v, moneda = 'MXN', { unidad = true } = {}) {
  if (v == null || !Number.isFinite(v)) return 'sin dato';
  const de = moneda === 'USD' ? 'dólares' : 'pesos';
  const a = Math.abs(v);
  let s, conDe;
  if (a >= 1e9) { s = `${fmt(v / 1e6)} millones`; conDe = true; }
  else if (a >= 1e6) { s = `${fmt(v / 1e6, 1)} millones`; conDe = true; }
  else if (a >= 1e3) { s = `${fmt(v / 1e3)} mil`; conDe = false; }
  else { s = fmt(v); conDe = false; }
  if (s.startsWith('1 millones')) s = s.replace('1 millones', 'un millón');
  return unidad ? `${s} ${conDe ? 'de ' : ''}${de}` : s;
}
export const mesDe = (periodo) => (periodo ? MESES[(periodo % 100) - 1] : '');
const titulo = (s) => String(s).trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const etiquetaHablada = (q, por, e) => {
  if (por === 'estado') return entidadHablada(e).nombre;
  if (por === 'pais') return SUJETOS[e] || e;
  if (por === 'division') return { FRA: 'franquicias', SUC: 'sucursales' }[e] || e;
  if (por === 'canal') return titulo(e);
  if (por === 'unidad') return titulo(e).replace(/^(\d+)\s+/, 'la $1, ');
  return titulo(e);
};
const lista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/** Sujeto de una venta: "Jalisco", "las franquicias de Jalisco", "SimiPet". */
function sujetoDe(params) {
  const s = SUJETOS[params.negocio || 'MEX'];
  if (!params.estado) return s;
  const e = entidadHablada(params.estado).nombre;
  return params.negocio === 'FRANQUICIAS' || params.negocio === 'SUCURSALES' ? `${s} de ${e}` : e;
}

/** Texto que dice Simi. r = respuesta de /api/datos ({ rows, meta }); en comparar, { actual, anterior }. */
export function hablarDatos(plan, r) {
  const { q, params } = plan;
  if (q === 'comparar') {
    const a = r.actual.rows[0], b = r.anterior.rows[0];
    const m = r.actual.meta.moneda;
    if (!a?.proyeccion || !b?.proyeccion) return `[pensativo] No tengo los dos meses de ${sujetoDe(params)} para compararlos.`;
    const pct = (a.proyeccion / b.proyeccion - 1) * 100;
    const sentido = pct >= 0 ? 'más' : 'menos';
    return `[${pct >= 0 ? 'feliz' : 'pensativo'}] ${sujetoDe(params)} proyecta ${dinero(a.proyeccion, m)} en ${mesDe(a.periodo)}, contra ${dinero(b.proyeccion, m)} `
      + `de ${mesDe(b.periodo)}: ${fmt(Math.abs(pct), 1)} por ciento ${sentido}, ${dinero(Math.abs(a.proyeccion - b.proyeccion), m)} de diferencia.`;
  }
  const { rows, meta } = r;
  const m = meta.moneda;
  if (q === 'venta') {
    const x = rows[0];
    const sujeto = sujetoDe(meta.params);
    if (!x || !Number(x.filas) || x.proyeccion == null) {
      return `[pensativo] No tengo venta de ${sujeto} para ${typeof meta.params.periodo === 'number' ? mesDe(meta.params.periodo) : 'ese periodo'}.`;
    }
    const mes = mesDe(x.periodo);
    const cerrado = meta.params.periodo !== 'actual';
    const total = meta.params.negocio === 'SIMIPET' ? 'venta total' : 'venta';
    const nota = meta.params.negocio === 'USA' && !cerrado ? ', sin contar el canal evento en la proyección' : '';
    if (cerrado) return `[feliz] En ${mes}, ${sujeto} cerró con una ${total} de ${dinero(x.proyeccion, m)}${nota}.`;
    return `[feliz] La ${total} proyectada de ${sujeto} en ${mes} es de ${dinero(x.proyeccion, m)}${nota}; el acumulado va en ${dinero(x.acumulado, m)}.`;
  }
  if (q === 'desglose' || q === 'top') {
    if (!rows.length) return '[pensativo] No encontré datos para ese periodo.';
    const por = meta.params.por;
    const mes = mesDe(rows[0].periodo);
    const MAX = q === 'top' ? meta.params.n : 5;
    const monedaDe = (e) => (por === 'pais' ? (e === 'MEX' ? 'MXN' : 'USD') : m);
    const partes = rows.slice(0, MAX).map((x) => `${etiquetaHablada(q, por, x.etiqueta)} con ${x.proyeccion == null
      ? `${dinero(x.acumulado, monedaDe(x.etiqueta))} acumulados` : dinero(x.proyeccion, monedaDe(x.etiqueta))}`);
    const resto = rows.length > MAX ? `, y ${rows.length - MAX} más` : '';
    if (q === 'top') {
      const que = por === 'estado' ? 'estados' : 'unidades';
      return `[feliz] ${rows.length === 1 ? `La ${que === 'estados' ? 'entidad' : 'unidad'} que más vende` : `Los ${rows.length} ${que} que más venden`} en ${mes}: ${lista(partes)}.`;
    }
    const titulo = { estado: 'Por estado', pais: 'Por país', division: 'Por división', canal: 'Estados Unidos por canal' }[por];
    const notaEv = por === 'canal' && rows.some((x) => x.proyeccion == null) ? ' El canal evento va con su acumulado: su proyección del mes en curso no se cuenta.' : '';
    return `[feliz] ${titulo}, venta proyectada de ${mes}: ${lista(partes)}${resto}.${notaEv}`;
  }
  if (q === 'cuota') {
    const x = rows[0];
    const c = meta.cuota;
    if (!x || !c?.nivel) return `[pensativo] No tengo las cuotas de ${x ? mesDe(x.periodo) : 'ese mes'}.`;
    const mes = mesDe(x.periodo);
    const nivel = c.nivel === 'SIN CUOTA' ? 'sin cuota todavía' : `en cuota ${c.nivel.toLowerCase()}`;
    const base = `[${c.nivel === 'SIN CUOTA' ? 'pensativo' : 'feliz'}] En ${mes} vamos ${nivel}: la proyección es de ${dinero(x.proyeccion, 'MXN')}`;
    if (!c.siguiente) return `${base}. ¡Es la cuota más alta!`;
    if (!c.coherente) return `${base}. Los umbrales de ese mes vienen inconsistentes en el origen, así que no doy el avance hacia ${c.siguiente.toLowerCase()}.`;
    return `${base}, el ${fmt(c.pct, 1)} por ciento de la cuota ${c.siguiente.toLowerCase()}; faltan ${dinero(c.falta, 'MXN')}.`;
  }
  return '';
}

// ---- tarjeta del mapa (map-datos-card.js; mismo formato que n8n SIMIBOT-UI: netlify/functions/lib/tarjeta-core.mjs) ----
const periodoTexto = (p) => (p ? `${titulo(mesDe(p))} ${Math.floor(p / 100)}` : '');
const pct1 = (v) => `${fmt(v, 1)} %`;
const sinExpresion = (s) => String(s).replace(/\[[^\]]*\]\s*/g, '').trim();

/** Respuesta del atajo → tarjeta. plan y r como en hablarDatos. */
export function datosATarjeta(plan, r) {
  const voz = sinExpresion(hablarDatos(plan, r));
  const base = { ok: true, fuente: 'sql', titulo: '', periodo: '', cifra: null, secundarias: [], tabla: null, voz, texto: voz, chart: null };
  const { q, params } = plan;
  if (q === 'comparar') {
    const a = r.actual.rows[0], b = r.anterior.rows[0], m = r.actual.meta.moneda;
    if (!a?.proyeccion || !b?.proyeccion) return { ...base, titulo: `Venta de ${sujetoDe(params)}` };
    return {
      ...base, titulo: `${sujetoDe(params)}: ${mesDe(a.periodo)} contra ${mesDe(b.periodo)}`, periodo: periodoTexto(a.periodo),
      cifra: { etiqueta: `Proyección de ${mesDe(a.periodo)}`, valor: a.proyeccion, moneda: m },
      secundarias: [{ etiqueta: `Venta de ${mesDe(b.periodo)}`, valor: b.proyeccion, moneda: m }, { etiqueta: 'Diferencia', valor: a.proyeccion - b.proyeccion, moneda: m }],
      nota: `${a.proyeccion >= b.proyeccion ? '+' : '−'}${pct1(Math.abs((a.proyeccion / b.proyeccion - 1) * 100))} contra el mes anterior`,
    };
  }
  const { rows, meta } = r;
  const m = meta.moneda;
  const x = rows[0];
  const periodo = periodoTexto(x?.periodo);
  if (q === 'venta') {
    const cerrado = meta.params.periodo !== 'actual';
    if (!x || !Number(x.filas) || x.proyeccion == null) return { ...base, titulo: `Venta de ${sujetoDe(meta.params)}` };
    return {
      ...base, titulo: `Venta de ${sujetoDe(meta.params)}`, periodo,
      cifra: { etiqueta: cerrado ? 'Venta del mes' : 'Proyección', valor: x.proyeccion, moneda: m },
      secundarias: cerrado ? [] : [{ etiqueta: 'Acumulado', valor: x.acumulado, moneda: m }],
      nota: meta.params.negocio === 'USA' && !cerrado ? 'Sin el canal evento en la proyección del mes en curso.' : '',
    };
  }
  if (q === 'desglose' || q === 'top') {
    const por = meta.params.por;
    const monedaDe = (e) => (por === 'pais' ? (e === 'MEX' ? 'MXN' : 'USD') : m);
    const cabeza = { estado: 'Estado', pais: 'País', division: 'División', canal: 'Canal', unidad: 'Unidad' }[por] || '';
    const filas = rows.map((f) => [etiquetaHablada(q, por, f.etiqueta).replace(/^la (\d+), /, '$1 '),
      formatoImporte(f.proyeccion ?? f.acumulado, monedaDe(f.etiqueta)) + (f.proyeccion == null ? ' (acumulado)' : '')]);
    const tituloT = q === 'top' ? `Top ${rows.length} ${por === 'estado' ? 'estados' : 'unidades'}`
      : { estado: 'Venta por estado', pais: 'Venta por país', division: 'Venta por división', canal: 'Estados Unidos por canal' }[por];
    return { ...base, titulo: tituloT, periodo, tabla: rows.length ? { columnas: [cabeza, 'Proyección'], filas: filas.slice(0, 10), total: filas.length } : null };
  }
  if (q === 'cuota') {
    const c = meta.cuota;
    if (!x || !c?.nivel) return { ...base, titulo: 'Cuota' };
    const nota = c.nivel === 'SIN CUOTA' ? 'Sin cuota todavía.'
      : `Cuota ${c.nivel.toLowerCase()}${c.siguiente && c.coherente ? ` · ${pct1(c.pct)} de la cuota ${c.siguiente.toLowerCase()}` : ''}`;
    return {
      ...base, titulo: `Cuota de ${mesDe(x.periodo)}`, periodo, cifra: { etiqueta: 'Proyección de México', valor: x.proyeccion, moneda: 'MXN' },
      secundarias: c.siguiente && c.coherente ? [{ etiqueta: `Falta para ${c.siguiente.toLowerCase()}`, valor: c.falta, moneda: 'MXN' }] : [], nota,
    };
  }
  return base;
}
const formatoImporte = (v, moneda) => (Number.isFinite(Number(v)) && v != null
  ? `$${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 })} ${moneda}` : '—');

// ---- consulta ----
async function pedir(q, params, signal) {
  const res = await fetch('/api/datos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, params }), signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.status), { status: res.status });
  return data;
}

const TIMEOUT_MS = 45000;   // el n8n de desarrollo arranca en frío: la primera consulta del día tarda 30-40 s
let ultimo = null;          // { plan, t }: la pregunta anterior, para "y de Chile", "del mes anterior"
const VIGENCIA_MS = 5 * 60 * 1000;

const SIMIBOT_TIMEOUT_MS = 65000;   // el servidor corta a los 60 s: esto solo cubre que la red se quede colgada
const SESION = 'mapa-' + Math.random().toString(36).slice(2, 10);   // la memoria de la conversación en n8n, por pestaña

/** Pregunta a n8n (SIMIBOT-UI, vía /api/simibot) lo que el atajo no contesta. Devuelve la tarjeta. */
async function preguntarSimibot(pregunta) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), SIMIBOT_TIMEOUT_MS);
  try {
    const res = await fetch('/api/simibot', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pregunta, sessionId: SESION }), signal: ctl.signal,
    });
    const t = await res.json().catch(() => null);
    if (!res.ok || !t || !('voz' in t)) throw Object.assign(new Error((t && t.error) || res.status), { status: res.status });
    return t;
  } finally {
    clearTimeout(timer);
  }
}

const tarjetaFallo = (texto) => ({ ok: false, fuente: 'error', titulo: 'Sin respuesta', periodo: '', cifra: null, secundarias: [], tabla: null, voz: texto, texto, chart: null });

/**
 * Contesta por voz una consulta de datos. alts: lo dictado (la interpretación más probable primero). understand: la de
 * voice-nlu.js (se pasa para no importar en círculo). hooks.espera(pregunta, { lento }) avisa que empezó la consulta (la tarjeta
 * pone "Consultando…" y, si va a n8n, Simi dice que está revisando). Devuelve { reply, tarjeta } o null si no es de datos.
 * Primero el atajo SQL (rápido, solo lo que sabe contestar con certeza); lo demás de ventas va a n8n (SIMIBOT-UI).
 */
export async function datosCommand(alts, understand, hooks = {}) {
  const prev = ultimo && Date.now() - ultimo.t < VIGENCIA_MS ? ultimo.plan : null;
  let plan = null;
  let esDatos = false;
  for (const text of alts) {
    const u = await understand(text);
    esDatos ||= !!u?.intent?.startsWith('datos.');
    plan = planDatos(u, prev);
    if (plan) { console.info('[simi-datos]', u, plan); break; }
  }
  if (!plan && !esDatos) return null;
  const viaSimibot = async () => {
    hooks.espera?.(alts[0], { lento: true });
    try {
      const tarjeta = await preguntarSimibot(alts[0]);
      return { reply: (tarjeta.ok === false ? '[triste] ' : '[feliz] ') + tarjeta.voz, tarjeta };
    } catch (e) {
      console.warn('[simi-datos] SIMIBOT-UI', e);
      const texto = e.status === 504 ? 'Simi tardó demasiado en contestar. Intenta otra vez.' : 'No pude consultar los datos en este momento. Intenta otra vez en un momento.';
      return { reply: '[triste] ' + texto, tarjeta: tarjetaFallo(texto) };
    }
  };
  if (!plan) return viaSimibot();
  hooks.espera?.(alts[0], { lento: false });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    let r;
    if (plan.q === 'comparar') {
      const [actual, anterior] = await Promise.all([pedir('venta', { ...plan.params, periodo: 'actual' }, ctl.signal), pedir('venta', { ...plan.params, periodo: 'anterior' }, ctl.signal)]);
      r = { actual, anterior };
    } else r = await pedir(plan.q, plan.params, ctl.signal);
    ultimo = { plan: plan.q === 'comparar' ? { q: 'venta', params: plan.params } : plan, t: Date.now() };
    return { reply: hablarDatos(plan, r), tarjeta: datosATarjeta(plan, r), datos: { plan, r } };
  } catch (e) {
    console.warn('[simi-datos]', plan, e);
    if (e.status === 400) return viaSimibot();   // el servidor no acepta la consulta del atajo: que la conteste Simi
    const texto = 'No pude consultar los datos en este momento. Intenta otra vez en un momento.';
    return { reply: '[triste] ' + texto, tarjeta: tarjetaFallo(texto) };
  } finally {
    clearTimeout(timer);
  }
}
