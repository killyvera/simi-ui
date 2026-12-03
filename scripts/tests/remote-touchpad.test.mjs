import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestureTracker, createGestureStream } from '../../web/remote/remote-touchpad.js';

function mkTracker() {
  const clock = { t: 1000 };
  const tr = createGestureTracker({ now: () => clock.t });
  tr.setWidth(200);
  return { tr, clock };
}
const sum = (evs, k) => evs.filter((e) => e.type === 'move').reduce((a, e) => a + e[k], 0);
const prod = (evs) => evs.filter((e) => e.type === 'move').reduce((a, e) => a * e.scale, 1);

test('arrastre de 50 px a la derecha: dx 0.25 y scale 1', () => {
  const { tr, clock } = mkTracker();
  const evs = [];
  evs.push(...tr.down(1, 100, 100));
  for (let i = 1; i <= 5; i++) { clock.t += 20; evs.push(...tr.move(1, 100 + i * 10, 100)); }
  assert.ok(Math.abs(sum(evs, 'dx') - 0.25) < 1e-9);
  assert.ok(Math.abs(sum(evs, 'dy')) < 1e-9);
  assert.ok(Math.abs(prod(evs) - 1) < 1e-9);
});

test('pellizco de 100 a 200 px: producto de scale = 2', () => {
  const { tr, clock } = mkTracker();
  const evs = [];
  evs.push(...tr.down(1, 50, 100), ...tr.down(2, 150, 100));
  for (let i = 1; i <= 5; i++) {
    clock.t += 20;
    evs.push(...tr.move(1, 50 - i * 10, 100), ...tr.move(2, 150 + i * 10, 100));
  }
  assert.ok(Math.abs(prod(evs) - 2) < 1e-9);
  assert.ok(Math.abs(sum(evs, 'dx')) < 1e-9);
});

test('mover y pellizcar a la vez da ambos', () => {
  const { tr, clock } = mkTracker();
  const evs = [];
  evs.push(...tr.down(1, 50, 100), ...tr.down(2, 150, 100));
  clock.t += 20;
  // centro se mueve +20 px en x, distancia pasa de 100 a 200
  evs.push(...tr.move(1, 20, 100), ...tr.move(2, 220, 100));
  assert.ok(Math.abs(sum(evs, 'dx') - 0.1) < 1e-9);
  assert.ok(Math.abs(prod(evs) - 2) < 1e-9);
});

test('toque de 100 ms sin moverse: sin move', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 100, 100)];
  clock.t += 100;
  evs.push(...tr.up(1, 100, 100));
  assert.equal(evs.filter((e) => e.type === 'move').length, 0);
  assert.equal(evs.filter((e) => e.type === 'fling').length, 0);
});

test('dos toques en menos de 300 ms: doubleTap', () => {
  const { tr, clock } = mkTracker();
  let evs = [...tr.down(1, 100, 100)];
  clock.t += 60; evs.push(...tr.up(1, 100, 100));
  assert.equal(evs.filter((e) => e.type === 'doubleTap').length, 0);
  clock.t += 150;
  evs.push(...tr.down(1, 102, 100));
  clock.t += 60; evs.push(...tr.up(1, 102, 100));
  assert.equal(evs.filter((e) => e.type === 'doubleTap').length, 1);
});

test('dos toques separados por más de 300 ms: no es doubleTap', () => {
  const { tr, clock } = mkTracker();
  let evs = [...tr.down(1, 100, 100)];
  clock.t += 60; evs.push(...tr.up(1, 100, 100));
  clock.t += 400;
  evs.push(...tr.down(1, 100, 100));
  clock.t += 60; evs.push(...tr.up(1, 100, 100));
  assert.equal(evs.filter((e) => e.type === 'doubleTap').length, 0);
});

test('dos dedos tocan y sueltan en menos de 250 ms: twoFingerTap y ningún move', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 50, 100), ...tr.down(2, 150, 100)];
  clock.t += 100;
  evs.push(...tr.up(1, 50, 100), ...tr.up(2, 150, 100));
  assert.equal(evs.filter((e) => e.type === 'twoFingerTap').length, 1);
  assert.equal(evs.filter((e) => e.type === 'move').length, 0);
  assert.equal(evs.filter((e) => e.type === 'doubleTap').length, 0);
});

