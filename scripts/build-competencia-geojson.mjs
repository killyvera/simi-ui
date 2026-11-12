/**
 * JSON_Comp.json (Digital Room) → web/map/competencia.geojson (+ logos de cadena con --logos)
 * Cada punto lleva país, cadena (slug) y la entidad (parte de eid tras la barra) que lo contiene.
 * Uso: node scripts/build-competencia-geojson.mjs [ruta\JSON_Comp.json] [--logos]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'web', 'map', 'competencia.geojson');
const iconsDir = path.join(root, 'web', 'map', 'icons');

const PAISES = { MEXICO: 'MX', CHILE: 'CL' };
const BOX = {   // [lonMin, lonMax, latMin, latMax]
  MX: [-118.5, -86.5, 14.3, 32.8],
  CL: [-110, -66, -56.5, -17],
};
const NEAR_DEG = 0.25;   // grados: más lejos que esto del borde, la farmacia queda sin estado
const DEC = 1e5;         // 5 decimales

// Cadena normalizada (sin espacios, mayúsculas) → slug y logo de origen
const CADENAS = {
  GUADALAJARA: { slug: 'guadalajara', logo: 'Ico_Guadalajara.png' },
  AHORRO: { slug: 'ahorro', logo: 'Ico_Farm_Ahorro.png' },
  BENAVIDES: { slug: 'benavides', logo: 'Ico_Benavides.png' },
  FEMSA: { slug: 'femsa', logo: 'Ico_Femsa_Yza.png' },
  SANPABLO: { slug: 'sanpablo', logo: 'Ico_San_Pablo.png' },
  F: { slug: 'f', logo: 'cl_F.png' },
  CRUZVERDE: { slug: 'cruzverde', logo: 'cl_CruzVerde.png' },
  SALCOBRAND: { slug: 'salcobrand', logo: 'cl_Salcobrand.png' },
  AHUMADA: { slug: 'ahumada', logo: 'cl_Ahumada.png' },
};

/** Copia propia de la normalización de entidades: mayúsculas, sin acentos, espacios simples. */
export function normEnt(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

export function slugOf(cadena) {
  const key = String(cadena ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return CADENAS[key]?.slug ?? null;
}

const r5 = (v) => Math.round(v * DEC) / DEC;

/** Isla de Pascua llega con el punto decimal de la longitud corrido (-10.94 en lugar de -109.4). */
export function repair(row) {
  const lon = parseFloat(row?.CompLongitud);
  const lat = parseFloat(row?.CompLatitud);
  if (String(row?.CompPais).toUpperCase() === 'CHILE' && lon >= -11.5 && lon <= -10.5 && lat >= -27.3 && lat <= -27.0) {
    return { lon: r5(lon * 10), lat, repaired: true };
  }
  return { lon, lat, repaired: false };
}

export function inBox(pais, lon, lat) {
  const b = BOX[pais];
  return !!b && lon >= b[0] && lon <= b[1] && lat >= b[2] && lat <= b[3];
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Anillos exteriores de un Polygon o MultiPolygon. */
const outerRings = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function prepare(entidades) {
  const byPais = {};
  for (const f of entidades.features || []) {
    const eid = f.properties?.eid;
    const iso = f.properties?.iso;
    if (!eid || !iso || !f.geometry) continue;
    const rings = outerRings(f.geometry).map((ring) => {
      const bbox = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of ring) { bbox[0] = Math.min(bbox[0], x); bbox[1] = Math.min(bbox[1], y); bbox[2] = Math.max(bbox[2], x); bbox[3] = Math.max(bbox[3], y); }
      return { ring, bbox };
    });
    (byPais[iso] ||= []).push({ ent: eid.split('|')[1], rings });
  }
  return byPais;
}
const prepCache = new WeakMap();
const prepared = (entidades) => { if (!prepCache.has(entidades)) prepCache.set(entidades, prepare(entidades)); return prepCache.get(entidades); };

/** Entidad del país que contiene el punto; si ninguna, la de borde más cercano a menos de NEAR_DEG. */
export function entOf(entidades, pais, lon, lat) {
  const list = prepared(entidades)[pais] || [];
  for (const e of list) {
    for (const { ring, bbox } of e.rings) {
      if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
      if (inRing(lon, lat, ring)) return { ent: e.ent, near: false };
    }
  }
  let best = '', dist = Infinity;
  for (const e of list) {
    for (const { ring } of e.rings) {
      for (let i = 1; i < ring.length; i++) {
        const d = segDist(lon, lat, ring[i - 1], ring[i]);
        if (d < dist) { dist = d; best = e.ent; }
      }
    }
  }
  return dist < NEAR_DEG ? { ent: best, near: true } : { ent: '', near: false };
}

export function build(rows, entidades) {
  const stats = { total: 0, porPaisCadena: {}, reparadas: 0, sinCoordenada: 0, duplicadas: 0, desconocidas: 0, fueraDeCaja: 0, porCercania: 0, sinEstado: 0 };
  const features = [];
  const seen = new Set();
  for (const row of rows) {
    const pais = PAISES[String(row?.CompPais ?? '').trim().toUpperCase()];
    const cad = slugOf(row?.CompCadena);
    const lon0 = parseFloat(row?.CompLongitud), lat0 = parseFloat(row?.CompLatitud);
    if (!Number.isFinite(lat0) || !Number.isFinite(lon0) || lat0 === 0 || lon0 === 0 || Math.abs(lat0) > 90 || Math.abs(lon0) > 180) { stats.sinCoordenada++; continue; }
    if (!pais || !cad) { stats.desconocidas++; continue; }
    const fix = repair({ ...row, CompPais: pais === 'CL' ? 'CHILE' : 'MEXICO' });
    const lon = r5(fix.lon), lat = r5(fix.lat);
    if (!inBox(pais, lon, lat)) { stats.fueraDeCaja++; continue; }
    const key = `${pais}|${cad}|${lon}|${lat}`;
    if (seen.has(key)) { stats.duplicadas++; continue; }
    seen.add(key);
    if (fix.repaired) stats.reparadas++;
    const { ent, near } = entOf(entidades, pais, lon, lat);
    if (near) stats.porCercania++;
    if (!ent) stats.sinEstado++;
    const k = `${pais}|${cad}`;
    stats.porPaisCadena[k] = (stats.porPaisCadena[k] || 0) + 1;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { pais, cad, ent } });
  }
  stats.total = features.length;
  return { features, stats };
}

