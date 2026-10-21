/**
 * Contorno de un país (Digital Room JSON_Pais_GEO.json) → web/map/outline-<iso>.json: anillos exteriores [[lng,lat],...]
 * simplificados, para el brillo difuminado del globo.
 * Uso: node scripts/build-country-outline.mjs [ruta\JSON_Pais_GEO.json] [PAIS] [iso]   (por defecto Z:/JSON_Pais_GEO.json MEXICO mx)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2] || 'Z:/JSON_Pais_GEO.json';
const pais = (process.argv[3] || 'MEXICO').toUpperCase();
const iso = (process.argv[4] || 'mx').toLowerCase();
const TOL = 0.012;          // grados: tolerancia de simplificación (~1.3 km)
const MIN_RING = 0.08;      // grados: islas más chicas que esto se descartan

function sqSegDist(p, a, b) {
  let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
  if (dx || dy) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplify(pts, tol) {
  const sq = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0, idx = 0;
    for (let i = s + 1; i < e; i++) {
      const d = sqSegDist(pts[i], pts[s], pts[e]);
      if (d > max) { max = d; idx = i; }
    }
    if (max > sq) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const doc = JSON.parse(fs.readFileSync(input, 'utf8'));
const feat = (doc.features || []).find((f) => String(f.properties?.Pais || '').toUpperCase() === pais);
if (!feat) throw new Error('no se encontró ' + pais);
// Digital Room guarda algunos MultiPolygon con un nivel menos (lista de anillos): se detecta por la profundidad
const depth = (a) => (Array.isArray(a) ? 1 + depth(a[0]) : 0);
const c = feat.geometry.coordinates;
const outer = depth(c) === 4 ? c.map((poly) => poly[0]) : depth(c) === 3 ? (feat.geometry.type === 'Polygon' ? [c[0]] : c) : [c];
const rings = [];
for (const ring of outer) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  if (Math.max(maxX - minX, maxY - minY) < MIN_RING) continue;
  const s = simplify(ring, TOL).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
  if (s.length >= 4) rings.push(s);
}
const out = path.join(root, 'web', 'map', `outline-${iso}.json`);
fs.writeFileSync(out, JSON.stringify({ pais, rings }));
console.log(pais, 'anillos', rings.length, 'puntos', rings.reduce((n, r) => n + r.length, 0), '→', out, fs.statSync(out).size, 'bytes');
