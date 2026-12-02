// Control remoto en el celular: emparejar, mandar consultas y comandos al mapa, ver el indicador. Sin service worker.
import { createRemoteClient } from './remote-client.js';
import { formatIndicator, kpiView } from './remote-format.js';

const $ = (id) => document.getElementById(id);
const client = createRemoteClient();

const PAIR_ERRORS = {
  codigo_invalido: 'El código no es válido. Revísalo en la pantalla.',
  codigo_caducado: 'El código caducó. Escribe el nuevo que aparece en la pantalla.',
  demasiados_intentos: 'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
  sin_conexion: 'No se pudo conectar. Revisa que estés en la misma red WiFi.',
};
const PILL = {
  on: ['ok', 'Conectado'],
  wait: ['wait', 'Reconectando…'],
  off: ['off', 'Pantalla desconectada'],
};
// más que el peor caso de la pantalla: espera del mapa (25 s) + consulta (QUERY_TIMEOUT_MS = 30 s en remote-bridge.js)
const EXEC_TIMEOUT_MS = 60000;
const RESET_MSG = 'La pantalla se reinició o el enlace caducó; vuelve a emparejar.';

const views = { pair: $('v-pair'), ctl: $('v-ctl'), taken: $('v-taken') };
const headings = { pair: $('pair-h'), ctl: $('q-h'), taken: $('taken-h') };
let current = '';
function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  if (name !== 'ctl') $('pill').hidden = true;
  // al cambiar de vista el foco va a su título (lectores de pantalla y teclado no se quedan en un botón oculto)
  if (current && name !== current) headings[name].focus();
  current = name;
}

// ---- estado de la línea de estado y de las órdenes en curso ----
const statusEl = $('status');
const qBtn = $('q-btn');
const pending = new Map();   // ref -> { kind, timer }
function setStatus(text, kind = '') {
  statusEl.textContent = text;
  if (kind) statusEl.dataset.k = kind; else delete statusEl.dataset.k;
}
function track(ref, kind) {
  const timer = setTimeout(() => { if (pending.delete(ref)) finish(kind, 'Error: sin respuesta de la pantalla', 'err'); }, EXEC_TIMEOUT_MS);
  pending.set(ref, { kind, timer });
  if (kind === 'query') qBtn.disabled = true;
}
function finish(kind, text, k) {
  if (kind === 'query') qBtn.disabled = false;
  setStatus(text, k);
}
function clearPending() {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  qBtn.disabled = false;
  setStatus('');
}

// ---- píldora de conexión ----
function renderPill() {
  const s = client.status;
  const key = s === 'connected' ? (client.screenOnline ? 'on' : 'off') : 'wait';
  const [d, text] = PILL[key];
  const pill = $('pill');
  pill.hidden = false;
  pill.dataset.s = d;
  $('pill-text').textContent = text;
}

let wasConnected = false;
let hadSession = false;   // ya estuvo emparejado: si vuelve a 'unpaired' es porque la pantalla o el enlace dejaron de valer
client.onStatus((s) => {
  if (s === 'takenOver') { clearPending(); wasConnected = false; hadSession = false; show('taken'); return; }
  if (s === 'unpaired') {
    clearPending(); wasConnected = false; show('pair');
    if (hadSession) { hadSession = false; $('pair-err').textContent = RESET_MSG; }
    return;
  }
  hadSession = true;
  show('ctl');
  renderPill();
  if (s === 'connected' && !wasConnected) client.send('sync', {});   // la primera vez; las siguientes las pide el cliente
  wasConnected = s === 'connected' || (wasConnected && s === 'lost');
  if (s === 'lost') setStatus('Reconectando…');
  else if (s === 'connected' && /^(Re)?[Cc]onectando…$/.test(statusEl.textContent)) setStatus('');
});
client.on('peer', renderPill);

// ---- mensajes de la pantalla ----
client.on('exec', (env) => {
  const p = env.payload || {};
  const item = pending.get(p.ref);
  if (!item) return;
  if (p.status === 'running') { setStatus('Ejecutando…'); return; }
  clearTimeout(item.timer);
  pending.delete(p.ref);
  if (p.status === 'done') finish(item.kind, p.reply ? 'Listo · ' + p.reply : 'Listo', 'ok');
  else finish(item.kind, 'Error: ' + (p.error || 'no se pudo ejecutar'), 'err');
});
client.on('ack', (env) => {
  const item = pending.get(env.payload && env.payload.ref);
  if (item && statusEl.textContent === 'Enviando…') setStatus('Ejecutando…');
});

