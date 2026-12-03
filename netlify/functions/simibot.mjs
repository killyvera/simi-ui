// Preguntas de ventas por voz desde el mapa (web/voice-datos.js) que el atajo SQL no contesta: se reenvían al flujo n8n SIMIBOT-UI
// (lib/simibot-core.mjs) y vuelve la tarjeta. OJO: Netlify corta las funciones a los ~26 s; las preguntas largas de Presidencia
// pueden pasar de eso (en local, serve.js espera hasta 60 s).
import { askSimibot } from './lib/simibot-core.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BODY = 4 * 1024;

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'método no permitido' }, { status: 405, headers: NO_STORE });
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: 'cuerpo demasiado grande' }, { status: 413, headers: NO_STORE });
  let body;
  try { body = JSON.parse(text); } catch (e) { return Response.json({ error: 'el cuerpo no es JSON' }, { status: 400, headers: NO_STORE }); }
  try {
    return Response.json(await askSimibot(body, { timeoutMs: 24000 }), { headers: NO_STORE });
  } catch (e) {
    const status = e && [400, 504].includes(e.status) ? e.status : 502;
    if (status !== 400) console.error('[simibot]', (e && e.message) || e);
    return Response.json({ error: status === 400 ? e.message : 'sin respuesta' }, { status, headers: NO_STORE });
  }
};
