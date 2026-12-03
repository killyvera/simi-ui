// Puente del control remoto en la pantalla (web/remote-bridge.js): comandos del celular -> mapa, indicador y estado de vuelta.
// Ejecutar: node --test scripts/tests/remote-bridge.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatch, toIndicator, attachRemote, acotarTarjeta } from '../../web/remote-bridge.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** host falso: registra las llamadas; runQuery puede controlarse desde fuera. */
function fakeHost({ open = true, runQuery } = {}) {
  const calls = [];
  const state = { open, countryIso: 'MX', title: 'México', indicator: 'ventas', asleep: false };
  const host = {
    calls,
    state,
    async openMap() { calls.push('openMap'); state.open = true; },
    isMapOpen: () => state.open,
    isAsleep: () => state.asleep,
    async runQuery(text, opts) {
      calls.push('runQuery:' + text);
      host.lastOpts = opts;
      return runQuery ? runQuery(text, opts) : { reply: 'Listo: ' + text };
    },
    nav(action) { calls.push('nav:' + action); if (action === 'sleep') state.asleep = true; if (action === 'wake') state.asleep = false; },
    gesture(p) { calls.push('gesture:' + JSON.stringify(p)); },
    fling(p) { calls.push('fling:' + JSON.stringify(p)); },
    async pick(row) { calls.push('pick:' + row.label); return true; },
    getMode: () => state.indicator,
    async setMode(kind) { calls.push('setMode:' + kind); state.indicator = kind; },
    getState: () => ({ ...state }),
  };
  return host;
}
function recorder() {
  const out = [];
  const emit = (type, payload) => out.push({ type, payload });
  return { out, emit };
}
const msg = (type, payload, id) => ({ v: 1, type, id, ts: 0, payload });

test('query con el mapa cerrado abre el mapa antes de ejecutar', async () => {
  const host = fakeHost({ open: false });
  const { emit } = recorder();
  await dispatch(msg('query', { text: 'jalisco' }, 'c1'), host, emit);
  assert.deepEqual(host.calls, ['openMap', 'runQuery:jalisco']);
});

test('nav con el mapa cerrado también abre el mapa antes', async () => {
  const host = fakeHost({ open: false });
  const { emit } = recorder();
  await dispatch(msg('nav', { action: 'home' }, 'c1'), host, emit);
  assert.deepEqual(host.calls, ['openMap', 'nav:home']);
});

test('query emite ack, exec running y exec done', async () => {
  const host = fakeHost();
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'jalisco' }, 'c7'), host, emit);
  assert.deepEqual(out, [
    { type: 'ack', payload: { ref: 'c7' } },
    { type: 'exec', payload: { ref: 'c7', status: 'running' } },
    { type: 'exec', payload: { ref: 'c7', status: 'done', reply: 'Listo: jalisco' } },
  ]);
});

test('la respuesta llega sin las marcas de expresión de Simi', async () => {
  const host = fakeHost({ runQuery: () => ({ reply: '[feliz] ¡Aquí está Jalisco!' }) });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'jalisco' }, 'c1'), host, emit);
  assert.equal(out.at(-1).payload.reply, '¡Aquí está Jalisco!');
});

test('dos query seguidas se ejecutan en orden y sin solaparse', async () => {
  const pending = [];
  const log = [];
  const host = fakeHost({
    runQuery: (text) => new Promise((resolve) => { log.push('start:' + text); pending.push(() => { log.push('end:' + text); resolve({ reply: text }); }); }),
  });
  const { out, emit } = recorder();
  const p1 = dispatch(msg('query', { text: 'jalisco' }, 'a'), host, emit);
  const p2 = dispatch(msg('query', { text: 'sonora' }, 'b'), host, emit);
  // los dos ack salen de inmediato, antes de ejecutar nada
  assert.deepEqual(out.filter((e) => e.type === 'ack').map((e) => e.payload.ref), ['a', 'b']);
  await tick(); await tick();
  assert.deepEqual(log, ['start:jalisco']);   // la segunda espera
  pending.shift()();
  await p1;
  await tick(); await tick();
  assert.deepEqual(log, ['start:jalisco', 'end:jalisco', 'start:sonora']);
  pending.shift()();
  await p2;
  assert.deepEqual(log, ['start:jalisco', 'end:jalisco', 'start:sonora', 'end:sonora']);
  const done = out.filter((e) => e.type === 'exec' && e.payload.status === 'done').map((e) => e.payload.ref);
  assert.deepEqual(done, ['a', 'b']);
});

