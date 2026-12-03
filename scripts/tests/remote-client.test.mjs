import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteClient } from '../../web/remote/remote-client.js';

function mk({ stored, pairResp, sendResp } = {}) {
  let pairs = 0;
  const clock = { t: 0 };
  const timers = [];
  let tid = 0;
  const store = new Map();
  if (stored) store.set('simi-remote', JSON.stringify(stored));
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
    if (url.endsWith('/pair')) {
      const r = pairResp || { status: 200, json: { roomId: 'r1', phoneToken: 'T' + (++pairs), expiresAt: 10_000_000 } };
      return { ok: r.status === 200, status: r.status, json: async () => r.json };
    }
    if (sendResp) return sendResp(url, opts);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const sources = [];
  class ES {
    constructor(url) { this.url = url; this.readyState = 0; this.closed = false; sources.push(this); }
    close() { this.closed = true; this.readyState = 2; }
    open() { this.readyState = 1; this.onopen && this.onopen({}); }
    emit(type, payload = {}, extra = {}) {
      this.onmessage && this.onmessage({ data: JSON.stringify({ v: 1, type, id: 's1', ts: clock.t, payload, ...extra }) });
    }
  }
  ES.CLOSED = 2;
  const client = createRemoteClient({
    fetch, EventSource: ES, storage,
    now: () => clock.t,
    setTimeout: (fn, ms) => { const id = ++tid; timers.push({ id, fn, at: clock.t + ms }); return id; },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = (ms) => {
    const end = clock.t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const n = timers[0];
      if (!n || n.at > end) break;
      timers.shift(); clock.t = n.at; n.fn();
    }
    clock.t = end;
  };
  const flush = () => new Promise((r) => setImmediate(r));
  return { client, clock, store, calls, sources, advance, flush };
}

test('pair guarda el token y pasa a connected al abrir el canal', async () => {
  const { client, store, sources } = mk();
  const r = await client.pair('123456');
  assert.deepEqual(r, { ok: true });
  assert.equal(JSON.parse(store.get('simi-remote')).phoneToken, 'T1');
  assert.equal(client.status, 'connecting');
  assert.match(sources[0].url, /\/api\/remote\/events\?token=T1$/);
  sources[0].open();
  assert.equal(client.status, 'connected');
});

test('pair con error devuelve { ok:false, error }', async () => {
  const { client, store } = mk({ pairResp: { status: 400, json: { error: 'codigo_invalido' } } });
  assert.deepEqual(await client.pair('x'), { ok: false, error: 'codigo_invalido' });
  assert.equal(store.size, 0);
});

test('resume con token vigente conecta sin pedir código', () => {
  const { client, calls, sources } = mk({ stored: { roomId: 'r', phoneToken: 'TT', expiresAt: 5000 } });
  assert.equal(client.resume(), true);
  assert.equal(calls.length, 0);
  assert.match(sources[0].url, /token=TT/);
});

test('resume con token caducado → false y status unpaired', () => {
  const { client, store, sources } = mk({ stored: { roomId: 'r', phoneToken: 'TT', expiresAt: 0 } });
  assert.equal(client.resume(), false);
  assert.equal(client.status, 'unpaired');
  assert.equal(sources.length, 0);
  assert.equal(store.size, 0);
});

test('3000 ms sin mensajes → lost; al llegar ping → connected y envía sync', async () => {
  const { client, calls, sources, advance, flush } = mk();
  await client.pair('123456');
  sources[0].open();
  advance(2999);
  assert.equal(client.status, 'connected');
  advance(1);
  assert.equal(client.status, 'lost');
  sources[0].emit('ping');
  assert.equal(client.status, 'connected');
  await flush();
  const sent = calls.filter((c) => c.url.endsWith('/send'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.token, 'T1');
  assert.equal(sent[0].body.msg.type, 'sync');
  advance(3000);
  assert.equal(client.status, 'lost');
});

test('takeover → takenOver y borra storage', async () => {
  const { client, store, sources } = mk();
  await client.pair('123456');
  sources[0].open();
  sources[0].emit('takeover');
  assert.equal(client.status, 'takenOver');
  assert.equal(store.size, 0);
  assert.equal(sources[0].closed, true);
});

test('ack con ref calcula lastLatencyMs', async () => {
  const { client, clock, sources } = mk();
  await client.pair('123456');
  sources[0].open();
  const id = client.send('cmd', { a: 1 });
  clock.t = 120;
  sources[0].emit('ack', { ref: id });
  assert.equal(client.lastLatencyMs, 120);
});

test('peer actualiza screenOnline y on() despacha por tipo', async () => {
  const { client, sources } = mk();
  await client.pair('123456');
  sources[0].open();
  const got = [];
  const off = client.on('peer', (m) => got.push(m.payload));
  sources[0].emit('peer', { online: true });
  assert.equal(client.screenOnline, true);
  off();
  sources[0].emit('peer', { online: false });
  assert.equal(client.screenOnline, false);
  assert.equal(got.length, 1);
});

test('error 401 del canal → unpaired y forget', async () => {
  const { client, store, sources } = mk();
  await client.pair('123456');
  sources[0].readyState = 2;
  sources[0].onerror({});
  assert.equal(client.status, 'unpaired');
  assert.equal(store.size, 0);
});

test('send con 401 → unpaired y forget', async () => {
  const { client, store, sources, flush } = mk({ sendResp: async () => ({ ok: false, status: 401, json: async () => ({}) }) });
  await client.pair('123456');
  sources[0].open();
  client.send('x', {});
  await flush();
  assert.equal(client.status, 'unpaired');
  assert.equal(store.size, 0);
});

test('reconexión real: lost → open() envía sync y vuelve a connected', async () => {
  const { client, calls, sources, advance, flush } = mk();
  await client.pair('123456');
  sources[0].open();
  advance(3000);
  assert.equal(client.status, 'lost');
  sources[0].open();
  assert.equal(client.status, 'connected');
  await flush();
  assert.equal(calls.filter((c) => c.url.endsWith('/send') && c.body.msg.type === 'sync').length, 1);
  sources[0].emit('ping');
  await flush();
  assert.equal(calls.filter((c) => c.url.endsWith('/send')).length, 1);
});

test('un 401 tardío de la sesión A no borra la sesión B', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { client, store, sources, flush } = mk({ sendResp: async () => { await gate; return { ok: false, status: 401, json: async () => ({}) }; } });
  await client.pair('111111');
  sources[0].open();
  client.send('x', {});
  await flush();
  await client.pair('222222');
  sources[1].open();
  release();
  await flush();
  assert.equal(client.status, 'connected');
  assert.equal(JSON.parse(store.get('simi-remote')).phoneToken, 'T2');
});

test('latido: POST /api/remote/beat cada 1000 ms mientras está conectado; ninguno tras forget', async () => {
  const { client, calls, sources, advance, flush } = mk();
  await client.pair('123456');
  sources[0].open();
  const beats = () => calls.filter((c) => c.url.endsWith('/api/remote/beat'));
  advance(999);
  assert.equal(beats().length, 0);
  advance(1);
  assert.equal(beats().length, 1);
  assert.deepEqual(beats()[0].body, { token: 'T1' });
  sources[0].emit('ping');
  advance(1000);
  sources[0].emit('ping');
  advance(1000);
  assert.equal(beats().length, 3);
  assert.equal(calls.filter((c) => c.url.endsWith('/send')).length, 0);   // el latido no va por /send
  client.forget();
  advance(6000);
  await flush();
  assert.equal(beats().length, 3);
});

test('los ids de comando llevan un prefijo propio de esta carga de la página', () => {
  const a = mk().client, b = mk().client;
  const ia = a.send('nav', {}), ib = b.send('nav', {});
  assert.match(ia, /^c[a-z0-9]+-1$/);
  assert.notEqual(ia, ib);
  assert.match(a.send('nav', {}), /-2$/);
});

test('disconnect: avisa al hub con el token, olvida la sesión y no vuelve a latir', async () => {
  const t = mk();
  await t.client.pair('123456');
  t.sources[0].open();
  const seen = [];
  t.client.onStatus((s) => seen.push(s));
  await t.client.disconnect();
  const leave = t.calls.filter((c) => c.url.endsWith('/api/remote/leave'));
  assert.equal(leave.length, 1);
  assert.deepEqual(leave[0].body, { token: 'T1' });
  assert.deepEqual(seen, ['unpaired']);
  assert.equal(t.store.has('simi-remote'), false);
  assert.ok(t.sources[0].closed);
  t.advance(5000);
  assert.equal(t.calls.filter((c) => c.url.endsWith('/api/remote/beat')).length, 0);
});

test('sendNow: hace POST a /api/remote/send, devuelve la promesa y no registra latencia', async () => {
  const { client, calls, sources } = mk();
  await client.pair('123456');
  sources[0].open();
  const p = client.sendNow('gesture', { dx: 0.1, dy: 0, scale: 1 });
  assert.ok(p && typeof p.then === 'function');
  await p;
  const c = calls.filter((x) => x.url.endsWith('/api/remote/send')).pop();
  assert.equal(c.body.token, 'T1');
  assert.equal(c.body.msg.type, 'gesture');
  assert.equal(c.body.msg.v, 1);
  assert.deepEqual(c.body.msg.payload, { dx: 0.1, dy: 0, scale: 1 });
  assert.ok(c.body.msg.id);
  // un ack con ese id no fija latencia
  sources[0].emit('ack', { ref: c.body.msg.id });
  assert.equal(client.lastLatencyMs, null);
});

test('sendNow: sin sesión resuelve sin llamar a fetch; un 401 olvida la sesión; un error de red no rechaza', async () => {
  const a = mk();
  await a.client.sendNow('gesture', {});
  assert.equal(a.calls.length, 0);
  const b = mk({ sendResp: async () => ({ ok: false, status: 401, json: async () => ({}) }) });
  await b.client.pair('123456');
  await b.client.sendNow('fling', { vx: 1, vy: 0 });
  assert.equal(b.client.status, 'unpaired');
  const c = mk({ sendResp: async () => { throw new Error('red'); } });
  await c.client.pair('123456');
  await c.client.sendNow('fling', { vx: 1, vy: 0 });
});

test('sendNow: un POST que nunca responde se cierra a los 2.5 s', async () => {
  const { client, advance, flush } = mk({ sendResp: () => new Promise(() => {}) });
  await client.pair('123456');
  let done = false;
  client.sendNow('gesture', { dx: 0.1, dy: 0, scale: 1 }).then(() => { done = true; });
  await flush();
  advance(2400); await flush();
  assert.equal(done, false);
  advance(200); await flush();
  assert.equal(done, true);
});

test('transcribe: POST binario a /api/remote/transcribe con Bearer y el tipo del blob; 501 → no_disponible', async () => {
  const seen = [];
  let status = 200;
  const store = new Map([['simi-remote', JSON.stringify({ roomId: 'r', phoneToken: 'TT', expiresAt: 9e9 })]]);
  const client = createRemoteClient({
    storage: { getItem: (k) => store.get(k) ?? null, setItem() {}, removeItem: (k) => store.delete(k) },
    EventSource: class { close() {} },
    now: () => 0,
    setTimeout: () => 0, clearTimeout: () => {},
    fetch: async (url, opts) => {
      seen.push({ url, opts });
      return status === 200
        ? { ok: true, status, json: async () => ({ ok: true, texto: 'hola' }) }
        : { ok: false, status, json: async () => ({ error: 'no_disponible' }) };
    },
  });
  client.resume();
  const blob = new Blob(['abc'], { type: 'audio/webm;codecs=opus' });
  assert.deepEqual(await client.transcribe(blob), { ok: true, texto: 'hola' });
  assert.equal(seen[0].url, '/api/remote/transcribe');
  assert.equal(seen[0].opts.method, 'POST');
  assert.equal(seen[0].opts.headers.authorization, 'Bearer TT');
  assert.equal(seen[0].opts.headers['content-type'], 'audio/webm;codecs=opus');
  assert.equal(seen[0].opts.body, blob);
  status = 501;
  assert.deepEqual(await client.transcribe(blob), { ok: false, error: 'no_disponible' });
});

test('transcribe: un servidor que no responde se da por perdido a los 30 s (tiempo_agotado) y aborta la subida', async () => {
  const store = new Map([['simi-remote', JSON.stringify({ roomId: 'r', phoneToken: 'TT', expiresAt: 9e9 })]]);
  const timers = [];
  let signal = null;
  const client = createRemoteClient({
    storage: { getItem: (k) => store.get(k) ?? null, setItem() {}, removeItem: (k) => store.delete(k) },
    EventSource: class { close() {} },
    now: () => 0,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    fetch: (url, opts) => new Promise((_, reject) => {
      if (!url.endsWith('/transcribe')) return;
      signal = opts.signal;
      signal.addEventListener('abort', () => reject(new Error('abort')));
    }),
  });
  client.resume();
  const p = client.transcribe(new Blob(['x'], { type: 'audio/webm' }));
  const t = timers.find((x) => x.ms === 30000);
  assert.ok(t, 'falta el tope de 30 000 ms');
  t.fn();
  assert.equal(signal.aborted, true);
  assert.deepEqual(await p, { ok: false, error: 'tiempo_agotado' });
});
