// Build de competencia: normalizacion, reparacion de Isla de Pascua, cajas por pais y asignacion de entidad.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normEnt, slugOf, repair, inBox, entOf, build, assertNoVacio } from '../build-competencia-geojson.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const entidades = JSON.parse(fs.readFileSync(path.join(root, 'web', 'map', 'entidades.geojson'), 'utf8'));

test('slugOf normaliza y desconoce', () => {
  assert.equal(slugOf(' guadalajara '), 'guadalajara');
  assert.equal(slugOf('SAN  PABLO'), 'sanpablo');
  assert.equal(slugOf('F'), 'f');
  assert.equal(slugOf('OTRA'), null);
});
test('repair corrige Isla de Pascua y no toca lo demás', () => {
  assert.deepEqual(repair({ CompPais: 'CHILE', CompLatitud: -27.15, CompLongitud: -10.94 }), { lon: -109.4, lat: -27.15, repaired: true });
  assert.equal(repair({ CompPais: 'MEXICO', CompLatitud: 19.4, CompLongitud: -99.1 }).repaired, false);
});
test('inBox', () => {
  assert.equal(inBox('MX', -99.1, 19.4), true);
  assert.equal(inBox('CL', -10.94, -27.15), false);
  assert.equal(inBox('CL', -109.4, -27.15), true);
});
test('build: descarta duplicados, cadenas desconocidas y fuera de caja; asigna ent', () => {
  const rows = [
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'AHORRO' },
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'AHORRO' },   // duplicado
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'OTRA' },     // desconocida
    { CompPais: 'MEXICO', CompLatitud: 0, CompLongitud: 0, CompCadena: 'AHORRO' },                // sin coordenada
    { CompPais: 'CHILE', CompLatitud: -33.45, CompLongitud: -70.66, CompCadena: 'cruzverde' },
  ];
  const { features, stats } = build(rows, entidades);
  assert.equal(features.length, 2);
  assert.deepEqual(features[0].properties, { pais: 'MX', cad: 'ahorro', ent: 'CIUDAD DE MEXICO' });
  assert.equal(features[1].properties.pais, 'CL');
  assert.ok(features[1].properties.ent.length > 0);
  assert.deepEqual(features[0].geometry.coordinates, [-99.1332, 19.4326]);
  assert.equal(stats.duplicadas, 1); assert.equal(stats.desconocidas, 1); assert.equal(stats.sinCoordenada, 1);
});
test('build: fuera de caja se descarta y entOf asigna por cercania', () => {
  const { features, stats } = build([{ CompPais: 'MEXICO', CompLatitud: 40, CompLongitud: -99, CompCadena: 'AHORRO' }], entidades);
  assert.equal(features.length, 0);
  assert.equal(stats.fueraDeCaja, 1);
  const r = entOf(entidades, 'MX', -99.1332, 19.4326);
  assert.deepEqual(r, { ent: 'CIUDAD DE MEXICO', near: false });
  assert.equal(entOf(entidades, 'MX', -140, 0).ent, '');
});
test('normEnt equivale a la segunda mitad de eid en todas las entidades', () => {
  for (const f of entidades.features) assert.equal(f.properties.eid.split('|')[1], normEnt(f.properties.nombre));
});

test('assertNoVacio aborta con mensaje claro si no hay filas ni features', () => {
  assert.throws(() => assertNoVacio([], []), /no trae filas/);
  assert.throws(() => assertNoVacio([{}], []), /ningún punto/);
  assert.doesNotThrow(() => assertNoVacio([{}], [{}]));
});