function setMode(mode) {
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  const v = kpiView({ exe: mode === 'exe', hasIndicator: !!lastInd });
  $('kpi-empty').hidden = !v.empty;
  $('kpi-body').hidden = !v.body;
  $('kpi-exe').hidden = !v.exeNote;
}
let lastInd = null;
let mode = 'ventas';
client.on('state', (env) => {
  const p = env.payload || {};
  mode = p.indicator === 'exe' ? 'exe' : 'ventas';
  if (!p.open) lastInd = null;
  setMode(mode);
});

function setDelta(el, text, raw) {
  el.querySelector('span').textContent = text;
  const n = Number(raw);
  const d = !Number.isFinite(n) || text === '—' || n === 0 ? 'none' : n > 0 ? 'up' : 'down';
  el.dataset.d = d;
  const use = el.querySelector('use');
  if (use) use.setAttribute('href', d === 'down' ? '#i-down' : '#i-up');
}
client.on('indicator', (env) => {
  const ind = env.payload;
  if (!ind) return;
  lastInd = ind;
  const f = formatIndicator(ind);
  $('k-title').textContent = f.title;
  $('k-proj').textContent = f.projected;
  $('k-goal').textContent = f.goal;
  $('k-cump').textContent = f.cumpPct;
  const c = Number(ind.cump);
  const w = Number.isFinite(c) && ind.cump !== null ? Math.max(0, Math.min(100, c * 100)) : 0;
  $('k-bar').style.width = w + '%';
  $('k-track').setAttribute('aria-valuenow', String(Math.round(w)));
  const gap = ind.projected != null && ind.goal != null ? Number(ind.projected) - Number(ind.goal) : null;
  setDelta($('k-gap'), f.gap, gap);
  setDelta($('k-prev'), f.vsPrev, ind.vsPrev);
  setMode(mode);
});

// ---- acciones ----
// Sin conexión con la pantalla no se envía: el aviso sale al instante en vez de esperar el tiempo de respuesta.
function sendCmd(kind, type, payload) {
  if (client.status !== 'connected' || !client.screenOnline) { setStatus('Sin conexión con la pantalla', 'err'); return; }
  setStatus('Enviando…');
  track(client.send(type, payload), kind);
}
$('q-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('q').value.trim();
  if (!text || qBtn.disabled) return;
  sendCmd('query', 'query', { text: text.slice(0, 500) });
});
for (const b of document.querySelectorAll('[data-nav]')) {
  b.addEventListener('click', () => sendCmd('nav', 'nav', { action: b.dataset.nav }));
}
for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('click', () => sendCmd('mode', 'mode', { indicator: b.dataset.mode }));
}

// ---- emparejar ----
const codeEl = $('code');
const pairErr = $('pair-err');
const pairBtn = $('pair-btn');
codeEl.addEventListener('input', () => {
  const d = codeEl.value.replace(/\D/g, '').slice(0, 6);
  codeEl.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
  pairErr.textContent = '';
});
async function pair(code) {
  pairErr.textContent = '';
  pairBtn.disabled = true;
  const r = await client.pair(code);
  pairBtn.disabled = false;
  if (!r.ok) { show('pair'); pairErr.textContent = PAIR_ERRORS[r.error] || 'No se pudo conectar. Inténtalo de nuevo.'; }
}
$('pair-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = codeEl.value.replace(/\D/g, '');
  if (code.length !== 6) { pairErr.textContent = 'Escribe los 6 dígitos del código.'; codeEl.focus(); return; }
  pair(code);
});
$('repair').addEventListener('click', () => { show('pair'); codeEl.focus(); });
$('leave').addEventListener('click', () => {
  hadSession = false;   // desconexión a propósito: no es "la pantalla se reinició"
  client.disconnect();
  pairErr.textContent = 'Te desconectaste. Para volver, escribe el código que aparece en la pantalla.';
});

// ---- arranque ----
const urlCode = new URLSearchParams(location.search).get('code');
if (urlCode) history.replaceState(null, '', location.pathname);   // el código no se queda en la barra ni en el historial
if (urlCode && /^\d{6}$/.test(urlCode.replace(/\s/g, ''))) {
  show('ctl');
  setStatus('Conectando…');
  pair(urlCode.replace(/\s/g, ''));
} else if (!client.resume()) {
  show('pair');
}