test('nav zoomIn llama nav(zoomIn)', async () => {
  const host = fakeHost();
  const { out, emit } = recorder();
  await dispatch(msg('nav', { action: 'zoomIn' }, 'n1'), host, emit);
  assert.deepEqual(host.calls, ['nav:zoomIn']);
  assert.deepEqual(out[0], { type: 'ack', payload: { ref: 'n1' } });
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'n1', status: 'done' } });
});

test('nav con acción desconocida -> exec error sin tocar el mapa', async () => {
  const host = fakeHost();
  const { out, emit } = recorder();
  await dispatch(msg('nav', { action: 'borrar' }, 'n1'), host, emit);
  assert.deepEqual(host.calls, []);
  assert.equal(out.at(-1).payload.status, 'error');
});

test('mode exe llama setMode(exe)', async () => {
  const host = fakeHost();
  const { emit } = recorder();
  await dispatch(msg('mode', { indicator: 'exe' }, 'm1'), host, emit);
  assert.deepEqual(host.calls, ['setMode:exe']);
});

test('pick ya no es un comando: se ignora (ni ack ni pick)', async () => {
  const host = fakeHost();
  const { out, emit } = recorder();
  await dispatch(msg('pick', { row: { section: 'ESTADOS', label: 'Jalisco' } }, 'p1'), host, emit);
  assert.deepEqual(host.calls, []);
  assert.deepEqual(out, []);
});

test('runQuery que lanza error -> exec error y el puente sigue atendiendo', async () => {
  let first = true;
  const host = fakeHost({ runQuery: (t) => { if (first) { first = false; throw new Error('falló'); } return { reply: t }; } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'x' }, 'e1'), host, emit);
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'e1', status: 'error', error: 'falló' } });
  await dispatch(msg('nav', { action: 'zoomOut' }, 'e2'), host, emit);
  await dispatch(msg('query', { text: 'jalisco' }, 'e3'), host, emit);
  assert.deepEqual(host.calls, ['runQuery:x', 'nav:zoomOut', 'runQuery:jalisco']);
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'e3', status: 'done', reply: 'jalisco' } });
});

test('sync responde state y el último indicador sin abrir el mapa', async () => {
  const host = fakeHost({ open: false });
  const ind = { title: 'México', projected: 1, goal: 2, cump: 0.5, vsPrev: null, currency: 'MXN' };
  host.lastIndicator = () => ind;
  const { out, emit } = recorder();
  await dispatch(msg('sync', {}, 's1'), host, emit);
  assert.deepEqual(host.calls, []);
  assert.deepEqual(out, [
    { type: 'ack', payload: { ref: 's1' } },
    { type: 'state', payload: { open: false, countryIso: 'MX', title: 'México', indicator: 'ventas', asleep: false } },
    { type: 'indicator', payload: ind },
  ]);
});

test('los mensajes del hub (ping, peer, paired) no son comandos', async () => {
  const host = fakeHost({ open: false });
  const { out, emit } = recorder();
  await dispatch(msg('ping', {}, 'm1'), host, emit);
  await dispatch(msg('peer', { online: true }, 'm2'), host, emit);
  assert.deepEqual(out, []);
  assert.deepEqual(host.calls, []);
});

test('setMode que falla -> exec error', async () => {
  const host = fakeHost();
  host.setMode = async () => { throw new Error('no se pudo cambiar a ExE'); };
  const { out, emit } = recorder();
  await dispatch(msg('mode', { indicator: 'exe' }, 'm1'), host, emit);
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'm1', status: 'error', error: 'no se pudo cambiar a ExE' } });
});

