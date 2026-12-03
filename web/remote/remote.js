// Control remoto en el celular: emparejar, pestañas (Buscar, Micrófono, Control, Dashboards, Ajustes), panel táctil, consultas y comandos al mapa,
// ver el indicador. Sin service worker.
import { createRemoteClient } from './remote-client.js';
import { createRecorder, alSoltar, MAX_MS } from './remote-recorder.js';
import { formatIndicator, kpiView, aplicarTarjeta, terminarConsulta, TARJETA_VACIA } from './remote-format.js';
import { createGestureTracker, createGestureStream, panelKey } from './remote-touchpad.js';
import { startGlass } from './remote-glass.js';

const $ = (id) => document.getElementById(id);
const client = createRemoteClient();

const PAIR_ERRORS = {
  codigo_invalido: 'El código no es válido. Revísalo en la pantalla.',
  codigo_caducado: 'El código caducó. Escribe el nuevo que aparece en la pantalla.',
  demasiados_intentos: 'Demasiados intentos. Espera un minuto e inténtalo de nuevo.',
  sin_conexion: 'No se pudo conectar. Revisa que estés en la misma red WiFi.',
};
// punto de estado: color + texto oculto (el estado no depende solo del color)
const PILL = {
  on: ['ok', 'Conectado'],
  wait: ['wait', 'Reconectando…'],
  off: ['off', 'Pantalla desconectada'],
};
// más que el peor caso de la pantalla: espera del mapa (25 s) + consulta (QUERY_TIMEOUT_MS = 30 s en remote-bridge.js)
const EXEC_TIMEOUT_MS = 60000;
const SOON_MS = 3500;
const RESET_MSG = 'La pantalla se reinició o el enlace caducó; vuelve a emparejar.';

// ---- pestañas (patrón de pestañas de WAI-ARIA: tabindex móvil, flechas, Inicio y Fin) ----
const tabs = [...document.querySelectorAll('[role="tab"]')];
const controlTab = $('tab-control');
const micTab = $('tab-mic');
function selectTab(tab, focus) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (tab !== micTab && recorder.estado === 'grabando') cancelRec('Grabación cancelada: cambiaste de sección.');   // la grabación no sigue con el panel oculto
  if (tab !== controlTab) dropPointers();   // un gesto a medias no sigue con el panel oculto
  if (focus) tab.focus();
  moverGota(tab, true);
}
// ---- gota de la barra: viaja a la pestaña elegida estirándose en la dirección del movimiento y se asienta con un rebote ----
const gota = document.querySelector('.tabs-drop');
let gotaEn = null;   // pestaña donde está la gota (null = oculta: el micrófono, en otra píldora)
function moverGota(tab, animar) {
  if (!gota) return;
  const enBarra = tab.parentElement === gota.parentElement;
  const x = tab.offsetLeft, y = tab.offsetTop;
  gota.style.width = tab.offsetWidth + 'px';
  gota.style.height = tab.offsetHeight + 'px';
  const quieto = `translate(${x}px, ${y}px)`;
  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  gota.getAnimations().forEach((a) => a.cancel());
  if (!enBarra) {   // al micrófono: la gota se encoge y se desvanece hacia la derecha
    if (animar && !reducido && gotaEn) {
      gota.animate([{ transform: gota.style.transform, opacity: 1 }, { transform: gota.style.transform + ' scale(.4)', opacity: 0 }], { duration: 220, easing: 'ease-in' });
    }
    gota.removeAttribute('data-on');
    gotaEn = null;
    return;
  }
  const desde = gotaEn && gotaEn !== tab ? gotaEn.offsetLeft : null;
  gota.style.transform = quieto;
  gota.setAttribute('data-on', '');
  if (!animar || reducido) { gotaEn = tab; return; }
  if (desde === null) {   // vuelve a la barra (o primera vez): aparece con un rebote
    gota.animate([
      { transform: quieto + ' scale(.5)', opacity: 0 },
      { transform: quieto + ' scale(1.1, .92)', opacity: 1, offset: 0.6 },
      { transform: quieto + ' scale(1)', opacity: 1 },
    ], { duration: 420, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
  } else {
    // a mitad del viaje la gota se alarga hacia donde va y se aplasta; al llegar se pasa un poco, se ensancha y se asienta
    const d = x - desde;
    const k = Math.min(1, Math.abs(d) / 120);   // más estirada mientras más lejos va
    const at = (px) => `translate(${px}px, ${y}px)`;
    gota.animate([
      { transform: at(desde) + ' scale(1, 1)' },
      { transform: at(desde + d * 0.45) + ` scale(${1 + 0.45 * k}, ${1 - 0.2 * k})`, offset: 0.4 },
      { transform: at(x + Math.sign(d) * 4) + ' scale(.9, 1.08)', offset: 0.72 },
      { transform: at(x) + ' scale(1.04, .97)', offset: 0.86 },
      { transform: at(x) + ' scale(1, 1)' },
    ], { duration: 560, easing: 'cubic-bezier(.3, .7, .3, 1)' });
  }
  gotaEn = tab;
}
// posición inicial y al cambiar el tamaño (en pantallas angostas las pestañas son más chicas)
requestAnimationFrame(() => moverGota(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || controlTab, false));
addEventListener('resize', () => { const t = tabs.find((x) => x.getAttribute('aria-selected') === 'true'); if (t) moverGota(t, false); });
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t, false));
  t.addEventListener('keydown', (e) => {
    const n = tabs.length;
    const j = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    selectTab(tabs[j], true);
  });
});

