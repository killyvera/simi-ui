// map-theme.js: colores del globo de Mapbox desde los tokens de tokens.css (--map-*). Mapbox necesita colores ya resueltos
// (no acepta var(--x)), asi que se leen con token() y se vuelven a aplicar al cambiar de modo o de tema.
// Solo colores: las opacidades y anchos los animan stage.js y los map-*.js. Pines y bandas de cumplimiento (--data-*) no
// cambian por modo y no pasan por aqui. El estilo satelite conserva su foto; la niebla, el espacio y nuestras etiquetas si
// siguen al modo.
import { token, tokenNumber, tokenList, onModeChange } from './theme-tokens.js';

// opacidad de los rellenos de colorimetría a color pleno: país, estados y municipios (los desvanecimientos al acercar parten
// de aquí; los estados que no se miran mientras hay uno elegido se atenúan aparte)
export const FILL_OPACITY = 0.7;

/** Colores de las capas del estilo propio del globo (GLOBE_COUNTRY_STYLE de stage.js), por id de capa. */
// categorias de lugares de interes (clase de poi_label en mapbox-streets-v8), en el orden de la lista --map-poi
const POI_GROUPS = [
  ['food_and_drink', 'food_and_drink_stores'],
  ['store_like', 'commercial_services', 'lodging'],
  ['medical'],
  ['education', 'religion', 'arts_and_entertainment', 'historic'],
  ['park_like', 'sport_and_leisure'],
];

/** text-color de poi-labels: el color de la categoria del lugar; el ultimo de --map-poi para las demas. */
function poiColor() {
  const colors = tokenList('--map-poi');
  const other = colors[POI_GROUPS.length];
  return ['match', ['get', 'class'], ...POI_GROUPS.flatMap((g, i) => [g, colors[i]]), other];
}

// fondo "Clasico" del boton Terreno (stage.js): mientras esta activo, mar, tierra, calles y textos usan los --gm-* de tokens.css
let classicBase = false;
/** Activa o quita la paleta del fondo "Clasico"; quien la cambie repinta con applyMapTheme. */
export function setClassicBase(on) { classicBase = !!on; }

/** Colores del fondo "Clasico": los mismos en claro y oscuro. */
function classicPaint() {
  const t = token;
  const [wood, scrub, grass, crop, snow] = tokenList('--gm-cover');
  const label = { 'text-color': t('--gm-label'), 'text-halo-color': t('--gm-label-halo') };
  return {
    background: { 'background-color': t('--gm-water') },
    'countries-fill': { 'fill-color': t('--gm-land') },
    'classic-cover': { 'fill-color': ['match', ['get', 'class'], 'wood', wood, 'scrub', scrub, 'grass', grass, 'crop', crop, 'snow', snow, scrub] },
    'classic-parques': { 'fill-color': t('--gm-park') },
    'water-local': { 'fill-color': t('--gm-water') },
    buildings: { 'fill-color': t('--gm-building') },
    'rail-lines': { 'line-color': t('--gm-rail') },
    'roads-casing': { 'line-color': t('--gm-road-casing') },
    'roads-highway': { 'line-color': t('--gm-road-hwy') },
    'roads-main': { 'line-color': t('--gm-road') },
    'roads-street': { 'line-color': t('--gm-road') },
    'road-names': label,
    'transit-stops': { 'text-color': t('--gm-transit'), 'text-halo-color': t('--gm-label-halo') },
    'poi-labels': { 'text-halo-color': t('--gm-label-halo') },
    'country-labels': label,
    'countries-outline': { 'line-color': t('--gm-coast') },
    'classic-admin-countries': { 'line-color': t('--gm-border') },
    'classic-admin-states': { 'line-color': t('--gm-admin') },
    'classic-water-labels': { 'text-color': t('--gm-water-label') },
    'classic-city-labels': { 'text-color': t('--gm-city'), 'text-halo-color': t('--gm-label-halo') },
    'classic-state-labels': { 'text-color': t('--gm-state'), 'text-halo-color': t('--gm-label-halo') },
    'classic-country-labels': { 'text-color': t('--gm-label'), 'text-halo-color': t('--gm-label-halo') },
  };
}

export function mapPaint() {
  const base = themePaint();
  if (!classicBase) return base;
  const classic = classicPaint();
  for (const [id, paint] of Object.entries(classic)) base[id] = { ...base[id], ...paint };
  return base;
}

