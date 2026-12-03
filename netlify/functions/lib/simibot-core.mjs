// /api/simibot: el mapa manda una pregunta de ventas por voz ({ pregunta, sessionId }) y aquí se reenvía al flujo n8n SIMIBOT-UI,
// que la contesta con SIMIBOT-PRESIDENCIA y responde la tarjeta (lib/tarjeta-core.mjs). El navegador nunca habla con n8n directo.
import { markdownATarjeta, tarjetaError } from './tarjeta-core.mjs';

export const SIMIBOT_UI_URL_DEFAULT = 'https://containern8napp.nicerock-64f31e86.southcentralus.azurecontainerapps.io/webhook/simibot-ui';
export const simibotUrl = () => process.env.N8N_SIMIBOT_UI_URL || SIMIBOT_UI_URL_DEFAULT;
const TIMEOUT_MS = 60000;
const MAX_PREGUNTA = 500;

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** { pregunta, sessionId } → los mismos, limpios; 400 si no hay pregunta o es muy larga. */
export function sanitizeSimibot(body) {
  const pregunta = typeof body?.pregunta === 'string' ? body.pregunta.replace(/\s+/g, ' ').trim() : '';
  if (!pregunta) throw httpError(400, 'falta la pregunta');
  if (pregunta.length > MAX_PREGUNTA) throw httpError(400, 'la pregunta es demasiado larga');
  const sessionId = String(body?.sessionId || 'web').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'web';
  return { pregunta, sessionId };
}

/** Lo que devuelva n8n → Tarjeta: la del flujo si ya viene armada, o se arma aquí si llega el markdown de Presidencia. */
export function aTarjeta(data) {
  const d = Array.isArray(data) ? data[0] : data;
  if (d && typeof d === 'object' && 'titulo' in d && 'voz' in d) return d;
  const o = d?.output || d;
  if (o && typeof o.chat === 'string') return markdownATarjeta(o.chat, o.voice || '', o.chart || null);
  return tarjetaError('No pude entender la respuesta de Simi.', 'No pude consultar los datos en este momento.');
}

/** Pregunta a SIMIBOT-UI. Errores con .status: 400 (pregunta), 504 (tardó más de 60 s), 502 (n8n caído o respuesta rara). */
export async function askSimibot(body, { url = simibotUrl(), fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const { pregunta, sessionId } = sanitizeSimibot(body);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pregunta, sessionId }), signal: ctl.signal,
    });
    if (!r.ok) throw httpError(502, 'SIMIBOT-UI respondió ' + r.status);
    return aTarjeta(await r.json());
  } catch (e) {
    if (e.status) throw e;
    if (e.name === 'AbortError') throw httpError(504, `SIMIBOT-UI tardó más de ${Math.round(timeoutMs / 1000)} s`);
    throw httpError(502, 'SIMIBOT-UI inaccesible: ' + (e.message || e));
  } finally {
    clearTimeout(timer);
  }
}
