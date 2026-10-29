// chat.js: chat integrado a la escena (IA o KPI). Flujo:
//   bar       barra de texto bajo la carita (Simi hace una expresion al abrirse)
//   thinking  al enviar, la barra se transforma en 3 puntos animados y Simi "piensa"
//   docked    al llegar la respuesta Simi se centra en la mitad izquierda con la barra de texto debajo, y en la mitad
//             derecha (el panel #pane) aparece la ventana de chat; Simi dice la respuesta
// Opciones:
//   title, placeholder   textos de la ventana y de la barra
//   chips                preguntas sugeridas (botones) bajo la barra
//   respond(history, q)  async -> { reply, data?, simulated? }; reply puede llevar [expresion]. data = { title, node }
//                        se muestra en una ventana APARTE (no dentro del chat). res.panel = { i, params } abre esa carta en `panel`.
//   panel                panel de cartas apiladas (report-panel.js) para respuestas con datos. Por defecto habla con /api/chat
//                        (serve.js), que guarda la clave en el servidor.
// onLayout('side' | 'center') avisa a la pagina para que acomode a Simi.
import { getPane } from './stage.js';
import { createDeck } from './deck.js';
import { use3D } from './ui-mode.js';

export async function serverRespond(history, context = '') {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-12), context: String(context).slice(0, 1500) }) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.status);
  return { reply: data.reply, simulated: !!data.simulated };
}

const MAX_DATA = 6;   // tarjetas de datos en el mazo (la mas antigua se descarta)

export function createChat(simi, { onLayout = () => {}, title = 'Chat con Simi', placeholder = 'Escribe a Simi…', chips = [], respond = serverRespond, panel = null } = {}) {
  const pane = getPane();
  const bar = document.createElement('form');
  bar.className = 'chatBar';
  bar.autocomplete = 'off';
  bar.innerHTML = `<input name="q" placeholder="${placeholder}" maxlength="500" aria-label="${placeholder}">
    <button type="button" class="mic" aria-label="Dictar por voz"><i class="ti ti-microphone" aria-hidden="true"></i></button>
    <button class="send" aria-label="Enviar"><i class="ti ti-send" aria-hidden="true"></i></button>
    <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>`;
  const chipBar = document.createElement('div');
  chipBar.className = 'chatChips';
  chipBar.innerHTML = chips.map((c) => `<button type="button" class="chip">${c}</button>`).join('');
  const win = document.createElement('section');
  win.className = 'win chatWin';
  win.innerHTML = `<header><span>${title}</span><button type="button" class="x" aria-label="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button></header><div class="log"></div>`;
  document.body.append(bar, chipBar);
  if (!panel) pane.appendChild(win);
  const log = win.querySelector('.log');
  const history = [];
  let state = 'closed';   // closed | bar | thinking | docked
  let waiting = false;
  let dataWin = null, dataDeck = null;   // una ventana con un mazo de tarjetas deslizables; cada respuesta con datos agrega una

  const setState = (s) => {
    state = s;
    if (s === 'closed') delete bar.dataset.state; else bar.dataset.state = s;   // sin atributo = oculta
    chipBar.classList.toggle('show', s === 'bar' || s === 'docked');
    win.classList.toggle('open', s === 'docked');
    if (panel) { if (s === 'docked' && !panel.isOpen) panel.open(); else if (s !== 'docked' && panel.isOpen) panel.close(); }
    onLayout(s === 'docked' ? 'side' : 'center');
  };
  const add = (cls, content) => {
    const m = document.createElement('div');
    m.className = 'msg ' + cls;
    if (typeof content === 'string') m.textContent = content; else m.appendChild(content);
    log.appendChild(m); log.scrollTop = log.scrollHeight;
    return m;
  };
  const typing = () => { const d = document.createElement('span'); d.className = 'dots'; d.innerHTML = '<i></i><i></i><i></i>'; return d; };

  // datos (KPI, graficas...) en su propia ventana de la mitad derecha, como tarjetas deslizables (deck.js)
  function showData({ title: t, node }) {
    if (!dataWin) {
      dataWin = document.createElement('section');
      dataWin.className = 'win deckWin dataWin';
      dataWin.innerHTML = '<header><span>Datos</span><button type="button" class="x" aria-label="Cerrar datos"><i class="ti ti-x" aria-hidden="true"></i></button></header>';
      dataDeck = createDeck({ label: 'Datos de ' + title, mode: use3D('cards') ? '3d' : 'flat' });   // relieve de las vecinas segun Configuracion
      dataWin.appendChild(dataDeck.el);
      dataWin.querySelector('.x').addEventListener('click', removeData);
      pane.insertBefore(dataWin, win);
      requestAnimationFrame(() => dataWin && dataWin.classList.add('open'));
    }
    dataDeck.add({ title: t, render: (host) => host.appendChild(node) }, { focus: true });
    while (dataDeck.count > MAX_DATA) dataDeck.remove(0);
  }
  function removeData() {
    if (dataDeck) dataDeck.destroy();
    if (dataWin) dataWin.remove();
    dataWin = dataDeck = null;
  }

  function open({ listen = false } = {}) {
    if (state === 'closed') { setState('bar'); simi.expr('feliz', 1.6); }
    requestAnimationFrame(() => bar.q.focus({ preventScroll: true }));
    if (listen) startListening();
  }
  function close() {
    if (state === 'closed') return;
    stopListening(); simi.stop(); simi.expr('neutro');
    removeData();
    setState('closed');
  }

  async function send(text) {
    text = text.trim();
    if (!text || waiting) return;
    waiting = true;
    history.push({ role: 'user', content: text });
    const fromBar = state === 'bar';
    if (fromBar) setState('thinking');
    add('user', text);
    const pending = fromBar ? null : add('bot', typing());
    simi.expr('pensativo', 0);
    let res;
    try { res = await respond(history, text); } catch (err) { res = { reply: '[triste] No pude responder (' + err.message + ').' }; }
    waiting = false;
    const shown = res.reply.replace(/\[[^\]]*\]/g, '').trim();
    history.push({ role: 'assistant', content: res.reply });
    if (pending) pending.textContent = shown; else add('bot', shown);
    log.scrollTop = log.scrollHeight;
    if (res.simulated && !log.querySelector('.note')) add('note', 'Modo simulado: define ANTHROPIC_API_KEY y reinicia serve.js para respuestas reales.');
    if (res.data) showData(res.data);
    if (state !== 'docked') { setState('docked'); bar.q.focus({ preventScroll: true }); }
    // con panel: una respuesta con datos lleva a su carta; las demas, a la conversacion (carta 0)
    if (panel) panel.goTo(res.panel ? res.panel.i : 0, res.panel ? res.panel.params : undefined);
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
    document.body.classList.add('listening');
    simi.expr('sorpresa', 1);
    rec.onresult = (e) => {
      const t = [...e.results].map((r) => r[0].transcript).join(' ');
      bar.q.value = t;
      if (e.results[e.results.length - 1].isFinal) { stopListening(); send(t); bar.q.value = ''; }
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

  bar.addEventListener('submit', (e) => { e.preventDefault(); const t = bar.q.value; bar.q.value = ''; send(t); });
  bar.querySelector('.mic').addEventListener('click', startListening);
  for (const b of chipBar.querySelectorAll('.chip')) b.addEventListener('click', () => send(b.textContent));
  win.querySelector('.x').addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && state !== 'closed' && state !== 'thinking') close(); });

  return {
    open, close, toggle: () => (state === 'closed' ? open() : close()),
    ask: (text) => { open(); send(text); },
    get isOpen() { return state !== 'closed'; },
    logEl: log,
  };
}
