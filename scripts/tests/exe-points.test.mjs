// exe-points.js ubica y mide los puntos de incidencia como Digital Room.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../web/exe-points.js';

const unit = (cve, lng, lat, pais = 'MX') => ({ geometry: { coordinates: [lng, lat] }, properties: { cve, pais, name: cve + '-FARMACIA', div: 'SUC' } });
const idx = P.buildUnidadIndex([unit('74005', -99.1, 19.4), unit('0123', -98.2, 19.0), unit('FC0411', -99.0, 19.3), unit('C1', -70.6, -33.4, 'CL')]);

test('el índice deja fuera otros países y lookup prueba ceros a la izquierda', () => {
  assert.equal(idx.has('C1'), false);
  assert.equal(P.lookupUnidad('74005', idx).lng, -99.1);
  assert.equal(P.lookupUnidad('123', idx).lat, 19.0);    // 123 → 0123
  assert.equal(P.lookupUnidad('FC0411', idx).lat, 19.3);
  assert.equal(P.lookupUnidad('999', idx), null);
});

test('unidadPoints: solo filas con farmacia en el catálogo', () => {
  const pts = P.unidadPoints([{ cveunidad: '74005', total: '12' }, { cveunidad: 'X9', total: 3 }], idx);
  assert.equal(pts.length, 1);
  assert.deepEqual([pts[0].kind, pts[0].key, pts[0].total], ['unidad', '74005', 12]);
});

test('cpPoints: centro ponderado por casos, total sumado y farmacias ordenadas', () => {
  const pts = P.cpPoints([
    { codigo_postal: '72000', cveunidad: '74005', total: 30 },
    { codigo_postal: '72000', cveunidad: '0123', total: 10 },
    { codigo_postal: '72001', cveunidad: 'NOPE', total: 5 },
  ], idx);
  assert.equal(pts.length, 1);
  const p = pts[0];
  assert.equal(p.total, 40);
  assert.ok(Math.abs(p.lng - (-99.1 * 30 + -98.2 * 10) / 40) < 1e-9);
  assert.deepEqual(p.farmacias.map((f) => f.cve), ['74005', '0123']);
});

test('circleScale y circleSize: log1p entre mínimo y percentil 90, con raíz', () => {
  const pts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1000].map((total) => ({ total }));
  const s = P.circleScale(pts);
  assert.deepEqual(s, { min: 1, cap: 10 });
  assert.equal(P.circleSize(1, s), 0);
  assert.equal(P.circleSize(1000, s), 1, 'arriba del tope se queda en 1');
  const mid = Math.sqrt((Math.log1p(4) - Math.log1p(1)) / (Math.log1p(10) - Math.log1p(1)));
  assert.ok(Math.abs(P.circleSize(4, s) - mid) < 1e-12);
  assert.equal(P.circleSize(5, { min: 5, cap: 5 }), Math.sqrt(0.5));
});

test('heatPoints: top N por casos y peso casos^0.55 × 1.65 (mínimo 1)', () => {
  const pts = [{ lat: 19, lng: -99, total: 100 }, { lat: 19, lng: -99, total: 1 }, { lat: 19, lng: -99, total: 0 }, { lat: 50, lng: 0, total: 9 }];
  const h = P.heatPoints(pts, 1);
  assert.equal(h.length, 1);
  assert.ok(Math.abs(h[0].weight - 100 ** 0.55 * 1.65) < 1e-9);
  assert.equal(P.heatPoints(pts, 10).at(-1).weight, 1.65);
});

test('nearestPoint respeta los 4.2 km', () => {
  const pts = [{ lat: 19.4, lng: -99.1, key: 'a' }, { lat: 19.0, lng: -98.2, key: 'b' }];
  assert.equal(P.nearestPoint(pts, -99.11, 19.41).key, 'a');
  assert.equal(P.nearestPoint(pts, -100, 21), null);
});

test('pointInGeometry con hueco y multipolígono', () => {
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  const donut = { type: 'Polygon', coordinates: [sq(0, 0, 10), sq(4, 4, 2)] };
  assert.equal(P.pointInGeometry(1, 1, donut), true);
  assert.equal(P.pointInGeometry(5, 5, donut), false);
  const multi = { type: 'MultiPolygon', coordinates: [[sq(0, 0, 1)], [sq(5, 5, 1)]] };
  assert.equal(P.pointInGeometry(5.5, 5.5, multi), true);
  assert.equal(P.pointInGeometry(3, 3, multi), false);
});

test('heatRadiusStops: huella fija en metros con tope mínimo y máximo', () => {
  const s = P.heatRadiusStops(4200, 12, 96);
  assert.equal(s[0], 3);
  assert.equal(s[1], 12, 'lejos: el mínimo');
  assert.equal(s.at(-1), 96, 'cerca: el máximo');
  for (let i = 3; i < s.length; i += 2) assert.ok(s[i] >= s[i - 2], 'crece con el zoom');
});
