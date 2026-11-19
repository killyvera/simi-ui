import test from 'node:test';
import assert from 'node:assert/strict';

// Fakes en globalThis: themes.js lee document/localStorage/matchMedia al llamar
const store = {};
let storageBroken = false;
globalThis.localStorage = {
  getItem: (k) => { if (storageBroken) throw new Error('sin almacenamiento'); return k in store ? store[k] : null; },
  setItem: (k, v) => { if (storageBroken) throw new Error('sin almacenamiento'); store[k] = String(v); },
};
const metas = { 'theme-color': { content: '' }, 'color-scheme': { content: '' } };
globalThis.document = {
  documentElement: { dataset: {}, style: {} },
  querySelector: (sel) => metas[/name="([^"]+)"/.exec(sel)?.[1]] || null,
};
const bus = new EventTarget();
globalThis.dispatchEvent = bus.dispatchEvent.bind(bus);
const events = [];
bus.addEventListener('modechange', (e) => events.push(e.detail));
const mq = { matches: false, listeners: [], addEventListener(t, f) { if (t === 'change') this.listeners.push(f); } };
globalThis.matchMedia = (q) => (q.includes('prefers-color-scheme') ? mq : { matches: true });

const { resolveMode, initMode, setMode, getMode, getModePref, MODES, DEFAULT_MODE } = await import('../../web/themes.js');
const ds = document.documentElement.dataset;

test('resolveMode resuelve auto con el sistema', () => {
  assert.equal(resolveMode('auto', true), 'dark');
  assert.equal(resolveMode('auto', false), 'light');
  assert.equal(resolveMode('light', true), 'light');
  assert.equal(resolveMode('dark', false), 'dark');
  assert.equal(DEFAULT_MODE, 'dark');
  assert.deepEqual(MODES.map((m) => m.id), ['light', 'dark', 'auto']);
});

test('preferencia inválida cae a dark', () => {
  store['simi-mode'] = 'sepia';
  initMode();
  assert.equal(ds.mode, 'dark');
  assert.equal(ds.modePref, 'dark');
  assert.equal(getMode(), 'dark');
  assert.equal(getModePref(), 'dark');
});

test('setMode guarda y avisa', () => {
  events.length = 0;
  setMode('light');
  assert.equal(store['simi-mode'], 'light');
  assert.equal(ds.mode, 'light');
  assert.equal(ds.modePref, 'light');
  assert.equal(events.at(-1).mode, 'light');
  assert.equal(events.at(-1).pref, 'light');
  assert.equal(metas['theme-color'].content, '#eaf3ff');
  setMode('dark');
  assert.equal(metas['theme-color'].content, '#0b1f4d');
});

test('auto sigue al cambio de prefers-color-scheme', () => {
  mq.matches = false;
  setMode('auto');
  assert.equal(ds.mode, 'light');
  assert.equal(ds.modePref, 'auto');
  events.length = 0;
  mq.matches = true;
  mq.listeners.forEach((f) => f({ matches: true }));
  assert.equal(ds.mode, 'dark');
  assert.equal(events.at(-1).mode, 'dark');
});

test('sin almacenamiento cae a dark y no lanza', () => {
  storageBroken = true;
  assert.doesNotThrow(() => initMode());
  assert.equal(ds.mode, 'dark');
  assert.doesNotThrow(() => setMode('light'));
  assert.equal(ds.mode, 'light');
  storageBroken = false;
});

test('setMode con la opcion ya elegida no hace nada (sin fundido ni aviso)', () => {
  setMode('light');
  let transitions = 0;
  document.startViewTransition = (fn) => { transitions++; fn(); };
  const mm = globalThis.matchMedia;
  globalThis.matchMedia = (q) => (q.includes('reduced-motion') ? { matches: false } : mm(q));   // con animaciones: el fundido se ve
  events.length = 0;
  setMode('light');
  assert.equal(events.length, 0);
  assert.equal(transitions, 0);
  setMode('dark');   // cambia el modo resuelto: fundido y aviso con prevMode
  assert.equal(transitions, 1);
  assert.deepEqual(events.at(-1), { pref: 'dark', mode: 'dark', prevMode: 'light' });
  delete document.startViewTransition;
  globalThis.matchMedia = mm;
});

test('oscuro -> auto con el sistema en oscuro: guarda y avisa a Configuracion sin repintar (mode === prevMode)', () => {
  mq.matches = true;
  setMode('dark');
  let transitions = 0;
  document.startViewTransition = (fn) => { transitions++; fn(); };
  const mm = globalThis.matchMedia;
  globalThis.matchMedia = (q) => (q.includes('reduced-motion') ? { matches: false } : mm(q));   // con animaciones: el fundido se ve
  events.length = 0;
  setMode('auto');
  assert.equal(transitions, 0);
  assert.equal(store['simi-mode'], 'auto');
  assert.equal(ds.modePref, 'auto');
  assert.equal(ds.mode, 'dark');
  assert.deepEqual(events, [{ pref: 'auto', mode: 'dark', prevMode: 'dark' }]);
  delete document.startViewTransition;
  globalThis.matchMedia = mm;
});

test('el <head> de home.html pone la meta theme-color del modo resuelto con los mismos valores que themes.js', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../../web/home.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../../web/themes.js', import.meta.url), 'utf8');
  const tc = /THEME_COLOR = \{ dark: '(#[0-9a-f]+)', light: '(#[0-9a-f]+)' \}/.exec(js);
  assert.ok(tc, 'THEME_COLOR en themes.js');
  const head = /<script>\(function \(\) \{[\s\S]*?\}\)\(\);<\/script>/.exec(html)?.[0] || '';
  assert.match(head, /meta\[name="theme-color"\]/);
  assert.ok(head.includes(`"light" ? "${tc[2]}" : "${tc[1]}"`), 'mismos colores que THEME_COLOR');
});