test('dos dedos lentos (más de 250 ms): no es twoFingerTap', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 50, 100), ...tr.down(2, 150, 100)];
  clock.t += 400;
  evs.push(...tr.up(1, 50, 100), ...tr.up(2, 150, 100));
  assert.equal(evs.filter((e) => e.type === 'twoFingerTap').length, 0);
});

test('un tercer dedo no cambia nada', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 50, 100), ...tr.down(2, 150, 100)];
  evs.push(...tr.down(3, 10, 10), ...tr.move(3, 90, 90), ...tr.up(3, 90, 90));
  assert.equal(evs.length, 0);
  clock.t += 20;
  // el centro avanza 20 px y la separación no cambia: solo cuentan los dos primeros
  const m = [...tr.move(1, 70, 100), ...tr.move(2, 170, 100)];
  assert.ok(Math.abs(sum(m, 'dx') - 0.1) < 1e-9);
  assert.ok(Math.abs(prod(m) - 1) < 1e-9);
});

test('cancel termina sin fling', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 100, 100)];
  for (let i = 1; i <= 5; i++) { clock.t += 10; evs.push(...tr.move(1, 100 + i * 20, 100)); }
  const c = tr.cancel(1);
  assert.equal(c.filter((e) => e.type === 'fling').length, 0);
  clock.t += 10;
  assert.deepEqual(tr.up(1, 220, 100), []);
});

test('soltar a 2 anchos/s: fling con vx ≈ 2', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 0, 100)];
  // 2 anchos/s = 400 px/s = 4 px cada 10 ms
  for (let i = 1; i <= 12; i++) { clock.t += 10; evs.push(...tr.move(1, i * 4, 100)); }
  const up = tr.up(1, 48, 100);
  const f = up.find((e) => e.type === 'fling');
  assert.ok(f, 'debe haber fling');
  assert.ok(Math.abs(f.vx - 2) < 0.1, `vx=${f.vx}`);
  assert.ok(Math.abs(f.vy) < 1e-9);
});

test('soltar lento (menos de 0.5 anchos/s): sin fling', () => {
  const { tr, clock } = mkTracker();
  tr.down(1, 0, 100);
  for (let i = 1; i <= 12; i++) { clock.t += 10; tr.move(1, i * 0.5, 100); }
  assert.equal(tr.up(1, 6, 100).filter((e) => e.type === 'fling').length, 0);
});

// ---- stream ----
function mkStream() {
  const clock = { t: 0 };
  const timers = [];
  const pend = [];
  const sent = [];
  const sendNow = (type, payload) => new Promise((res) => { sent.push({ type, payload }); pend.push(res); });
  const stream = createGestureStream(sendNow, {
    now: () => clock.t,
    setTimeout: (fn, ms) => { timers.push({ fn, at: clock.t + ms }); return timers.length; },
  });
  const flush = () => new Promise((r) => setImmediate(r));
  const advance = async (ms) => {
    const end = clock.t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const n = timers[0];
      if (!n || n.at > end) break;
      timers.shift(); clock.t = n.at; n.fn(); await flush();
    }
    clock.t = end;
  };
  const resolve = async () => { pend.shift()(); await flush(); };
  return { stream, sent, pend, advance, resolve, flush, clock };
}

test('stream: con un envío en curso, tres push salen como uno con suma y producto', async () => {
  const s = mkStream();
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  assert.equal(s.sent.length, 1);
  s.stream.push({ dx: 0.1, dy: 0.05, scale: 2 });
  s.stream.push({ dx: 0.2, dy: 0.05, scale: 1.5 });
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  assert.equal(s.sent.length, 1);
  await s.resolve();
  await s.advance(16);
  assert.equal(s.sent.length, 2);
  const p = s.sent[1].payload;
  assert.ok(Math.abs(p.dx - 0.4) < 1e-9);
  assert.ok(Math.abs(p.dy - 0.1) < 1e-9);
  assert.ok(Math.abs(p.scale - 3) < 1e-9);
});

test('stream: nunca hay dos sendNow pendientes y respeta 16 ms entre envíos', async () => {
  const s = mkStream();
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  await s.advance(100);
  assert.equal(s.sent.length, 1, 'sin respuesta no sale otro');
  await s.resolve();            // responde en t=100
  assert.equal(s.sent.length, 2); // ya pasaron más de 16 ms
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  await s.resolve();            // responde de inmediato: faltan 16 ms
  assert.equal(s.sent.length, 2);
  await s.advance(15);
  assert.equal(s.sent.length, 2);
  await s.advance(1);
  assert.equal(s.sent.length, 3);
});

