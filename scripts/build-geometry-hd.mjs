/**
 * Geometrías de detalle completo para el mapa, a partir de los originales de Digital Room (los mismos que usan
 * build-map-entities.mjs y build-municipios-geojson.mjs, pero sin simplificar): solo se redondea a 5 decimales (~1 m) y se
 * quitan los puntos repetidos que deja el redondeo. El mapa carga primero las capas reducidas (entidades.geojson y
 * municipios.geojson) y cambia a estas en cuanto llegan; si no llegan, se queda con las reducidas.
 *
 *   web/map/entidades-hd.geojson          { eid → geometría } de los estados (se une por eid con entidades.geojson)
 *   web/map/municipios-hd/<CVE_ENT>.json  { CVEGEO → geometría } de los municipios de cada estado de México
 *
 * Uso: node scripts/build-geometry-hd.mjs [JSON_Edo_GEO.json] [geoBoundaries-MEX-ADM2_simplified.json]
 *      (por defecto Z:/JSON_Edo_GEO.json y Z:/geoBoundaries-MEX-ADM2_simplified.json; este pesa ~150 MB: node con
 *      --max-old-space-size=6144)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const edoFile = process.argv[2] || 'Z:/JSON_Edo_GEO.json';
const munFile = process.argv[3] || 'Z:/geoBoundaries-MEX-ADM2_simplified.json';
const mapDir = path.join(root, 'web', 'map');
const munDir = path.join(mapDir, 'municipios-hd');

const r5 = (v) => Math.round(v * 1e5) / 1e5;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');

/** Anillo redondeado, sin puntos repetidos seguidos y cerrado; null si queda degenerado. */
function cleanRing(ring) {
  const out = [];
  for (const p of ring || []) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q = [r5(p[0]), r5(p[1])];
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== q[0] || prev[1] !== q[1]) out.push(q);
  }
  if (out.length < 3) return null;
  const a = out[0], b = out[out.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) out.push(a);
  return out.length >= 4 ? out : null;
}

/** Polygon o MultiPolygon limpio (anillos interiores incluidos); null si no queda nada. */
function cleanGeometry(g) {
  if (!g?.coordinates) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const out = [];
  for (const poly of polys) {
    const rings = (poly || []).map(cleanRing).filter(Boolean);
    if (rings.length) out.push(rings);
  }
  if (!out.length) return null;
  return out.length === 1 ? { type: 'Polygon', coordinates: out[0] } : { type: 'MultiPolygon', coordinates: out };
}

const mb = (s) => (Buffer.byteLength(s) / 1e6).toFixed(1) + ' MB';

// Estados: se unen por pais|estado con las entidades ya publicadas (mismo criterio que build-map-entities.mjs)
const PAISES = { MEXICO: 'MX', CHILE: 'CL', COLOMBIA: 'CO' };
const entidades = JSON.parse(fs.readFileSync(path.join(mapDir, 'entidades.geojson'), 'utf8')).features;
const wanted = new Set(entidades.map((f) => f.properties.eid));
const edo = JSON.parse(fs.readFileSync(edoFile, 'utf8'));
const edoOut = {};
for (const f of edo.features || []) {
  const iso = PAISES[norm(f.properties?.Pais)];
  const eid = iso && iso + '|' + norm(f.properties?.Estado);
  if (!eid || !wanted.has(eid) || edoOut[eid]) continue;
  const g = cleanGeometry(f.geometry);
  if (g) edoOut[eid] = g;
}
const edoJson = JSON.stringify(edoOut);
fs.writeFileSync(path.join(mapDir, 'entidades-hd.geojson'), edoJson);
const faltan = [...wanted].filter((e) => !edoOut[e]);
console.log(`estados: ${Object.keys(edoOut).length}/${wanted.size} · ${mb(edoJson)}${faltan.length ? ' · sin original: ' + faltan.join(', ') : ''}`);

// Municipios de México: un archivo por estado (CVE_ENT), se carga al entrar al estado
const mun = JSON.parse(fs.readFileSync(munFile, 'utf8'));
const porEnt = new Map();
for (const f of mun.features || []) {
  const cve = f.properties?.CVEGEO;
  const ent = f.properties?.CVE_ENT;
  if (!cve || !ent) continue;
  const g = cleanGeometry(f.geometry);
  if (!g) continue;
  if (!porEnt.has(ent)) porEnt.set(ent, {});
  porEnt.get(ent)[cve] = g;
}
fs.mkdirSync(munDir, { recursive: true });
let total = 0, mayor = ['', 0];
for (const [ent, geoms] of porEnt) {
  const s = JSON.stringify(geoms);
  fs.writeFileSync(path.join(munDir, ent + '.json'), s);
  const n = Buffer.byteLength(s);
  total += n;
  if (n > mayor[1]) mayor = [ent, n];
}
console.log(`municipios: ${porEnt.size} estados · ${(total / 1e6).toFixed(1)} MB en total · el mayor ${mayor[0]} ${(mayor[1] / 1e6).toFixed(1)} MB`);
