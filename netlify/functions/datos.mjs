// Consultas de venta por voz (web/voice-datos.js): el navegador pide una consulta por nombre ({ q, params }) y aquí se arma el
// SQL con lista blanca (lib/datos-core.mjs) y se manda al webhook n8n de ExE. El SQL nunca viaja desde el navegador.
import { runDatosQuery } from './lib/datos-core.mjs';
import { exeWebhookUrl } from './lib/exe-core.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BODY = 4 * 1024;

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'método no permitido' }, { status: 405, headers: NO_STORE });
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'cuerpo demasiado grande' }, { status: 413, headers: NO_STORE });
  let body;
  try { body = JSON.parse(text); } catch (e) { return Response.json({ error: 'el cuerpo no es JSON' }, { status: 400, headers: NO_STORE }); }
  if (!body || typeof body.q !== 'string') return Response.json({ error: 'falta q' }, { status: 400, headers: NO_STORE });
  try {
    const out = await runDatosQuery(body.q, body.params || {}, { url: exeWebhookUrl(), timeoutMs: 25000 });
    return Response.json(out, { headers: NO_STORE });
  } catch (e) {
    const status = e && (e.status === 400 || e.status === 504) ? e.status : 502;
    if (status !== 400) console.error('[datos]', body.q, (e && e.message) || e);
    return Response.json({ error: status === 400 ? e.message : 'sin datos' }, { status, headers: NO_STORE });
  }
};