// ---- aviso "Próximamente": una sola región aria-live compartida ----
const soonEl = $('soon');
let soonTimer = 0;
function avisar(text) {
  clearTimeout(soonTimer);
  soonEl.textContent = '';   // vacía primero: el mismo texto se vuelve a anunciar
  setTimeout(() => { soonEl.textContent = text; }, 30);
  soonTimer = setTimeout(() => { soonEl.textContent = ''; }, SOON_MS);
}
function soon() { avisar('Próximamente'); }
for (const b of document.querySelectorAll('[data-soon]')) b.addEventListener('click', soon);

// nombre de la pantalla (configurable en el servidor); si no responde se queda el de por omisión
async function loadScreenName() {
  try {
    const r = await fetch('/api/remote/status');
    const j = r.ok ? await r.json() : null;
    const n = j && typeof j.screenName === 'string' ? j.screenName.trim() : '';
    if (n) $('screen-name').textContent = n;
  } catch { /* sin respuesta: nombre por omisión */ }
}

const views = { pair: $('v-pair'), ctl: $('v-ctl'), taken: $('v-taken') };
const headings = { pair: () => $('pair-h'), ctl: () => controlTab, taken: () => $('taken-h') };
let current = '';
function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  if (name !== 'ctl') {
    $('top').hidden = true;
    // takenOver / unpaired con la confirmación abierta: se cierra sin 'ok' (no desconecta ni pisa el aviso de la vista nueva)
    const dlg = $('leave-dlg');
    if (dlg.open) dlg.close();
  }
  else {
    $('top').hidden = false;
    if (current !== 'ctl') selectTab(controlTab, false);   // al conectar se abre Control
    renderPad();
  }
  // al cambiar de vista el foco va a su título (o a la pestaña Control): lectores de pantalla y teclado no se quedan en un botón oculto
  if (current && name !== current) headings[name]().focus();
  current = name;
}

