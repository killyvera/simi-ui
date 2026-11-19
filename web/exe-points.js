// exe-points.js: puntos de incidencia de ExE (por unidad, por código postal y para el mapa de calor). Funciones puras, porte de
// exeEstadoModal.js / exeGeoBoundaries.js de Digital Room:
// - la unidad se ubica con el catálogo de farmacias (aquí /map/unidades.geojson), probando la clave con ceros a la izquierda;
// - el CP se ubica en el centro de sus farmacias ponderado por casos (la base no trae coordenadas);
// - radio del círculo: log1p entre el mínimo y el percentil 90, con raíz cuadrada (los más grandes no tapan a los demás);
// - peso del calor: max(1, casos^0.55 × 1.65), solo los N puntos con más casos.

export const CLICK_MAX_METERS = 4200;          // INCIDENCIA_MAP_CLICK_MAX_METERS
export const HEAT_MAX_POINTS = { pais: 1200, estado: 700 };

export const isValidMexicoCoord = (lat, lng) => lat >= 14 && lat <= 33.5 && lng >= -118.5 && lng <= -86;

/** Índice clave → { lng, lat, label, div } de las unidades de México. */
export function buildUnidadIndex(features) {
  const idx = new Map();
  for (const f of features || []) {
    const p = f.properties || {};
    if (p.pais && p.pais !== 'MX') continue;
    const key = String(p.cve ?? '').trim();
    const c = f.geometry?.coordinates;
    if (!key || !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    idx.set(key, { lng: c[0], lat: c[1], label: p.name || key, div: p.div || '' });
  }
  return idx;
}

/** lookupUnidadLocation: la clave tal cual y, si es numérica, sin ceros y con 4 y 5 dígitos. */
export function lookupUnidad(cve, idx) {
  const key = cve != null ? String(cve).trim() : '';
  if (!key || !idx) return null;
  if (idx.has(key)) return idx.get(key);
  const num = parseInt(key, 10);
  if (Number.isNaN(num)) return null;
  for (const v of [String(num), String(num).padStart(4, '0'), String(num).padStart(5, '0')]) {
    if (v !== key && idx.has(v)) return idx.get(v);
  }
  return null;
}

/** Filas { cveunidad, total } → puntos de unidad. */
export function unidadPoints(rows, idx) {
  const out = [];
  for (const r of rows || []) {
    const cve = r.cveunidad != null ? String(r.cveunidad).trim() : '';
    const loc = cve ? lookupUnidad(cve, idx) : null;
    if (!loc) continue;
    out.push({ kind: 'unidad', key: cve, label: loc.label, div: loc.div, lng: loc.lng, lat: loc.lat, total: Number(r.total) || 0 });
  }
  return out;
}

/** Filas { codigo_postal, cveunidad, total } → un punto por CP en el centro ponderado de sus farmacias (con su lista). */
export function cpPoints(rows, idx) {
  const byCp = new Map();
  for (const r of rows || []) {
    const cp = r.codigo_postal != null ? String(r.codigo_postal).trim() : '';
    const cve = r.cveunidad != null ? String(r.cveunidad).trim() : '';
    if (!cp || !cve) continue;
    const loc = lookupUnidad(cve, idx);
    if (!loc) continue;
    const total = Number(r.total) || 0;
    const w = total || 1;
    const b = byCp.get(cp) || { latSum: 0, lngSum: 0, weight: 0, total: 0, farmacias: [] };
    b.latSum += loc.lat * w; b.lngSum += loc.lng * w; b.weight += w; b.total += total;
    b.farmacias.push({ cve, label: loc.label, total });
    byCp.set(cp, b);
  }
  const out = [];
  for (const [cp, b] of byCp) {
    if (!b.weight) continue;
    const lat = b.latSum / b.weight, lng = b.lngSum / b.weight;
    if (!isValidMexicoCoord(lat, lng)) continue;
    b.farmacias.sort((x, y) => y.total - x.total);
    out.push({ kind: 'cp', key: cp, label: cp, lng, lat, total: b.total, farmacias: b.farmacias });
  }
  return out;
}

/** buildIncidenciaCircleScale: mínimo y percentil 90 de los casos > 0. */
export function circleScale(points) {
  const v = (points || []).map((p) => Number(p.total) || 0).filter((n) => n > 0 && Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return { min: 1, cap: 1 };
  const capIndex = Math.min(v.length - 1, Math.floor((v.length - 1) * 0.9));
  return { min: v[0], cap: Math.max(v[0], v[capIndex]) };
}

/** Tamaño relativo del círculo (0-1) ya con la raíz cuadrada del legado: radio = minPx + s × (maxPx − minPx). */
export function circleSize(casos, scale) {
  const n = Math.max(0, Number(casos) || 0);
  const minLog = Math.log1p(Math.max(0, scale.min));
  const maxLog = Math.log1p(Math.max(scale.min, scale.cap));
  let ratio = maxLog > minLog ? (Math.log1p(Math.min(n, scale.cap)) - minLog) / (maxLog - minLog) : 0.5;
  ratio = Math.max(0, Math.min(1, ratio));
  return Math.sqrt(ratio);
}

/** Puntos del calor: los `maxPoints` con más casos, cada uno con su peso. */
export function heatPoints(points, maxPoints, { power = 0.55, scale = 1.65 } = {}) {
  const list = [...(points || [])].filter((p) => isValidMexicoCoord(p.lat, p.lng) && (Number(p.total) || 0) > 0);
  list.sort((a, b) => b.total - a.total);
  return list.slice(0, Math.max(1, maxPoints || HEAT_MAX_POINTS.estado))
    .map((p) => ({ ...p, weight: Math.max(1, Math.pow(Number(p.total), power) * scale) }));
}

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Punto más cercano a un clic (modo calor), a no más de CLICK_MAX_METERS. */
export function nearestPoint(points, lng, lat, maxMeters = CLICK_MAX_METERS) {
  let best = null, bestD = Infinity;
  for (const p of points || []) {
    const d = distanceMeters(lat, lng, p.lat, p.lng);
    if (d < bestD) { bestD = d; best = p; }
  }
  return bestD <= maxMeters ? best : null;
}

/** Punto dentro de un polígono GeoJSON (Polygon o MultiPolygon, con huecos). Para el municipio homónimo de su estado. */
export function pointInGeometry(lng, lat, geometry) {
  const inRing = (ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const inPoly = (rings) => inRing(rings[0]) && !rings.slice(1).some(inRing);
  if (!geometry) return false;
  if (geometry.type === 'Polygon') return inPoly(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.some(inPoly);
  return false;
}

/** Radio del calor en píxeles por zoom para una huella en metros (como el legado: huella fija en el terreno, con tope). */
export function heatRadiusStops(meters, minPx, maxPx, lat = 23.6) {
  const stops = [];
  for (let z = 3; z <= 14; z++) {
    const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** z);   // teselas de 512 px (Mapbox GL)
    stops.push(z, Math.round(Math.max(minPx, Math.min(maxPx, meters / mpp)) * 10) / 10);
  }
  return stops;
}
