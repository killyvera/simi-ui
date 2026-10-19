// chat.js: panel de chat con IA; Simi dice la respuesta en voz "visual" (boca + expresión).
// Habla con /api/chat (serve.js), que guarda la clave en el servidor. Sin clave responde en modo simulado.
export function createChat(simi) {
  const el = document.createElement('div');
  el.id = 'chat';
  el.innerHTML = `<header><span>Chat con Simi</span><button type="button" aria-label="Cerrar">✕</button></header>
    <div id="chatLog"></div>
    <form id="chatForm"><input autocomplete="off" placeholder="Escribe a Simi…" maxlength="500"><button>Enviar</button></form>`;
  document.body.appendChild(el);
  const log = el.querySelector('#chatLog');
  const input = el.querySelector('input');
  const history = [];

  const add = (cls, text) => {
    const m = document.createElement('div');
    m.className = 'msg ' + cls; m.textContent = text;
    log.appendChild(m); log.scrollTop = log.scrollHeight;
    return m;
  };
  const open = () => { el.classList.add('open'); input.focus(); if (!log.children.length) add('bot', '¡Hola! Soy Dr. Simi. ¿En qué te ayudo?'); };
  const close = () => { el.classList.remove('open'); simi.stop(); };
  el.querySelector('header button').addEventListener('click', close);

  el.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    add('user', text);
    history.push({ role: 'user', content: text });
    const pending = add('bot', '…');
    simi.expr('pensativo', 0);
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-12) }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || r.status);
      pending.textContent = data.reply.replace(/\[[^\]]*\]/g, '').trim();
      history.push({ role: 'assistant', content: data.reply });
      if (data.simulated) add('note', 'Modo simulado: define ANTHROPIC_API_KEY y reinicia serve.js para respuestas reales.');
      simi.say(data.reply, () => simi.expr('neutro'));
    } catch (err) {
      pending.textContent = 'No pude responder (' + err.message + ').';
      simi.expr('triste', 2);
    }
  });
  return { open, close, toggle: () => (el.classList.contains('open') ? close() : open()) };
}