// ---- líneas de estado (una por pestaña) y órdenes en curso ----
const statusEls = { query: $('status'), nav: $('ctl-status'), mode: $('dash-status') };
const qBtn = $('q-btn');
const pending = new Map();   // ref -> { kind, timer }
function setStatus(text, k = '', kind = 'query') {
  const el = statusEls[kind];
  // la respuesta de Control (p. ej. apagar) también se ve y se anuncia desde otra pestaña, en la región compartida
  if (kind === 'nav' && text && !/…$/.test(text) && controlTab.getAttribute('aria-selected') !== 'true') avisar(text);
  el.textContent = text;
  if (k) el.dataset.k = k; else delete el.dataset.k;
}
// estado de la conexión: sale en las tres pestañas
function setAllStatus(text) { for (const kind of Object.keys(statusEls)) setStatus(text, '', kind); }
function track(ref, kind) {
  const timer = setTimeout(() => {
    if (!pending.delete(ref)) return;
    if (kind === 'query') setTarjeta(terminarConsulta(tarjeta, ref));
    finish(kind, 'Error: sin respuesta de la pantalla', 'err');
  }, EXEC_TIMEOUT_MS);
  pending.set(ref, { kind, timer });
  if (kind === 'query') qBtn.disabled = true;
}
function finish(kind, text, k) {
  if (kind === 'query') qBtn.disabled = false;
  setStatus(text, k, kind);
}
function clearPending() {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  qBtn.disabled = false;
  setAllStatus('');
  clearTimeout(adoptTimer);
  ultimoRef = null;
  setTarjeta(TARJETA_VACIA);
}

// ---- tarjeta de la consulta (zona de Buscar) ----
let tarjeta = TARJETA_VACIA;
let adoptTimer = null;
let ultimoRef = null;   // id del último query enviado; null = aún ninguno en esta carga (se adopta el que reenvía la pantalla en sync)
function renderTarjeta() {
  $('card').innerHTML = tarjeta.html;
  $('card').hidden = !tarjeta.html;
  $('card-live').textContent = tarjeta.anuncio;
}
function setTarjeta(next) {
  if (next === tarjeta) return;
  tarjeta = next;
  renderTarjeta();
}
client.on('tarjeta', (env) => {
  const next = aplicarTarjeta(tarjeta, env.payload, ultimoRef);
  const adoptada = ultimoRef == null && next !== tarjeta;
  if (adoptada) ultimoRef = next.ref;
  setTarjeta(next);
  // "Consultando…" adoptado al reconectar no tiene entrada en pending: un tope propio evita que se quede colgado
  if (adoptada && next.estado === 'cargando') {
    const ref = next.ref;
    clearTimeout(adoptTimer);
    adoptTimer = setTimeout(() => setTarjeta(terminarConsulta(tarjeta, ref)), EXEC_TIMEOUT_MS);
  }
});

// ---- píldora de conexión ----
function renderPill() {
  const s = client.status;
  const key = s === 'connected' ? (client.screenOnline ? 'on' : 'off') : 'wait';
  const [d, text] = PILL[key];
  $('pill').dataset.s = d;
  $('pill-text').textContent = text;
}

let wasConnected = false;
let hadSession = false;   // ya estuvo emparejado: si vuelve a 'unpaired' es porque la pantalla o el enlace dejaron de valer
client.onStatus((s) => {
  if (s === 'takenOver') { resetRec(); clearPending(); wasConnected = false; hadSession = false; show('taken'); return; }
  if (s === 'unpaired') {
    resetRec(); clearPending(); wasConnected = false; show('pair');
    if (hadSession) { hadSession = false; $('pair-err').textContent = RESET_MSG; }
    return;
  }
  hadSession = true;
  show('ctl');
  renderPill();
  if (s === 'connected' && !wasConnected) client.send('sync', {});   // la primera vez; las siguientes las pide el cliente
  if (s !== 'connected') { mapOpen = null; asleep = false; }   // el próximo state (sync) dice si el mapa sigue abierto y en reposo
  wasConnected = s === 'connected' || (wasConnected && s === 'lost');
  if (s === 'lost') setAllStatus('Reconectando…');
  else if (s === 'connected') {
    for (const [kind, el] of Object.entries(statusEls)) if (/^(Re)?[Cc]onectando…$/.test(el.textContent)) setStatus('', '', kind);
  }
  renderPad();
});
client.on('peer', () => { renderPill(); renderPad(); });

