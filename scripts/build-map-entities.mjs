/**
 * Une métricas (JSON_Edo.json / JSON_Pais.json) con polígonos (JSON_Edo_GEO.json)
 * y deja una capa ADM1 ligera para el mapa.
 * Uso: node scripts/build-map-entities.mjs [JSON_Edo.json] [JSON_Edo_GEO.json] [JSON_Pais.json]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = process.argv[2] || 'Z:/JSON_Edo.json';
const geoFile = process.argv[3] || 'Z:/JSON_Edo_GEO.json';
const paisFile = process.argv[4] || 'Z:/JSON_Pais.json';
const outGeo = path.join(root, 'web', 'map', 'entidades.geojson');
const outPais = path.join(root, 'web', 'map', 'paises-data.json');
const TOL = 0.009;

const PAISES = {
  MEXICO: { iso: 'MX', name: 'México' },
  CHILE: { iso: 'CL', name: 'Chile' },
  COLOMBIA: { iso: 'CO', name: 'Colombia' },
};
const METRICS = [
  'Periodo', 'NoFar', 'Imp', 'Meta', 'CumpMeta', 'CrecTodas', 'Tick', 'PxF', 'PxN',
  'Inv', 'Exc', 'PorCientoDesab', 'PorCientoDesabSinFaltante', 'ImpAcum', 'TcksAcum',
  'NoFarNueva', 'ImpNueva', 'NuevaPart', 'ImpCepip', 'CrecCepipTodas',
];

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
const keyOf = (p) => {
  const pais = norm(p?.Pais || p?.pais);
  const estado = norm(p?.Estado || p?.estado);
  return pais && estado ? pais + '|' + estado : '';
};
const num = (v) => {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const round = (n) => Math.round(n * 1e4) / 1e4;

function cumpColor(v) {
  const n = num(v);
  if (n == null) return '#6a7c90';
  if (n >= 1.05) return '#288950';
  if (n >= 1.03) return '#5AC084';
  if (n >= 1) return '#8fd9b0';
  if (n >= 0.97) return '#F5DD74';
  return '#E75445';
}

function distPointSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  if (!len) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdp(points, tol) {
  if (points.length < 3) return points;
  let max = 0;
  let idx = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i++) {
    const d = distPointSeg(points[i], points[0], points[last]);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [points[0], points[last]];
  const left = rdp(points.slice(0, idx + 1), tol);
  const right = rdp(points.slice(idx), tol);
  return left.slice(0, -1).concat(right);
}

function isPair(a) {
  return Array.isArray(a) && a.length >= 2 && typeof a[0] === 'number';
}
function isRing(a) {
  return Array.isArray(a) && a.length > 0 && isPair(a[0]);
}

function asPoints(ring) {
  const pts = [];
  if (ring.length && typeof ring[0] === 'number') {
    for (let i = 0; i + 1 < ring.length; i += 2) pts.push([Number(ring[i]), Number(ring[i + 1])]);
  } else {
    for (const c of ring) if (isPair(c)) pts.push([Number(c[0]), Number(c[1])]);
  }
  return pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
}

function simplifyRing(ring) {
  let pts = asPoints(ring);
  if (pts.length < 4) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) pts = pts.concat([first]);
  const simple = rdp(pts, TOL).map(([x, y]) => [round(x), round(y)]);
  if (simple.length < 4) return null;
  const a = simple[0];
  const b = simple[simple.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) simple.push(a);
  return simple.length >= 4 ? simple : null;
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a) * 0.5;
}

function bboxOf(ring) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}

function polygonsOf(geometry) {
  if (!geometry?.coordinates) return [];
  const c = geometry.coordinates;
  if (geometry.type === 'Polygon') return [Array.isArray(c) ? c : []];
  if (geometry.type !== 'MultiPolygon') return [];
  const polys = [];
  for (const poly of c || []) {
    if (!poly) continue;
    if (isRing(poly) || (poly.length && typeof poly[0] === 'number')) polys.push([poly]);
    else polys.push(poly);
  }
  return polys;
}

function simplifyGeometry(geometry) {
  let best = null;
  let bestArea = 0;
  const polys = [];
  for (const poly of polygonsOf(geometry)) {
    const rings = [];
    for (const ring of poly) {
      const simple = simplifyRing(ring);
      if (simple) rings.push(simple);
    }
    if (!rings.length) continue;
    const area = ringArea(rings[0]);
    if (area > bestArea) { bestArea = area; best = bboxOf(rings[0]); }
    polys.push(rings);
  }
  if (!polys.length || !best) return null;
  const geometryOut = polys.length === 1
    ? { type: 'Polygon', coordinates: polys[0] }
    : { type: 'MultiPolygon', coordinates: polys };
  return { geometry: geometryOut, bounds: best.map(round) };
}

function metricsOf(props) {
  const out = {};
  for (const k of METRICS) {
    const n = num(props?.[k]);
    if (n != null) out[k] = n;
  }
  if (out.CumpMeta == null && out.Meta > 0 && out.Imp != null) out.CumpMeta = out.Imp / out.Meta;
  return out;
}

function indexGeo(collection) {
  const byKey = new Map();
  for (const ft of collection.features || []) {
    const props = ft.properties || {};
    const key = keyOf(props);
    if (key && ft.geometry) byKey.set(key, { geometry: ft.geometry, props });
    const pais = norm(props.Pais);
    if (pais && props.EstadoNum != null && props.EstadoNum !== '' && ft.geometry) {
      byKey.set('num:' + pais + '|' + props.EstadoNum, { geometry: ft.geometry, props });
    }
  }
  return byKey;
}

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const geo = JSON.parse(fs.readFileSync(geoFile, 'utf8'));
const paises = JSON.parse(fs.readFileSync(paisFile, 'utf8'));
const geoByKey = indexGeo(geo);
const used = new Set();
const features = [];
const skipped = [];

for (const ft of data.features || []) {
  const props = ft.properties || {};
  const meta = PAISES[norm(props.Pais)];
  const key = keyOf(props);
  if (!meta || !key) { skipped.push(key || '?'); continue; }
  const hit = geoByKey.get(key) || geoByKey.get('num:' + norm(props.Pais) + '|' + props.EstadoNum);
  if (!hit) { skipped.push(key + ' (sin polígono)'); continue; }
  const drawn = simplifyGeometry(hit.geometry);
  if (!drawn) { skipped.push(key + ' (geometría vacía)'); continue; }
  used.add(key);
  const metrics = metricsOf(props);
  features.push({
    type: 'Feature',
    id: features.length + 1,
    properties: {
      eid: meta.iso + '|' + norm(props.Estado),
      iso: meta.iso,
      pais: meta.name,
      nombre: props.Estado || '',
      abr: props.EstadoAbr || '',
      hasData: true,
      color: cumpColor(metrics.CumpMeta),
      bw: drawn.bounds[0], bs: drawn.bounds[1], be: drawn.bounds[2], bn: drawn.bounds[3],
      ...metrics,
    },
    geometry: drawn.geometry,
  });
}

const orphans = [];
for (const ft of geo.features || []) {
  const key = keyOf(ft.properties || {});
  if (!key || used.has(key)) continue;
  const meta = PAISES[norm(ft.properties?.Pais)];
  if (!meta) continue;
  const drawn = simplifyGeometry(ft.geometry);
  if (!drawn) continue;
  orphans.push(key);
  features.push({
    type: 'Feature',
    id: features.length + 1,
    properties: {
      eid: meta.iso + '|' + norm(ft.properties.Estado),
      iso: meta.iso,
      pais: meta.name,
      nombre: ft.properties.Estado || '',
      abr: ft.properties.EstadoAbr || '',
      hasData: false,
      color: '#6a7c90',
      bw: drawn.bounds[0], bs: drawn.bounds[1], be: drawn.bounds[2], bn: drawn.bounds[3],
    },
    geometry: drawn.geometry,
  });
}

const paisOut = [];
for (const ft of paises.features || []) {
  const props = ft.properties || {};
  const meta = PAISES[norm(props.Pais)];
  if (!meta || paisOut.some((p) => p.iso === meta.iso)) continue;
  paisOut.push({ iso: meta.iso, name: meta.name, ...metricsOf(props) });
}

fs.mkdirSync(path.dirname(outGeo), { recursive: true });
fs.writeFileSync(outGeo, JSON.stringify({ type: 'FeatureCollection', features }));
fs.writeFileSync(outPais, JSON.stringify(paisOut));
const byIso = {};
for (const f of features) byIso[f.properties.iso] = (byIso[f.properties.iso] || 0) + 1;
console.log('entidades', features.length, byIso, 'bytes', fs.statSync(outGeo).size, '→', outGeo);
console.log('paises', paisOut.map((p) => p.iso + ' ' + p.name).join(' | '), '→', outPais);
if (skipped.length) console.warn('sin cruce:', skipped.join(', '));
if (orphans.length) console.warn('polígono sin métricas (se dibuja, sin ficha numérica):', orphans.join(', '));
