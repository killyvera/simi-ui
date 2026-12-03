// Cliente de protocolo del celular para el control remoto. Módulo ES sin DOM.
const KEY = 'simi-remote';
const LOST_MS = 3000;
// latido al hub: si deja de llegar más de 2500 ms, la pantalla da al celular por perdido (server/remote-hub.js, SILENT_MS)
const BEAT_MS = 1000;
// tope de espera de un POST de gesto: si no responde, la promesa de sendNow se cierra para no frenar el stream
const SEND_NOW_TIMEOUT_MS = 2500;
// tope de espera de la transcripción (subida + motor): pasado este tiempo se da por perdida
const TRANSCRIBE_TIMEOUT_MS = 30000;

export function createRemoteClient({
  baseUrl = '',
  fetch: fetchFn = (typeof fetch !== 'undefined' ? fetch : undefined),
  EventSource: ES = (typeof EventSource !== 'undefined' ? EventSource : undefined),
  storage = (typeof localStorage !== 'undefined' ? localStorage : undefined),
  now = () => Date.now(),
  setTimeout: setT = (...a) => setTimeout(...a),
  clearTimeout: clearT = (...a) => clearTimeout(...a),
} = {}) {
  let session = null;
  let source = null;
  let watchdog = null;
  let beatTimer = null;
  let counter = 0;
  // prefijo de los ids de comando, distinto en cada carga de la página: un exec tardío de antes de recargar no coincide con uno nuevo
  const prefix = 'c' + Math.random().toString(36).slice(2, 8) + '-';
  const sentAt = new Map();
  const handlers = new Map();
  const statusHandlers = new Set();

  const client = { status: 'unpaired', screenOnline: false, lastLatencyMs: null };

  function setStatus(s) {
    if (client.status === s) return;
    client.status = s;
    for (const fn of [...statusHandlers]) fn(s);
  }

  function readStored() {
    try { return JSON.parse(storage.getItem(KEY)); } catch { return null; }
  }

  function closeChannel() {
    if (watchdog != null) { clearT(watchdog); watchdog = null; }
    if (beatTimer != null) { clearT(beatTimer); beatTimer = null; }
    if (source) {
      source.onopen = source.onmessage = source.onerror = null;
      try { source.close(); } catch { /* nada */ }
      source = null;
    }
  }

  function forget(status = 'unpaired') {
    closeChannel();
    try { storage.removeItem(KEY); } catch { /* nada */ }
    session = null;
    sentAt.clear();
    client.screenOnline = false;
    setStatus(status);
  }

  function armWatchdog() {
    if (watchdog != null) clearT(watchdog);
    watchdog = setT(() => { watchdog = null; if (source) setStatus('lost'); }, LOST_MS);
  }

  function post(msg, route = 'send', signal) {
    const token = session.phoneToken;
    return fetchFn(`${baseUrl}/api/remote/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(msg ? { token, msg } : { token }),
      ...(signal ? { signal } : {}),
    }).then((res) => {
      // Un 401 tardío de una sesión anterior no debe borrar la sesión nueva.
      if (res.status === 401 && session && session.phoneToken === token) forget('unpaired');
    }, () => {});
  }

  // latido cada BEAT_MS mientras el canal está abierto (se detiene en closeChannel)
  function beat() {
    beatTimer = setT(() => {
      beatTimer = null;
      if (!source || !session) return;
      post(null, 'beat');
      beat();
    }, BEAT_MS);
  }

  // Señal de vida (apertura del canal o mensaje): re-arma el vigilante y, si
  // veníamos de 'lost', vuelve a connected y pide sync.
  function markAlive() {
    armWatchdog();
    const wasLost = client.status === 'lost';
    if (wasLost || client.status === 'connecting') setStatus('connected');
    if (wasLost) client.send('sync', {});
  }

  function onMessage(ev) {
    let env;
    try { env = JSON.parse(ev.data); } catch { return; }
    if (!env || typeof env.type !== 'string') return;
    markAlive();
    if (env.type === 'takeover') { forget('takenOver'); return; }
    if (env.type === 'peer') client.screenOnline = !!(env.payload && env.payload.online);
    if (env.type === 'ack' && env.payload && sentAt.has(env.payload.ref)) {
      client.lastLatencyMs = now() - sentAt.get(env.payload.ref);
      sentAt.delete(env.payload.ref);
    }
    for (const fn of [...(handlers.get(env.type) || [])]) fn(env);
  }

  function connect() {
    closeChannel();
    setStatus('connecting');
    source = new ES(`${baseUrl}/api/remote/events?token=${encodeURIComponent(session.phoneToken)}`);
    source.onopen = markAlive;
    source.onmessage = onMessage;
    source.onerror = () => {
      // CLOSED: el servidor rechazó (401); CONNECTING: el navegador reintenta solo.
      if (source && source.readyState === 2) forget('unpaired');
    };
    beat();
  }

  client.pair = async (code) => {
    let res, data;
    try {
      res = await fetchFn(`${baseUrl}/api/remote/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      data = await res.json();
    } catch {
      return { ok: false, error: 'sin_conexion' };
    }
    if (!res.ok) return { ok: false, error: (data && data.error) || 'error' };
    session = { roomId: data.roomId, phoneToken: data.phoneToken, expiresAt: data.expiresAt };
    try { storage.setItem(KEY, JSON.stringify(session)); } catch { /* sigue en memoria */ }
    connect();
    return { ok: true };
  };

  client.resume = () => {
    const s = readStored();
    if (!s || !s.phoneToken || !(s.expiresAt > now())) { forget('unpaired'); return false; }
    session = s;
    connect();
    return true;
  };

  client.send = (type, payload = {}) => {
    const id = prefix + (++counter);
    if (session) {
      const t = now();
      for (const [k, v] of sentAt) if (t - v > 30000) sentAt.delete(k);
      sentAt.set(id, t);
      post({ v: 1, type, id, ts: t, payload });
    }
    return id;
  };

  // Como send, pero devuelve la promesa del POST (siempre se resuelve, nunca rechaza) y no registra latencia.
  // Lo usa el stream de gestos para saber cuándo mandar el siguiente.
  client.sendNow = (type, payload = {}) => {
    if (!session) return Promise.resolve();
    const id = prefix + (++counter);
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    return new Promise((resolve) => {
      const timer = setT(() => { if (ctl) ctl.abort(); resolve(); }, SEND_NOW_TIMEOUT_MS);
      post({ v: 1, type, id, ts: now(), payload }, 'send', ctl && ctl.signal)
        .then(() => { clearT(timer); resolve(); });
    });
  };

  // Manda el audio grabado SOLO al servidor local (nunca a un servicio externo). Siempre se resuelve:
  // { ok:true, texto } o { ok:false, error } con no_disponible (501), audio_demasiado_grande (413), tipo_no_admitido, audio_vacio, sin_conexion...
  client.transcribe = async (blob) => {
    if (!session) return { ok: false, error: 'sin_sesion' };
    const token = session.phoneToken;
    const type = blob && blob.type ? blob.type : 'audio/webm';
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let agotado = false;
    const timer = setT(() => { agotado = true; if (ctl) ctl.abort(); }, TRANSCRIBE_TIMEOUT_MS);
    let res;
    let data = null;
    try {
      res = await fetchFn(`${baseUrl}/api/remote/transcribe`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': type },
        body: blob,
        ...(ctl ? { signal: ctl.signal } : {}),
      });
      try { data = await res.json(); } catch { /* sin cuerpo JSON */ }
    } catch { return { ok: false, error: agotado ? 'tiempo_agotado' : 'sin_conexion' }; }   // incluye el corte que hace el servidor al pasarse de tamaño
    finally { clearT(timer); }
    if (res.status === 401 && session && session.phoneToken === token) forget('unpaired');
    if (res.ok && data && typeof data.texto === 'string') return { ok: true, texto: data.texto };
    return { ok: false, error: (data && data.error) || (res.status === 501 ? 'no_disponible' : res.status === 413 ? 'audio_demasiado_grande' : 'error') };
  };

  client.on = (type, fn) => {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(fn);
    return () => handlers.get(type).delete(fn);
  };

  client.onStatus = (fn) => { statusHandlers.add(fn); return () => statusHandlers.delete(fn); };
  client.forget = () => forget('unpaired');
  // Cierra la conexión a propósito: avisa al hub (el token deja de valer y la pantalla vuelve a mostrar su código) y olvida la sesión.
  client.disconnect = () => {
    if (!session) { forget('unpaired'); return Promise.resolve(); }
    const token = session.phoneToken;
    forget('unpaired');
    return fetchFn(`${baseUrl}/api/remote/leave`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      keepalive: true,
    }).then(() => {}, () => {});
  };

  return client;
}