// ---- mensajes de la pantalla ----
client.on('exec', (env) => {
  const p = env.payload || {};
  const item = pending.get(p.ref);
  // también para una consulta adoptada al reconectar (sin entrada en pending): al terminar sin tarjeta se limpia "Consultando…"
  if (p.status === 'done' || p.status === 'error') setTarjeta(terminarConsulta(tarjeta, p.ref));
  if (!item) return;
  if (p.status === 'running') { setStatus('Ejecutando…', '', item.kind); return; }
  clearTimeout(item.timer);
  pending.delete(p.ref);
  if (p.status === 'done') finish(item.kind, p.reply ? 'Listo · ' + p.reply : 'Listo', 'ok');
  else finish(item.kind, 'Error: ' + (p.error || 'no se pudo ejecutar'), 'err');
});
client.on('ack', (env) => {
  const item = pending.get(env.payload && env.payload.ref);
  if (item && statusEls[item.kind].textContent === 'Enviando…') setStatus('Ejecutando…', '', item.kind);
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
let mapOpen = null;   // último state de la pantalla: true, false o null (aún no se sabe)
let asleep = false;   // la pantalla está en reposo (state.asleep)
client.on('state', (env) => {
  const p = env.payload || {};
  mode = p.indicator === 'exe' ? 'exe' : 'ventas';
  if (!p.open) lastInd = null;
  mapOpen = !!p.open;
  asleep = mapOpen && p.asleep === true;
  setMode(mode);
  renderPad();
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
  if (client.status !== 'connected' || !client.screenOnline) { setStatus('Sin conexión con la pantalla', 'err', kind); return false; }
  setStatus('Enviando…', '', kind);
  const ref = client.send(type, payload);
  if (kind === 'query') { ultimoRef = ref; setTarjeta(TARJETA_VACIA); }   // la tarjeta anterior ya no corresponde
  track(ref, kind);
  return true;
}
// Única vía para mandar una consulta (la usan Buscar y el texto transcrito del micrófono). Devuelve true solo si se envió.
function enviarConsulta(raw) {
  const text = String(raw).trim();
  if (!text || qBtn.disabled) return false;
  return sendCmd('query', 'query', { text: text.slice(0, 500) });
}
$('q-form').addEventListener('submit', (e) => {
  e.preventDefault();
  enviarConsulta($('q').value);
});

// ---- micrófono: graba (≤ 30 s), manda el audio solo al servidor local y, si hay motor, deja el texto editable ----
const MAX_BYTES = 2097152;   // mismo tope que el servidor (remote-transcribe)
const recBtn = $('rec-btn');
const recForm = $('rec-form');
const recText = $('rec-text');
let recTick = 0;
let transcribiendo = false;
let finalizando = false;   // stop + subida en curso: evita un segundo envío del mismo audio
let recRun = 0;   // número de grabación vigente: un resultado tardío de una cancelada se ignora
const fmtT = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const recLimit = fmtT(MAX_MS);
function recMsg(text, k = '') { const el = $('rec-status'); el.textContent = text; if (k) el.dataset.k = k; else delete el.dataset.k; }
function recAnnounce(text) { $('rec-live').textContent = text; }
function renderRec() {
  const on = recorder.estado === 'grabando';
  recBtn.setAttribute('aria-pressed', String(on));
  $('rec-label').textContent = on ? 'Detener' : 'Grabar';
  $('rec-time').textContent = fmtT(recorder.elapsedMs) + ' / ' + recLimit;
  micTab.toggleAttribute('data-rec', on);   // el micrófono de la barra muestra que se está grabando
}
function stopTick() { clearInterval(recTick); recTick = 0; }
const recorder = createRecorder({
  onLimite: () => finishRec(),   // tope de 30 s: se detiene sola y se manda lo grabado
  onInterrumpida: () => {        // permiso retirado o micrófono tomado: se descarta sin enviar
    recRun++; stopTick(); finalizando = false; recBtn.disabled = !micSeguro; renderRec();
    recMsg('La grabación se interrumpió y se descartó. Vuelve a grabar.', 'err');
    recAnnounce('Grabación interrumpida');
  },
});
const RECORD_ERRORS = {
  permiso: 'No hay permiso para usar el micrófono. Permítelo en los ajustes del sitio del navegador (el candado junto a la dirección) y vuelve a intentar.',
  no_soportado: 'Este navegador no puede grabar audio.',
  sin_microfono: 'No se encontró un micrófono en este dispositivo.',
};
const TRANSCRIBE_ERRORS = {
  no_disponible: 'La transcripción aún no está disponible',
  audio_demasiado_grande: 'El audio es demasiado grande. Graba algo más corto.',
  audio_vacio: 'No se grabó audio. Vuelve a intentar.',
  tipo_no_admitido: 'Este navegador grabó en un formato que no se puede transcribir.',
  motor_fallo: 'No se pudo transcribir el audio. Inténtalo de nuevo.',
  sin_conexion: 'No se pudo enviar el audio. Revisa la conexión.',
  tiempo_agotado: 'La transcripción tardó demasiado. Inténtalo de nuevo.',
  sin_sesion: 'No se pudo enviar el audio. Vuelve a emparejar.',
};
const micSeguro = typeof isSecureContext === 'boolean' && isSecureContext && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
if (!micSeguro) {
  // el navegador solo da el micrófono en https (o localhost)
  recBtn.disabled = true;
  recMsg('El micrófono solo funciona en una conexión segura: abre el control con https (por ejemplo https://' + location.hostname + ':8443).', 'err');
}
async function finishRec() {
  if (finalizando) return;
  finalizando = true;
  const run = recRun;
  try { await finishRecInner(run); } finally { if (run === recRun) finalizando = false; }
}
async function finishRecInner(run) {
  stopTick();
  const blob = await recorder.stop();
  renderRec();
  if (run !== recRun) return;
  recBtn.disabled = false;
  if (!blob) { recMsg('No se grabó audio. Vuelve a intentar.', 'err'); return; }
  if (blob.size > MAX_BYTES) { recMsg(TRANSCRIBE_ERRORS.audio_demasiado_grande, 'err'); return; }
  recAnnounce('Grabación detenida. Transcribiendo.');
  recMsg('Transcribiendo…');
  recBtn.disabled = true;
  transcribiendo = true;
  const r = await client.transcribe(blob);
  if (run !== recRun) return;
  transcribiendo = false;
  recBtn.disabled = false;
  if (r.ok && r.texto.trim()) {
    recMsg('Revisa el texto y envíalo.', 'ok');
    recText.value = r.texto.trim().slice(0, 500);
    recForm.hidden = false;
    recText.focus();
  } else if (r.ok) {
    recMsg('No se entendió el audio. Vuelve a intentar.', 'err');
  } else {
    recMsg(TRANSCRIBE_ERRORS[r.error] || TRANSCRIBE_ERRORS.motor_fallo, r.error === 'no_disponible' ? '' : 'err');
  }
}
// Descarta la grabación en curso (y la transcripción pendiente) sin enviar nada.
function cancelRec(text = '') {
  const was = recorder.estado === 'grabando';
  const busy = transcribiendo;
  recRun++;
  transcribiendo = false;
  finalizando = false;
  stopTick();
  recorder.cancel();
  recBtn.disabled = !micSeguro;
  renderRec();
  if (was) { recMsg(text, text ? 'err' : ''); recAnnounce(text || 'Grabación cancelada'); }
  else if (busy) recMsg('');
}
// Desconexión: además se borra el texto transcrito.
function resetRec() {
  cancelRec();
  recForm.hidden = true;
  recText.value = '';
  if (micSeguro) recMsg('');
}
async function iniciarRec() {
  if (recorder.estado !== 'inactivo' || finalizando) return;
  recRun++;
  recForm.hidden = true;
  recText.value = '';
  recMsg('');
  const run = recRun;
  const r = await recorder.start();
  if (run !== recRun) { recorder.cancel(); return; }   // se canceló mientras el navegador pedía permiso
  if (!r.ok) { recMsg(RECORD_ERRORS[r.error] || RECORD_ERRORS.permiso, 'err'); return; }
  recAnnounce('Grabando');
  renderRec();
  recTick = setInterval(renderRec, 250);
}
// Un solo botón, dos formas de usarlo (como pide la especificación):
//  - mantener: al apretar empieza; si se suelta después de HOLD_MS, se detiene al soltar;
//  - tocar: si se suelta antes, sigue grabando y el siguiente toque la detiene.
// Con teclado (Enter o Espacio) siempre es alternar. El click que sigue a un pointerdown que ya inició se ignora.
let ptrDown = false;
let holdSince = 0;
let ignoreClickUntil = 0;
recBtn.addEventListener('pointerdown', async (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (recBtn.disabled || recorder.estado !== 'inactivo' || finalizando) return;   // grabando: el toque que detiene llega por click
  ptrDown = true;
  holdSince = 0;
  ignoreClickUntil = Infinity;
  try { recBtn.setPointerCapture(e.pointerId); } catch { /* sin captura sigue funcionando sobre el botón */ }
  await iniciarRec();
  // si ya lo soltó mientras el navegador pedía permiso, queda en modo toque
  if (ptrDown && recorder.estado === 'grabando') holdSince = Date.now();
});
function soltarRec(e) {
  if (!ptrDown) return;
  ptrDown = false;
  ignoreClickUntil = e.type === 'pointercancel' ? 0 : Date.now() + 400;
  if (holdSince && recorder.estado === 'grabando' && alSoltar(Date.now() - holdSince) === 'detener') finishRec();
  holdSince = 0;
}
recBtn.addEventListener('pointerup', soltarRec);
recBtn.addEventListener('pointercancel', soltarRec);
recBtn.addEventListener('lostpointercapture', soltarRec);   // sin pointerup (p. ej. el sistema retiró el puntero): no deja el toque ignorado para siempre
recBtn.addEventListener('contextmenu', (e) => e.preventDefault());   // sin menú al mantener el dedo
recBtn.addEventListener('click', () => {
  if (Date.now() < ignoreClickUntil) return;
  if (recorder.estado === 'grabando') finishRec();
  else if (recorder.estado === 'inactivo') iniciarRec();
});
// Micrófono de la barra: un toque abre la sección; mantenerlo pulsado (MIC_HOLD_MS) abre la sección y graba hasta soltar.
// El click que sigue a una pulsación larga se ignora (si no, volvería a seleccionar la pestaña, que ya lo está).
const MIC_HOLD_MS = 350;
let micHoldTimer = 0;
let micHolding = false;   // la grabación en curso empezó manteniendo el micrófono de la barra
let micIgnoreClick = false;
micTab.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  micIgnoreClick = false;
  try { micTab.setPointerCapture(e.pointerId); } catch { /* sin captura sigue funcionando sobre el botón */ }
  clearTimeout(micHoldTimer);
  micHoldTimer = setTimeout(async () => {
    micHoldTimer = 0;
    micIgnoreClick = true;
    selectTab(micTab, false);
    if (!micSeguro || recBtn.disabled || recorder.estado !== 'inactivo' || finalizando) return;   // el panel explica por qué
    micHolding = true;
    await iniciarRec();
    if (!micHolding && recorder.estado === 'grabando') finishRec();   // lo soltó mientras el navegador pedía permiso
  }, MIC_HOLD_MS);
}, { capture: true });
function soltarMic(e) {
  if (micHoldTimer) { clearTimeout(micHoldTimer); micHoldTimer = 0; return; }   // toque corto: el click abre la sección
  if (!micHolding) return;
  micHolding = false;
  if (e.type === 'pointercancel' && recorder.estado === 'grabando') { cancelRec('Grabación cancelada.'); return; }
  if (recorder.estado === 'grabando') finishRec();
}
micTab.addEventListener('pointerup', soltarMic);
micTab.addEventListener('pointercancel', soltarMic);
micTab.addEventListener('lostpointercapture', soltarMic);
micTab.addEventListener('contextmenu', (e) => e.preventDefault());   // sin menú al mantener el dedo
micTab.addEventListener('click', (e) => {
  if (!micIgnoreClick) return;
  micIgnoreClick = false;
  e.stopImmediatePropagation();
}, true);
recForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!enviarConsulta(recText.value)) {   // sin conexión u otra consulta en curso: el texto editado se queda
    recMsg('No se pudo enviar ahora. Revisa la conexión con la pantalla e inténtalo de nuevo.', 'err');
    return;
  }
  recForm.hidden = true;
  recText.value = '';
  recMsg('');
  selectTab($('tab-buscar'), true);   // la respuesta se ve en Buscar
});
// pestaña oculta o página en segundo plano: el sistema puede cortar el micrófono, así que se descarta sin enviar
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') cancelRec('La grabación se canceló porque saliste de la página.');
});
for (const b of document.querySelectorAll('[data-nav]')) {
  b.addEventListener('click', () => sendCmd('nav', 'nav', { action: b.dataset.nav }));
}
$('power').addEventListener('click', () => sendCmd('nav', 'nav', { action: asleep ? 'wake' : 'sleep' }));
for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('click', () => sendCmd('mode', 'mode', { indicator: b.dataset.mode }));
}

