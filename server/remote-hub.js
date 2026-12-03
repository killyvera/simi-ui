'use strict';
// Hub de salas y emparejamiento para el control remoto del mapa.
// Solo memoria y lógica: sin red. serve.js lo conecta a SSE/HTTP.
const crypto = require('node:crypto');

const PHONE_TYPES = ['query', 'nav', 'mode', 'sync', 'gesture', 'fling'];
const SCREEN_TYPES = ['ack', 'exec', 'state', 'indicator', 'tarjeta'];
const MAX_QUERY = 500;
// gestos continuos del panel táctil: deltas, escala y velocidad acotados
const enRango = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
// el celular late cada 1000 ms (remote-client.js, BEAT_MS); callado más de SILENT_MS, la pantalla lo da por perdido.
// Se revisa cada CHECK_MS: peor caso SILENT_MS + CHECK_MS = 3000 ms (CE-004: ≤ 3 s), y un latido perdido
// (2000 ms sin señal) aún deja 500 ms de margen antes del aviso.
const SILENT_MS = 2500;
const CHECK_MS = 500;

function createHub(opts = {}) {
  const now = opts.now || Date.now;
  const codeTtlMs = opts.codeTtlMs ?? 600000;
  const phoneTtlMs = opts.phoneTtlMs ?? 86400000;
  const randomCode = opts.randomCode || (() => String(crypto.randomInt(0, 1e6)).padStart(6, '0'));
  const randomToken = opts.randomToken || (() => crypto.randomBytes(16).toString('hex'));

  // roomId -> { id, screenToken, phoneToken, code, conns: {screen, phone}, phoneSeen, phoneSilent }
  const rooms = new Map();
  const tokens = new Map();  // token -> { roomId, role, expiresAt }
  const codes = new Map();   // code -> { roomId, expiresAt }
  let seq = 0;

  const env = (type, payload) => ({ v: 1, type, id: 'm' + (++seq), ts: now(), payload: payload || {} });
  const safeSend = (conn, e) => { if (conn) { try { conn.send(e); } catch (_) { /* conexión rota */ } } };
  const safeClose = (conn) => { if (conn && conn.close) { try { conn.close(); } catch (_) { /* ya cerrada */ } } };

  function issueCode(room) {
    // solo si sigue siendo suyo: un código caducado pudo reutilizarlo otra sala
    if (room.code && codes.get(room.code)?.roomId === room.id) codes.delete(room.code);
    let code;
    do { code = randomCode(); } while (codes.has(code) && codes.get(code).expiresAt > now());
    const expiresAt = now() + codeTtlMs;
    codes.set(code, { roomId: room.id, expiresAt });
    room.code = code;
    return { code, codeExpiresAt: expiresAt };
  }

  function auth(token) {
    const t = tokens.get(token);
    if (!t) return null;
    if (t.expiresAt != null && t.expiresAt <= now()) { tokens.delete(token); return null; }
    return { roomId: t.roomId, role: t.role };
  }

  // señal de vida del celular (latido, conexión o mensaje); si estaba dado por perdido, avisa a la pantalla que volvió
  function phoneSeen(room) {
    room.phoneSeen = now();
    if (room.phoneSilent) {
      room.phoneSilent = false;
      if (room.conns.phone) safeSend(room.conns.screen, env('peer', { online: true }));
    }
  }

  function openScreen(screenToken) {
    const a = screenToken && auth(screenToken);
    let room = a && a.role === 'screen' ? rooms.get(a.roomId) : null;
    if (!room) {
      room = { id: randomToken(), screenToken: randomToken(), phoneToken: null, code: null, conns: { screen: null, phone: null }, phoneSeen: 0, phoneSilent: false };
      rooms.set(room.id, room);
      tokens.set(room.screenToken, { roomId: room.id, role: 'screen', expiresAt: null });
    }
    return { roomId: room.id, screenToken: room.screenToken, ...issueCode(room) };
  }

  function newCode(screenToken) {
    const a = auth(screenToken);
    if (!a || a.role !== 'screen') return null;
    return issueCode(rooms.get(a.roomId));
  }

  function pair(code) {
    const c = codes.get(code);
    if (!c) return { ok: false, error: 'codigo_invalido' };
    codes.delete(code);
    if (c.expiresAt <= now()) return { ok: false, error: 'codigo_caducado' };
    const room = rooms.get(c.roomId);
    if (!room) return { ok: false, error: 'codigo_invalido' };
    if (room.phoneToken) {
      tokens.delete(room.phoneToken);
      safeSend(room.conns.phone, env('takeover'));
      safeClose(room.conns.phone);
      room.conns.phone = null;
    }
    const phoneToken = randomToken();
    const expiresAt = now() + phoneTtlMs;
    room.phoneToken = phoneToken;
    tokens.set(phoneToken, { roomId: room.id, role: 'phone', expiresAt });
    room.code = null;
    safeSend(room.conns.screen, env('paired', issueCode(room)));
    return { ok: true, roomId: room.id, phoneToken, expiresAt };
  }

  // close (opcional): cierra la conexión cuando otra la desplaza (el mismo token de nuevo, o una toma de control)
  function attach(token, send, close) {
    const a = auth(token);
    if (!a || typeof send !== 'function') return null;
    const room = rooms.get(a.roomId);
    if (!room) return null;
    const role = a.role;
    const other = role === 'screen' ? 'phone' : 'screen';
    const conn = { send, close: typeof close === 'function' ? close : null };
    const old = room.conns[role];
    room.conns[role] = conn;               // reemplaza a la anterior sin avisar al otro lado
    safeClose(old);
    if (role === 'phone') { room.phoneSilent = false; room.phoneSeen = now(); }
    safeSend(room.conns[other], env('peer', { online: true }));
    if (room.conns[other]) safeSend(conn, env('peer', { online: true }));
    return function detach() {
      if (room.conns[role] !== conn) return;   // ya reemplazada o desplazada
      room.conns[role] = null;
      safeSend(room.conns[other], env('peer', { online: false }));
    };
  }

  function relay(token, msg) {
    const a = auth(token);
    if (!a) return { ok: false, error: 'no_autorizado' };
    if (!msg || typeof msg !== 'object' || msg.v !== 1 || typeof msg.type !== 'string') return { ok: false, error: 'mensaje_invalido' };
    const allowed = a.role === 'phone' ? PHONE_TYPES : SCREEN_TYPES;
    if (!allowed.includes(msg.type)) return { ok: false, error: 'tipo_no_permitido' };
    const payload = msg.payload === undefined ? {} : msg.payload;
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, error: 'mensaje_invalido' };
    if (msg.type === 'query' && (typeof payload.text !== 'string' || payload.text.length > MAX_QUERY)) return { ok: false, error: 'mensaje_invalido' };
    if (msg.type === 'gesture' && !(enRango(payload.dx, -2, 2) && enRango(payload.dy, -2, 2) && enRango(payload.scale, 0.25, 4))) return { ok: false, error: 'mensaje_invalido' };
    if (msg.type === 'fling' && !(enRango(payload.vx, -20, 20) && enRango(payload.vy, -20, 20))) return { ok: false, error: 'mensaje_invalido' };
    // tarjeta: ref (id del query) texto y estado válido; en 'lista' la tarjeta es un objeto
    if (msg.type === 'tarjeta' && !(typeof payload.ref === 'string' && payload.ref && (payload.estado === 'cargando' || (payload.estado === 'lista' && payload.tarjeta !== null && typeof payload.tarjeta === 'object' && !Array.isArray(payload.tarjeta))))) return { ok: false, error: 'mensaje_invalido' };
    const room = rooms.get(a.roomId);
    if (!room) return { ok: false, error: 'no_autorizado' };
    if (a.role === 'phone') phoneSeen(room);
    const out = { v: 1, type: msg.type, id: typeof msg.id === 'string' && msg.id ? msg.id : 'm' + (++seq), ts: now(), payload };
    safeSend(room.conns[a.role === 'phone' ? 'screen' : 'phone'], out);
    return { ok: true };
  }

  // latido del celular: solo marca señal de vida, no se reenvía a la pantalla
  function beat(token) {
    const a = auth(token);
    const room = a && a.role === 'phone' ? rooms.get(a.roomId) : null;
    if (!room) return { ok: false, error: 'no_autorizado' };
    phoneSeen(room);
    return { ok: true };
  }

  // el celular se desconecta a propósito: su token deja de valer y la pantalla vuelve a mostrar el código (sin aviso de conexión perdida)
  function leave(token) {
    const a = auth(token);
    const room = a && a.role === 'phone' ? rooms.get(a.roomId) : null;
    if (!room) return { ok: false, error: 'no_autorizado' };
    tokens.delete(token);
    room.phoneToken = null;
    room.phoneSilent = false;
    const conn = room.conns.phone;
    room.conns.phone = null;   // antes de cerrar: el detach de esa conexión ya no avisa peer offline
    safeClose(conn);
    safeSend(room.conns.screen, env('left'));
    return { ok: true };
  }

  function ping() {
    for (const room of rooms.values()) {
      safeSend(room.conns.screen, env('ping'));
      safeSend(room.conns.phone, env('ping'));
    }
  }

  /** Celular conectado que dejó de latir (la red se cayó sin cerrar el SSE): se avisa a la pantalla una sola vez.
   *  La pantalla no late: el celular ya tiene su propio vigilante (pings del hub). serve.js lo llama cada CHECK_MS. */
  function checkSilence() {
    for (const room of rooms.values()) {
      if (room.conns.phone && !room.phoneSilent && now() - room.phoneSeen > SILENT_MS) {
        room.phoneSilent = true;
        safeSend(room.conns.screen, env('peer', { online: false }));
      }
    }
  }

  return { openScreen, newCode, pair, auth, attach, relay, beat, leave, ping, checkSilence };
}

module.exports = { createHub, PHONE_TYPES, SCREEN_TYPES, SILENT_MS, CHECK_MS };
