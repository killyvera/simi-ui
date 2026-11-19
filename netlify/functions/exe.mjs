// ExE diagnósticos: el navegador pide una consulta por nombre ({ q, params }) y aquí se arma el SQL y se manda al webhook n8n.
// El SQL nunca viaja desde el navegador. La lógica vive en lib/exe-core.mjs (la comparte web/serve.js); aquí solo va el protocolo HTTP.
import { runExeQuery } from './lib/exe-core.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BODY = 8 * 1024;

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'método no permitido' }, { status: 405, headers: NO_STORE });
  const url = process.env.N8N_EXE_URL;
  if (!url) return Response.json({ error: 'ExE sin configurar (falta N8N_EXE_URL)' }, { status: 503, headers: NO_STORE });
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'cuerpo demasiado grande' }, { status: 413, headers: NO_STORE });
  let body;
  try { body = JSON.parse(text); } catch (e) { return Response.json({ error: 'el cuerpo no es JSON' }, { status: 400, headers: NO_STORE }); }
  if (!body || typeof body.q !== 'string') return Response.json({ error: 'falta q' }, { status: 400, headers: NO_STORE });
  try {
    const { rows } = await runExeQuery(body.q, body.params || {}, { url, timeoutMs: 25000 });
    return Response.json({ rows }, { headers: NO_STORE });
  } catch (e) {
    const status = e && (e.status === 400 || e.status === 504) ? e.status : 502;
    if (status !== 400) console.error('[exe]', body.q, (e && e.message) || e);
    return Response.json({ error: status === 400 ? e.message : 'sin datos' }, { status, headers: NO_STORE });
  }
};