// ---- panel táctil: Pointer Events -> reconocedor -> stream (un envío a la vez) ----
const tp = $('tp');
const padArea = $('pad-area');
const padOff = $('pad-off');
const tracker = createGestureTracker();
const stream = createGestureStream((type, payload) => client.sendNow(type, payload));
const pointers = new Set();   // dedos que el reconocedor está siguiendo

// 'ok' (se mandan gestos), 'closed' (mapa cerrado), 'asleep' (en reposo) o el texto de por qué no hay conexión
function padState() {
  if (client.status === 'connecting' || client.status === 'unpaired') return 'Conectando…';   // 'unpaired' mientras empareja (?code=)
  if (client.status !== 'connected') return 'Reconectando…';   // solo 'lost'
  if (!client.screenOnline) return 'Pantalla desconectada';
  if (mapOpen === false) return 'closed';
  return asleep ? 'asleep' : 'ok';
}
const canGesture = () => padState() === 'ok';

// Suelta los dedos en curso sin fling ni toques (pestaña oculta, conexión perdida, mapa cerrado).
function dropPointers() {
  for (const id of pointers) {
    tracker.cancel(id);
    try { tp.releasePointerCapture(id); } catch { /* ya no la tenía */ }
  }
  pointers.clear();
}

function renderPad() {
  const st = padState();
  const off = st !== 'ok';
  if (off) { stream.reset(); dropPointers(); }   // RF-214: nada se acumula para después
  // si el foco estaba en el panel o sus botones, pasa al aviso (inert lo dejaría en el cuerpo de la página)
  const hadFocus = off && padArea.contains(document.activeElement);
  padArea.inert = off;
  padOff.hidden = !off;
  $('pad-off-t').textContent = st === 'closed' ? 'El mapa no está abierto' : st === 'asleep' ? 'Pantalla en reposo' : off ? st : '';
  $('pad-show').hidden = st !== 'closed';
  // en reposo: Regresar, Inicio y Ajustar vista no hacen nada; el botón de apagar refleja el estado
  for (const b of document.querySelectorAll('[data-nav="back"], [data-nav="home"], [data-nav="frame"], [data-mode]')) b.disabled = st === 'asleep';
  const power = $('power');
  power.setAttribute('aria-pressed', String(asleep));
  if (hadFocus) (st === 'closed' ? $('pad-show') : st === 'asleep' ? power : $('tab-control')).focus();
}

