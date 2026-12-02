import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatIndicator } from '../../web/remote/remote-format.js';

const NB = ' ';
const base = { title: 'México', projected: 4832.6e6, goal: 5e9, cump: 0.966, vsPrev: 0.074, currency: 'MXN' };

test('formatIndicator: importes compactos con moneda, cumplimiento y variación', () => {
  const f = formatIndicator(base);
  assert.equal(f.title, 'México');
  assert.equal(f.projected, `$4,832.6 M${NB}MXN`);
  assert.equal(f.goal, `$5,000.0 M${NB}MXN`);
  assert.equal(f.cumpPct, '96.6%');
  assert.equal(f.vsPrev, '+7.4%');
});

test('formatIndicator: la diferencia vs. meta es proyectado - meta, con signo', () => {
  assert.equal(formatIndicator(base).gap, `−$167.4 M${NB}MXN`);
  assert.equal(formatIndicator({ ...base, projected: 5.2e9 }).gap, `+$200.0 M${NB}MXN`);
});

test('formatIndicator: variación negativa con signo menos', () => {
  assert.equal(formatIndicator({ ...base, vsPrev: -0.031 }).vsPrev, '−3.1%');
});

test('formatIndicator: valores nulos salen como guion', () => {
  const f = formatIndicator({ title: 'X', projected: null, goal: null, cump: null, vsPrev: null, currency: null });
  assert.deepEqual([f.projected, f.goal, f.cumpPct, f.gap, f.vsPrev], ['—', '—', '—', '—', '—']);
  assert.equal(formatIndicator({ ...base, goal: null }).gap, '—');
  assert.equal(formatIndicator({ ...base, projected: null }).gap, '—');
  assert.equal(formatIndicator(null).title, '');
});

test('formatIndicator: sin moneda usa MXN', () => {
  assert.equal(formatIndicator({ ...base, currency: null }).projected, `$4,832.6 M${NB}MXN`);
});

import { kpiView } from '../../web/remote/remote-format.js';

test('kpiView: ventas sin indicador muestra solo el aviso de vacío', () => {
  assert.deepEqual(kpiView({ exe: false, hasIndicator: false }), { empty: true, body: false, exeNote: false });
});
test('kpiView: ventas con indicador muestra solo el cuerpo', () => {
  assert.deepEqual(kpiView({ exe: false, hasIndicator: true }), { empty: false, body: true, exeNote: false });
});
test('kpiView: ExE muestra solo la nota, con o sin indicador', () => {
  const only = { empty: false, body: false, exeNote: true };
  assert.deepEqual(kpiView({ exe: true, hasIndicator: false }), only);
  assert.deepEqual(kpiView({ exe: true, hasIndicator: true }), only);
});
test('kpiView: ventas+indicador -> ExE -> ventas+indicador termina solo con el cuerpo', () => {
  const steps = [{ exe: false, hasIndicator: true }, { exe: true, hasIndicator: true }, { exe: false, hasIndicator: true }].map(kpiView);
  assert.deepEqual(steps[0], { empty: false, body: true, exeNote: false });
  assert.deepEqual(steps[1], { empty: false, body: false, exeNote: true });
  assert.deepEqual(steps[2], { empty: false, body: true, exeNote: false });
});
