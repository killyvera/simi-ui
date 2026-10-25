// chat con IA: ANTHROPIC_API_KEY vive solo aqui. Sin clave, respuestas simuladas.
const MODEL = process.env.CHAT_MODEL || 'claude-haiku-5-5';
const SYSTEM = 'Eres Dr. Simi, un agente 3D simpático. Responde en español, en 1 a 3 frases cortas. '
  + 'Empieza con una etiqueta de emoción entre corchetes: [feliz], [triste], [enojado], [sorpresa], [miedo], [asco], [pensativo] o [guino].';
const SIMULATED = ['[feliz] ¡Hola! Estoy en modo simulado, pero me alegra charlar contigo.', '[pensativo] Hmm, buena pregunta. Con una clave de IA podría contestarte de verdad.', '[guino] Pídeme que te enseñe el mapa desde el menú.'];
let simN = 0;

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'método no permitido' }, { status: 405 });
  let body;
  try { body = await req.json(); } catch (e) { return Response.json({ error: 'el cuerpo no es JSON' }, { status: 400 }); }
  const msgs = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const ok = msgs.length && msgs.every((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length <= 2000);
  if (!ok) return Response.json({ error: 'messages inválido' }, { status: 400 });
  // resumen de los datos que ve el usuario (lo arma el cliente); el modelo debe ceñirse a el
  const context = typeof body.context === 'string' ? body.context.slice(0, 1500) : '';
  const system = context ? SYSTEM + ' Cuando hablen de unidades, metas o cumplimiento, usa solo estas cifras y no inventes otras. ' + context : SYSTEM;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return Response.json({ reply: SIMULATED[simN++ % SIMULATED.length], simulated: true });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 300, system, messages: msgs }),
    });
    const data = await r.json();
    if (!r.ok) return Response.json({ error: (data.error && data.error.message) || ('API ' + r.status) }, { status: 502 });
    return Response.json({ reply: data.content.map((b) => b.text || '').join('') });
  } catch (e) { return Response.json({ error: e.message }, { status: 502 }); }
};
