// Competencia dentro del radio: transicion pura que decide cuando mostrar, latir y recalcular el conjunto.
// Ejecutar: node --test scripts/tests/competencia-radio.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { radioStep } from '../../web/map-competencia.js';

const INI = { cve: '', grown: false, shown: false };
const st = (cve, grown, shown) => ({ cve, grown, shown });
const sel = (cve, grown) => ({ type: 'sel', sel: { cve, grown } });

// [estado previo, evento, show, beat, recompute, estado nuevo, cut]; `cut`: el evento corta un latido en curso
const rows = [
  ['inicial, sel A sin crecer', INI, sel('A', false), false, false, true, st('A', false, false), true],
  ['grown', st('A', false, false), { type: 'grown' }, true, true, false, st('A', true, true), false],
  ['pulse', st('A', true, true), { type: 'pulse' }, true, true, false, st('A', true, true), false],
  ['sel misma cve sin crecer', st('A', true, true), sel('A', false), false, false, false, st('A', false, false), true],
  ['sel misma cve crecida y visible', st('A', true, true), sel('A', true), true, false, false, st('A', true, true), false],
  ['sel misma cve crecida y oculta', st('A', true, false), sel('A', true), true, false, false, st('A', true, true), false],
  ['sel otra cve', st('A', true, true), sel('B', false), false, false, true, st('B', false, false), true],
  ['inicial, sel A ya crecida', INI, sel('A', true), true, false, true, st('A', true, true), true],
  ['sel null', st('A', true, true), { type: 'sel', sel: null }, false, false, false, INI, true],
  ['grown sin unidad', INI, { type: 'grown' }, false, false, false, INI, false],
  ['pulse sin unidad', INI, { type: 'pulse' }, false, false, false, INI, false],
  ['datos tardios con radio crecido', st('A', true, false), { type: 'data' }, true, false, true, st('A', true, true), false],
  ['datos con radio sin crecer', st('A', false, false), { type: 'data' }, false, false, true, st('A', false, false), false],
  ['reset', st('A', true, true), { type: 'reset' }, false, false, false, INI, true],
  // otra unidad ya crecida: se muestra de inmediato, pero el latido de la anterior se corta
  ['sel otra cve ya crecida', st('A', true, true), sel('B', true), true, false, true, st('B', true, true), true],
];

for (const [name, prev, event, show, beat, recompute, next, cut] of rows) {
  test('radioStep: ' + name, () => {
    const before = structuredClone(prev);
    assert.deepEqual(radioStep(prev, event), { state: next, show, beat, recompute, cut });
    assert.deepEqual(prev, before, 'no muta el estado previo');
  });
}

test('radioStep: encadena el recorrido completo de una unidad', () => {
  let s = INI;
  const seq = [sel('A', false), { type: 'grown' }, { type: 'pulse' }, sel('A', false), { type: 'grown' }, { type: 'sel', sel: null }];
  const shows = [];
  for (const e of seq) { const r = radioStep(s, e); s = r.state; shows.push([r.show, r.beat]); }
  assert.deepEqual(shows, [[false, false], [true, true], [true, true], [false, false], [true, true], [false, false]]);
  assert.deepEqual(s, INI);
});
