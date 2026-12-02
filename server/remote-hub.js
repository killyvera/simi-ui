'use strict';
// Hub de salas y emparejamiento para el control remoto del mapa.
// Solo memoria y lógica: sin red. serve.js lo conecta a SSE/HTTP.
const crypto = require('node:crypto');

const PHONE_TYPES = ['query', 'nav', 'mode', 'pick', 'sync'];
const SCREEN_TYPES = ['ack', 'exec', 'state', 'indicator'];
const MAX_QUERY = 500;

function createHub(opts = {}) {
  const now = opts.now || Date.now;
  const codeTtlMs = opts.codeTtlMs ?? 600000;
  const phoneTtlMs = opts.phoneTtlMs ?? 86400000;
  const randomCode = opts.randomCode || (() => String(crypto.randomInt(0, 1e6)).padStart(6, '0'));
  const randomToken = opts.randomToken || (() => crypto.randomBytes(16).toString('hex'));

  const rooms = new Map();   // roomId -> { id, screenToken, phoneToken, code, conns: {screen, phone} }
  const tokens = new Map();  // token -> { roomId, role, expiresAt }
  const codes = new Map();   // code -> { roomId, expiresAt }
  let seq = 0;

  const env = (type, payload) => ({ v: 1, type, id: 'm' + (++seq), ts: now(), payload: payload || {} });
  const safeSend = (conn, e) => { if (conn) { try { conn.send(e); } catch (_) { /* conexión rota */ } } };

  function issueCode(room) {
    if (room.code) codes.delete(room.code);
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

  function openScreen(screenToken) {
    const a = screenToken && auth(screenToken);
    let room = a && a.role === 'screen' ? rooms.get(a.roomId) : null;
    if (!room) {
      room = { id: randomToken(), screenToken: randomToken(), phoneToken: null, code: null, conns: { screen: null, phone: null } };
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

  function attach(token, send) {
    const a = auth(token);
    if (!a || typeof send !== 'function') return null;
    const room = rooms.get(a.roomId);
    if (!room) return null;
    const role = a.role;
    const other = role === 'screen' ? 'phone' : 'screen';
    const conn = { send };
    room.conns[role] = conn;               // reemplaza a la anterior sin avisar al otro lado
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
    const room = rooms.get(a.roomId);
    if (!room) return { ok: false, error: 'no_autorizado' };
    const out = { v: 1, type: msg.type, id: typeof msg.id === 'string' && msg.id ? msg.id : 'm' + (++seq), ts: now(), payload };
    safeSend(room.conns[a.role === 'phone' ? 'screen' : 'phone'], out);
    return { ok: true };
  }

  function ping() {
    for (const room of rooms.values()) {
      safeSend(room.conns.screen, env('ping'));
      safeSend(room.conns.phone, env('ping'));
    }
  }

  return { openScreen, newCode, pair, auth, attach, relay, ping };
}

module.exports = { createHub, PHONE_TYPES, SCREEN_TYPES };