test('stream: reset descarta lo acumulado', async () => {
  const s = mkStream();
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  s.stream.push({ dx: 0.3, dy: 0, scale: 1 });
  s.stream.reset();
  await s.resolve();
  await s.advance(100);
  assert.equal(s.sent.length, 1);
  // y sigue funcionando después
  s.stream.push({ dx: 0.2, dy: 0, scale: 1 });
  await s.advance(20);
  assert.equal(s.sent.length, 2);
  assert.ok(Math.abs(s.sent[1].payload.dx - 0.2) < 1e-9);
});

test('stream: fling sale después del último move pendiente', async () => {
  const s = mkStream();
  s.stream.push({ dx: 0.1, dy: 0, scale: 1 });
  s.stream.push({ dx: 0.2, dy: 0, scale: 1 });
  s.stream.fling({ vx: 3, vy: 0 });
  assert.equal(s.sent.length, 1);
  await s.resolve(); await s.advance(16);
  assert.equal(s.sent[1].type, 'gesture');
  assert.ok(Math.abs(s.sent[1].payload.dx - 0.2) < 1e-9);
  await s.resolve(); await s.advance(16);
  assert.equal(s.sent[2].type, 'fling');
  assert.deepEqual(s.sent[2].payload, { vx: 3, vy: 0 });
});

test('stream: recorta a los límites del hub', async () => {
  const s = mkStream();
  s.stream.push({ dx: 5, dy: -5, scale: 100 });
  const p = s.sent[0].payload;
  assert.equal(p.dx, 2); assert.equal(p.dy, -2); assert.equal(p.scale, 4);
  await s.resolve();
  s.stream.fling({ vx: 99, vy: -99 });
  await s.advance(16);
  assert.deepEqual(s.sent[1].payload, { vx: 20, vy: -20 });
});

test('toque de dos dedos con suelta despareja y 1 px de temblor: twoFingerTap', () => {
  const { tr, clock } = mkTracker();
  const evs = [...tr.down(1, 50, 100), ...tr.down(2, 150, 100)];
  clock.t += 60; evs.push(...tr.up(1, 50, 100));
  clock.t += 20; evs.push(...tr.move(2, 151, 100));
  clock.t += 20; evs.push(...tr.up(2, 151, 100));
  assert.equal(evs.filter((e) => e.type === 'twoFingerTap').length, 1);
  assert.equal(evs.filter((e) => e.type === 'move').length, 0);
});

test('stream: un sendNow que nunca responde desbloquea con el tiempo de espera de sendNow', async () => {
  // sendNow real con fetch colgado: el stream sigue enviando tras reset y reconexión
  const { createRemoteClient } = await import('../../web/remote/remote-client.js');
  const timers = []; let t = 0; let n = 0; let hang = true; const bodies = [];
  const c = createRemoteClient({
    fetch: async (url, o) => {
      if (url.endsWith('/pair')) return { ok: true, status: 200, json: async () => ({ roomId: 'r', phoneToken: 'T', expiresAt: 1e9 }) };
      const m = JSON.parse(o.body).msg; if (m) bodies.push(m.type);
      return hang ? new Promise(() => {}) : { ok: true, status: 200 };
    },
    EventSource: class { close() {} },
    storage: { getItem: () => null, setItem() {}, removeItem() {} },
    now: () => t,
    setTimeout: (fn, ms) => { timers.push({ fn, at: t + ms, id: ++n }); return n; },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  await c.pair('1');
  const adv = async (ms) => {
    const end = t + ms;
    for (;;) { timers.sort((a, b) => a.at - b.at); const x = timers[0]; if (!x || x.at > end) break; timers.shift(); t = x.at; x.fn(); await new Promise((r) => setImmediate(r)); }
    t = end;
  };
  const stream = createGestureStream((ty, p) => c.sendNow(ty, p), { now: () => t, setTimeout: (fn, ms) => { timers.push({ fn, at: t + ms, id: ++n }); return n; } });
  stream.push({ dx: 0.1, dy: 0, scale: 1 });
  stream.reset();
  hang = false;
  stream.push({ dx: 0.2, dy: 0, scale: 1 });
  await adv(100);
  assert.equal(bodies.length, 1, 'bloqueado mientras el POST colgado no cierre');
  await adv(2600);
  assert.equal(bodies.length, 2);
});
