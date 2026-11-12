import test from 'node:test';
import assert from 'node:assert/strict';
import {
  onProteccion, addProteccionLayers, setProteccionFocus, setProteccionLive,
  setProteccionSelected, growProteccion,
} from '../../web/map-proteccion.js';

// movimiento reducido: growProteccion es síncrono
globalThis.matchMedia = () => ({ matches: true });

const fakeMap = () => {
  const layers = new Set(), vis = {};
  return {
    getSource: (id) => (layers.has('src:' + id) ? { setData() {} } : undefined),
    addSource: (id) => layers.add('src:' + id),
    addLayer: (l) => { layers.add(l.id); vis[l.id] = l.layout?.visibility || 'visible'; },
    getLayer: (id) => (layers.has(id) ? {} : undefined),
    getZoom: () => 16, on() {},
    setFilter() {}, setPaintProperty() {},
    setLayoutProperty: (id, k, v) => { vis[id] = v; },
    getLayoutProperty: (id) => vis[id],
  };
};
const unit = (cve, prot) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-99.1, 19.4] }, properties: { cve, prot } });

const map = fakeMap();
const ev = [];
onProteccion((tipo, datos) => ev.push([tipo, datos]));
const lastSel = () => ev.filter((e) => e[0] === 'sel').at(-1)?.[1];
addProteccionLayers(map);

test('unidad elegida y viva con radio: emite sus datos', () => {
  setProteccionFocus(map, [unit('A', 500)]);
  setProteccionLive(map, true);
  setProteccionSelected(map, 'A');
  assert.deepEqual(lastSel(), { cve: 'A', c: [-99.1, 19.4], metres: 500, grown: false });
});

test('growProteccion emite grown', () => {
  ev.length = 0;
  growProteccion(map);
  assert.ok(ev.some((e) => e[0] === 'grown'));
});

test('sin selección emite null', () => {
  setProteccionSelected(map, '');
  assert.equal(lastSel(), null);
});

test('no viva emite null', () => {
  setProteccionSelected(map, 'A');
  assert.notEqual(lastSel(), null);
  setProteccionLive(map, false);
  assert.equal(lastSel(), null);
});

test('fuera del foco emite null', () => {
  setProteccionLive(map, true);
  setProteccionSelected(map, 'A');
  setProteccionFocus(map, [unit('B', 500)]);
  assert.equal(lastSel(), null);
});

test('sin radio emite null', () => {
  setProteccionFocus(map, [unit('C', 0)]);
  setProteccionSelected(map, 'C');
  assert.equal(lastSel(), null);
});

test.after(() => clearInterval(map.__proteccionPulse));
