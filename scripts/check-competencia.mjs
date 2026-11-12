/**
 * Pruebas de las funciones puras de web/map-competencia.js (filtro de foco, distancia al radio, forma del latido) y de los datos
 * web/map/competencia.geojson contra web/map/entidades.geojson. Node plano, sin dependencias ni navegador.
 * Uso: node scripts/check-competencia.mjs      (sale con codigo 1 si algo falla)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { focusFilter, inRadius, beatAt, BEAT_MS, SLUGS, pinSize } = await import(pathToFileURL(path.join(root, 'web', 'map-competencia.js')).href);

const pt = (lon, lat, ent = 'A') => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { pais: 'MX', cad: 'ahorro', ent } });

// ── inRadius: 499 m entra con radio 500 y 501 m no, a latitud 19 y a latitud -33 ──
const M_POR_GRADO = (Math.PI / 180) * 6371008.8;
for (const lat of [19, -33]) {
  const lon = -99;
  const dLat = (m) => m / M_POR_GRADO;
  const dLon = (m) => m / (M_POR_GRADO * Math.cos(lat * Math.PI / 180));
  const norte499 = pt(lon, lat + dLat(499)), norte501 = pt(lon, lat + dLat(501));
  const este499 = pt(lon + dLon(499), lat), este501 = pt(lon + dLon(501), lat);
  const todos = [norte499, norte501, este499, este501];
  const dentro = inRadius(todos, [lon, lat], 500);
  assert.deepEqual(dentro, [norte499, este499], `lat ${lat}: solo los de 499 m`);
  assert.deepEqual(inRadius(todos, [lon, lat], 0), [], `lat ${lat}: radio 0`);
  assert.deepEqual(inRadius(todos, [lon, lat], -5), [], `lat ${lat}: radio negativo`);
}
assert.deepEqual(inRadius([], [-99, 19], 500), []);

// ── focusFilter ──
const a1 = pt(-99, 19, 'A'), a2 = pt(-99.1, 19, 'A'), b1 = pt(-98, 20, 'B');
const todas = [a1, a2, b1];
assert.deepEqual(focusFilter(todas, {}), todas, 'sin filtro devuelve todo');
assert.deepEqual(focusFilter(todas, { ent: 'A' }), [a1, a2], 'por estado');
assert.deepEqual(focusFilter(todas, { ent: 'A', mun: (f) => f === b1 }), [b1], 'el predicado manda aunque ent sea distinto');
assert.deepEqual(focusFilter(todas, { mun: (f) => f === a2 }), [a2], 'solo municipio');
assert.deepEqual(focusFilter(todas, { grupo: true }), [], 'con grupo, vacio');
assert.deepEqual(focusFilter(todas, { grupo: true, ent: 'A' }), [], 'grupo gana a ent');
assert.deepEqual(focusFilter([], { ent: 'A' }), [], 'lista vacia');
assert.deepEqual(focusFilter([], {}), [], 'lista vacia sin filtro');

// ── beatAt ──
assert.equal(BEAT_MS, 1800);
assert.deepEqual(SLUGS, ['guadalajara', 'ahorro', 'benavides', 'femsa', 'sanpablo', 'cruzverde', 'salcobrand', 'ahumada', 'f']);
assert.equal(beatAt(-1), null);
assert.equal(beatAt(1800), null);
assert.equal(beatAt(5000), null);
assert.deepEqual(beatAt(0), { radius: 6, opacity: 0.9 });
assert.equal(beatAt(750).opacity, 0);
assert.equal(beatAt(750).radius, 6);
assert.equal(beatAt(800).opacity, 0.5);
assert.equal(beatAt(800).radius, 6);
for (let ms = 0; ms < 1800; ms += 7) {
  const b = beatAt(ms);
  assert.ok(b.radius >= 6 && b.radius <= 26, `radio ${b.radius} en ${ms} ms`);
  assert.ok(b.opacity >= 0 && b.opacity <= 0.9, `opacidad ${b.opacity} en ${ms} ms`);
}
assert.ok(beatAt(1799).opacity < 0.01 && beatAt(1799).radius > 25.9, 'el segundo golpe termina casi apagado y abierto');

// ── pinSize: logo en modo contain (min(60 / w, 22 / h, 1.5)), etiqueta = logo + 10 con minimo 30, alto 38 ──
assert.deepEqual(pinSize(80, 18), { w: 70, h: 38, logoW: 60, logoH: 13.5 }, 'Ahumada: limita el ancho');
assert.deepEqual(pinSize(17, 17), { w: 32, h: 38, logoW: 22, logoH: 22 }, 'cuadrado: limita el alto (22/17)');
{
  const p = pinSize(22, 30);
  assert.equal(p.logoH, 22);
  assert.ok(Math.abs(p.logoW - 16.13) < 0.01, `logoW ${p.logoW}`);
  assert.equal(p.w, 30, 'ancho minimo 30');
  assert.equal(p.h, 38);
}

// ── datos ──
const leer = (f) => JSON.parse(fs.readFileSync(path.join(root, 'web', 'map', f), 'utf8'));
const comp = leer('competencia.geojson').features;
const ents = leer('entidades.geojson').features;
assert.ok(comp.length >= 9000 && comp.length <= 13000, `features: ${comp.length}`);
const paises = new Set(comp.map((f) => f.properties.pais));
assert.ok(paises.has('MX') && paises.has('CL'), 'MX y CL presentes');
const CAJAS = { MX: [-118.5, 14.3, -86.5, 32.8], CL: [-110, -56.5, -66, -17] };
const vistos = new Set();
const eids = new Set(ents.map((f) => f.properties.eid));
for (const f of comp) {
  const { pais, cad, ent } = f.properties;
  assert.ok(SLUGS.includes(cad), `cad desconocida: ${cad}`);
  const caja = CAJAS[pais];
  assert.ok(caja, `pais desconocido: ${pais}`);
  const [lon, lat] = f.geometry.coordinates;
  assert.ok(lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3], `fuera de la caja de ${pais}: ${lon},${lat}`);
  const clave = `${pais}|${cad}|${lon}|${lat}`;
  assert.ok(!vistos.has(clave), `duplicado: ${clave}`);
  vistos.add(clave);
  if (ent) assert.ok(eids.has(`${pais}|${ent}`), `ent sin entidad: ${pais}|${ent}`);
}

// ── la normalizacion del build equivale a la del runtime ──
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
for (const f of ents) {
  const { eid, nombre } = f.properties;
  assert.equal(eid.split('|')[1], norm(nombre), `eid ${eid} vs nombre ${nombre}`);
}

console.log('check-competencia OK');
