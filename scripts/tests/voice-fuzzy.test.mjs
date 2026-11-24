// Parecido escrito y fonético entre lo dictado y los nombres del mapa (web/voice-fuzzy.js).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const F = await import(pathToFileURL(path.join(WEB, 'voice-fuzzy.js')).href);
const units = JSON.parse(fs.readFileSync(path.join(WEB, 'map/unidades.geojson'), 'utf8')).features.map((f) => f.properties);
const valores = (campo, iso) => [...new Set(units.filter((p) => !iso || p.pais === iso).map((p) => p[campo]).filter(Boolean))].map((label) => ({ label }));
const primero = (texto, campo, iso = 'MX') => F.mejores(texto, valores(campo, iso))[0];

test('clave fonética: suena igual → misma clave', () => {
  for (const w of ['sihamo', 'shiamo', 'ciamo', 'siamo', 'si amo']) assert.equal(F.fonetica(w), 'siamo', w);
  assert.equal(F.fonetica('valu'), F.fonetica('balu'));
  assert.equal(F.fonetica('quintana'), F.fonetica('kintana'));
  assert.equal(F.fonetica('gerardo'), F.fonetica('jerardo'));
  assert.equal(F.fonetica('llano'), F.fonetica('yano'));
  assert.equal(F.fonetica('zacatecas'), F.fonetica('sacatecas'));
  assert.notEqual(F.fonetica('chalco'), F.fonetica('salco'));
});

test('distancia de edición con transposiciones', () => {
  assert.equal(F.distancia('roger', 'roger'), 0);
  assert.equal(F.distancia('roger', 'rogre'), 1);
  assert.equal(F.distancia('jimenes', 'jimenez'), 1);
  assert.equal(F.distancia('', 'abc'), 3);
});

test('razón social dicha de varias formas → la correcta, primera del top', () => {
  for (const q of ['shiamo', 'si amo', 'ciamo', 'sihamo', 'siamo']) {
    const r = primero(q, 'razon');
    assert.equal(r.label, 'FARMACIAS SIHAMO, S.A. DE C.V.', q);
    assert.ok(r.sim >= 0.9, `${q}: ${r.sim}`);
  }
  assert.equal(primero('simi kor', 'razon').label, 'FARMACIAS SIMICOR, S.A. DE C.V.');
  assert.equal(primero('valu', 'razon').label, 'FARMACIAS BALU, S.A. DE C.V.');
  assert.equal(primero('murfi', 'razon', 'CL').label, 'MURPHY SPA');
});

test('contactos, municipios y unidades con errores de dictado', () => {
  assert.equal(primero('roger jimenes', 'contacto').label, 'ROGER JIMENEZ RUIZ');
  assert.equal(primero('rogrer jimenez', 'contacto').label, 'ROGER JIMENEZ RUIZ');
  assert.equal(primero('cuyoacan', 'mun').label.toUpperCase(), 'COYOACÁN');
  assert.match(primero('chapinero 2', 'name', 'CO').label, /CHAPINERO 2$/);
});

test('el top viene ordenado y sin pasar de n', () => {
  const top = F.mejores('santiago', valores('mun'), (c) => c.label, 3);
  assert.equal(top.length, 3);
  assert.equal(top[0].label, 'SANTIAGO');
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].sim >= top[i].sim);
});

test('lo que no se parece a nada queda abajo del umbral', () => {
  assert.ok(primero('xyzwq', 'razon').sim < 0.62);
});
