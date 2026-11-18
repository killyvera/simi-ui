// map-theme.js: el globo de Mapbox repinta su estilo propio, la niebla y las etiquetas al cambiar de modo, sin tocar un
// estilo que aun no termina de cargar ni capas que no existen. Fakes en globalThis (patron de proteccion-observer.test.mjs).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const DARK = {
  '--map-water': '#12182a', '--map-land': '#1a2438', '--map-label': '#ffffff', '--map-label-halo': 'rgba(8, 14, 26, .85)',
  '--map-fog': 'rgb(186, 210, 235)', '--map-fog-high': 'rgb(36, 92, 223)', '--map-space': 'rgb(8, 10, 20)', '--map-stars': '.7',
  '--map-terrain': '#1f4257', '--map-cover': '#1f5a3c, #2b5742, #3a6b45, #4a6a3e, #cfd9e6',
};
const LIGHT = { ...DARK, '--map-water': '#bfdcf5', '--map-land': '#f7f9fc', '--map-label': '#1b2f4a', '--map-space': 'rgb(220, 235, 250)', '--map-stars': '0' };
let vals = DARK;
globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: (n) => vals[n] ?? '' });
const bus = new EventTarget();
globalThis.addEventListener = bus.addEventListener.bind(bus);
globalThis.removeEventListener = bus.removeEventListener.bind(bus);

const { mapPaint, fogFor, applyMapTheme, bindMapTheme } = await import('../../web/map-theme.js');

/** Mapa falso: capas presentes, estilo cargado o no, y registro de pintura, niebla y eventos de una vez. */
function fakeMap({ loaded = true, layers = null } = {}) {
  const once = {};
  const m = {
    loaded,
    painted: [], fog: [],
    isStyleLoaded: () => m.loaded,
    getLayer: (id) => (!layers || layers.includes(id) ? { id } : undefined),
    setPaintProperty: (id, k, v) => {
      if (!m.getLayer(id)) throw new Error('capa inexistente: ' + id);
      m.painted.push([id, k, v]);
    },
    setFog: (f) => m.fog.push(f),
    once: (ev, fn) => { (once[ev] ||= []).push(fn); return m; },
    off: (ev, fn) => { once[ev] = (once[ev] || []).filter((f) => f !== fn); return m; },
    fire: (ev) => { const fns = once[ev] || []; once[ev] = []; for (const f of fns) f({ type: ev }); },
    waiting: (ev) => (once[ev] || []).length,
  };
  return m;
}

test('repinta solo con estilo cargado', () => {
  vals = DARK;
  const map = fakeMap({ loaded: false });
  assert.equal(applyMapTheme(map), false);
  assert.equal(map.painted.length, 0);
  assert.equal(map.fog.length, 0);
  assert.equal(map.waiting('style.load'), 1);
  // un segundo cambio de modo antes de cargar no apila otra espera
  applyMapTheme(map);
  assert.equal(map.waiting('style.load'), 1);
  map.loaded = true;
  map.fire('style.load');
  assert.ok(map.painted.some(([id, k, v]) => id === 'background' && k === 'background-color' && v === '#12182a'));
  assert.equal(map.fog.length, 1);
  // ya aplicado: la espera alterna (idle) no vuelve a pintar
  const n = map.painted.length;
  map.fire('idle');
  assert.equal(map.painted.length, n);
});

test('en pleno vuelo (teselas bajando, estilo ya cargado) pinta al momento', () => {
  vals = DARK;
  const map = fakeMap({ loaded: false });
  map.style = { _loaded: true };   // Mapbox: isStyleLoaded() es false mientras bajan teselas
  assert.equal(applyMapTheme(map), true);
  assert.ok(map.painted.length > 0);
  assert.equal(map.waiting('style.load'), 0);
});

test('con estilo cargado aplica al momento y sigue el modo', () => {
  vals = LIGHT;
  const map = fakeMap();
  assert.equal(applyMapTheme(map), true);
  assert.ok(map.painted.some(([id, k, v]) => id === 'countries-fill' && k === 'fill-color' && v === '#f7f9fc'));
  for (const id of ['ent-label', 'pais-label', 'mun-label']) {
    assert.ok(map.painted.some(([i, k, v]) => i === id && k === 'text-color' && v === '#1b2f4a'), id);
    assert.ok(map.painted.some(([i, k]) => i === id && k === 'text-halo-color'), id);
  }
  assert.equal(map.fog.at(-1)['space-color'], 'rgb(220, 235, 250)');
});

test('ignora capas que no existen', () => {
  vals = DARK;
  const map = fakeMap({ layers: ['background', 'countries-fill', 'ent-label'] });
  assert.doesNotThrow(() => applyMapTheme(map));
  assert.ok(!map.painted.some(([id]) => id.startsWith('terreno')));
  assert.deepEqual([...new Set(map.painted.map(([id]) => id))].sort(), ['background', 'countries-fill', 'ent-label']);
});

test('estrellas apagadas en claro', () => {
  vals = LIGHT;
  assert.equal(fogFor()['star-intensity'], 0);
  vals = DARK;
  assert.equal(fogFor()['star-intensity'], 0.7);
  assert.equal(fogFor().color, 'rgb(186, 210, 235)');
});

test('mapPaint arma colores desde los tokens (solo color: las opacidades las animan los modulos)', () => {
  vals = DARK;
  const p = mapPaint();
  assert.equal(p.background['background-color'], '#12182a');
  assert.equal(p['countries-fill']['fill-color'], '#1a2438');
  assert.deepEqual(p['terreno-colores']['fill-color'].slice(2, 6), ['wood', '#1f5a3c', 'scrub', '#2b5742']);
  for (const paint of Object.values(p)) for (const k of Object.keys(paint)) assert.match(k, /-color$/);
});

test('bindMapTheme repinta en cada cambio de modo', () => {
  vals = DARK;
  const map = fakeMap();
  bindMapTheme(map);
  vals = LIGHT;
  bus.dispatchEvent(new Event('modechange'));
  assert.ok(map.painted.some(([id, k, v]) => id === 'background' && v === '#bfdcf5'));
  const n = map.fog.length;
  bus.dispatchEvent(new Event('themechange'));
  assert.equal(map.fog.length, n + 1);
});
