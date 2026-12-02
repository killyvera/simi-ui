// remote-bridge.js: el control remoto visto desde la pantalla. Abre una sala en el servidor local (serve.js, /api/remote/*),
// muestra el QR y el código para emparejar el celular, recibe sus comandos y los aplica al mapa (mapControl / simiMapa), y le
// devuelve el estado del mapa y el indicador de la ficha. home.js solo lo carga si /api/remote/status responde (en Netlify no).
// El mapa se toca a través de `host` (lo arma home.js): aquí no se importa nada del mapa.
import qrcode from './vendor/qrcode/qrcode.mjs';

const KEY = 'simi-remote-screen';     // sessionStorage: al recargar, la misma sala y el mismo celular
const STATE_MS = 2000;                // estado de vuelta: se compara cada 2 s y se envía solo si cambió
const TICK_MS = 1000;                 // código por caducar, reintento de la sala
const RENEW_BEFORE_MS = 30000;        // el código se renueva 30 s antes de caducar
const RETRY_MS = 5000;                // sin servidor: se reintenta abrir la sala
const COMMANDS = ['query', 'nav', 'mode', 'pick', 'sync'];
const NAV = ['zoomIn', 'zoomOut', 'home', 'frame'];
const MODES = ['ventas', 'exe'];
// lo mismo que dice Simi cuando la orden no se entiende (voice-nlu.js)
const NOT_UNDERSTOOD = 'Aquí en el mapa solo entiendo órdenes como «muéstrame Jalisco» o «regresa al país».';

/** Las respuestas de Simi llevan marcas de expresión ("[feliz] ..."): el celular solo ve el texto. */
const plain = (s) => String(s).replace(/\[[^\]]*\]\s*/g, '').trim();
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Indicador para el celular a partir del detalle de 'simi-cump-focus' (map-entidades.js). null si la ficha no trae datos. */
export function toIndicator(detail) {
  const d = detail && detail.data;
  if (!d) return null;
  return { title: detail.title || '', projected: num(d.importe), goal: num(d.meta), cump: num(d.cumpl), vsPrev: num(d.crec), currency: d.cur || null };
}

// cola por host: los comandos se aplican uno a la vez y en el orden en que llegaron (el ack sale antes, de inmediato)
const queues = new WeakMap();

/** Atiende un sobre del celular. emit(type, payload) envía la respuesta. Devuelve una promesa que se cumple al terminar. */
export async function dispatch(msg, host, emit) {
  if (!msg || !COMMANDS.includes(msg.type)) return;   // ping, peer, paired: no son comandos
  const ref = msg.id;
  const p = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
  emit('ack', { ref });
  if (msg.type === 'sync') {   // solo informa: no abre el mapa ni espera la cola
    emit('state', host.getState());
    const ind = host.lastIndicator ? host.lastIndicator() : null;
    if (ind) emit('indicator', ind);
    return;
  }
  const job = (queues.get(host) || Promise.resolve()).then(() => runCommand(msg.type, p, ref, host, emit));
  queues.set(host, job);
  return job;
}

async function runCommand(type, p, ref, host, emit) {
  try {
    if (type === 'nav' && !NAV.includes(p.action)) throw new Error('acción desconocida');
    if (type === 'mode' && !MODES.includes(p.indicator)) throw new Error('indicador desconocido');
    if (type === 'pick' && (!p.row || typeof p.row !== 'object')) throw new Error('fila inválida');
    if (type === 'query') emit('exec', { ref, status: 'running' });
    if (!host.isMapOpen()) await host.openMap();   // cualquier comando con el mapa cerrado lo abre antes
    if (type === 'query') {
      const res = await host.runQuery(String(p.text || ''));
      emit('exec', { ref, status: 'done', reply: plain(res && res.reply ? res.reply : NOT_UNDERSTOOD) });
      return;
    }
    if (type === 'nav') await host.nav(p.action);
    else if (type === 'mode') await host.setMode(p.indicator);
    else if (type === 'pick' && !(await host.pick(p.row))) throw new Error('no se encontró en el mapa');
    emit('exec', { ref, status: 'done' });
  } catch (e) {
    emit('exec', { ref, status: 'error', error: String((e && e.message) || e) });
  }
}

