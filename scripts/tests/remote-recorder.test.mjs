import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecorder } from '../../web/remote/remote-recorder.js';

function mk({ supported = ['audio/webm;codecs=opus'], rejectWith, noMR } = {}) {
  const clock = { t: 0 };
  const timers = [];
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  const made = [];
  class MR {
    static isTypeSupported(m) { return supported.includes(m); }
    constructor(stream, opts) { this.opts = opts; this.state = 'inactive'; this.mimeType = (opts && opts.mimeType) || ''; made.push(this); }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable && this.ondataavailable({ data: new Blob(['abc'], { type: this.mimeType }) });
      this.onstop && this.onstop();
    }
  }
  const events = { limite: 0, interrumpida: 0 };
  const rec = createRecorder({
    MediaRecorder: noMR ? undefined : MR,
    getUserMedia: async () => { if (rejectWith) throw rejectWith; return { getTracks: () => tracks }; },
    now: () => clock.t,
    setTimeout: (fn, ms) => { timers.push({ fn, at: clock.t + ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    onLimite: () => { events.limite++; },
    onInterrumpida: () => { events.interrumpida++; },
  });
  const advance = (ms) => { clock.t += ms; for (const t of timers) if (t.fn && t.at <= clock.t) { const f = t.fn; t.fn = null; f(); } };
  return { rec, tracks, made, advance, events };
}

test('start/stop entrega un Blob con el tipo elegido y suelta el micrófono', async () => {
  const { rec, tracks, made } = mk();
  assert.deepEqual(await rec.start(), { ok: true });
  assert.equal(rec.estado, 'grabando');
  assert.equal(made[0].opts.mimeType, 'audio/webm;codecs=opus');
  const blob = await rec.stop();
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'audio/webm;codecs=opus');
  assert.equal(rec.estado, 'inactivo');
  assert.equal(tracks[0].stopped, true);
});

test('elige audio/mp4 si es lo único que el navegador graba', async () => {
  const { rec, made } = mk({ supported: ['audio/mp4'] });
  await rec.start();
  assert.equal(made[0].opts.mimeType, 'audio/mp4');
});

test('a los 30 000 ms se detiene sola y stop() entrega el mismo audio', async () => {
  const { rec, advance, events, tracks } = mk();
  await rec.start();
  advance(29999);
  assert.equal(rec.estado, 'grabando');
  advance(1);
  assert.equal(events.limite, 1);
  assert.equal(rec.estado, 'inactivo');
  assert.equal(tracks[0].stopped, true);
  const blob = await rec.stop();
  assert.ok(blob instanceof Blob);
});

test('cancel devuelve null, suelta las pistas y no entrega audio', async () => {
  const { rec, tracks, advance, events } = mk();
  await rec.start();
  assert.equal(rec.cancel(), null);
  assert.equal(tracks[0].stopped, true);
  assert.equal(rec.estado, 'inactivo');
  advance(40000);
  assert.equal(events.limite, 0);
  assert.equal(await rec.stop(), null);
});

test('permiso denegado → error permiso; sin MediaRecorder → no_soportado', async () => {
  const a = mk({ rejectWith: Object.assign(new Error('x'), { name: 'NotAllowedError' }) });
  assert.deepEqual(await a.rec.start(), { ok: false, error: 'permiso' });
  assert.equal(a.rec.estado, 'inactivo');
  const b = mk({ noMR: true });
  assert.deepEqual(await b.rec.start(), { ok: false, error: 'no_soportado' });
});

test('si el sistema corta la grabación (permiso retirado) se descarta y se avisa', async () => {
  const { rec, made, tracks, events } = mk();
  await rec.start();
  made[0].state = 'inactive';
  made[0].onstop();   // paró sin que se pidiera
  assert.equal(events.interrumpida, 1);
  assert.equal(rec.estado, 'inactivo');
  assert.equal(tracks[0].stopped, true);
});

import { alSoltar } from '../../web/remote/remote-recorder.js';

test('alSoltar: ≥ 500 ms es mantener (detiene); menos es toque (sigue grabando)', () => {
  assert.equal(alSoltar(499), 'seguir');
  assert.equal(alSoltar(500), 'detener');
  assert.equal(alSoltar(4000), 'detener');
  assert.equal(alSoltar(NaN), 'seguir');
});

test('dos start() seguidos mientras se pide permiso abren un solo micrófono y comparten resultado', async () => {
  let calls = 0;
  let release;
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  class MR { constructor() { this.state = 'inactive'; } start() {} stop() {} }
  const rec = createRecorder({ MediaRecorder: MR, getUserMedia: () => { calls++; return new Promise((r) => { release = () => r({ getTracks: () => tracks }); }); } });
  const a = rec.start();
  const b = rec.start();
  assert.equal(rec.estado, 'iniciando');
  assert.equal(a, b);
  release();
  assert.deepEqual(await a, { ok: true });
  assert.equal(calls, 1);
  assert.equal(rec.estado, 'grabando');
});

test('cancel mientras se pide permiso suelta el micrófono cuando llega', async () => {
  let release;
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  class MR { constructor() { this.state = 'inactive'; } start() {} stop() {} }
  const rec = createRecorder({ MediaRecorder: MR, getUserMedia: () => new Promise((r) => { release = () => r({ getTracks: () => tracks }); }) });
  const p = rec.start();
  rec.cancel();
  release();
  assert.equal((await p).ok, false);
  assert.equal(tracks[0].stopped, true);
  assert.equal(rec.estado, 'inactivo');
});

test('pista terminada (permiso retirado) → descarta, suelta y avisa una sola vez', async () => {
  const { rec, tracks, events } = mk();
  await rec.start();
  tracks[0].onended();
  assert.equal(events.interrumpida, 1);
  assert.equal(rec.estado, 'inactivo');
  assert.equal(tracks[0].stopped, true);
  assert.equal(await rec.stop(), null);
});

test('error del grabador → descarta, suelta y avisa', async () => {
  const { rec, made, tracks, events } = mk();
  await rec.start();
  made[0].onerror({});
  assert.equal(events.interrumpida, 1);
  assert.equal(rec.estado, 'inactivo');
  assert.equal(tracks[0].stopped, true);
});
