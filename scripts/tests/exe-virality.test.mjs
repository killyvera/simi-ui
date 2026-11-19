// exe-virality.js clasifica igual que exeVirality.js de Digital Room (matriz, umbrales y quintiles).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
const V = await import('../../web/exe-virality.js');

// colores de la matriz original, por índice: verde, amarillo, naranja, rojo
const LEGACY = [
  ['#8ebf5a', '#8ebf5a', '#8ebf5a', '#f1c232', '#e69138'],
  ['#8ebf5a', '#8ebf5a', '#f1c232', '#f1c232', '#e69138'],
  ['#8ebf5a', '#f1c232', '#f1c232', '#e69138', '#cc2d3d'],
  ['#8ebf5a', '#f1c232', '#e69138', '#cc2d3d', '#cc2d3d'],
  ['#e69138', '#e69138', '#cc2d3d', '#cc2d3d', '#cc2d3d'],
];
const IDX = { '#8ebf5a': 0, '#f1c232': 1, '#e69138': 2, '#cc2d3d': 3 };

test('la matriz de índices es la del legado', () => {
  for (let p = 0; p < 5; p++) for (let i = 0; i < 5; i++) assert.equal(V.riskIndex(p, i), IDX[LEGACY[p][i]], `${p},${i}`);
});

test('shareToLevel: umbrales absolutos con pocas entidades y relativos con más de 40', () => {
  assert.deepEqual([0.5, 1, 2.4, 2.5, 4.9, 5, 9.9, 10, 50].map((p) => V.shareToLevel(p, 32)), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  const fair = 100 / 100;   // 100 entidades
  assert.deepEqual([0.4, 0.5, 0.99, 1, 1.99, 2, 3.99, 4].map((p) => V.shareToLevel(p * fair, 100)), [0, 1, 1, 2, 2, 3, 3, 4]);
});

test('annotateEntities: quintil por rango y % del total', () => {
  const rows = [10, 20, 30, 40, 900].map((casos, k) => ({ estadoinegi: 'E' + k, casos }));
  const out = V.annotateEntities(rows);
  assert.deepEqual(out.map((r) => r._viralidad.probLevel), [0, 1, 2, 3, 4]);
  assert.deepEqual(out.map((r) => r._viralidad.impLevel), [1, 1, 2, 2, 4]);   // 1 %, 2 %, 3 %, 4 %, 90 %
  assert.deepEqual(out.map((r) => r._viralidad.risk), [0, 0, 1, 2, 3]);
  assert.equal(out[4]._viralidad.nombre, 'E4');
  assert.equal(out[0]._viralidad.scale.total, 1000);
  assert.equal(out[0].casos, 10, 'conserva los campos de la fila');
});

test('annotateEntities: empates comparten percentil; una sola fila queda al centro', () => {
  const tied = V.annotateEntities([{ casos: 5 }, { casos: 5 }, { casos: 5 }]);
  assert.ok(tied.every((r) => r._viralidad.probLevel === 2));
  assert.equal(V.annotateEntities([{ casos: 7 }])[0]._viralidad.probLevel, 2);
  assert.deepEqual(V.annotateEntities([]), []);
});

test('formatScaleLine en enteros', () => {
  assert.equal(V.formatScaleLine({ min: 1.2, avg: 1234.6, max: 98765, count: 3 }), 'Mín 1 · Prom 1,235 · Máx 98,765');
  assert.equal(V.formatScaleLine({ count: 0 }), '');
});