test('una consulta que no termina -> exec error por tiempo y la cola sigue', async () => {
  let first = true;
  const host = fakeHost({ runQuery: (t) => { if (first) { first = false; return new Promise(() => {}); } return { reply: t }; } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'colgada' }, 'q1'), host, emit, { queryTimeoutMs: 20 });
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'q1', status: 'error', error: 'La consulta tardó demasiado.' } });
  await dispatch(msg('query', { text: 'jalisco' }, 'q2'), host, emit, { queryTimeoutMs: 20 });
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'q2', status: 'done', reply: 'jalisco' } });
});

test('toIndicator mapea la ficha', () => {
  const detail = { title: 'México', color: 'x', cump: 0.966, data: { importe: 4832.6e6, meta: 5e9, cumpl: 0.966, crec: 0.074, cur: 'MXN' } };
  assert.deepEqual(toIndicator(detail), { title: 'México', projected: 4832.6e6, goal: 5e9, cump: 0.966, vsPrev: 0.074, currency: 'MXN' });
  assert.equal(toIndicator({ title: 'México', cump: 0.9 }), null);
  assert.equal(toIndicator(null), null);
});

test('toIndicator deja en null lo que no es número', () => {
  const ind = toIndicator({ title: 'Centro', data: { importe: '12', meta: null, cumpl: undefined, crec: '', cur: null } });
  assert.deepEqual(ind, { title: 'Centro', projected: 12, goal: null, cump: null, vsPrev: null, currency: null });
});

// ---- attachRemote sin interfaz (document: null): emparejamiento, comandos y estado de vuelta ----
function mkBridge(host, { events = null } = {}) {
  const posts = [];
  const fetch = async (url, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    posts.push({ url, body });
    if (url.endsWith('/api/remote/screen')) {
      return { ok: true, status: 200, json: async () => ({ roomId: 'r1', screenToken: 'S1', code: '123456', codeExpiresAt: 600000, phoneUrl: 'http://10.0.0.2:8080/remote/' }) };
    }
    if (url.endsWith('/api/remote/code')) return { ok: true, status: 200, json: async () => ({ code: '654321', codeExpiresAt: 1200000 }) };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const sources = [];
  class ES {
    constructor(url) { this.url = url; this.readyState = 0; sources.push(this); }
    close() { this.readyState = 2; }
    emit(type, payload = {}, id = 'h1') { this.onmessage && this.onmessage({ data: JSON.stringify({ v: 1, type, id, ts: 0, payload }) }); }
  }
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const intervals = [];
  const clock = { t: 0 };
  const bridge = attachRemote(host, {
    fetch, EventSource: ES, document: null, events, storage, now: () => clock.t,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: (id) => { if (intervals[id - 1]) intervals[id - 1].fn = () => {}; },
  });
  const run = (ms) => { for (const i of intervals) if (i.ms === ms) i.fn(); };
  const sent = () => posts.filter((p) => p.url.endsWith('/api/remote/send')).map((p) => p.body.msg);
  return { bridge, posts, sources, store, clock, run, sent };
}

test('attachRemote abre la sala, guarda el screenToken y escucha con él', async () => {
  const b = mkBridge(fakeHost());
  await tick(); await tick();
  assert.deepEqual(b.posts[0], { url: '/api/remote/screen', body: {} });
  assert.equal(b.store.get('simi-remote-screen'), 'S1');
  assert.equal(b.sources[0].url, '/api/remote/events?token=S1');
  b.bridge.stop();
  assert.equal(b.sources[0].readyState, 2);
});

test('attachRemote reutiliza el screenToken guardado al recargar', async () => {
  const b = mkBridge(fakeHost());
  await tick(); await tick();
  b.bridge.stop();
  // segunda carga con el mismo almacenamiento
  const posts = [];
  const bridge = attachRemote(fakeHost(), {
    fetch: async (url, opts) => { posts.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({ roomId: 'r1', screenToken: 'S1', code: '1', codeExpiresAt: 1, phoneUrl: 'u' }) }; },
    EventSource: class { close() {} }, document: null, storage: { getItem: (k) => b.store.get(k) ?? null, setItem() {}, removeItem() {} },
    now: () => 0, setInterval: () => 0, clearInterval() {},
  });
  await tick();
  assert.deepEqual(posts[0], { screenToken: 'S1' });
  bridge.stop();
});