function themePaint() {
  const t = token;
  // cobertura del suelo del fondo "Colores": bosque, matorral, pasto, cultivo y nieve (el matorral tambien es el color por omision)
  const [wood, scrub, grass, crop, snow] = tokenList('--map-cover');
  return {
    // el fondo del estilo es el mar: todo lo que no es pais
    background: { 'background-color': t('--map-water') },
    'countries-fill': { 'fill-color': t('--map-land') },
    'terreno-colores': { 'fill-color': ['match', ['get', 'class'], 'wood', wood, 'scrub', scrub, 'grass', grass, 'crop', crop, 'snow', snow, scrub] },
    'terreno-colores-parques': { 'fill-color': t('--map-cover-park') },
    'terreno-vegetacion': { 'fill-color': ['match', ['get', 'class'], 'snow', t('--map-terrain-snow'), t('--map-terrain')] },
    'terreno-parques': { 'fill-color': t('--map-terrain') },
    'terreno-relieve': { 'fill-color': ['match', ['get', 'class'], 'highlight', t('--map-relief-hi'), t('--map-relief-lo')] },
    'countries-outline': { 'line-color': t('--map-outline') },
    'water-local': { 'fill-color': t('--map-water-local') },
    buildings: { 'fill-color': t('--map-building') },
    'roads-casing': { 'line-color': t('--map-road-casing') },
    'roads-highway': { 'line-color': t('--map-road-hwy') },
    'roads-main': { 'line-color': t('--map-road') },
    'roads-street': { 'line-color': t('--map-road-2') },
    'rail-lines': { 'line-color': t('--map-rail') },
    'transit-stops': { 'text-color': t('--map-transit'), 'text-halo-color': t('--map-road-halo') },
    'poi-labels': { 'text-color': poiColor(), 'text-halo-color': t('--map-road-halo') },
    'road-names': { 'text-color': t('--map-label'), 'text-halo-color': t('--map-road-halo') },
    'focus-line': { 'line-color': t('--map-focus-line') },
    'country-labels': { 'text-color': t('--map-label'), 'text-halo-color': t('--map-label-halo') },
  };
}

/** Colores de las capas que agregan los modulos sobre el estilo (etiquetas de paises, estados y municipios; municipios; radios
 *  de proteccion). Cada modulo los usa al crear su capa y applyMapTheme los repinta. No incluye colores que salen de los datos
 *  (relleno del pais, estados, municipio elegido): esos los pinta su modulo con la colorimetria de cumplimiento. */
export function overlayPaint() {
  const t = token;
  const label = { 'text-color': t('--map-label'), 'text-halo-color': t('--map-label-halo') };
  return {
    'ent-label': label,
    'pais-label': label,
    'mun-label': label,
    // cada municipio con el color de cumplimiento de sus unidades (feature-state color, map-municipios.js); sin unidades, neutro
    'mun-fill': { 'fill-color': ['coalesce', ['feature-state', 'color'], t('--map-label')] },
    'mun-line': { 'line-color': t('--map-mun-line') },
    'proteccion-circulos': { 'circle-color': t('--map-prot'), 'circle-stroke-color': t('--map-prot-line') },
    'proteccion-sel': { 'circle-color': t('--map-prot-hi'), 'circle-stroke-color': t('--map-prot-hi') },
    'proteccion-pulso': { 'circle-stroke-color': t('--map-prot-hi') },
  };
}

/** Argumento de map.setFog: halo de la atmosfera, cielo alto y espacio alrededor del globo (sin estrellas en claro). */
export function fogFor() {
  const stars = tokenNumber('--map-stars');
  return {
    color: token('--map-fog'),
    'high-color': token('--map-fog-high'),
    'horizon-blend': 0.03,
    'space-color': token('--map-space'),
    'star-intensity': Number.isFinite(stars) ? stars : 0,
  };
}

/** Pinta ya, con el estilo cargado: solo capas que existen (el estilo satelite no tiene las del estilo propio). */
function paintNow(map) {
  const paints = { ...mapPaint(), ...overlayPaint() };
  for (const [id, paint] of Object.entries(paints)) {
    if (!map.getLayer(id)) continue;
    for (const [k, v] of Object.entries(paint)) map.setPaintProperty(id, k, v);
  }
  map.setFog(fogFor());
}

/** El estilo ya se puede pintar. isStyleLoaded() de Mapbox tambien es false mientras bajan teselas (en pleno vuelo), aunque
 *  setPaintProperty ya funcione; style._loaded (interno de Mapbox, estable de v1 a v3) dice solo si el estilo termino de
 *  cargar. Si un dia falta, se cae al camino lento: esperar. */
const styleReady = (map) => map.isStyleLoaded() || map.style?._loaded === true;

/**
 * Aplica el modo actual al mapa. Con el estilo aun cargando (al abrir o tras setStyle) no toca nada: devuelve false y pinta
 * en cuanto llega 'style.load'. Por si el estilo ya cargo pero Mapbox no lo reconoce (ver styleReady), tambien espera a
 * 'idle', lo que llegue primero. Varias llamadas en espera se juntan en una.
 */
export function applyMapTheme(map) {
  if (!map) return false;
  if (styleReady(map)) {
    paintNow(map);
    return true;
  }
  if (!map.__themeWait) {
    const run = () => {
      if (map.__themeWait !== run) return;
      map.__themeWait = null;
      map.off?.('style.load', run);
      map.off?.('idle', run);
      try { paintNow(map); } catch (e) { console.warn('[simi] tema del mapa', e); }
    };
    map.__themeWait = run;
    map.once('style.load', run);
    map.once('idle', run);
  }
  return false;
}

/** Repinta el mapa en cada cambio de modo o de tema (una sola vez por mapa). */
export function bindMapTheme(map) {
  if (!map || map.__themeBound) return;
  map.__themeBound = true;
  onModeChange(() => applyMapTheme(map));
}