function feed(events) {
  if (!events.length) return;
  if (!canGesture()) { stream.reset(); return; }
  for (const ev of events) {
    if (ev.type === 'move') stream.push(ev);
    else if (ev.type === 'fling') stream.fling(ev);
    else if (ev.type === 'doubleTap') sendCmd('nav', 'nav', { action: 'zoomIn' });
    else if (ev.type === 'twoFingerTap') sendCmd('nav', 'nav', { action: 'zoomOut' });
  }
}
const outside = (e) => {
  const r = tp.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
};
tp.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!canGesture()) return;
  tracker.setWidth(tp.clientWidth);
  try { tp.setPointerCapture(e.pointerId); } catch { /* sin captura sigue funcionando dentro del panel */ }
  pointers.add(e.pointerId);
  feed(tracker.down(e.pointerId, e.clientX, e.clientY));
});
tp.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  // un dedo que sale del panel termina el gesto como si se hubiera soltado
  if (outside(e)) { endPointer(e); return; }
  feed(tracker.move(e.pointerId, e.clientX, e.clientY));
});
function endPointer(e) {
  if (!pointers.delete(e.pointerId)) return;
  feed(tracker.up(e.pointerId, e.clientX, e.clientY));
  try { tp.releasePointerCapture(e.pointerId); } catch { /* ya la soltó */ }
}
tp.addEventListener('pointerup', endPointer);
function cancelPointer(e) {
  if (!pointers.delete(e.pointerId)) return;
  tracker.cancel(e.pointerId);
}
tp.addEventListener('pointercancel', cancelPointer);
tp.addEventListener('lostpointercapture', cancelPointer);
// sin menú contextual ni arrastre de imagen al mantener el dedo
tp.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', () => tracker.setWidth(tp.clientWidth));