test('un comando del celular recibe ack por /api/remote/send con el screenToken', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  b.sources[0].emit('nav', { action: 'zoomIn' }, 'c1');
  await tick(); await tick();
  assert.deepEqual(host.calls, ['nav:zoomIn']);
  const sends = b.posts.filter((p) => p.url.endsWith('/api/remote/send'));
  assert.ok(sends.length && sends.every((p) => p.body.token === 'S1'));
  assert.deepEqual(b.sent().find((m) => m.type === 'ack'), { v: 1, type: 'ack', payload: { ref: 'c1' } });
  b.bridge.stop();
});

test('el estado de vuelta sale cada 2000 ms solo si cambió', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  await tick();
  const states = () => b.sent().filter((m) => m.type === 'state');
  b.run(2000);
  assert.equal(states().length, 1);
  b.run(2000);
  assert.equal(states().length, 1);   // igual: no se repite
  host.state.title = 'Jalisco';
  b.run(2000);
  assert.equal(states().length, 2);
  assert.equal(states()[1].payload.title, 'Jalisco');
  b.bridge.stop();
});

test('sin celular conectado no se envía estado', async () => {
  const b = mkBridge(fakeHost());
  await tick(); await tick();
  b.run(2000);
  assert.equal(b.sent().filter((m) => m.type === 'state').length, 0);
  b.bridge.stop();
});

test('renueva el código 30 s antes de que caduque', async () => {
  const b = mkBridge(fakeHost());
  await tick(); await tick();
  b.clock.t = 600000 - 31000;
  b.run(1000);
  await tick();
  assert.equal(b.posts.filter((p) => p.url.endsWith('/api/remote/code')).length, 0);
  b.clock.t = 600000 - 29000;
  b.run(1000);
  await tick();
  const code = b.posts.filter((p) => p.url.endsWith('/api/remote/code'));
  assert.equal(code.length, 1);
  assert.deepEqual(code[0].body, { screenToken: 'S1' });
  b.bridge.stop();
});

test('tras una toma de control (paired) el celular anterior deja de contar como conectado', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  const states = () => b.sent().filter((m) => m.type === 'state');
  b.sources[0].emit('peer', { online: true });
  assert.equal(states().length, 1);
  b.sources[0].emit('paired', { code: '111222', codeExpiresAt: 900000 });   // otro celular se emparejó; el hub no manda peer offline
  host.state.title = 'Jalisco';
  b.run(2000);
  assert.equal(states().length, 1);   // nadie conectado todavía: no se envía
  b.sources[0].emit('peer', { online: true });   // el celular nuevo se conecta
  await tick();
  assert.equal(states().length, 2);
  assert.equal(states()[1].payload.title, 'Jalisco');
  b.bridge.stop();
});

test('sync no manda un indicador viejo con el mapa cerrado', async () => {
  const host = fakeHost();
  const events = new EventTarget();
  const b = mkBridge(host, { events });
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  events.dispatchEvent(new CustomEvent('simi-cump-focus', { detail: { title: 'México', data: { importe: 1, meta: 2, cumpl: 0.5, crec: 0, cur: 'MXN' } } }));
  await tick();
  assert.equal(b.sent().filter((m) => m.type === 'indicator').length, 1);
  host.state.open = false;
  b.run(2000);
  b.sources[0].emit('sync', {}, 's1');
  await tick();
  assert.equal(b.sent().filter((m) => m.type === 'indicator').length, 1);   // el de antes de cerrar, ninguno nuevo
  b.bridge.stop();
});

test('después de stop no se envía nada ni se renueva el código', async () => {
  const b = mkBridge(fakeHost());
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  const before = b.posts.length;
  const src = b.sources[0];
  b.bridge.stop();
  src.emit('nav', { action: 'zoomIn' }, 'c1');
  b.clock.t = 10_000_000;
  b.run(1000); b.run(2000);
  await tick(); await tick();
  assert.equal(b.posts.length, before);
});

