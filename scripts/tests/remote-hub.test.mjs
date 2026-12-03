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

test('pick ya no es un tipo del celular', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const p = hub.pair(s.code);
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'pick', payload: { row: { label: 'x' } } }), { ok: false, error: 'tipo_no_permitido' });
});

test('latido: celular callado > 2500 ms → peer offline una sola vez; al volver a latir → peer online', () => {
  const { hub, clock } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  hub.attach(p.phoneToken, sink().send);
  const peers = () => scr.msgs.filter((m) => m.type === 'peer').map((m) => m.payload.online);
  assert.deepEqual(peers(), [true]);
  clock.t += 2500; hub.checkSilence();
  assert.deepEqual(peers(), [true]);
  clock.t += 1; hub.checkSilence();
  assert.deepEqual(peers(), [true, false]);
  clock.t += 500; hub.checkSilence();
  clock.t += 500; hub.checkSilence();
  assert.deepEqual(peers(), [true, false]);   // se avisa una sola vez
  assert.deepEqual(hub.beat(p.phoneToken), { ok: true });
  assert.deepEqual(peers(), [true, false, true]);
  hub.beat(p.phoneToken);
  assert.deepEqual(peers(), [true, false, true]);
  // latidos cada 1000 ms lo mantienen en línea; un relay también cuenta como señal de vida
  for (let i = 0; i < 8; i++) { clock.t += 500; if (i % 2) hub.beat(p.phoneToken); hub.checkSilence(); }
  clock.t += 2000; hub.relay(p.phoneToken, { v: 1, type: 'nav', payload: { action: 'home' } });
  clock.t += 2000; hub.checkSilence();
  assert.deepEqual(peers(), [true, false, true]);
  assert.ok(!scr.msgs.some((m) => m.type === 'beat'));   // el latido no se reenvía
});

test('latido: un latido perdido no da al celular por perdido; caído de golpe se avisa en ≤ 3000 ms', () => {
  const { hub, clock } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  hub.attach(p.phoneToken, sink().send);
  const offline = () => scr.msgs.filter((m) => m.type === 'peer' && m.payload.online === false).length;
  // latido en t=0, se pierde el de t=1000, llega el de t=2000 con 300 ms de retraso; revisión cada 500 ms
  hub.beat(p.phoneToken);
  const t0 = clock.t;
  for (let dt = 500; dt <= 2000; dt += 500) { clock.t = t0 + dt; hub.checkSilence(); }
  clock.t = t0 + 2300; hub.beat(p.phoneToken);
  assert.equal(offline(), 0);
  // ahora deja de latir del todo justo después del último latido: el aviso llega en la primera revisión pasados 2500 ms
  const last = clock.t;
  let avisado = null;
  for (let dt = 500; dt <= 4000 && avisado === null; dt += 500) { clock.t = last + dt; hub.checkSilence(); if (offline()) avisado = dt; }
  assert.ok(avisado !== null && avisado <= 3000, 'aviso en ' + avisado + ' ms');
});

test('ping solo manda ping: la revisión de silencio es aparte', () => {
  const { hub, clock } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  hub.attach(p.phoneToken, sink().send);
  clock.t += 10000; hub.ping();
  assert.ok(!scr.msgs.some((m) => m.type === 'peer' && m.payload.online === false));
  assert.ok(scr.msgs.some((m) => m.type === 'ping'));
});

test('beat con token inválido o de pantalla → no autorizado', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  assert.deepEqual(hub.beat('nope'), { ok: false, error: 'no_autorizado' });
  assert.deepEqual(hub.relay(hub.pair(s.code).phoneToken, { v: 1, type: 'beat', payload: {} }), { ok: false, error: 'tipo_no_permitido' });
});

test('issueCode no borra un código reutilizado por otra sala', () => {
  const clock = { t: 1_000_000 };
  const seqCodes = ['111111', '111111', '222222', '333333'];
  let k = 0;
  const hub = createHub({ now: () => clock.t, randomCode: () => seqCodes.shift(), randomToken: () => 'tok' + (++k) });
  const a = hub.openScreen();
  assert.equal(a.code, '111111');
  clock.t += 600001;                       // el de A caducó: B puede recibir el mismo número
  const b = hub.openScreen();
  assert.equal(b.code, '111111');
  hub.newCode(a.screenToken);              // A renueva: no debe borrar el código de B
  const p = hub.pair('111111');
  assert.equal(p.ok, true);
  assert.equal(p.roomId, b.roomId);
});

test('una conexión desplazada se cierra (misma ficha o toma de control)', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  let closedA = 0, closedB = 0, closedP1 = 0;
  hub.attach(s.screenToken, sink().send, () => closedA++);
  hub.attach(s.screenToken, sink().send, () => closedB++);   // recarga de la pantalla: la anterior se cierra
  assert.equal(closedA, 1);
  assert.equal(closedB, 0);
  const p1 = hub.pair(s.code);
  hub.attach(p1.phoneToken, sink().send, () => closedP1++);
  hub.pair(hub.newCode(s.screenToken).code);                  // otro celular toma el control
  assert.equal(closedP1, 1);
  assert.equal(closedB, 0);
});

test('recargar la pantalla con su screenToken conserva el mismo celular', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  hub.attach(s.screenToken, sink().send);
  const p = hub.pair(s.code);
  hub.attach(p.phoneToken, sink().send);
  const again = hub.openScreen(s.screenToken);
  assert.equal(again.roomId, s.roomId);
  assert.deepEqual(hub.auth(p.phoneToken), { roomId: s.roomId, role: 'phone' });
  const scr2 = sink();
  hub.attach(again.screenToken, scr2.send);
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'query', payload: { text: 'jalisco' } }), { ok: true });
  assert.equal(scr2.msgs.find((m) => m.type === 'query').payload.text, 'jalisco');
});

