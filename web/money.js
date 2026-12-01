// money.js: gobernanza de moneda. Toda cantidad de dinero que pinta la app pasa por aqui y SIEMPRE lleva su codigo.
//
// Reglas (no se negocian):
//   1. Cada importe dice su moneda con el codigo ISO al final: "$7,564.0 M MXN", "$870,853 USD". Nunca un "$" solo,
//      porque "$" es ambiguo entre MXN, USD, CLP y COP.
//   2. La moneda es la de la FUENTE, sin conversion. El mapa y el resumen (Digital Room) traen cada pais en su moneda local:
//      Mexico MXN, Chile CLP, Colombia COP. Las tablas del bot (ventas_col, ventas_chl, ventas_usa) vienen en USD.
//   3. Un dato ausente no se convierte en $0: el formateador devuelve null y quien pinta pone su guion.
//   4. En HTML el codigo va en un <small class="cur"> (mas chico y tenue) para que la cifra siga siendo lo primero que se lee.

export const CURRENCY_BY_ISO = { MX: 'MXN', CL: 'CLP', CO: 'COP', US: 'USD' };
export const currencyOf = (iso) => CURRENCY_BY_ISO[String(iso || '').toUpperCase()] || 'MXN';

const NBSP = ' ';   // la cifra y su codigo nunca se separan en dos renglones
const nfs = {};
const nf = (d) => nfs[d] || (nfs[d] = new Intl.NumberFormat('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d }));

/**
 * Importe como texto: "$1,234 MXN", "−$1,234 MXN"; con compact, desde un millon "$7,564.0 M MXN".
 * digits: decimales fuera del modo compacto. sign: antepone "+" a los positivos (diferencias).
 * Devuelve null si el valor no es un numero.
 */
export function formatMoney(value, currency = 'MXN', { compact = false, digits = 0, sign = false } = {}) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const abs = Math.abs(n);
  const body = compact && abs >= 1e6 ? nf(1).format(abs / 1e6) + ' M' : nf(digits).format(abs);
  const s = n < 0 && Math.round(abs * 10 ** digits) !== 0 ? '−' : sign && n > 0 ? '+' : '';
  return `${s}$${body}${NBSP}${currency}`;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Version HTML de un texto ya formateado: escapa y pone el codigo de moneda en <small class="cur">. */
export function moneyHtml(text) {
  return esc(text).replace(new RegExp(`${NBSP}([A-Z]{3})$`), `${NBSP}<small class="cur">$1</small>`);
}