test('al cambiar a ExE se olvida la ficha: volver a Ventas no manda un indicador viejo', async () => {
  const host = fakeHost();
  const events = new EventTarget();
  const b = mkBridge(host, { events });
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  events.dispatchEvent(new CustomEvent('simi-cump-focus', { detail: { title: 'México', data: { importe: 1, meta: 2, cumpl: 0.5, crec: 0, cur: 'MXN' } } }));
  await tick();
  const inds = () => b.sent().filter((m) => m.type === 'indicator').length;
  assert.equal(inds(), 1);
  b.sources[0].emit('mode', { indicator: 'exe' }, 'm1');
  await tick(); await tick();
  b.sources[0].emit('mode', { indicator: 'ventas' }, 'm2');
  await tick(); await tick();
  b.sources[0].emit('sync', {}, 's1');
  await tick(); await tick();
  assert.equal(inds(), 1);   // ninguno nuevo tras el cambio de indicador
  b.bridge.stop();
});

test('los envíos salen en fila: el siguiente no se manda hasta que termina el anterior', async () => {
  const host = fakeHost();
  const order = [];
  const gates = [];
  const bridge = attachRemote(host, {
    fetch: (url, opts) => {
      if (url.endsWith('/screen')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ roomId: 'r', screenToken: 'S', code: '1', codeExpiresAt: 9e9, phoneUrl: 'u' }) });
      order.push(JSON.parse(opts.body).msg.type);
      return new Promise((r) => gates.push(() => r({ ok: true, status: 200, json: async () => ({ ok: true }) })));
    },
    EventSource: class { constructor() { globalThis.__src = this; } close() {} },
    document: null, storage: null, now: () => 0, setInterval: () => 0, clearInterval() {},
  });
  await tick(); await tick();
  const src = globalThis.__src;
  const send = (type, payload, id) => src.onmessage({ data: JSON.stringify({ v: 1, type, id, ts: 0, payload }) });
  send('query', { text: 'jalisco' }, 'q1');   // ack, exec running, exec done
  await tick(); await tick();
  assert.deepEqual(order, ['ack']);           // el resto espera a que termine el primero
  while (gates.length) { gates.shift()(); await tick(); await tick(); }
  assert.deepEqual(order, ['ack', 'exec', 'exec']);
  bridge.stop();
  delete globalThis.__src;
});

test('left: el celular se desconectó a propósito; deja de contar como conectado y no se envía estado', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  const states = () => b.sent().filter((m) => m.type === 'state');
  b.sources[0].emit('peer', { online: true });
  assert.equal(states().length, 1);
  b.sources[0].emit('left');
  host.state.title = 'Jalisco';
  b.run(2000);
  assert.equal(states().length, 1);
  b.bridge.stop();
});

// ---- panel táctil: gesture / fling en vivo (sin ack, sin exec, sin cola) y nuevas acciones de nav ----
test('gesture llama a host.gesture sin ack ni exec', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('peer', { online: true });
  await tick(); await tick();
  const antes = b.sent().length;
  b.sources[0].emit('gesture', { dx: 0.1, dy: -0.2, scale: 1.5 }, 'g1');
  await tick(); await tick();
  assert.deepEqual(host.calls, ['gesture:{"dx":0.1,"dy":-0.2,"scale":1.5}']);
  assert.ok(!b.sent().slice(antes).some((m) => m.type === 'ack' || m.type === 'exec'));
  b.bridge.stop();
});

test('gesture con el mapa cerrado se descarta y no abre el mapa', async () => {
  const host = fakeHost({ open: false });
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('gesture', { dx: 0.1, dy: 0, scale: 1 }, 'g1');
  await tick(); await tick();
  assert.deepEqual(host.calls, []);
  b.bridge.stop();
});