// teclado con el panel enfocado: flechas, + y −
tp.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const action = panelKey(e.key);
  if (!action) return;
  e.preventDefault();
  if (e.repeat) {
    // mantener una flecha: solo se repite si el anterior ya recibió respuesta (no se encolan tras una consulta larga)
    if (!action.startsWith('pan') || [...pending.values()].some((p) => p.kind === 'nav')) return;
  }
  sendCmd('nav', 'nav', { action });
});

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

// ---- desconectar: X del encabezado -> confirmación ----
const leaveDlg = $('leave-dlg');
$('leave-x').addEventListener('click', () => {
  leaveDlg.returnValue = '';
  if (typeof leaveDlg.showModal === 'function') leaveDlg.showModal();
  else if (confirm('¿Desconectar de la pantalla?')) leave();   // navegador sin <dialog>
});
// el submit del formulario (method="dialog") sale siempre al tocar un botón; el evento close no llega en todos los navegadores
leaveDlg.querySelector('form').addEventListener('submit', (e) => {
  if (!e.submitter || e.submitter.value !== 'ok') return;   // Cancelar: el diálogo se cierra solo
  e.preventDefault();
  leaveDlg.close('ok');
  leave();
});
function leave() {
  hadSession = false;   // desconexión a propósito: no es "la pantalla se reinició"
  client.disconnect();
  pairErr.textContent = 'Te desconectaste. Para volver, escribe el código que aparece en la pantalla.';
}

// ---- arranque ----
startGlass();   // refracción del vidrio líquido (solo Chromium; en iOS queda el vidrio CSS)
loadScreenName();
const urlCode = new URLSearchParams(location.search).get('code');
if (urlCode) history.replaceState(null, '', location.pathname);   // el código no se queda en la barra ni en el historial
if (urlCode && /^\d{6}$/.test(urlCode.replace(/\s/g, ''))) {
  show('ctl');
  setAllStatus('Conectando…');
  pair(urlCode.replace(/\s/g, ''));
} else if (!client.resume()) {
  show('pair');
}
