import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createHub } = require('../../server/remote-hub.js');

// Hub determinista: reloj manual, códigos y tokens secuenciales.
function mk() {
  const clock = { t: 1_000_000 };
  let c = 0, k = 0;
  const hub = createHub({
    now: () => clock.t,
    randomCode: () => String(++c * 111111).padStart(6, '0'),
    randomToken: () => 'tok' + (++k),
  });
  return { hub, clock };
}
const sink = () => { const msgs = []; return { msgs, send: (e) => msgs.push(e) }; };

test('openScreen crea sala con código de 6 dígitos y vigencia de 10 min', () => {
  const { hub, clock } = mk();
  const r = hub.openScreen();
  assert.match(r.code, /^\d{6}$/);
  assert.equal(r.codeExpiresAt, clock.t + 600000);
  assert.ok(r.roomId && r.screenToken);
});

test('openScreen con su token devuelve la misma sala', () => {
  const { hub } = mk();
  const a = hub.openScreen();
  const b = hub.openScreen(a.screenToken);
  assert.equal(b.roomId, a.roomId);
  assert.equal(b.screenToken, a.screenToken);
  assert.match(b.code, /^\d{6}$/);
});

test('pair con código válido devuelve phoneToken y gasta el código', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  assert.equal(p.ok, true);
  assert.equal(p.roomId, s.roomId);
  assert.ok(p.phoneToken);
  assert.deepEqual(hub.pair(s.code), { ok: false, error: 'codigo_invalido' });
  const paired = scr.msgs.find((m) => m.type === 'paired');
  assert.ok(paired);
  assert.match(paired.payload.code, /^\d{6}$/);
  assert.notEqual(paired.payload.code, s.code);
});

test('pair con código caducado', () => {
  const { hub, clock } = mk();
  const s = hub.openScreen();
  clock.t += 600001;
  assert.deepEqual(hub.pair(s.code), { ok: false, error: 'codigo_caducado' });
});

test('segundo celular toma el control', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const p1 = hub.pair(s.code);
  const ph1 = sink();
  hub.attach(p1.phoneToken, ph1.send);
  const nuevo = hub.newCode(s.screenToken);
  const p2 = hub.pair(nuevo.code);
  assert.equal(p2.ok, true);
  assert.ok(ph1.msgs.some((m) => m.type === 'takeover'));
  assert.equal(hub.auth(p1.phoneToken), null);
  assert.deepEqual(hub.relay(p1.phoneToken, { v: 1, type: 'query', payload: { text: 'x' } }), { ok: false, error: 'no_autorizado' });
  assert.deepEqual(hub.auth(p2.phoneToken), { roomId: s.roomId, role: 'phone' });
});

test('relay reenvía query del celular a la pantalla', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  const r = hub.relay(p.phoneToken, { v: 1, type: 'query', payload: { text: 'jalisco' } });
  assert.deepEqual(r, { ok: true });
  const m = scr.msgs.find((x) => x.type === 'query');
  assert.equal(m.v, 1);
  assert.deepEqual(m.payload, { text: 'jalisco' });
  assert.ok(m.id);
  assert.equal(typeof m.ts, 'number');
});

test('relay rechaza tipo no permitido para el rol', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const p = hub.pair(s.code);
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'ack', payload: {} }), { ok: false, error: 'tipo_no_permitido' });
  assert.deepEqual(hub.relay(p.phoneToken, { v: 2, type: 'query', payload: { text: 'a' } }), { ok: false, error: 'mensaje_invalido' });
  assert.deepEqual(hub.relay(s.screenToken, { v: 1, type: 'nav', payload: {} }), { ok: false, error: 'tipo_no_permitido' });
});

test('relay rechaza query de más de 500 caracteres', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const p = hub.pair(s.code);
  const q = (n) => hub.relay(p.phoneToken, { v: 1, type: 'query', payload: { text: 'a'.repeat(n) } });
  assert.deepEqual(q(501), { ok: false, error: 'mensaje_invalido' });
  assert.deepEqual(q(500), { ok: true });
});

test('token del celular caduca a las 24 h', () => {
  const { hub, clock } = mk();
  const s = hub.openScreen();
  const p = hub.pair(s.code);
  clock.t += 86400001;
  assert.equal(hub.auth(p.phoneToken), null);
  assert.deepEqual(hub.auth(s.screenToken), { roomId: s.roomId, role: 'screen' });
});

test('peer avisa conexión y desconexión', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  const ph = sink();
  const detach = hub.attach(p.phoneToken, ph.send);
  assert.equal(typeof detach, 'function');
  assert.deepEqual(scr.msgs.filter((m) => m.type === 'peer').map((m) => m.payload), [{ online: true }]);
  detach();
  assert.deepEqual(scr.msgs.filter((m) => m.type === 'peer').map((m) => m.payload), [{ online: true }, { online: false }]);
  hub.ping();
  assert.ok(scr.msgs.some((m) => m.type === 'ping'));
});