test('gesture no espera a una consulta en curso', async () => {
  let release;
  const host = fakeHost({ runQuery: () => new Promise((r) => { release = r; }) });
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('query', { text: 'lenta' }, 'q1');
  await tick(); await tick();
  b.sources[0].emit('gesture', { dx: 0.1, dy: 0, scale: 1 }, 'g1');
  await tick();
  assert.ok(host.calls.some((c) => c.startsWith('gesture:')), 'gesture se aplicó con la consulta sin terminar');
  release({ reply: 'ok' });
  await tick(); await tick();
  b.bridge.stop();
});

test('fling llama a host.fling y se descarta con el mapa cerrado', async () => {
  const host = fakeHost();
  const b = mkBridge(host);
  await tick(); await tick();
  b.sources[0].emit('fling', { vx: 2, vy: -1 }, 'f1');
  await tick();
  assert.deepEqual(host.calls, ['fling:{"vx":2,"vy":-1}']);
  host.state.open = false;
  b.sources[0].emit('fling', { vx: 2, vy: -1 }, 'f2');
  await tick();
  assert.equal(host.calls.length, 1);
  assert.ok(!host.calls.includes('openMap'));
  b.bridge.stop();
});

test('nav panLeft/back/showMap llegan a host.nav con ack y exec done; showMap con el mapa cerrado lo abre', async () => {
  for (const action of ['panLeft', 'back', 'showMap']) {
    const host = fakeHost({ open: action !== 'showMap' });
    const { out, emit } = recorder();
    await dispatch(msg('nav', { action }, 'n1'), host, emit);
    assert.deepEqual(out, [{ type: 'ack', payload: { ref: 'n1' } }, { type: 'exec', payload: { ref: 'n1', status: 'done' } }]);
    assert.deepEqual(host.calls, action === 'showMap' ? ['openMap', 'nav:showMap'] : ['nav:' + action]);
  }
});

// ---- tarjeta de la consulta del celular: va al celular, no a la pantalla ----
const TARJ = { titulo: 'Venta', cifra: { etiqueta: 'Venta', valor: 10, moneda: 'MXN' } };

test('query pide runQuery con remoto:true y emite la tarjeta con el ref del query', async () => {
  const host = fakeHost({ runQuery: (text, o) => { o.onCargando('venta', { lento: false }); o.onTarjeta(TARJ); return { reply: 'ok' }; } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, emit);
  assert.equal(host.lastOpts.remoto, true);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta'), [
    { type: 'tarjeta', payload: { ref: 'q1', estado: 'cargando', pregunta: 'venta', lento: false } },
    { type: 'tarjeta', payload: { ref: 'q1', estado: 'lista', tarjeta: TARJ } },
  ]);
});

test('sync reenvía la última tarjeta lista', async () => {
  const host = fakeHost({ runQuery: (t, o) => { o.onTarjeta(TARJ); return { reply: 'ok' }; } });
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {});
  const { out, emit } = recorder();
  await dispatch(msg('sync', {}, 's1'), host, emit);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta'), [{ type: 'tarjeta', payload: { ref: 'q1', estado: 'lista', tarjeta: TARJ } }]);
});

test('una consulta nueva sin tarjeta borra la vieja: sync no la reenvía', async () => {
  let con = true;
  const host = fakeHost({ runQuery: (t, o) => { if (con) o.onTarjeta(TARJ); return { reply: 'ok' }; } });
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {});
  con = false;
  await dispatch(msg('query', { text: 'jalisco' }, 'q2'), host, () => {});
  const { out, emit } = recorder();
  await dispatch(msg('sync', {}, 's1'), host, emit);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta'), []);
});

test('sync con la consulta en curso reenvía "cargando"; la lista lo reemplaza', async () => {
  let o2;
  const host = fakeHost({ runQuery: (t, o) => { o2 = o; o.onCargando('venta', { lento: true }); return new Promise(() => {}); } });
  dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {});
  await tick(); await tick();
  const { out, emit } = recorder();
  await dispatch(msg('sync', {}, 's1'), host, emit);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta'), [{ type: 'tarjeta', payload: { ref: 'q1', estado: 'cargando', pregunta: 'venta', lento: true } }]);
  o2.onTarjeta(TARJ);
  const r2 = recorder();
  await dispatch(msg('sync', {}, 's2'), host, r2.emit);
  assert.deepEqual(r2.out.filter((m) => m.type === 'tarjeta'), [{ type: 'tarjeta', payload: { ref: 'q1', estado: 'lista', tarjeta: TARJ } }]);
});