/** Conecta la pantalla con el control remoto. deps se inyecta en las pruebas (document: null = sin interfaz). */
export function attachRemote(host, deps = {}) {
  const g = globalThis;
  const d = {
    fetch: g.fetch && g.fetch.bind(g), EventSource: g.EventSource, document: g.document,
    storage: g.sessionStorage, setInterval: g.setInterval && g.setInterval.bind(g), clearInterval: g.clearInterval && g.clearInterval.bind(g),
    now: Date.now, ...deps,
  };
  let lastIndicator = null;
  const bridgeHost = { ...host, lastIndicator: () => lastIndicator };
  const s = { token: null, code: '', codeExpiresAt: 0, phoneUrl: '', phoneOnline: false, hadPhone: false, renewing: false, opening: false, retryAt: 0, stopped: false };
  let source = null;
  let lastState = '';
  const ui = d.document ? createUi(d.document, () => s) : null;

  const post = async (path, body) => {
    const res = await d.fetch('/api/remote/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let data = null;
    try { data = await res.json(); } catch (_) { /* sin cuerpo */ }
    return { ok: res.ok, status: res.status, data };
  };
  const emit = (type, payload) => {
    if (!s.token) return;
    post('send', { token: s.token, msg: { v: 1, type, payload } }).catch(() => { /* el celular lo pide de nuevo con sync */ });
  };
  const render = () => { if (ui) ui.render(); };

  function pushState(force) {
    if (!s.phoneOnline) return;
    const json = JSON.stringify(host.getState());
    if (!force && json === lastState) return;
    lastState = json;
    emit('state', JSON.parse(json));
  }

  async function openRoom() {
    if (s.opening || s.stopped) return;
    s.opening = true;
    let saved = null;
    try { saved = d.storage && d.storage.getItem(KEY); } catch (_) { /* almacenamiento bloqueado */ }
    try {
      const r = await post('screen', saved ? { screenToken: saved } : {});
      if (!r.ok || !r.data || !r.data.screenToken) throw new Error('sala ' + r.status);
      if (s.stopped) return;
      s.token = r.data.screenToken;
      s.code = r.data.code; s.codeExpiresAt = r.data.codeExpiresAt; s.phoneUrl = r.data.phoneUrl;
      try { d.storage && d.storage.setItem(KEY, s.token); } catch (_) { /* sigue en memoria */ }
      listen();
      render();
    } catch (e) {
      s.retryAt = d.now() + RETRY_MS;   // sin servidor: el reloj lo vuelve a intentar
    } finally {
      s.opening = false;
    }
  }

  function listen() {
    if (source) source.close();
    source = new d.EventSource('/api/remote/events?token=' + encodeURIComponent(s.token));
    source.onmessage = onMessage;
    source.onerror = () => {
      // CLOSED: el servidor ya no reconoce la sala (se reinició): se abre otra. CONNECTING: el navegador reintenta solo.
      if (source && source.readyState === 2) lostRoom();
    };
  }

  function lostRoom() {
    if (source) { source.close(); source = null; }
    s.token = null; s.phoneOnline = false; s.hadPhone = false;
    try { d.storage && d.storage.removeItem(KEY); } catch (_) { /* nada */ }
    if (ui) { ui.lost(false); ui.expand(); }   // la sala nueva necesita emparejar de nuevo: vuelve la tarjeta
    render();
    openRoom();
  }

  function onMessage(ev) {
    let env;
    try { env = JSON.parse(ev.data); } catch (_) { return; }
    if (!env || typeof env.type !== 'string') return;
    const p = env.payload || {};
    if (env.type === 'paired') {   // un celular se emparejó: el código anterior se gastó, este es para una futura toma de control
      s.code = p.code; s.codeExpiresAt = p.codeExpiresAt; s.hadPhone = true;
      if (ui) ui.collapse();
      render();
      return;
    }
    if (env.type === 'peer') {
      const was = s.phoneOnline;
      s.phoneOnline = !!p.online;
      if (s.phoneOnline) {
        s.hadPhone = true;
        if (!was && ui) ui.collapse();
        pushState(true);
        if (lastIndicator) emit('indicator', lastIndicator);
      }
      if (ui) ui.lost(was && !s.phoneOnline);
      render();
      return;
    }
    dispatch(env, bridgeHost, emit).then(() => pushState(false));
  }

  async function renewCode() {
    if (s.renewing || !s.token) return;
    s.renewing = true;
    try {
      const r = await post('code', { screenToken: s.token });
      if (r.status === 401) { lostRoom(); return; }
      if (r.ok && r.data) { s.code = r.data.code; s.codeExpiresAt = r.data.codeExpiresAt; render(); }
    } catch (_) { /* se reintenta en el siguiente segundo */ } finally {
      s.renewing = false;
    }
  }

  const tick = () => {
    if (s.stopped) return;
    if (!s.token) { if (d.now() >= s.retryAt) openRoom(); return; }
    if (d.now() >= s.codeExpiresAt - RENEW_BEFORE_MS) renewCode();
  };
  const onFocus = (e) => {
    const ind = toIndicator(e.detail);
    if (!ind) return;
    lastIndicator = ind;
    if (s.phoneOnline) emit('indicator', ind);
  };

  const timers = [d.setInterval(tick, TICK_MS), d.setInterval(() => pushState(false), STATE_MS)];
  if (d.document) d.document.addEventListener('simi-cump-focus', onFocus);
  openRoom();

  return {
    stop() {
      s.stopped = true;
      for (const t of timers) d.clearInterval(t);
      if (source) { source.close(); source = null; }
      if (d.document) d.document.removeEventListener('simi-cump-focus', onFocus);
      if (ui) ui.remove();
    },
  };
}

// ---- interfaz en la pantalla: tarjeta con QR y código mientras no haya celular; insignia pequeña con él; aviso si se cae ----
function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2 });
}
const spaced = (code) => String(code || '').replace(/^(\d{3})(\d{3})$/, '$1 $2');

