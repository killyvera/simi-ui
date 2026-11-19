// exe-muni-match.js: une las filas de municipios de la base (municipioinegi / municipio_key) con los polígonos de
// /map/municipios.geojson (nombre de geoBoundaries). Porte de exeGeoBoundaries.js de Digital Room: mismas variantes de nombre,
// mismos alias y la misma regla de prefijo (≥ 4 letras y ≥ 75 % de largo) para no unir "SAN JUAN" con "SAN JUAN DEL RIO".

/** Nombre corto de la base ↔ nombre largo INEGI (verificados en Digital Room con diag/_audit_muni_match.py). */
export const MUNICIPIO_ALIASES = {
  'GUSTAVO A MADERO': ['Gustavo A. Madero', 'Gustavo A Madero', 'Gustavo A. Madero, Ciudad de Mexico'],
  'CUAUHTEMOC': ['Cuauhtémoc', 'Cuauhtemoc'],
  'VALLE DE BRAVO': ['Valle de Bravo'],
  'ISLA MUJERES': ['Isla Mujeres'],
  'BENITO JUAREZ': ['Benito Juárez', 'Benito Juarez'],
  'SAN CRISTOBAL DE LAS CASAS': ['San Cristóbal de las Casas', 'San Cristobal de las Casas'],
  // GTO: la base dice "LEÓN" y geoBoundaries puede decir "León de los Aldama"; sin alias el prefijo unía LEÓN con MOROLEÓN
  'LEON': ['León de los Aldama', 'Leon de los Aldama', 'León'],
  'LEON DE LOS ALDAMA': ['León', 'Leon', 'LEÓN'],
  'CINTALAPA': ['Cintalapa de Figueroa'],
  'JONACATEPEC': ['Jonacatepec de Leandro Valle'],
  'SAN BLAS ATEMPA': ['Heroica Villa de San Blas Atempa'],
  'VILLA DE TUTUTEPEC DE MELCHOR OCAMPO': ['Villa de Tututepec'],
  'AHUALULCO': ['Ahualulco del Sonido 13'],
};

const normalizeKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');

export function normalizeMunicipioKey(name) {
  return normalizeKey(name).replace(/,.*$/, '').replace(/\s+MUNICIPIO$/i, '').replace(/\s+MPIO\.?$/i, '').replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

export function municipioNameVariants(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const out = [raw];
  const add = (v) => { if (v && !out.includes(v)) out.push(v); };
  const sinComa = raw.split(',')[0].trim();
  add(sinComa);
  add(sinComa.replace(/\./g, ' ').replace(/\s+/g, ' ').trim());
  add(sinComa.replace(/\./g, '').replace(/\s+/g, ' ').trim());
  add(sinComa.replace(/\s+MUNICIPIO$/i, '').replace(/\s+MPIO\.?$/i, '').trim());
  for (const a of MUNICIPIO_ALIASES[normalizeMunicipioKey(sinComa)] || []) add(a);
  return out;
}

/** Clave → fila (si dos filas dan la misma clave, gana la de más casos, como buildCasosMap del legado). */
function keyIndex(rows, casosOf) {
  const idx = new Map();
  const put = (k, r) => { if (k && (!idx.has(k) || casosOf(r) > casosOf(idx.get(k)))) idx.set(k, r); };
  for (const r of rows) {
    if (r.municipio_key) put(normalizeMunicipioKey(r.municipio_key), r);
    for (const n of municipioNameVariants(r.municipioinegi || '')) put(normalizeMunicipioKey(n), r);
  }
  return idx;
}

/** La fila de un polígono: primero por variantes exactas; si no, por prefijo inequívoco (lookupCasos / findColorForFeature). */
function rowFor(idx, nombre, estadoKey) {
  const seen = new Set();
  for (const v of municipioNameVariants(nombre)) {
    const k = normalizeMunicipioKey(v);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (idx.has(k)) return idx.get(k);
  }
  const probe = normalizeMunicipioKey(nombre);
  if (!probe) return null;
  const homonym = !!estadoKey && probe === estadoKey;
  const hits = [];
  for (const k of idx.keys()) {
    if (estadoKey && k === estadoKey && !homonym) continue;   // la fila del municipio homónimo no pinta otros polígonos
    if (k === probe) return idx.get(k);
    if (k.length >= 4 && probe.length >= 4 && (k.startsWith(probe) || probe.startsWith(k))) {
      if (Math.min(k.length, probe.length) / Math.max(k.length, probe.length) < 0.75) continue;
      hits.push(k);
    }
  }
  if (hits.length === 1) return idx.get(hits[0]);
  return null;   // varios candidatos sin uno exacto: mejor gris que un color equivocado
}

/**
 * features: polígonos del estado ({ properties: { cve, nombre } }); rows: filas de la base ya anotadas o no.
 * Devuelve Map(cve → fila) solo con los polígonos que tienen fila.
 */
export function matchMunicipios(features, rows, estadoNombre, casosOf = (r) => Number(r.total ?? r.casos ?? 0)) {
  const idx = keyIndex(rows || [], casosOf);
  const estadoKey = estadoNombre ? normalizeMunicipioKey(estadoNombre) : '';
  const out = new Map();
  for (const f of features || []) {
    const r = rowFor(idx, f.properties?.nombre, estadoKey);
    if (r) out.set(f.properties.cve, r);
  }
  return out;
}