test('una tarjeta que llega después del timeout no se emite ni se guarda', async () => {
  let o1;
  const host = fakeHost({ runQuery: (t, o) => { o1 = o; return new Promise(() => {}); } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, emit, { queryTimeoutMs: 10 });
  assert.equal(out.at(-1).payload.status, 'error');
  o1.onTarjeta(TARJ); o1.onCargando('venta', {});
  const r = recorder();
  await dispatch(msg('sync', {}, 's1'), host, r.emit);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta'), []);
  assert.deepEqual(r.out.filter((m) => m.type === 'tarjeta'), []);
});

test('la tarjeta de una consulta vieja que llega con otra ya en marcha no pisa a la actual', async () => {
  let o1; let o2;
  const host = fakeHost({ runQuery: (t, o) => { if (t === 'a') { o1 = o; return new Promise(() => {}); } o2 = o; return new Promise(() => {}); } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'a' }, 'qa'), host, emit, { queryTimeoutMs: 10 });
  dispatch(msg('query', { text: 'b' }, 'qb'), host, emit, { queryTimeoutMs: 1000 });
  await tick(); await tick();
  o2.onTarjeta({ titulo: 'B' });
  o1.onTarjeta({ titulo: 'A' });
  const r = recorder();
  await dispatch(msg('sync', {}, 's1'), host, r.emit);
  assert.deepEqual(r.out.filter((m) => m.type === 'tarjeta'), [{ type: 'tarjeta', payload: { ref: 'qb', estado: 'lista', tarjeta: { titulo: 'B' } } }]);
  assert.deepEqual(out.filter((m) => m.type === 'tarjeta').map((m) => m.payload.ref), ['qb']);
});

test('un emit que falla en la tarjeta no convierte la respuesta en el mensaje de error', async () => {
  const host = fakeHost({ runQuery: (t, o) => { o.onTarjeta(TARJ); return { reply: 'ok' }; } });
  const out = [];
  const emit = (type, payload) => { if (type === 'tarjeta') throw new Error('emit'); out.push({ type, payload }); };
  await dispatch(msg('query', { text: 'v' }, 'q1'), host, emit);
  assert.deepEqual(out.at(-1), { type: 'exec', payload: { ref: 'q1', status: 'done', reply: 'ok' } });
});

test('timeout tras "cargando": sync ya no reenvía "Consultando…"', async () => {
  const host = fakeHost({ runQuery: (t, o) => { o.onCargando('venta', {}); return new Promise(() => {}); } });
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {}, { queryTimeoutMs: 10 });
  const r = recorder();
  await dispatch(msg('sync', {}, 's1'), host, r.emit);
  assert.deepEqual(r.out.filter((m) => m.type === 'tarjeta'), []);
});

test('excepción tras "cargando": sync ya no reenvía "Consultando…"', async () => {
  const host = fakeHost({ runQuery: (t, o) => { o.onCargando('venta', {}); throw new Error('falló'); } });
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {});
  const r = recorder();
  await dispatch(msg('sync', {}, 's1'), host, r.emit);
  assert.deepEqual(r.out.filter((m) => m.type === 'tarjeta'), []);
});

test('consulta que termina solo con texto tras "cargando": sync no reenvía nada', async () => {
  const host = fakeHost({ runQuery: (t, o) => { o.onCargando('venta', {}); return { reply: 'ok' }; } });
  await dispatch(msg('query', { text: 'venta' }, 'q1'), host, () => {});
  const r = recorder();
  await dispatch(msg('sync', {}, 's1'), host, r.emit);
  assert.deepEqual(r.out.filter((m) => m.type === 'tarjeta'), []);
});

