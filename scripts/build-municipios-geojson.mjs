/**
 * geoBoundaries-MEX-ADM2 (Digital Room, el que usan las consultas EXE) → web/map/municipios.geojson.
 * Simplifica cada anillo (Douglas-Peucker) y asigna a cada municipio su entidad de web/map/entidades.geojson:
 * la que contiene la mayoría de los centros de los municipios con el mismo CVE_ENT (así los costeros no se pierden).
 * Uso: node scripts/build-municipios-geojson.mjs [ruta\geoBoundaries-MEX-ADM2_simplified.json] [tolerancia en grados]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2] || 'C:/code/DigitalRoom_Mapa/geoBoundaries-MEX-ADM2_simplified.json';
const TOL = Number(process.argv[3]) || 0.002;   // grados (~220 m)
const out = path.join(root, 'web', 'map', 'municipios.geojson');
const entFile = path.join(root, 'web', 'map', 'entidades.geojson');

// Douglas-Peucker sobre una polilínea abierta entre los índices a y b
function dpRange(points, a, b, tol, keep) {
  const stack = [[a, b]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = 0;
    let idx = -1;
    const [ax, ay] = points[s];
    const [bx, by] = points[e];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = points[i];
      const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
}

// Anillo cerrado: se parte en el punto más lejano del inicio (una cuerda de longitud cero colapsaría todo)
function simplify(points, tol) {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const [x0, y0] = points[0];
  const [xl, yl] = points[points.length - 1];
  if (x0 === xl && y0 === yl) {
    let far = 0;
    let farD = -1;
    for (let i = 1; i < points.length - 1; i++) {
      const d = Math.hypot(points[i][0] - x0, points[i][1] - y0);
      if (d > farD) { farD = d; far = i; }
    }
    keep[far] = 1;
    dpRange(points, 0, far, tol, keep);
    dpRange(points, far, points.length - 1, tol, keep);
  } else {
    dpRange(points, 0, points.length - 1, tol, keep);
  }
  return points.filter((_, i) => keep[i]);
}

const r5 = (v) => Math.round(v * 1e5) / 1e5;
const cleanRing = (ring) => simplify(ring, TOL).map(([x, y]) => [r5(x), r5(y)]);

// entidades (estados) de Digital Room, solo México
const entidades = JSON.parse(fs.readFileSync(entFile, 'utf8')).features.filter((f) => f.properties?.iso === 'MX');
const entBox = entidades.map((f) => {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const xs = [];
  const ys = [];
  for (const poly of polys) for (const [x, y] of poly[0]) { xs.push(x); ys.push(y); }
  return { nombre: f.properties.nombre, polys, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
});

function inRing(pt, ring) {
  let inside = false;
  for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) {
    const [xj, yj] = ring[j];
    const [xk, yk] = ring[k];
    if ((yj > pt[1]) !== (yk > pt[1]) && pt[0] < ((xk - xj) * (pt[1] - yj)) / (yk - yj) + xj) inside = !inside;
  }
  return inside;
}

function entidadEn(pt) {
  for (const e of entBox) {
    if (pt[0] < e.minX || pt[0] > e.maxX || pt[1] < e.minY || pt[1] > e.maxY) continue;
    if (e.polys.some((poly) => inRing(pt, poly[0]))) return e.nombre;
  }
  return '';
}

const geo = JSON.parse(fs.readFileSync(input, 'utf8'));

// centro de cada municipio (promedio de vértices del anillo exterior)
function centroOf(geom) {
  const ring = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0][0];
  return [ring.reduce((s, [x]) => s + x, 0) / ring.length, ring.reduce((s, [, y]) => s + y, 0) / ring.length];
}

// mayoría por estado: cada CVE_ENT se asigna a la entidad que contiene más centros de sus municipios
const votos = new Map();
for (const f of geo.features) {
  const cve = f.properties.CVE_ENT;
  const ent = entidadEn(centroOf(f.geometry));
  if (!ent) continue;
  if (!votos.has(cve)) votos.set(cve, new Map());
  const m = votos.get(cve);
  m.set(ent, (m.get(ent) || 0) + 1);
}
const entPorCve = new Map([...votos].map(([cve, m]) => [cve, [...m].sort((a, b) => b[1] - a[1])[0][0]]));

const features = geo.features.map((f) => {
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const clean = polys.map((poly) => poly.map(cleanRing));
  return {
    type: 'Feature',
    properties: { nombre: f.properties.NOMGEO, cve: f.properties.CVEGEO, ent: entPorCve.get(f.properties.CVE_ENT) || '' },
    geometry: clean.length === 1 ? { type: 'Polygon', coordinates: clean[0] } : { type: 'MultiPolygon', coordinates: clean },
  };
});

fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
const sinEnt = features.filter((f) => !f.properties.ent).length;
console.log(`municipios: ${features.length} · estados mapeados: ${entPorCve.size} · sin estado: ${sinEnt} · tolerancia ${TOL}°`);
console.log(`escrito: ${out} (${(fs.statSync(out).size / 1048576).toFixed(2)} MB)`);
