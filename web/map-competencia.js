// Capa de competencia del globo: farmacias de otras cadenas (web/map/competencia.geojson).
// Esta parte son solo funciones puras (sin Mapbox ni DOM) para poder probarlas en Node; las capas y el estado se suman despues.

export const BEAT_MS = 1800; // duracion del latido = duracion del pulso del radio de proteccion
export const SLUGS = ['guadalajara', 'ahorro', 'benavides', 'femsa', 'sanpablo', 'cruzverde', 'salcobrand', 'ahumada', 'f'];

const EARTH_R = 6371008.8; // metros
const M_PER_DEG = (Math.PI / 180) * EARTH_R; // metros por grado de latitud

/** Farmacias a mostrar segun el foco. `grupo` (filtro del buscador) las apaga; `mun` (predicado sobre la feature) manda sobre `ent`. */
export function focusFilter(features, { ent, mun, grupo } = {}) {
  if (grupo) return [];
  if (mun) return features.filter((f) => mun(f));
  if (ent) return features.filter((f) => f.properties.ent === ent);
  return features;
}

/** Farmacias a `metres` o menos de [lon, lat]: caja en grados para descartar rapido y haversine para confirmar. */
export function inRadius(features, [lon, lat], metres) {
  if (!(metres > 0)) return [];
  const dLat = metres / M_PER_DEG;
  const cos = Math.cos(lat * Math.PI / 180);
  const dLon = cos > 1e-6 ? metres / (M_PER_DEG * cos) : 360;
  const rad = Math.PI / 180;
  return features.filter((f) => {
    const [x, y] = f.geometry.coordinates;
    if (Math.abs(y - lat) > dLat || Math.abs(x - lon) > dLon) return false;
    const a = Math.sin((y - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(y * rad) * Math.sin((x - lon) * rad / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a))) <= metres;
  });
}

const easeOutCubic = (k) => 1 - (1 - k) ** 3;

/** Forma del latido a `ms` desde su inicio: dos golpes (0-700 ms pico 0.9; 800-1800 ms pico 0.5). null fuera de [0, BEAT_MS). */
export function beatAt(ms) {
  if (!(ms >= 0 && ms < BEAT_MS)) return null;
  let k, peak;
  if (ms < 700) { k = ms / 700; peak = 0.9; }
  else if (ms < 800) return { radius: 6, opacity: 0 };
  else { k = (ms - 800) / 1000; peak = 0.5; }
  return { radius: 6 + 20 * easeOutCubic(k), opacity: peak * (1 - k) };
}