test('nav sleep y wake llegan a host.nav con ack y exec', async () => {
  const host = fakeHost();
  const { out, emit } = recorder();
  await dispatch(msg('nav', { action: 'sleep' }, 's1'), host, emit);
  await dispatch(msg('nav', { action: 'wake' }, 's2'), host, emit);
  assert.deepEqual(host.calls, ['nav:sleep', 'nav:wake']);
  assert.deepEqual(out.filter((o) => o.type === 'exec').map((o) => o.payload.status), ['done', 'done']);
});

test('nav sleep con el mapa cerrado abre el mapa antes', async () => {
  const host = fakeHost({ open: false });
  const { emit } = recorder();
  await dispatch(msg('nav', { action: 'sleep' }, 's1'), host, emit);
  assert.deepEqual(host.calls, ['openMap', 'nav:sleep']);
});

test('un query en reposo despierta antes de ejecutar', async () => {
  const host = fakeHost();
  host.state.asleep = true;
  const { emit } = recorder();
  await dispatch(msg('query', { text: 'jalisco' }, 'q1'), host, emit);
  assert.deepEqual(host.calls, ['nav:wake', 'runQuery:jalisco']);
});

test('un query con la pantalla despierta no llama wake', async () => {
  const host = fakeHost();
  const { emit } = recorder();
  await dispatch(msg('query', { text: 'jalisco' }, 'q1'), host, emit);
  assert.deepEqual(host.calls, ['runQuery:jalisco']);
});

test('un nav distinto de sleep/wake en reposo despierta antes', async () => {
  const host = fakeHost();
  host.state.asleep = true;
  const { emit } = recorder();
  await dispatch(msg('nav', { action: 'home' }, 'n1'), host, emit);
  assert.deepEqual(host.calls, ['nav:wake', 'nav:home']);
});

test('un mode en reposo despierta antes de setMode', async () => {
  const host = fakeHost();
  host.state.asleep = true;
  const { emit } = recorder();
  await dispatch(msg('mode', { indicator: 'exe' }, 'm1'), host, emit);
  assert.deepEqual(host.calls, ['nav:wake', 'setMode:exe']);
});

test('un mode con la pantalla despierta no llama wake', async () => {
  const host = fakeHost();
  const { emit } = recorder();
  await dispatch(msg('mode', { indicator: 'exe' }, 'm1'), host, emit);
  assert.deepEqual(host.calls, ['setMode:exe']);
});

test('acotarTarjeta: quita voz y recorta texto y nota a 4000', () => {
  const m = { ref: 'q1', estado: 'lista', tarjeta: { titulo: 'T', texto: 'a'.repeat(9000), nota: 'b'.repeat(5000), voz: 'x'.repeat(100) } };
  const o = acotarTarjeta(m);
  assert.equal(o.tarjeta.voz, undefined);
  assert.equal(o.tarjeta.texto.length, 4000);
  assert.equal(o.tarjeta.nota.length, 4000);
});

test('acotarTarjeta: una tarjeta enorme se cambia por una corta de respaldo', () => {
  const filas = Array.from({ length: 400 }, (_, i) => ({ etiqueta: 'fila ' + i + 'x'.repeat(40), valor: i }));
  const m = { ref: 'q1', estado: 'lista', tarjeta: { titulo: 'Grande', tabla: { filas } } };
  const o = acotarTarjeta(m);
  assert.deepEqual(o, { ref: 'q1', estado: 'lista', tarjeta: { titulo: 'Grande', texto: 'La respuesta es demasiado larga para el celular' } });
});

test('la tarjeta que se emite desde la consulta va acotada (cabe en 16 KB)', async () => {
  const host = fakeHost({ runQuery: (text, o) => { o.onTarjeta({ titulo: 'G', texto: 'z'.repeat(50000), voz: 'v'.repeat(20000) }); return { reply: 'ok' }; } });
  const { out, emit } = recorder();
  await dispatch(msg('query', { text: 'x' }, 'q1'), host, emit);
  const tj = out.find((m) => m.type === 'tarjeta');
  assert.ok(JSON.stringify(tj.payload).length < 16000);
  assert.equal(tj.payload.tarjeta.voz, undefined);
});
