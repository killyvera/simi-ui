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
// una consulta colgada no detiene la cola para siempre. Peor caso de un comando: espera del mapa (mapControl.ready, 25 s) +
// esta consulta; el celular espera más que eso (EXEC_TIMEOUT_MS en remote/remote.js, 60 s)
const QUERY_TIMEOUT_MS = 30000;
const COMMANDS = ['query', 'nav', 'mode', 'sync'];
const NAV = ['zoomIn', 'zoomOut', 'home', 'frame', 'panLeft', 'panRight', 'panUp', 'panDown', 'back', 'showMap', 'sleep', 'wake'];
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
// última tarjeta lista de una consulta del celular (por host): sync la reenvía; una consulta nueva la borra
// (cargando o lista; sync la reenvía para que el celular siga viendo "Consultando…" al reconectar)
const tarjetas = new WeakMap();
// consulta vigente por host: cada consulta toma un número; al terminar o vencer el tiempo se sube, y lo que una consulta vieja
// entregue tarde (runQuery sigue corriendo tras el timeout) ya no emite ni se guarda
const turnos = new WeakMap();

/** Atiende un sobre del celular. emit(type, payload) envía la respuesta. Devuelve una promesa que se cumple al terminar.
 *  opts.queryTimeoutMs: tope de una consulta (30 s; las pruebas lo acortan). */
export async function dispatch(msg, host, emit, opts = {}) {
  if (!msg || !COMMANDS.includes(msg.type)) return;   // ping, peer, paired: no son comandos
  const ref = msg.id;
  const p = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
  emit('ack', { ref });
  if (msg.type === 'sync') {   // solo informa: no abre el mapa ni espera la cola
    emit('state', host.getState());
    const ind = host.lastIndicator ? host.lastIndicator() : null;
    if (ind) emit('indicator', ind);
    const tj = tarjetas.get(host);
    if (tj) emit('tarjeta', tj);
    return;
  }
  const job = (queues.get(host) || Promise.resolve()).then(() => runCommand(msg.type, p, ref, host, emit, opts.queryTimeoutMs || QUERY_TIMEOUT_MS));
  queues.set(host, job);
  return job;
}

/** La promesa, o un error si no se cumple en ms. */
function withTimeout(promise, ms, message) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

const TEXTO_MAX = 4000;
const TARJETA_MAX_BYTES = 14000;
const TARJETA_RESPALDO = 'La respuesta es demasiado larga para el celular';
/** Acota la carga de una tarjeta lista para que quepa en un mensaje (tope 16 KB): sin voz, texto y nota recortados; si aun así no cabe, tarjeta corta. */
export function acotarTarjeta(m) {
  if (!m || m.estado !== 'lista' || !m.tarjeta || typeof m.tarjeta !== 'object') return m;
  const t = { ...m.tarjeta };
  if (!t.texto && typeof t.voz === 'string') t.texto = t.voz;   // la tarjeta usa voz como texto de respaldo
  delete t.voz;
  for (const k of ['texto', 'nota']) if (typeof t[k] === 'string' && t[k].length > TEXTO_MAX) t[k] = t[k].slice(0, TEXTO_MAX);
  const out = { ...m, tarjeta: t };
  let bytes;
  try { bytes = new TextEncoder().encode(JSON.stringify(out)).length; } catch (_) { bytes = Infinity; }
  if (bytes <= TARJETA_MAX_BYTES) return out;
  return { ...m, tarjeta: { titulo: t.titulo || '', texto: TARJETA_RESPALDO } };
}

async function runCommand(type, p, ref, host, emit, queryTimeoutMs) {
  try {
    if (type === 'nav' && !NAV.includes(p.action)) throw new Error('acción desconocida');
    if (type === 'mode' && !MODES.includes(p.indicator)) throw new Error('indicador desconocido');
    if (type === 'query') emit('exec', { ref, status: 'running' });
    if (!host.isMapOpen()) await host.openMap();   // cualquier comando con el mapa cerrado lo abre antes
    // cualquier comando (menos dormir/despertar) despierta la pantalla en reposo antes de ejecutarse
    if (!(type === 'nav' && (p.action === 'sleep' || p.action === 'wake')) && host.isAsleep && host.isAsleep()) await host.nav('wake');
    if (type === 'query') {
      tarjetas.delete(host);   // la tarjeta de la consulta anterior ya no vale
      const mio = (turnos.get(host) || 0) + 1;
      turnos.set(host, mio);
      const vigente = () => turnos.get(host) === mio;
      const envia = (m0) => { if (!vigente()) return; const m = acotarTarjeta(m0); tarjetas.set(host, m); try { emit('tarjeta', m); } catch (_) { /* la respuesta hablada no depende de esto */ } };
      // la tarjeta de una consulta del celular va al celular, no a la pantalla (remoto:true)
      const remoto = {
        remoto: true,
        onCargando: (pregunta, { lento = false } = {}) => envia({ ref, estado: 'cargando', pregunta, lento }),
        onTarjeta: (tarjeta) => envia({ ref, estado: 'lista', tarjeta }),
      };
      let res;
      try {
        res = await withTimeout(Promise.resolve().then(() => host.runQuery(String(p.text || ''), remoto)), queryTimeoutMs, 'La consulta tardó demasiado.');
      } finally {
        turnos.set(host, mio + 1);   // terminó o venció: lo que llegue después ya no es de la vigente
        const t = tarjetas.get(host);
        if (t && t.ref === ref && t.estado === 'cargando') tarjetas.delete(host);   // terminó sin tarjeta: no dejar "Consultando…" colgado
      }
      emit('exec', { ref, status: 'done', reply: plain(res && res.reply ? res.reply : NOT_UNDERSTOOD) });
      return;
    }
    if (type === 'nav') {
      await host.nav(p.action);
    }   // showMap: el mapa ya se abrió arriba y en home.js no hace nada
    else if (type === 'mode') await host.setMode(p.indicator);
    emit('exec', { ref, status: 'done' });
  } catch (e) {
    emit('exec', { ref, status: 'error', error: String((e && e.message) || e) });
  }
}

