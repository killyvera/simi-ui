// chat.js: chat con IA integrado a la escena. Flujo:
//   bar       barra de texto bajo la carita (Simi hace una expresion al abrirse)
//   thinking  al enviar, la barra se transforma en 3 puntos animados y Simi "piensa"
//   win       al llegar la respuesta Simi se hace a un lado (izquierda; arriba en vertical), aparece la ventana de chat
//             (a la derecha; abajo en vertical) y Simi dice la respuesta
// Habla con /api/chat (serve.js), que guarda la clave en el servidor. Sin clave responde en modo simulado.
// onLayout('side' | 'center') avisa a la pagina para que acomode a Simi.
export function createChat(simi, { onLayout = () => {} } = {}) {
  const bar = document.createElement('form');
  bar.id = 'chatBar';
  bar.autocomplete = 'off';
  bar.innerHTML = `<input name="q" placeholder="Escribe a Simi…" maxlength="500" aria-label="Mensaje para Simi">
    <button type="button" class="mic" aria-label="Dictar por voz">🎤</button>
    <button class="send" aria-label="Enviar">➤</button>
    <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>`;
  const win = document.createElement('section');
  win.id = 'chatWin';
  win.innerHTML = `<header><span>Chat con Simi</span><button type="button" class="x" aria-label="Cerrar chat">✕</button></header>
    <div class="log"></div>
    <form autocomplete="off"><input name="q" placeholder="Escribe a Simi…" maxlength="500" aria-label="Mensaje para Simi">
      <button type="button" class="mic" aria-label="Dictar por voz">🎤</button><button class="send" aria-label="Enviar">➤</button></form>`;
  document.body.append(bar, win);
  const log = win.querySelector('.log');
  const winForm = win.querySelector('form');
  const history = [];
  let state = 'closed';   // closed | bar | thinking | win
  let waiting = false;

  const setState = (s) => {
    state = s;
    if (s === 'bar' || s === 'thinking') bar.dataset.state = s; else delete bar.dataset.state;   // sin atributo = oculta
    win.classList.toggle('open', s === 'win');
    onLayout(s === 'win' ? 'side' : 'center');
  };
  const add = (cls, content) => {
    const m = document.createElement('div');
    m.className = 'msg ' + cls;
    if (typeof content === 'string') m.textContent = content; else m.appendChild(content);
    log.appendChild(m); log.scrollTop = log.scrollHeight;
    return m;
  };
  const typing = () => { const d = document.createElement('span'); d.className = 'dots'; d.innerHTML = '<i></i><i></i><i></i>'; return d; };
  const focus = () => (state === 'win' ? winForm : bar).q.focus({ preventScroll: true });

  function open({ listen = false } = {}) {
    if (state === 'closed') { setState('bar'); simi.expr('feliz', 1.6); }
    requestAnimationFrame(focus);
    if (listen) startListening();
  }
  function close() {
    if (state === 'closed') return;
    stopListening(); simi.stop(); simi.expr('neutro');
    setState('closed');
  }

  async function send(text) {
    text = text.trim();
    if (!text || waiting) return;
    waiting = true;
    history.push({ role: 'user', content: text });
    add('user', text);
    const fromBar = state !== 'win';
    if (fromBar) setState('thinking');
    const pending = fromBar ? null : add('bot', typing());
    simi.expr('pensativo', 0);
    let reply, simulated = false;
    try {
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-12) }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || r.status);
      reply = data.reply; simulated = !!data.simulated;
    } catch (err) {
      reply = '[triste] No pude responder (' + err.message + ').';
    }
    waiting = false;
    const shown = reply.replace(/\[[^\]]*\]/g, '').trim();
    history.push({ role: 'assistant', content: reply });
    if (pending) { pending.textContent = shown; log.scrollTop = log.scrollHeight; } else add('bot', shown);
    if (simulated && !log.querySelector('.note')) add('note', 'Modo simulado: define ANTHROPIC_API_KEY y reinicia serve.js para respuestas reales.');
    if (state !== 'win') { setState('win'); winForm.q.focus({ preventScroll: true }); }
    simi.say(reply, () => simi.expr('neutro'));
  }

  // dictado por voz (Web Speech API; en navegadores sin soporte se avisa)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  function startListening() {
    if (!SR) { add('note', 'Tu navegador no permite dictado por voz.'); if (state !== 'win') toastMsg('Tu navegador no permite dictado por voz.'); return; }
    if (rec) return stopListening();
    rec = new SR();
    rec.lang = 'es-MX'; rec.interimResults = true; rec.maxAlternatives = 1;
    const form = state === 'win' ? winForm : bar;
    document.body.classList.add('listening');
    simi.expr('sorpresa', 1);
    rec.onresult = (e) => {
      const t = [...e.results].map((r) => r[0].transcript).join(' ');
      form.q.value = t;
      if (e.results[e.results.length - 1].isFinal) { stopListening(); send(t); form.q.value = ''; }
    };
    rec.onerror = () => stopListening();
    rec.onend = () => stopListening();
    try { rec.start(); } catch (e) { stopListening(); }
  }
  function stopListening() {
    document.body.classList.remove('listening');
    const r = rec; rec = null;
    if (r) { r.onend = r.onerror = r.onresult = null; try { r.stop(); } catch (e) { /* ya parado */ } }
  }
  const toastMsg = (t) => import('./stage.js').then((m) => m.toast(t));

  for (const f of [bar, winForm]) {
    f.addEventListener('submit', (e) => { e.preventDefault(); const t = f.q.value; f.q.value = ''; send(t); });
    f.querySelector('.mic').addEventListener('click', startListening);
  }
  win.querySelector('.x').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && state !== 'closed' && state !== 'thinking') close(); });

  return { open, close, toggle: () => (state === 'closed' ? open() : close()), get isOpen() { return state !== 'closed'; } };
}