function createUi(doc, state) {
  const root = doc.createElement('div');
  root.className = 'rb';
  root.innerHTML = `
    <section class="rb-card" aria-label="Control remoto">
      <button type="button" class="rb-min" aria-label="Ocultar" title="Ocultar"><i class="ti ti-minus" aria-hidden="true"></i></button>
      <p class="rb-kicker"><i class="ti ti-device-mobile" aria-hidden="true"></i> Control remoto</p>
      <div class="rb-qr" aria-hidden="true"></div>
      <p class="rb-help">Escanea con el celular (misma red WiFi) o escribe el código:</p>
      <p class="rb-code" aria-live="polite"></p>
      <p class="rb-url"></p>
    </section>
    <button type="button" class="rb-badge" aria-expanded="false"><i class="ti ti-device-mobile" aria-hidden="true"></i><span></span></button>
    <p class="rb-lost" role="status" hidden>Se perdió la conexión con el control — reconectando…</p>`;
  doc.body.appendChild(root);
  const $ = (sel) => root.querySelector(sel);
  let open = true;          // la tarjeta (con el QR) a la vista
  let shownQr = '';
  const ui = {
    render() {
      const s = state();
      root.hidden = !s.token;
      const url = s.phoneUrl + '?code=' + s.code;
      if (s.token && s.code && url !== shownQr) { $('.rb-qr').innerHTML = qrSvg(url); shownQr = url; }
      $('.rb-code').textContent = spaced(s.code);
      $('.rb-url').textContent = s.phoneUrl;
      $('.rb-help').textContent = s.hadPhone
        ? 'Para pasar el control a otro celular, escanea o escribe este código:'
        : 'Escanea con el celular (misma red WiFi) o escribe el código:';
      $('.rb-card').hidden = !open;
      const badge = $('.rb-badge');
      badge.hidden = open;
      badge.classList.toggle('on', s.phoneOnline);
      badge.querySelector('span').textContent = s.phoneOnline ? 'Control remoto conectado' : s.hadPhone ? 'Control remoto desconectado' : 'Conectar control remoto';
      badge.setAttribute('aria-expanded', String(open));
    },
    collapse() { open = false; },
    expand() { open = true; },
    lost(on) { $('.rb-lost').hidden = !on; },
    remove() { root.remove(); },
  };
  $('.rb-min').addEventListener('click', () => { open = false; ui.render(); });
  $('.rb-badge').addEventListener('click', () => { open = true; ui.render(); });   // muestra el código nuevo (toma de control)
  root.hidden = true;
  return ui;
}