/** Conecta la pantalla con el control remoto. deps se inyecta en las pruebas (document: null = sin interfaz). */
export function attachRemote(host, deps = {}) {
  const g = globalThis;
  const d = {
    fetch: g.fetch && g.fetch.bind(g), EventSource: g.EventSource, document: g.document, events: null,
    storage: g.sessionStorage, setInterval: g.setInterval && g.setInterval.bind(g), clearInterval: g.clearInterval && g.clearInterval.bind(g),
    now: Date.now, ...deps,
  };
  const events = d.events || d.document;   // de donde llega 'simi-cump-focus' (las pruebas pasan un EventTarget)
  let lastIndicator = null;
  let lastMode;
  // estado del mapa; con el mapa cerrado, o al cambiar de indicador (Ventas <-> ExE), la ficha de antes ya no vale (sync no la manda)
  const readState = () => {
    const st = host.getState();
    if (!st.open || (lastMode !== undefined && st.indicator !== lastMode)) lastIndicator = null;
    lastMode = st.indicator;
    return st;
  };
  const bridgeHost = { ...host, getState: readState, lastIndicator: () => lastIndicator };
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
  // los envíos van en fila (una sola cadena de promesas): state, ack y exec llegan al celular en el orden en que salieron
  let outbox = null;
  const emit = (type, payload) => {
    if (s.stopped || !s.token) return;
    const body = { token: s.token, msg: { v: 1, type, payload } };
    const go = () => post('send', body).catch(() => { /* el celular lo pide de nuevo con sync */ });
    const job = outbox ? outbox.then(go) : go();   // sin nada en curso sale de inmediato
    outbox = job;
    job.then(() => { if (outbox === job) outbox = null; });
  };
  const render = () => { if (ui) ui.render(); };

  function pushState(force) {
    const st = readState();
    if (!s.phoneOnline) return;
    const json = JSON.stringify(st);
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
    if (s.stopped) return;
    let env;
    try { env = JSON.parse(ev.data); } catch (_) { return; }
    if (!env || typeof env.type !== 'string') return;
    const p = env.payload || {};
    if (env.type === 'paired') {   // un celular se emparejó: el código anterior se gastó, este es para una futura toma de control
      s.code = p.code; s.codeExpiresAt = p.codeExpiresAt;
      // toma de control: el hub no avisa peer offline del celular anterior. Deja de contar como conectado (sin el aviso de
      // conexión perdida); el peer online del nuevo llega como conexión nueva y empuja el estado
      if (s.hadPhone) s.phoneOnline = false;
      s.hadPhone = true;
      if (ui) { ui.lost(false); ui.collapse(); }
      render();
      return;
    }
    if (env.type === 'left') {   // el celular se desconectó a propósito: vuelve la tarjeta con el código, sin aviso de conexión perdida
      s.phoneOnline = false; s.hadPhone = false;
      if (ui) { ui.lost(false); ui.expand(); }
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
    if (env.type === 'gesture' || env.type === 'fling') {   // panel táctil: en vivo, sin ack, sin exec y fuera de la cola; con el mapa cerrado se descarta
      try { if (host.isMapOpen()) host[env.type](p); } catch (_) { /* un gesto perdido no importa */ }
      return;
    }
    dispatch(env, bridgeHost, emit).then(() => pushState(false));
  }

  async function renewCode() {
    if (s.stopped || s.renewing || !s.token) return;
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
  if (events) events.addEventListener('simi-cump-focus', onFocus);
  openRoom();

  return {
    stop() {
      s.stopped = true;
      s.token = null;
      for (const t of timers) d.clearInterval(t);
      if (source) { source.close(); source = null; }
      if (events) events.removeEventListener('simi-cump-focus', onFocus);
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
    <div class="rb-top">
      <button type="button" class="rb-badge" aria-expanded="false"><i class="rb-dot" aria-hidden="true"></i><span></span></button>
      <p class="rb-lost" role="status" hidden>Se perdió la conexión con el control — reconectando…</p>
    </div>`;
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
      badge.dataset.s = s.phoneOnline ? 'on' : s.hadPhone ? 'off' : 'none';   // punto: verde conectado, ámbar desconectado
      badge.querySelector('span').textContent = s.phoneOnline ? 'Control conectado' : s.hadPhone ? 'Control desconectado' : 'Conectar control';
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