/** Aborta si la entrada o el resultado vienen vacíos: así nunca se escribe un archivo vacío. */
export function assertNoVacio(rows, features) {
  if (!rows.length) throw new Error('La entrada no trae filas (¿formato distinto de lista o { data: [...] }?). No se escribió nada.');
  if (!features.length) throw new Error('El build no produjo ningún punto de competencia. No se escribió nada.');
}

function main() {
  const args = process.argv.slice(2);
  const logos = args.includes('--logos');
  const input = args.find((a) => !a.startsWith('--')) || 'Z:/JSON_Comp.json';
  const entidades = JSON.parse(fs.readFileSync(path.join(root, 'web', 'map', 'entidades.geojson'), 'utf8'));
  const raw = JSON.parse(fs.readFileSync(input, 'utf8'));
  const rows = Array.isArray(raw) ? raw : (raw.data || []);
  const { features, stats } = build(rows, entidades);
  try { assertNoVacio(rows, features); } catch (e) { console.error(e.message); process.exit(1); }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
  console.log('competencia', features.length, '→', out, 'bytes', fs.statSync(out).size);
  console.log('stats', JSON.stringify(stats));

  if (logos) {
    const srcDir = path.dirname(path.resolve(input));
    fs.mkdirSync(iconsDir, { recursive: true });
    for (const { slug, logo } of Object.values(CADENAS)) {
      fs.copyFileSync(path.join(srcDir, logo), path.join(iconsDir, `comp-${slug}.png`));
    }
    console.log('logos', Object.keys(CADENAS).length, '→', iconsDir);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