test('leave: el token del celular deja de valer, se cierra su canal y la pantalla recibe left (no peer offline)', () => {
  const { hub } = mk();
  const s = hub.openScreen();
  const p = hub.pair(s.code);
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  let closed = false;
  const ph = sink();
  const detach = hub.attach(p.phoneToken, ph.send, () => { closed = true; });
  scr.msgs.length = 0;
  assert.deepEqual(hub.leave(p.phoneToken), { ok: true });
  assert.ok(closed);
  detach();   // el cierre del SSE llega después: no debe avisar peer offline
  assert.deepEqual(scr.msgs.map((m) => m.type), ['left']);
  assert.equal(hub.auth(p.phoneToken), null);
  assert.equal(hub.beat(p.phoneToken).ok, false);
  assert.equal(hub.leave(p.phoneToken).ok, false);
  assert.equal(hub.leave(s.screenToken).ok, false);   // la pantalla no puede "salir" como celular
});

// --- gestos del panel táctil (gesture / fling) ---
function pareado() {
  const { hub } = mk();
  const s = hub.openScreen();
  const scr = sink();
  hub.attach(s.screenToken, scr.send);
  const p = hub.pair(s.code);
  return { hub, s, p, scr };
}

test('gesture válido se reenvía a la pantalla', () => {
  const { hub, p, scr } = pareado();
  const payload = { dx: 0.1, dy: -0.2, scale: 1.1 };
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'gesture', payload }), { ok: true });
  const m = scr.msgs.find((x) => x.type === 'gesture');
  assert.ok(m);
  assert.deepEqual(m.payload, payload);
});

test('fling válido se reenvía', () => {
  const { hub, p, scr } = pareado();
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'fling', payload: { vx: 3, vy: -1 } }), { ok: true });
  assert.deepEqual(scr.msgs.find((x) => x.type === 'fling').payload, { vx: 3, vy: -1 });
});

test('gesture/fling con valores inválidos → mensaje_invalido', () => {
  const { hub, p, scr } = pareado();
  const bad = { ok: false, error: 'mensaje_invalido' };
  const g = (payload) => hub.relay(p.phoneToken, { v: 1, type: 'gesture', payload });
  const f = (payload) => hub.relay(p.phoneToken, { v: 1, type: 'fling', payload });
  assert.deepEqual(g({ dx: NaN, dy: 0, scale: 1 }), bad);
  assert.deepEqual(g({ dx: '1', dy: 0, scale: 1 }), bad);
  assert.deepEqual(g({ dx: 3, dy: 0, scale: 1 }), bad);
  assert.deepEqual(g({ dx: 0, dy: 0, scale: 0 }), bad);
  assert.deepEqual(g({ dx: 0, dy: 0, scale: 5 }), bad);
  assert.deepEqual(g({ dx: 0, scale: 1 }), bad);
  assert.deepEqual(f({ vx: 21, vy: 0 }), bad);
  assert.deepEqual(f({ vx: 0 }), bad);
  assert.equal(scr.msgs.filter((x) => x.type === 'gesture' || x.type === 'fling').length, 0);
});

test('la pantalla no puede enviar gesture', () => {
  const { hub, s } = pareado();
  assert.deepEqual(hub.relay(s.screenToken, { v: 1, type: 'gesture', payload: { dx: 0, dy: 0, scale: 1 } }), { ok: false, error: 'tipo_no_permitido' });
});

// --- tarjeta (pantalla → celular) ---
test('tarjeta cargando y lista llegan al celular', () => {
  const { hub, s, p } = pareado();
  const ph = sink();
  hub.attach(p.phoneToken, ph.send);
  assert.deepEqual(hub.relay(s.screenToken, { v: 1, type: 'tarjeta', payload: { ref: 'q1', estado: 'cargando', pregunta: 'venta' } }), { ok: true });
  assert.deepEqual(hub.relay(s.screenToken, { v: 1, type: 'tarjeta', payload: { ref: 'q1', estado: 'lista', tarjeta: { titulo: 'x' } } }), { ok: true });
  const t = ph.msgs.filter((m) => m.type === 'tarjeta');
  assert.equal(t.length, 2);
  assert.equal(t[0].payload.pregunta, 'venta');
  assert.deepEqual(t[1].payload.tarjeta, { titulo: 'x' });
});

test('tarjeta inválida (sin ref, estado raro, lista sin tarjeta objeto) → mensaje_invalido', () => {
  const { hub, s } = pareado();
  const bad = [
    { estado: 'cargando' },
    { ref: '', estado: 'cargando' },
    { ref: 1, estado: 'cargando' },
    { ref: 'q1', estado: 'otro' },
    { ref: 'q1', estado: 'lista' },
    { ref: 'q1', estado: 'lista', tarjeta: 'x' },
    { ref: 'q1', estado: 'lista', tarjeta: null },
    { ref: 'q1', estado: 'lista', tarjeta: [] },
  ];
  for (const payload of bad) assert.deepEqual(hub.relay(s.screenToken, { v: 1, type: 'tarjeta', payload }), { ok: false, error: 'mensaje_invalido' }, JSON.stringify(payload));
});

test('el celular no puede mandar tarjeta', () => {
  const { hub, p } = pareado();
  assert.deepEqual(hub.relay(p.phoneToken, { v: 1, type: 'tarjeta', payload: { ref: 'q1', estado: 'cargando' } }), { ok: false, error: 'tipo_no_permitido' });
});
