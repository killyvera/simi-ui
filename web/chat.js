// chat.js: chat integrado a la escena (IA o KPI). Flujo:
//   bar       barra de texto bajo la carita (Simi hace una expresion al abrirse)
//   thinking  al enviar, la barra se transforma en 3 puntos animados y Simi "piensa"
//   win       al llegar la respuesta Simi se hace a un lado (izquierda; arriba en vertical), aparece la ventana de chat
//             (a la derecha; abajo en vertical) y Simi dice la respuesta
// Opciones:
//   title, placeholder   textos de la ventana y de la barra
//   chips                preguntas sugeridas (botones) bajo la barra y sobre el cuadro de texto de la ventana
//   respond(history, q)  async -> { reply, card?, simulated? }; reply puede llevar [expresion]; card es un Node opcional.
//                        Por defecto habla con /api/chat (serve.js), que guarda la clave en el servidor.
// onLayout('side' | 'center') avisa a la pagina para que acomode a Simi.
async function serverRespond(history) {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-12) }) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.status);
  return { reply: data.reply, simulated: !!data.simulated };
}

export function createChat(simi, { onLayout = () => {}, title = 'Chat con Simi', placeholder = 'Escribe a Simi…', chips = [], respond = serverRespond, welcome = '' } = {}) {
  const chipHtml = chips.map((c) => `<button type="button" class="chip">${c}</button>`).join('');
  const bar = document.createElement('form');
  bar.className = 'chatBar';
  bar.autocomplete = 'off';
  bar.innerHTML = `<input name="q" placeholder="${placeholder}" maxlength="500" aria-label="${placeholder}">
    <button type="button" class="mic" aria-label="Dictar por voz">🎤</button>
    <button class="send" aria-label="Enviar">➤</button>
    <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>`;
  const chipBar = document.createElement('div');
  chipBar.className = 'chatChips';
  chipBar.innerHTML = chipHtml;
  const win = document.createElement('section');
  win.className = 'chatWin';
  win.innerHTML = `<header><span>${title}</span><button type="button" class="x" aria-label="Cerrar">✕</button></header>
    <div class="log"></div>
    <div class="chips">${chipHtml}</div>
    <form autocomplete="off"><input name="q" placeholder="${placeholder}" maxlength="500" aria-label="${placeholder}">
      <button type="button" class="mic" aria-label="Dictar por voz">🎤</button><button class="send" aria-label="Enviar">➤</button></form>`;
  document.body.append(bar, chipBar, win);
  const log = win.querySelector('.log');
  const winForm = win.querySelector('form');
  const history = [];
  let state = 'closed';   // closed | bar | thinking | win
  let waiting = false;

  const setState = (s) => {
    state = s;
    if (s === 'bar' || s === 'thinking') bar.dataset.state = s; else delete bar.dataset.state;   // sin atributo = oculta
    chipBar.classList.toggle('show', s === 'bar');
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
    if (state === 'closed') { setState('bar'); simi.expr('feliz', 1.6); if (welcome && !log.children.length) add('bot', welcome); }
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
    const fromBar = state !== 'win';
    if (fromBar) { if (welcome && log.children.length === 1) log.firstChild.remove(); setState('thinking'); }
    add('user', text);
    const pending = fromBar ? null : add('bot', typing());
    simi.expr('pensativo', 0);
    let res;
    try { res = await respond(history, text); } catch (err) { res = { reply: '[triste] No pude responder (' + err.message + ').' }; }
    waiting = false;
    const shown = res.reply.replace(/\[[^\]]*\]/g, '').trim();
    history.push({ role: 'assistant', content: res.reply });
    const body = document.createElement('div');
    body.textContent = shown;
    if (res.card) body.appendChild(res.card);
    const msg = pending || add('bot', '');
    msg.textContent = ''; msg.appendChild(body);
    log.scrollTop = log.scrollHeight;
    if (res.simulated && !log.querySelector('.note')) add('note', 'Modo simulado: define ANTHROPIC_API_KEY y reinicia serve.js para respuestas reales.');
    if (state !== 'win') { setState('win'); winForm.q.focus({ preventScroll: true }); }
    simi.say(res.reply, () => simi.expr('neutro'));
  }

  // dictado por voz (Web Speech API; en navegadores sin soporte se avisa)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  function startListening() {
    if (!SR) { import('./stage.js').then((m) => m.toast('Tu navegador no permite dictado por voz.')); return; }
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

  for (const f of [bar, winForm]) {
    f.addEventListener('submit', (e) => { e.preventDefault(); const t = f.q.value; f.q.value = ''; send(t); });
    f.querySelector('.mic').addEventListener('click', startListening);
  }
  for (const b of [...chipBar.querySelectorAll('.chip'), ...win.querySelectorAll('.chip')]) b.addEventListener('click', () => send(b.textContent));
  win.querySelector('.x').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && state !== 'closed' && state !== 'thinking') close(); });

  return { open, close, toggle: () => (state === 'closed' ? open() : close()), get isOpen() { return state !== 'closed'; } };
}
