// exe-api.js: consultas de ExE diagnósticos por nombre ({ q, params } → /api/exe). El SQL lo arma el servidor
// (netlify/functions/lib/exe-core.mjs). Aquí: caché por consulta, una sola petición en vuelo por clave, 3 a la vez y
// 2 reintentos en fallas de red o del webhook (nunca en 400: los parámetros no cambian al reintentar).

const MAX_ACTIVE = 3;
const RETRIES = 2;
const TTL_MS = 10 * 60 * 1000;
const cache = new Map();      // clave → { at, rows }
const inflight = new Map();   // clave → Promise
let active = 0;
const queue = [];

export class ExeError extends Error {
  constructor(message, status) { super(message); this.name = 'ExeError'; this.status = status; }
}

const keyOf = (q, params) => q + '|' + JSON.stringify(Object.keys(params).sort().map((k) => [k, params[k]]));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function slot(fn) {
  if (active >= MAX_ACTIVE) await new Promise((ok) => queue.push(ok));
  active += 1;
  try { return await fn(); } finally { active -= 1; queue.shift()?.(); }
}

async function post(q, params) {
  let last;
  for (let i = 0; i <= RETRIES; i++) {
    if (i) await wait(600 * i);
    try {
      const res = await fetch('/api/exe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, params }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return Array.isArray(body.rows) ? body.rows : [];
      last = new ExeError(body.error || 'HTTP ' + res.status, res.status);
      if (res.status === 400 || res.status === 503) throw last;   // parámetros inválidos o ExE sin configurar: reintentar no sirve
    } catch (e) {
      if (e instanceof ExeError && (e.status === 400 || e.status === 503)) throw e;
      last = e instanceof ExeError ? e : new ExeError('sin conexión con ExE', 0);
    }
  }
  throw last;
}

/** Filas de la consulta `q`. Los parámetros vacíos se omiten (null, undefined, ''). */
export function exeQuery(q, params = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') clean[k] = v;
  const key = keyOf(q, clean);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.rows);
  if (inflight.has(key)) return inflight.get(key);
  const p = slot(() => post(q, clean))
    .then((rows) => { cache.set(key, { at: Date.now(), rows }); return rows; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
