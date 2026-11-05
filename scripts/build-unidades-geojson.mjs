/**
 * JSON_BD.json (Digital Room) → web/map/unidades.geojson y web/map/paises.json
 * El país de cada unidad sale de su ubicación dentro de los polígonos de JSON_Pais_GEO.json.
 * Uso: node scripts/build-unidades-geojson.mjs [ruta\JSON_BD.json] [ruta\JSON_Pais_GEO.json]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2] || 'Z:/JSON_BD.json';
const paisesInput = process.argv[3] || 'Z:/JSON_Pais_GEO.json';
const out = path.join(root, 'web', 'map', 'unidades.geojson');
const outPaises = path.join(root, 'web', 'map', 'paises.json');

const PAISES = {
  MEXICO: { iso: 'MX', name: 'México' },
  CHILE: { iso: 'CL', name: 'Chile' },
  COLOMBIA: { iso: 'CO', name: 'Colombia' },
};
const DEFAULT_ISO = 'MX';
const NEAR_RING = 1;   // grados: islas más lejos que esto del territorio principal no entran al encuadre

const bboxOf = (ring) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};
const bboxGap = (a, b) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3], 0);

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function loadCountries(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Digital Room guarda algunos MultiPolygon con un nivel menos (lista de anillos): se detecta por la profundidad
  const depth = (a) => (Array.isArray(a) ? 1 + depth(a[0]) : 0);
  return (doc.features || []).map((f) => {
    const meta = PAISES[String(f.properties?.Pais || '').toUpperCase()];
    if (!meta) return null;
    const c = f.geometry.coordinates;
    const outer = depth(c) === 4 ? c.map((poly) => poly[0]) : depth(c) === 3 ? (f.geometry.type === 'Polygon' ? [c[0]] : c) : [c];
    const rings = outer.map((ring) => ({ ring, bbox: bboxOf(ring) }));
    const area = (b) => (b[2] - b[0]) * (b[3] - b[1]);
    const main = rings.reduce((a, r) => (area(r.bbox) > area(a.bbox) ? r : a)).bbox;
    const bounds = [...main];
    for (const { bbox } of rings) {
      if (bboxGap(bbox, main) > NEAR_RING) continue;
      bounds[0] = Math.min(bounds[0], bbox[0]); bounds[1] = Math.min(bounds[1], bbox[1]);
      bounds[2] = Math.max(bounds[2], bbox[2]); bounds[3] = Math.max(bounds[3], bbox[3]);
    }
    return { ...meta, rings, bbox: bboxOf(rings.flatMap((r) => [[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]])), bounds };
  }).filter(Boolean);
}

function countryAt(countries, x, y) {
  for (const c of countries) {
    for (const { ring, bbox } of c.rings) {
      if (x < bbox[0] || x > bbox[2] || y < bbox[1] || y > bbox[3]) continue;
      if (inRing(x, y, ring)) return c.iso;
    }
  }
  let best = null, gap = Infinity;   // unidades en la costa que el polígono simplificado deja fuera
  for (const c of countries) {
    const g = bboxGap([x, y, x, y], c.bbox);
    if (g < gap) { gap = g; best = c.iso; }
  }
  return best;
}

function geoOk(row) {
  const lat = parseFloat(row?.Latitud);
  const lng = parseFloat(row?.Longitud);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function cumpRatio(cumpMeta, imp, meta) {
  if (cumpMeta != null && cumpMeta !== '' && !Number.isNaN(Number(cumpMeta))) return Number(cumpMeta);
  const impN = Number(imp);
  const metaN = Number(meta);
  if (metaN > 0 && Number.isFinite(impN)) return impN / metaN;
  return null;
}

function computeIndFarm(division, crecAA, cumpMeta) {
  const div = String(division || '').toUpperCase();
  const p = div === 'SUC' ? 'S' : 'F';
  const cm = cumpMeta != null && !Number.isNaN(Number(cumpMeta)) ? Number(cumpMeta) : null;
  const crec = crecAA != null && crecAA !== '' && !Number.isNaN(Number(crecAA)) ? Number(crecAA) : null;
  if (cm == null) {
    if (crec != null && crec > 0) return p + '1N';
    if (crec != null && crec <= 0) return p + '0N';
    return p + 'NN';
  }
  if (crec != null && crec > 0) {
    if (cm >= 1.05) return p + '11';
    if (cm >= 1.03) return p + '12';
    if (cm >= 1) return p + '13';
    if (cm >= 0.97) return p + '14';
    return p + '15';
  }
  if (crec != null && crec <= 0) {
    if (cm >= 1.05) return p + '01';
    if (cm >= 1.03) return p + '02';
    if (cm >= 1) return p + '03';
    if (cm >= 0.97) return p + '04';
    return p + '05';
  }
  if (cm >= 1.05) return p + 'N1';
  if (cm >= 1.03) return p + 'N2';
  if (cm >= 1) return p + 'N3';
  if (cm >= 0.97) return p + 'N4';
  return p + 'N5';
}

function resolveInd(row) {
  const ind = row.IndFarm;
  const div = String(row.CveDivision || '').toUpperCase();
  const cump = cumpRatio(row.CumpMeta, row.Imp, row.Meta);
  const expected = div === 'SUC' ? 'S' : (div === 'FRA' ? 'F' : null);
  const stale = (ind === 'SNN' || ind === 'FNN') && cump != null;
  const mismatch = expected && ind && ind.charAt(0) !== expected;
  if (!ind || stale || mismatch) return computeIndFarm(div, row.CrecAA, cump);
  return ind;
}

function num(v) {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

const countries = loadCountries(paisesInput);
const raw = JSON.parse(fs.readFileSync(input, 'utf8'));
const rows = Array.isArray(raw) ? raw : (raw.data || []);
const features = [];
const perCountry = new Map();
for (const row of rows) {
  if (!geoOk(row)) continue;
  const cump = cumpRatio(row.CumpMeta, row.Imp, row.Meta);
  const pais = countryAt(countries, parseFloat(row.Longitud), parseFloat(row.Latitud));
  perCountry.set(pais, (perCountry.get(pais) || 0) + 1);
  const props = {
    pais,
    ind: resolveInd(row),
    cve: row.CveUnidad || '',
    name: row.Farmacia || '',
    div: row.CveDivision || '',
    estado: row.Estado || '',
    mun: row.Municipio || '',
    razon: row.RazonSocial || '',
    direccion: row.Direccion || '',
    ciudad: row.Ciudad || '',
    contacto: row.Contacto || '',
    prot: row.Proteccion ?? '',
  };
  const imp = num(row.Imp);
  const meta = num(row.Meta);
  const crec = num(row.CrecAA);
  const pxn = num(row.PxN);
  const impAcum = num(row.ImpAcum);
  const tckAcum = num(row.TckAcum);
  if (imp != null) props.imp = imp;
  if (meta != null) props.meta = meta;
  if (cump != null) props.cump = cump;
  if (crec != null) props.crec = crec;
  if (pxn != null) props.pxn = pxn;
  if (impAcum != null) props.impAcum = impAcum;
  if (tckAcum != null) props.tckAcum = tckAcum;
  features.push({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [parseFloat(row.Longitud), parseFloat(row.Latitud)] },
    properties: props,
  });
}

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log('unidades', features.length, '→', out, 'bytes', fs.statSync(out).size);

// México primero (país por defecto); el resto en el orden en que aparecen en los datos
const order = [DEFAULT_ISO, ...[...perCountry.keys()].filter((iso) => iso !== DEFAULT_ISO)];
const paises = order.filter((iso) => perCountry.has(iso)).map((iso) => {
  const c = countries.find((k) => k.iso === iso);
  const r4 = (v) => +v.toFixed(4);
  return { iso, name: c.name, count: perCountry.get(iso), bounds: [[r4(c.bounds[0]), r4(c.bounds[1])], [r4(c.bounds[2]), r4(c.bounds[3])]] };
});
fs.writeFileSync(outPaises, JSON.stringify(paises, null, 1));
console.log('paises', paises.map((p) => `${p.iso} ${p.count} ${JSON.stringify(p.bounds)}`).join(' | '), '→', outPaises);
