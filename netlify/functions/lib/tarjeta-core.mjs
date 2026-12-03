// Tarjeta de datos del mapa: el formato único que pinta web/map-datos-card.js, venga del atajo SQL (voice-datos.js) o de n8n
// (SIMIBOT-UI, que envuelve a SIMIBOT-PRESIDENCIA y responde markdown). Funciones puras: las usan el servidor, el navegador y
// el nodo Code "Formato tarjeta" de n8n (copia de markdownATarjeta).
//
// Tarjeta = { ok, fuente, titulo, periodo, cifra: { etiqueta, valor, moneda } | null, secundarias: [...], tabla: { columnas, filas } | null,
//             voz, texto, chart }

const MESES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre';
const MAX_FILAS = 10;

const limpiar = (s) => String(s ?? '')
  .replace(/\*\*|__|`/g, '')
  .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}]\uFE0F?/gu, '')
  .replace(/\s+/g, ' ')
  .trim();

/** '$7,564,000,073 MXN' → { valor: 7564000073, moneda: 'MXN' }; sin cifra → null. La moneda puede venir de la columna. */
export function parseImporte(s, monedaColumna = '') {
  const t = String(s ?? '');
  const m = t.match(/-?\$?\s*-?\d[\d,]*(?:\.\d+)?/);
  // una fecha (2026-12-02) o un número suelto no son dinero: hace falta $, miles con coma o la moneda
  if (!m || /^\s*\d{4}-\d{2}/.test(t) || !(/\$|,\d{3}/.test(m[0]) || /\b(MXN|USD|CLP|COP)\b/i.test(t) || monedaColumna)) return null;
  const valor = Number(m[0].replace(/[$,\s]/g, ''));
  if (!Number.isFinite(valor)) return null;
  const moneda = (t.match(/\b(MXN|USD|CLP|COP)\b/i)?.[1] || monedaColumna || '').toUpperCase();
  return { valor, moneda };
}

const esMoneda = (s) => /\$/.test(s) || /\b(MXN|USD)\b/i.test(s);

/** La primera tabla markdown del texto: { columnas, filas, desde, hasta } (líneas) o null. */
function primeraTabla(lineas) {
  for (let i = 0; i < lineas.length - 1; i++) {
    if (!/^\s*\|.*\|\s*$/.test(lineas[i]) || !/^\s*\|?[\s:\-|]+\|?\s*$/.test(lineas[i + 1])) continue;
    const celdas = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(limpiar);
    const columnas = celdas(lineas[i]);
    const filas = [];
    let j = i + 2;
    for (; j < lineas.length && /^\s*\|.*\|\s*$/.test(lineas[j]); j++) filas.push(celdas(lineas[j]));
    return { columnas, filas, desde: i, hasta: j };
  }
  return null;
}

/** 'Diciembre 2026' (o 'diciembre de 2026', '2 de diciembre 2026') → 'Diciembre 2026'; '' si no hay. */
function periodoDe(texto) {
  const m = String(texto).match(new RegExp(`(?:\\d{1,2} de )?(${MESES})(?: de)? (\\d{4})`, 'i'));
  return m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + m[2] : '';
}

/** Moneda dicha en el encabezado de una columna: 'Proyección (USD)' → 'USD'. */
const monedaDeColumna = (c) => (String(c).match(/\b(MXN|USD|CLP|COP)\b/i)?.[1] || '').toUpperCase();

/**
 * Respuesta markdown de SIMIBOT-PRESIDENCIA → Tarjeta. Cifra principal: el renglón "Total" (o el único renglón) en su primera
 * columna de dinero; las otras columnas de dinero de ese renglón son las secundarias. Sin tabla: solo texto y voz.
 */
export function markdownATarjeta(md, voz = '', chart = null, monedaDefecto = '') {
  const fuente = String(md ?? '').replace(/\\n/g, '\n');
  // regla del negocio: Colombia, Chile y USA vienen en USD (ventas_col, ventas_chl, ventas_usa); el resto, MXN. El agente a veces
  // escribe "pesos" para Chile: manda el país nombrado, no la palabra
  monedaDefecto ||= /\b(chile|colombia|estados unidos|usa|eeuu|ee\.? ?uu\.?)\b/i.test(fuente) ? 'USD' : 'MXN';
  const lineas = fuente.split(/\r?\n/);
  const tabla = primeraTabla(lineas);
  const encabezado = lineas.find((l) => /^#{1,6}\s/.test(l));
  const titulo = limpiar(encabezado ? encabezado.replace(/^#{1,6}\s+/, '') : '').replace(/\s*[-–—(]\s*(?:\d{1,2} de )?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)[^)]*\)?$/i, '');
  const texto = lineas
    .filter((l, i) => !(tabla && i >= tabla.desde && i < tabla.hasta) && !/^#{1,6}\s/.test(l))
    .map(limpiar).filter(Boolean).join('\n');
  const t = {
    ok: true, fuente: 'n8n', titulo: titulo || limpiar(texto.split(/(?<=[.:])\s/)[0]).replace(/:$/, '').slice(0, 80),
    periodo: periodoDe(encabezado || '') || periodoDe(fuente), cifra: null, secundarias: [], tabla: null,
    voz: limpiar(voz) || limpiar(texto).slice(0, 300), texto, chart: chart || null,
  };
  if (!tabla || !tabla.filas.length) return t;
  const { columnas } = tabla;
  let filas = tabla.filas;
  const iTotal = filas.findIndex((f) => /^total\b/i.test(f[0] || ''));
  const resumen = iTotal >= 0 ? filas[iTotal] : filas.length === 1 ? filas[0] : null;
  if (iTotal >= 0) filas = filas.filter((_, i) => i !== iTotal);
  if (resumen) {
    const dinero = columnas.map((c, i) => ({ c, i, v: resumen[i] }))
      .filter(({ v, i }) => v && (esMoneda(v) || filas.some((f) => esMoneda(f[i] || ''))))
      .map(({ c, i, v }) => ({ etiqueta: c.replace(/\s*\((MXN|USD|CLP|COP)\)\s*/i, '').trim(), ...parseImporte(v, monedaDeColumna(c)) }))
      .filter((x) => Number.isFinite(x.valor))
      .map((x) => ({ ...x, moneda: x.moneda || monedaDefecto }));
    if (dinero.length) { t.cifra = dinero[0]; t.secundarias = dinero.slice(1); }
  }
  // una tabla de un solo renglón ya está en la cifra: solo se muestra si hay desglose
  if (filas.length > 1 || iTotal >= 0) t.tabla = { columnas, filas: filas.slice(0, MAX_FILAS), total: filas.length };
  return t;
}

/** Tarjeta de error o de espera, con el mismo formato (la tarjeta del mapa no distingue). */
export const tarjetaError = (mensaje, voz = mensaje) => ({ ok: false, fuente: 'error', titulo: 'Sin respuesta', periodo: '', cifra: null, secundarias: [], tabla: null, voz, texto: mensaje, chart: null });
