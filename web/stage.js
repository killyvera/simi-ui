// stage.js: escena three.js a pantalla completa (renderer, cámara, luces) y utilidades comunes a home y demo.
import * as THREE from 'three';
import { setupStageRenderer, addStageLights } from './stage-look.js';
import { bindUnidadHooks, loadUnidadesLayer, createCumpLegend, hideUnidades, revealUnidades, setUnidadesCountry, setUnidadesView, setUnidadesGrupo, unidadesGrupoActivo, unidadesDeGlobo, statsDeUnidades, pinUnidadesGrupo, unidadesGrupoFijo } from './map-unidades.js';
import { bindMunicipioHooks, clearMunicipio, frameMunicipio, selectMunicipioCve } from './map-municipios.js';
import { openBuscador, closeBuscador, buscadorAbierto, buscadorApi, municipioDe } from './map-buscador.js';

// la lupa de la ficha es un interruptor: se enciende con el buscador abierto y se apaga al cerrarlo
const setLupa = (on) => document.querySelector('.ent-search')?.classList.toggle('on', on);
import { bindEntidadHooks, selectEntidadByNombre, clearEntidadSelection, createEntidadCard, focusUnidad, frameEntidadSel, hideEntidades, paintCountryFill, loadEntidadesLayer, revealEntidades, setEntidadesCountry, setEntidadesView } from './map-entidades.js';
import { createOutlineGlow } from './map-glow.js';
import { trackPointer, touchDebug, bridgeTouch } from './map-touch.js';
import { setProteccionSelected } from './map-proteccion.js';
import { setCompetenciaView } from './map-competencia.js';
import { createCountryPicker } from './map-countries.js';
import { getJson } from './assets.js';
import { mapPaint, fogFor, bindMapTheme, applyMapTheme, setClassicBase } from './map-theme.js';
import { token as themeToken, tokenList } from './theme-tokens.js';   // alias: openGlobe ya usa "token" (el de Mapbox)

// luces y ajustes de color de Simi: stage-look.js (los comparten la grabacion del video, el horneado y la vista previa)

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  setupStageRenderer(renderer);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0, 0.75, 3.2);
  camera.lookAt(0, 0.45, 0);
  addStageLights(scene);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // en pantallas verticales se abre el campo de vision para que la carita ocupe lo mismo respecto al lado menor
    camera.fov = camera.aspect >= 1 ? 35 : 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17.5)) / camera.aspect) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  // circulo (px) que ocupa la carita en pantalla: centro del grupo y un radio en el mundo proyectado
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const faceCircle = (root, worldR = 0.42) => {
    root.updateWorldMatrix(true, false);
    _a.setFromMatrixPosition(root.matrixWorld);
    _b.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(worldR * root.scale.x).add(_a);
    _a.project(camera); _b.project(camera);
    const x = (_a.x + 1) / 2 * innerWidth, y = (1 - _a.y) / 2 * innerHeight;
    return { x, y, r: Math.hypot((_b.x - _a.x) / 2 * innerWidth, (_b.y - _a.y) / 2 * innerHeight) };
  };
  const ndc = (e) => ({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 });
  return { THREE, renderer, scene, camera, ndc, faceCircle };
}

/** Panel de la mitad derecha (o inferior en vertical) donde se apilan las ventanas de chat, datos y resumen. */
export function getPane() {
  let p = document.getElementById('pane');
  if (!p) { p = document.createElement('div'); p.id = 'pane'; document.body.appendChild(p); }
  return p;
}

let toastTimer = 0;
export function toast(html, ms = 6000) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const MAPBOX = 'https://unpkg.com/mapbox-gl@3.9.0/dist/';
const loadOnce = (el) => new Promise((ok, fail) => { el.onload = ok; el.onerror = () => fail(new Error('no se pudo cargar ' + (el.src || el.href))); document.head.appendChild(el); });
let globe = null, mapInstance = null, onGlobeClose = null, globeActive = false;   // globeActive: el usuario lo abrio y aun no lo cierra (aunque siga cargando)
let entCard = null;   // la ficha del globo: al abrir o cerrar el globo sus iconos de vista se encienden o se paran
export const globeOpen = () => globeActive;

const MEXICO_CENTER = [-102.5, 23.6];
let FOCUS_COUNTRY = { iso: 'MX', name: 'México', bounds: [[-117.2, 14.4], [-86.6, 32.8]] };
const focusFilter = () => ['all', COUNTRY_WORLDVIEW, ['==', ['get', 'iso_3166_1'], FOCUS_COUNTRY.iso]];
const outlineUrl = () => '/map/outline-' + FOCUS_COUNTRY.iso.toLowerCase() + '.json';
const INTRO_START = { center: [-128, 16], zoom: 0.35, bearing: -14 };
const mexicoZoom = () => Math.min(3.15, Math.max(1.85, Math.log2(Math.min(innerWidth, innerHeight) / 400) + 2.05));

/** Países (vector Mapbox), sin capa satélite/raster */
const COUNTRY_WORLDVIEW = [
  'all',
  ['==', ['get', 'disputed'], 'false'],
  ['any', ['==', 'all', ['get', 'worldview']], ['in', 'US', ['get', 'worldview']]],
];

// clases de via de mapbox-streets-v8 por jerarquia (colores: roads-* en map-theme.js)
const HIGHWAY_CLASSES = ['motorway', 'trunk', 'motorway_link', 'trunk_link'];
const MAIN_CLASSES = ['primary', 'secondary', 'primary_link', 'secondary_link'];
const STREET_CLASSES = ['tertiary', 'tertiary_link', 'street', 'street_limited', 'service'];
const ROAD_CLASSES = [...HIGHWAY_CLASSES, ...MAIN_CLASSES, ...STREET_CLASSES];
// grosor (px) por clase en cada zoom, creciendo como en un mapa de calles: delgadas lejos, anchas al llegar a la unidad
const ROAD_WIDTHS = {
  5: { highway: 0.7, main: 0.4, street: 0.2 },
  10: { highway: 2, main: 1.3, street: 0.4 },
  13: { highway: 5, main: 3.6, street: 1.9 },
  16: { highway: 12, main: 10, street: 6.5 },
  18: { highway: 24, main: 19, street: 13 },
};
/** line-width por zoom y clase; extra suma px a todas (el borde de las vias es la via mas ancha). */
function roadWidth(extra) {
  const byClass = (w) => ['match', ['get', 'class'], HIGHWAY_CLASSES, w.highway + extra, MAIN_CLASSES, w.main + extra, w.street + extra];
  return ['interpolate', ['exponential', 1.5], ['zoom'], ...Object.entries(ROAD_WIDTHS).flatMap(([z, w]) => [Number(z), byClass(w)])];
}

const GLOBE_COUNTRY_STYLE = {
  version: 8,
  glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
  // iconos de los lugares de interes (poi-labels)
  sprite: 'mapbox://sprites/mapbox/streets-v12',
  sources: {
    countries: { type: 'vector', url: 'mapbox://mapbox.country-boundaries-v1' },
    streets: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' },
    // terreno plano (sin elevación 3D): cobertura vegetal y relieve en polígonos de luz y sombra
    'simi-terreno': { type: 'vector', url: 'mapbox://mapbox.mapbox-terrain-v2' },
    // satélite por la API de teselas de estilo: la de teselas raster (mapbox://mapbox.satellite) responde 429 con este
    // token. La URL lleva el token, así que se completa en globeStyle() cuando ya se conoce
    'simi-satelite': { type: 'raster', tiles: [], tileSize: 512, maxzoom: 20, attribution: '© Mapbox © Maxar' },
  },
  layers: [
    // los colores (fondo = mar, tierra, terreno, calles, etiquetas) los pone globeStyle() con mapPaint() de map-theme.js
    { id: 'background', type: 'background', paint: {} },
    {
      id: 'countries-fill',
      type: 'fill',
      source: 'countries',
      'source-layer': 'country_boundaries',
      filter: COUNTRY_WORLDVIEW,
      paint: { 'fill-opacity': 0.92 },
    },
    // Fondos del mapa, sobre el relleno de países y bajo calles, estados y unidades. El botón "Terreno" de la ficha
    // alterna entre ellos (TERRENO_MODES): solo se ven las capas del modo activo.
    // Satélite: foto real
    { id: 'terreno-satelite', type: 'raster', source: 'simi-satelite', layout: { visibility: 'none' } },
    // Colores: cobertura del suelo por tipo, sin relieve
    {
      id: 'terreno-colores',
      type: 'fill',
      source: 'simi-terreno',
      'source-layer': 'landcover',
      layout: { visibility: 'none' },
      paint: {
        'fill-opacity': 0.7,
        'fill-antialias': false,
      },
    },
    {
      id: 'terreno-colores-parques',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      minzoom: 7,
      filter: ['match', ['get', 'class'], ['park', 'wood', 'grass', 'scrub', 'pitch'], true, false],
      layout: { visibility: 'none' },
      paint: { 'fill-opacity': 0.7 },
    },
    // Clásico: los colores de un mapa de calles clásico (mar celeste, tierra crema y vegetación verde clara), sin relieve
    {
      id: 'classic-cover',
      type: 'fill',
      source: 'simi-terreno',
      'source-layer': 'landcover',
      layout: { visibility: 'none' },
      paint: { 'fill-opacity': 1, 'fill-antialias': false },
    },
    {
      id: 'classic-parques',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      minzoom: 7,
      filter: ['match', ['get', 'class'], ['park', 'wood', 'grass', 'scrub', 'pitch'], true, false],
      layout: { visibility: 'none' },
      paint: { 'fill-opacity': 1 },
    },
    // Terreno: vegetación y relieve en un tono plano de la paleta
    {
      id: 'terreno-vegetacion',
      type: 'fill',
      source: 'simi-terreno',
      'source-layer': 'landcover',
      paint: {
        'fill-opacity': 0.6,
        'fill-antialias': false,   // sin costuras entre polígonos vecinos
      },
    },
    {
      id: 'terreno-parques',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landuse',
      minzoom: 7,
      filter: ['match', ['get', 'class'], ['park', 'wood', 'grass', 'scrub', 'pitch'], true, false],
      paint: { 'fill-opacity': 0.6 },
    },
    {
      id: 'terreno-relieve',
      type: 'fill',
      source: 'simi-terreno',
      'source-layer': 'hillshade',
      paint: {
        'fill-opacity': 0.3,
        'fill-antialias': false,
      },
    },
    {
      id: 'countries-outline',
      type: 'line',
      source: 'countries',
      'source-layer': 'country_boundaries',
      filter: COUNTRY_WORLDVIEW,
      paint: { 'line-width': 1 },
    },
    // Calles al estilo de un mapa de calles: agua local, edificios, borde de las vias y vias por jerarquia (autopistas,
    // avenidas, calles), cada una con su grosor por zoom. Nacen invisibles: setStreet() de map-entidades.js las revela al acercarse.
    {
      id: 'water-local',
      type: 'fill',
      source: 'streets',
      'source-layer': 'water',
      minzoom: 8,
      paint: { 'fill-opacity': 0 },
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'streets',
      'source-layer': 'building',
      minzoom: 13,
      filter: ['all', ['!=', ['get', 'type'], 'building:part'], ['==', ['get', 'underground'], 'false']],
      paint: { 'fill-opacity': 0 },
    },
    // vias de tren, tren ligero y metro en superficie: linea delgada bajo las calles
    {
      id: 'rail-lines',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 11,
      filter: ['match', ['get', 'class'], ['major_rail', 'minor_rail'], true, false],
      paint: {
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 2],
        'line-dasharray': [3, 2],
        'line-opacity': 0,
      },
    },
    {
      id: 'roads-casing',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 12,
      filter: ['match', ['get', 'class'], ROAD_CLASSES, true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': roadWidth(2.4), 'line-opacity': 0 },
    },
    {
      id: 'roads-street',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 9,
      filter: ['match', ['get', 'class'], STREET_CLASSES, true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': roadWidth(0), 'line-opacity': 0 },
    },
    {
      id: 'roads-main',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 4,
      filter: ['match', ['get', 'class'], MAIN_CLASSES, true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': roadWidth(0), 'line-opacity': 0 },
    },
    {
      id: 'roads-highway',
      type: 'line',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 4,
      filter: ['match', ['get', 'class'], HIGHWAY_CLASSES, true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': roadWidth(0), 'line-opacity': 0 },
    },
    {
      id: 'road-names',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'road',
      minzoom: 12,
      filter: ['all', ['has', 'name'], ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'street'], true, false]],
      layout: {
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name'], ['get', 'ref']],
        'symbol-placement': 'line',
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 12.5, 16, 17],
        'text-max-angle': 28,
      },
      paint: { 'text-halo-width': 2, 'text-halo-blur': 0.3, 'text-opacity': 0 },
    },
    // transporte: estaciones de metro, tren, tren ligero, teleferico y transbordador con el logo de su red cuando el sprite lo
    // tiene (mexico-city-metro...); paradas de autobus solo muy de cerca. Sin accesos (entrance) ni bicicletas
    {
      id: 'transit-stops',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'transit_stop_label',
      minzoom: 12,
      filter: ['all',
        ['!=', ['get', 'stop_type'], 'entrance'],
        ['match', ['get', 'mode'],
          ['metro_rail', 'light_rail', 'rail', 'tram', 'monorail', 'funicular', 'cable_car', 'ferry'], true,
          'bus', ['>=', ['zoom'], 16],
          false],
      ],
      layout: {
        'icon-image': ['coalesce', ['image', ['get', 'network']], ['image', ['get', 'maki']], ['image', 'rail']],
        'icon-size': ['match', ['get', 'mode'], 'bus', 0.8, 1],
        // las capas de pines y etiquetas de encima se colocan primero y las taparian: el icono de estacion siempre se ve
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['step', ['zoom'], '', 13, ['coalesce', ['get', 'name_es'], ['get', 'name']]],
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 18, 13],
        'text-anchor': 'top',
        'text-offset': [0, 0.9],
        'text-max-width': 8,
        'text-optional': true,
        'symbol-sort-key': ['match', ['get', 'mode'], 'bus', 10, 0],
      },
      paint: { 'text-halo-width': 1.4, 'icon-opacity': 0, 'text-opacity': 0 },
    },
    // lugares de interes: icono del sprite de Mapbox y nombre del color de su categoria (POI_GROUPS); los mas relevantes primero
    {
      id: 'poi-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'poi_label',
      minzoom: 13,
      filter: ['<=', ['get', 'filterrank'], ['step', ['zoom'], 1, 14, 2, 15, 3, 16, 4, 17, 5]],
      layout: {
        'icon-image': ['coalesce', ['image', ['get', 'maki']], ['image', 'marker']],
        'icon-size': 0.9,
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 18, 13],
        'text-anchor': 'top',
        'text-offset': [0, 0.85],
        'text-max-width': 8,
        'symbol-sort-key': ['get', 'filterrank'],
      },
      paint: { 'text-halo-width': 1.4, 'icon-opacity': 0, 'text-opacity': 0 },
    },
    {
      id: 'focus-fill',
      type: 'fill',
      source: 'countries',
      'source-layer': 'country_boundaries',
      filter: focusFilter(),
      // fill-color: la colorimetría del país (paintCountryFill); al nacer, el gris "sin dato" que pone globeStyle()
      paint: { 'fill-opacity': 0, 'fill-opacity-transition': { duration: 0 } },
    },
    {
      id: 'focus-line',
      type: 'line',
      source: 'countries',
      'source-layer': 'country_boundaries',
      filter: focusFilter(),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-width': 0, 'line-opacity': 0,
        'line-width-transition': { duration: 0 }, 'line-opacity-transition': { duration: 0 },
      },
    },
    {
      id: 'country-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'place_label',
      filter: ['==', ['get', 'class'], 'country'],
      layout: {
        visibility: 'none',   // solo se ven las labels de región: las de país se encimaban con ellas
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-transform': 'uppercase',
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 4, 13],
      },
      paint: { 'text-halo-width': 1.4 },
    },
    // Fondo "Clásico" sin vistas encima: fronteras (país continua, estado punteada), nombres de países, estados, ciudades y mares,
    // como un mapa de calles clásico. Nacen ocultas; applyClassicLabels() las muestra según el fondo y las vistas
    {
      id: 'classic-admin-states',
      type: 'line',
      source: 'streets',
      'source-layer': 'admin',
      minzoom: 3,
      filter: ['all', ['==', ['get', 'admin_level'], 1], ['==', ['get', 'maritime'], 'false']],
      layout: { visibility: 'none', 'line-join': 'round' },
      paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 8, 1.2], 'line-dasharray': [2, 2] },
    },
    {
      id: 'classic-admin-countries',
      type: 'line',
      source: 'streets',
      'source-layer': 'admin',
      filter: ['all', ['==', ['get', 'admin_level'], 0], ['==', ['get', 'maritime'], 'false'], ['==', ['get', 'disputed'], 'false']],
      layout: { visibility: 'none', 'line-join': 'round' },
      paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 1.8] },
    },
    {
      id: 'classic-water-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'natural_label',
      filter: ['match', ['get', 'class'], ['ocean', 'sea', 'bay'], true, false],
      layout: {
        visibility: 'none',
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-font': ['DIN Pro Italic', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10, 8, 13],
        'text-max-width': 7,
      },
      paint: {},
    },
    {
      id: 'classic-city-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'place_label',
      filter: ['all', ['==', ['get', 'class'], 'settlement'], ['<=', ['get', 'symbolrank'], ['step', ['zoom'], 9, 5, 11, 6, 13, 8, 16]]],
      layout: {
        visibility: 'none',
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, ['step', ['get', 'symbolrank'], 13, 7, 11, 10, 10], 10, ['step', ['get', 'symbolrank'], 17, 7, 15, 10, 13]],
        'icon-image': ['step', ['zoom'], 'dot-11', 9, ''],
        'icon-size': 0.7,
        'text-anchor': ['step', ['zoom'], 'left', 9, 'center'],
        'text-offset': ['step', ['zoom'], ['literal', [0.5, 0]], 9, ['literal', [0, 0]]],
        'text-max-width': 8,
        'symbol-sort-key': ['get', 'symbolrank'],
      },
      paint: { 'text-halo-width': 1.3 },
    },
    {
      id: 'classic-state-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'place_label',
      minzoom: 3.5,
      maxzoom: 9,
      filter: ['==', ['get', 'class'], 'state'],
      layout: {
        visibility: 'none',
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.15,
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 8, 13],
        'text-max-width': 7,
      },
      paint: { 'text-halo-width': 1.2 },
    },
    {
      id: 'classic-country-labels',
      type: 'symbol',
      source: 'streets',
      'source-layer': 'place_label',
      maxzoom: 8,
      filter: ['==', ['get', 'class'], 'country'],
      layout: {
        visibility: 'none',
        'text-field': ['coalesce', ['get', 'name_es'], ['get', 'name']],
        'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 12, 5, 22],
        'text-max-width': 6,
      },
      paint: { 'text-halo-width': 1.6 },
    },
  ],
};

// selector de vistas de la ficha (unidades, países, estados, competencia): estado vivo; sobrevive a cerrar y reabrir el globo.
// Países y Estados son interruptores independientes, los dos encendidos de inicio. Competencia es independiente y nace apagada
const views = { unidades: true, paises: true, estados: true, competencia: false };

/** Países: interruptor simple. Apagado, se ocultan solo las capas que integramos sobre el país enfocado (relleno con su
 *  colorimetría, contorno, nombre y brillo SVG). El trazado base del globo (countries-fill, countries-outline, country-labels,
 *  del estilo) no se toca: el globo se sigue viendo. */
function setPaisesView(map, on) {
  map.__paisesOn = !!on;   // pais-label se añade después (map-entidades.js) y lee este estado al nacer
  for (const id of ['focus-fill', 'focus-line', 'pais-label']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
  globe?.classList.toggle('paises-off', !on);
}

// Fondo del mapa: el botón "Terreno" de la ficha pasa al siguiente con cada clic. Estado vivo, como las vistas.
const TERRENO_MODES = [
  { key: 'terreno', label: 'Terreno', layers: ['terreno-vegetacion', 'terreno-parques', 'terreno-relieve'] },
  { key: 'satelite', label: 'Satélite', layers: ['terreno-satelite'] },
  { key: 'colores', label: 'Colores', layers: ['terreno-colores', 'terreno-colores-parques'] },
  // colores de un mapa de calles clásico en mar, tierra, calles y textos (setClassicBase de map-theme.js)
  { key: 'clasico', label: 'Clásico', layers: ['classic-cover', 'classic-parques'], classic: true },
  { key: 'nada', label: 'Sin fondo', layers: [] },
];
let terrenoMode = 0;
let classicOn = false;   // paleta del fondo "Clásico" activa

/** Deja visibles solo las capas del fondo activo y lo refleja en el botón de la ficha. */
function applyTerreno(map) {
  const mode = TERRENO_MODES[terrenoMode];
  // la paleta del fondo "Clásico" cambia mar, tierra y calles: se repinta solo si cambió
  if (!!mode.classic !== classicOn) {
    classicOn = !!mode.classic;
    setClassicBase(classicOn);
    if (map) applyMapTheme(map);
  }
  for (const m of TERRENO_MODES) {
    for (const id of m.layers) if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', m === mode ? 'visible' : 'none');
  }
  // tono del fondo para el vidrio chico (tema "Vidrio líquido": los controles se aclaran u oscurecen según lo que tienen
  // detrás). Clásico es claro y Satélite oscuro en ambos modos; los demás siguen al modo de la interfaz
  globe?.setAttribute('data-map-tone', globeUseSatellite() || mode.key === 'satelite' ? 'dark' : mode.key === 'clasico' ? 'light' : 'auto');
  // con el estilo satélite antiguo (?mapSatellite=1) no existen estas capas: el botón no tendría efecto y se oculta
  applyClassicLabels(map);
  entCard?.setTerreno({ label: mode.label, on: mode.layers.length > 0, hidden: globeUseSatellite() });
}

// capas del fondo "Clásico" sin vistas: [id, se ven cuando...]. Fronteras y nombres de estados solo con Estados apagado y los
// de países solo con Países apagado (con la vista encendida ya los dibujan sus capas); ciudades, mares y fronteras de país siempre
const CLASSIC_LABELS = [
  ['classic-admin-countries', () => true],
  ['classic-admin-states', () => !views.estados],
  ['classic-water-labels', () => true],
  ['classic-city-labels', () => true],
  ['classic-state-labels', () => !views.estados],
  ['classic-country-labels', () => !views.paises],
];

/** Muestra las capas de nombres y fronteras del fondo "Clásico" que tocan con el fondo y las vistas actuales. */
function applyClassicLabels(map) {
  for (const [id, show] of CLASSIC_LABELS) {
    if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', classicOn && show() ? 'visible' : 'none');
  }
}

function setView(map, kind, on) {
  if (kind === 'unidades') setUnidadesView(map, on);
  else if (kind === 'estados') setEntidadesView(map, on, !views.paises);
  else if (kind === 'competencia') setCompetenciaView(map, on);
  else {
    setPaisesView(map, on);
    setEntidadesView(map, views.estados, !on);   // sin Países, los estados se ven desde el nivel país
  }
  applyClassicLabels(map);
}

/** Vuelve a aplicar las cuatro vistas: el estilo nuevo trae sus capas de país sin ocultar. */
function applyViews(map) {
  for (const kind of Object.keys(views)) setView(map, kind, views[kind]);
}

function onGlobeStyleReady(map) {
  map.setFog(fogFor());   // niebla y espacio del modo actual (sin estrellas en claro); también con el estilo satélite
  // estilo nuevo: el relleno del país nace con el gris "sin dato" y paintCountryFill debe volver a poner su colorimetría
  map.__focusColor = null;
  applyViews(map);
  applyTerreno(map);
  applyFocusCountry(map);
  introToCountry(map);
  loadGlobeGeoJson(map);
  loadEntidadesLayer(map).catch((e) => toast('Entidades: ' + (e.message || e), 8000));
  loadUnidadesLayer(map).catch((e) => toast('Unidades: ' + (e.message || e), 8000));
}

function globeStyle() {
  if (globeUseSatellite()) return 'mapbox://styles/mapbox/satellite-streets-v12';
  GLOBE_COUNTRY_STYLE.sources['simi-satelite'].tiles = [
    'https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/{z}/{x}/{y}?access_token=' + encodeURIComponent(mapboxgl.accessToken || ''),
  ];
  // colores del modo actual (cada setStyle arma el estilo de nuevo; los cambios en vivo los repinta map-theme.js)
  const paint = mapPaint();
  for (const layer of GLOBE_COUNTRY_STYLE.layers) Object.assign(layer.paint ||= {}, paint[layer.id]);
  GLOBE_COUNTRY_STYLE.layers.find((l) => l.id === 'focus-fill').paint['fill-color'] = themeToken('--data-band-none');
  return GLOBE_COUNTRY_STYLE;
}

// colores de las capas GeoJSON extra (map/manifest.json): datos, iguales en ambos modos
const MAP_PALETTE = () => tokenList('--data-geo-palette');

function globeUseSatellite() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('mapSatellite') === '1') return true;
    return localStorage.getItem('simi-map-satellite') === '1';
  } catch (e) { return false; }
}

function addGeoJsonToMap(map, sourceId, data, color) {
  if (map.getSource(sourceId)) return;
  map.addSource(sourceId, { type: 'geojson', data });
  map.addLayer({
    id: sourceId + '-fill',
    type: 'fill',
    source: sourceId,
    filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]],
    paint: { 'fill-color': color, 'fill-opacity': 0.32 },
  });
  map.addLayer({
    id: sourceId + '-line',
    type: 'line',
    source: sourceId,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']]],
    paint: { 'line-color': color, 'line-width': 2, 'line-opacity': 0.9 },
  });
  map.addLayer({
    id: sourceId + '-point',
    type: 'circle',
    source: sourceId,
    filter: ['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]],
    paint: { 'circle-radius': 5, 'circle-color': color, 'circle-stroke-width': 1, 'circle-stroke-color': themeToken('--data-geo-edge') },
  });
}

async function loadGlobeGeoJson(map) {
  let manifest;
  try { manifest = await getJson('/map/manifest.json'); } catch (e) { return; }
  const palette = MAP_PALETTE();
  const entries = Array.isArray(manifest?.files)
    ? manifest.files.map((f, i) => (typeof f === 'string' ? { url: f.startsWith('/') ? f : '/map/' + f, color: palette[i % palette.length] } : f))
    : [];
  for (let i = 0; i < entries.length; i++) {
    const { url, color = palette[i % palette.length] } = entries[i];
    if (!url) continue;
    try {
      const geo = await getJson(url);
      addGeoJsonToMap(map, 'simi-geo-' + i, geo, color);
    } catch (e) {
      toast('GeoJSON: no se pudo cargar ' + url, 7000);
    }
  }
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
let focusRaf = 0;
let countryGlow = null;

function focusCamera(map) {
  const pad = Math.round(Math.min(innerWidth, innerHeight) * 0.05);
  const cam = map.cameraForBounds(FOCUS_COUNTRY.bounds, { padding: { top: pad, bottom: pad, left: pad, right: pad } });
  if (!cam) return { center: MEXICO_CENTER, zoom: mexicoZoom() };
  // Un poco más lejos que el encuadre justo: México queda en unas 30–40 burbujas.
  return { ...cam, zoom: +(cam.zoom - 0.26).toFixed(2) };
}

/** Contorno, brillo y conteos del país enfocado. */
function applyFocusCountry(map) {
  for (const id of ['focus-fill', 'focus-line']) if (map.getLayer(id)) map.setFilter(id, focusFilter());
  // el nombre del país enfocado ya lo pinta 'pais-label' sobre su polígono: la etiqueta base de Mapbox no se repite
  if (map.getLayer('country-labels')) map.setFilter('country-labels', ['all', ['==', ['get', 'class'], 'country'], ['!=', ['coalesce', ['get', 'iso_3166_1'], ''], FOCUS_COUNTRY.iso]]);
  countryGlow?.load(outlineUrl());
  setUnidadesCountry(FOCUS_COUNTRY.iso);
  setEntidadesCountry(map, FOCUS_COUNTRY.iso, focusCamera(map).zoom);
}

function leaveEntidad(map) {
  if (!clearEntidadSelection(map)) return false;
  flyToCountry(map, FOCUS_COUNTRY);
  return true;
}

/** Selector de país: apaga el país actual, vuela al elegido y al llegar lo ilumina con sus unidades. */
function flyToCountry(map, country) {
  FOCUS_COUNTRY = country;
  countryPicker?.setActive(country.iso);   // al cambiar de país por voz o desde el buscador, el selector de abajo lo sigue
  cancelAnimationFrame(focusRaf);
  setFocusGlow(map, 0);
  countryGlow?.hide();
  hideUnidades(map);
  hideEntidades(map);
  applyFocusCountry(map);
  const cam = focusCamera(map);
  map.stop();
  if (reducedMotion()) {
    map.jumpTo({ ...cam, pitch: 0, bearing: 0 });
    lightCountry(map);
    return;
  }
  map.flyTo({ ...cam, pitch: 0, bearing: 0, duration: 2600, curve: 1.42, easing: easeInOutCubic, essential: true });
  map.once('moveend', () => { if (globeActive && FOCUS_COUNTRY === country) lightCountry(map); });
}

/** Elegido un valor del buscador (fila de sección, como en Digital Room). */
function pickResult(row) {
  if (!mapInstance) return;
  const { section, label, doc, field } = row;
  // un resultado de navegación (país, estado, municipio, unidad) reemplaza al filtro anterior del buscador
  if (['PAÍSES', 'ESTADOS', 'MUNICIPIOS', 'UNIDADES'].includes(section) && unidadesGrupoActivo()) {
    pinUnidadesGrupo(false);
    grupoBounds = null;
    setUnidadesGrupo(null);
  }
  if (section === 'PAÍSES') { flyToCountry(mapInstance, { iso: doc.iso, name: doc.pais, bounds: doc.bounds }); return; }
  if (section === 'ESTADOS') { selectEntidadByNombre(mapInstance, label); return; }
  if (section === 'MUNICIPIOS') {
    const m = municipioDe(label, doc.ent);
    if (!m) return;
    if (mapInstance.__munEnt === m.ent) { selectMunicipioCve(mapInstance, m.cve); return; }
    // el municipio es de otro estado: primero se elige su estado y después el municipio, cuando llega el encuadre
    selectEntidadByNombre(mapInstance, m.ent);
    setTimeout(() => selectMunicipioCve(mapInstance, m.cve), 1300);
    return;
  }
  if (section === 'UNIDADES') { focusUnidad(mapInstance, doc.props, doc.coords); return; }
  // DIRECCIONES, CIUDADES, CONTACTOS, RAZON SOCIAL: un filtro. Municipio y unidad son navegación y se apagan aquí mismo
  // (la ficha lo hace al pintar el grupo); quedan solo las unidades del filtro, encuadradas, y la ficha muestra sus totales.
  const want = String(label).trim().toLowerCase();
  const pick = (u) => String(u.properties[field] ?? '').trim().toLowerCase() === want && u.properties.pais === FOCUS_COUNTRY.iso;
  const units = unidadesDeGlobo().filter(pick);
  // el filtro parte de cero: se suelta lo que estuviera elegido antes (estado, municipio, unidad) y solo queda lo filtrado
  clearMunicipio(mapInstance);
  clearEntidadSelection(mapInstance);
  entCard?.showGrupo({ field, label, stats: statsDeUnidades(units) });
  setUnidadesGrupo(pick);
  pinUnidadesGrupo(!!globe && buscadorAbierto(globe));   // fijo mientras el buscador siga abierto (se suelta al cerrarlo)
  const pts = units.map((u) => u.geometry.coordinates);
  grupoBounds = pts.length ? [[Math.min(...pts.map((c) => c[0])), Math.min(...pts.map((c) => c[1]))], [Math.max(...pts.map((c) => c[0])), Math.max(...pts.map((c) => c[1]))]] : null;
  frameGrupo(mapInstance);
}

// ---- control del mapa desde fuera (voz y chat: voice-nlu.js) ----
// Las mismas acciones que el buscador y los botones de la ficha, con lo que falta para pedirlas sin tocar: esperar a que el globo
// termine de entrar, cambiar de país si lo pedido es de otro y mostrar la ficha (que con CARD_ON_TAP solo aparece al tocar).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** El globo terminó de entrar o de volar: país iluminado, estados cargados y la cámara quieta. */
const mapSettled = () => !!(globeActive && mapInstance && mapInstance.__entById?.size && mapInstance.__focusT >= 1 && !focusRaf && !mapInstance.isMoving());
async function whenMapSettled(timeout = 25000) {   // la primera vez incluye bajar Mapbox y la entrada del globo
  const t0 = performance.now();
  while (!mapSettled()) {
    if (!globeActive || performance.now() - t0 > timeout) return false;
    await sleep(120);
  }
  return true;
}
async function focusCountryIso(iso) {
  if (!iso || iso === FOCUS_COUNTRY.iso) return true;
  let countries;
  try { countries = await getJson('/map/paises.json'); } catch (e) { return false; }
  const c = countries.find((x) => x.iso === iso);
  if (!c || !mapInstance) return false;
  clearEntidadSelection(mapInstance);
  flyToCountry(mapInstance, c);
  await sleep(300);   // el vuelo ya empezó: settled no se cumple por error con la cámara aún quieta
  return whenMapSettled();
}
/** País de una fila del buscador ('' si no se sabe: se queda en el país actual). Los municipios son solo de México. */
function rowIso(row) {
  if (row.section === 'PAÍSES') return row.doc?.iso || '';
  if (row.section === 'MUNICIPIOS') return 'MX';
  // estados, unidades y filtros (contacto, razón social, ciudad…): el país del registro que los trajo. Un estado puede venir
  // del polígono (doc.iso) o de una unidad (doc.props.pais) según qué registro encontró primero el buscador
  return row.doc?.iso || row.doc?.props?.pais || '';
}
const GESTURE_MS = 60, FLING_MS = 600;
let gesturePending = null;   // destino del gesto del panel táctil mientras su animación corre
export const mapControl = {
  isOpen: () => globeActive,
  /** Espera a que el globo esté listo para recibir órdenes (false si se cerró o no llegó a tiempo). */
  ready: whenMapSettled,
  focusIso: () => FOCUS_COUNTRY.iso,
  /** Estado cuyos municipios se ven ahora ('' si ninguno): desempata nombres repetidos por voz ("Benito Juárez"). */
  focusEnt: () => mapInstance?.__munEnt || '',
  /** Elige una fila con la forma del buscador ({ section, label, doc, field }); cambia de país si hace falta. */
  async pick(row) {
    if (!(await whenMapSettled())) return false;
    const iso = rowIso(row);
    if (row.section === 'PAÍSES') {
      if (iso === FOCUS_COUNTRY.iso) mapControl.home(); else await focusCountryIso(iso);
      entCard?.reveal();
      return true;
    }
    if (iso && iso !== FOCUS_COUNTRY.iso && mapInstance) {
      // a otro país (la voz encontró lo dicho fuera del activo): se suelta la selección de aquí, como en el buscador
      if (unidadesGrupoActivo()) { pinUnidadesGrupo(false); grupoBounds = null; setUnidadesGrupo(null); }
      clearMunicipio(mapInstance);
      entCard?.hide();
    }
    if (!(await focusCountryIso(iso))) return false;
    const grupo =!['ESTADOS', 'MUNICIPIOS', 'UNIDADES'].includes(row.section);
    if (grupo) openSearch(row.label);   // antes de elegir: con el buscador abierto el filtro queda fijo
    else buscadorApi(globe)?.setPicked(row.label);
    pickResult(row);
    entCard?.reveal();
    return true;
  },
  /** Vuelve al país enfocado desde cualquier nivel (como "País" en la ruta de la ficha). */
  home() {
    if (!mapInstance) return;
    gesturePending = null;
    if (!unidadesGrupoFijo()) { grupoBounds = null; setUnidadesGrupo(null); }   // el filtro del buscador abierto se queda
    entCard?.hide();
    clearEntidadSelection(mapInstance);
    flyToCountry(mapInstance, FOCUS_COUNTRY);
  },
  zoom(dir) { gesturePending = null; mapInstance?.[dir > 0 ? 'zoomIn' : 'zoomOut']({ duration: reducedMotion() ? 0 : 600 }, { simiUser: true }); },
  /** Panel táctil, un solo movimiento: el contenido sigue al dedo (fx, fy: fracción del ancho del lienzo, ambos ejes por el ancho)
   *  y dz acerca (>0) o aleja alrededor del centro. Un único easeTo lleva desplazamiento y zoom; si llega otro mensaje con el
   *  anterior aún animándose, el delta se suma al destino pendiente (no a la cámara a medio camino), así no se pierde nada. */
  gesture(fx, fy, dz = 0) {
    if (!mapInstance || ![fx, fy, dz].every(Number.isFinite)) return;
    const m = mapInstance;
    const dur = reducedMotion() ? 0 : GESTURE_MS;
    const now = performance.now();
    if (!gesturePending || now > gesturePending.until) gesturePending = { center: m.getCenter(), zoom: m.getZoom(), until: 0 };
    const g = gesturePending;
    if (fx || fy) {
      const w = m.getCanvas().clientWidth * 0.5, pt = m.project(g.center);
      g.center = m.unproject([pt.x - fx * w, pt.y - fy * w]);
    }
    g.zoom = Math.min(m.getMaxZoom(), Math.max(m.getMinZoom(), g.zoom + dz));
    g.until = now + dur;
    m.easeTo({ center: g.center, zoom: g.zoom, duration: dur, easing: (t) => t }, { simiUser: true });
  },
  pan(fx, fy) { mapControl.gesture(fx, fy, 0); },
  zoomBy(dz) { mapControl.gesture(0, 0, dz); },
  /** Panel táctil: inercia al soltar el dedo; vx, vy en anchos de panel por segundo. Nada con movimiento reducido. */
  fling(vx, vy) {
    if (!mapInstance || reducedMotion()) return;
    gesturePending = null;   // un gesto que llegue a los 60 ms parte de la cámara real, no de un destino viejo
    const w = mapInstance.getCanvas().clientWidth * 0.5;
    const k = FLING_MS / 3000;   // ease-out cúbico: arranca a 3·D/T, así la velocidad al soltar es continua
    mapInstance.panBy([-vx * k * w, -vy * k * w], { duration: FLING_MS, easing: easeOutCubic }, { simiUser: true });
  },
  /** Regresar un nivel, como "Volver un nivel" de la ficha; a nivel país no hace nada. */
  back() {
    if (!mapInstance || !entCard) return;
    if (entCard.leaveUnit() || entCard.leaveMunicipio() || entCard.leaveGrupo()) return;
    if (mapInstance.__entSelected) leaveEntidad(mapInstance);   // leaveEntidad a nivel país solo oculta la ficha: se evita
  },
  frame() {
    if (!mapInstance) return;
    gesturePending = null;
    if (frameGrupo(mapInstance) || frameMunicipio(mapInstance) || frameEntidadSel(mapInstance)) return;
    mapInstance.stop();
    mapInstance.flyTo({ ...focusCamera(mapInstance), pitch: 0, bearing: 0, duration: reducedMotion() ? 0 : 1200, essential: true });
  },
  revealCard() { entCard?.reveal(); },
  /** Vista activa del menú superior: 'ventas' o 'exe' (control remoto, remote-bridge.js). */
  mode: () => (exeSaved ? 'exe' : 'ventas'),
  /** Cambia a Ventas o ExE como la pestaña del menú superior (no hace nada si ya está en esa vista). */
  async setMode(kind) {
    if (kind === mapControl.mode()) return;
    const tab = globe?.querySelector('.globe-modes .exe-tab');
    if (tab) await toggleExe(tab);
    // toggleExe no lanza (sin mapa sale callado; un fallo queda en un toast): se comprueba que la vista sí cambió
    if (mapControl.mode() !== kind) throw new Error(kind === 'exe' ? 'No se pudo cambiar a ExE.' : 'No se pudo volver a Ventas.');
  },
  /** Modo reposo (el botón de apagar del celular): sin menús ni ficha; la leyenda de cumplimiento plegada, velo de noche y el globo lejano girando. */
  sleep: setReposo,
  isAsleep: () => asleep,
  /** Abre el buscador del mapa (el mismo de la lupa de la ficha); el resultado elegido muestra su ficha. */
  search() { openSearch(); },
  /** Cierra el buscador (y con él su filtro). false si no estaba abierto. */
  closeSearch() {
    if (!globe || !buscadorAbierto(globe)) return false;
    closeBuscador(globe);
    return true;
  },
};

// ---- buscador del mapa: su filtro vive lo que vive el buscador ----
// Un resultado de otro país (p. ej. un contacto de México con Colombia en pantalla): se suelta lo elegido (filtro anterior,
// estado, municipio, ficha), se vuela a su país y al llegar se aplica el resultado (estado, municipio, unidad o filtro de
// razón social / contacto / ciudad con sus unidades). Antes se aplicaba sobre el país activo y el filtro quedaba vacío.
let pickSeq = 0;
async function pickFromBuscador(row) {
  const mine = ++pickSeq;   // si se elige otro resultado mientras vuela, gana el último
  const iso = rowIso(row);
  if (row.section !== 'PAÍSES' && iso && iso !== FOCUS_COUNTRY.iso && mapInstance) {
    if (unidadesGrupoActivo()) { pinUnidadesGrupo(false); grupoBounds = null; setUnidadesGrupo(null); }
    clearMunicipio(mapInstance);
    entCard?.hide();
    if (!(await focusCountryIso(iso)) || mine !== pickSeq) return;
  }
  pickResult(row);
  entCard?.reveal();
}
/** Abre el buscador (o, si ya está, enfoca su campo). picked: abrirlo mostrando ese valor ya elegido (orden de voz). */
function openSearch(picked) {
  if (!globe) return;
  const api = buscadorApi(globe);
  if (api) { if (picked) api.setPicked(picked); else api.focus(); return; }
  openBuscador(globe, pickFromBuscador, onBuscadorClosed, { picked });
  setLupa(true);
}
/** Cerrar el buscador (X, Escape, por voz, la lupa) quita su filtro: vuelven las unidades del estado o del país. */
function onBuscadorClosed() {
  setLupa(false);
  pinUnidadesGrupo(false);
  if (!unidadesGrupoActivo()) return;
  if (entCard?.isGrupo()) entCard.leaveGrupo();   // vuelve a la ficha del estado o país y encuadra (onGrupoLeave)
  else {
    grupoBounds = null;
    setUnidadesGrupo(null);
    if (mapInstance && !frameEntidadSel(mapInstance)) flyToCountry(mapInstance, FOCUS_COUNTRY);
  }
}

let grupoBounds = null;   // caja de las unidades del filtro activo (para encuadrar y para volver de una unidad)
/** Encuadra las unidades del filtro del buscador. Devuelve false si no hay filtro. */
function frameGrupo(map) {
  if (!unidadesGrupoActivo()) grupoBounds = null;   // elegir estado, municipio o país ya quitó el filtro: su caja no vale
  if (!grupoBounds) return false;
  map.fitBounds(grupoBounds, { padding: 80, maxZoom: 15, duration: reducedMotion() ? 0 : 1200, pitch: 0, bearing: 0, essential: true });
  return true;
}

let countryPicker = null;
async function addCountryPicker(map) {
  let countries;
  try { countries = await getJson('/map/paises.json'); } catch (e) { return; }
  if (!Array.isArray(countries) || !countries.length || !globe) return;
  const first = countries.find((c) => c.iso === FOCUS_COUNTRY.iso);
  if (first) FOCUS_COUNTRY = first;
  const picker = createCountryPicker(countries, (c) => flyToCountry(map, c));
  countryPicker = picker;
  picker.setActive(FOCUS_COUNTRY.iso);
  globe.appendChild(picker.el);
}

/** t: 0 apagado … 1 encendido */
function setFocusGlow(map, t) {
  if (!map.getLayer('focus-line')) return;
  map.__focusT = t;
  paintCountryFill(map);
  map.setPaintProperty('focus-line', 'line-opacity', 0.95 * t);
  map.setPaintProperty('focus-line', 'line-width', 0.4 + 1.1 * t);
}

// Alejar tiene un tope: el globo nunca ocupa menos de GLOBE_MIN_FILL del lado corto de la pantalla. Sin tope, mapbox deja
// llegar a zoom -2 (un globo de ~50 px) y a esa escala sus cálculos dan coordenadas NaN ("Invalid LngLat object").
// La entrada (el globo pequeño que gira) va antes del tope: se fija al llegar al país y se recalcula al cambiar la ventana.
const GLOBE_MIN_FILL = 0.9;
const ZOOM_FLOOR = -2;   // el mínimo de mapbox, durante la entrada

/** Diámetro en px del globo a un zoom (mismo centro), con una copia de la cámara: el mapa no se mueve. */
function globeDiameterAt(map, zoom) {
  const t = map.transform.clone();
  t.zoom = zoom;
  const lng = map.getCenter().lng;
  t.center = new mapboxgl.LngLat(lng, 0);
  const a = t.locationPoint(new mapboxgl.LngLat(lng - 89.9, 0));
  const b = t.locationPoint(new mapboxgl.LngLat(lng + 89.9, 0));
  return Math.abs(b.x - a.x);
}

/** Zoom al que el globo llena `fill` del lado corto de la pantalla (búsqueda binaria sobre globeDiameterAt). */
function globeMinZoom(map, fill = GLOBE_MIN_FILL) {
  const el = map.getContainer();
  const target = fill * Math.min(el.clientWidth, el.clientHeight);
  let lo = ZOOM_FLOOR, hi = 6;
  try {
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const d = globeDiameterAt(map, mid);
      if (!Number.isFinite(d)) throw new Error('NaN');
      if (d < target) lo = mid; else hi = mid;
    }
    return hi;
  } catch (e) {
    // sin la cámara interna de mapbox: aproximación (diámetro del globo ~ 512·2^z / π)
    return Math.log2(target * Math.PI / 512);
  }
}

/** Pone el tope de alejar (y lo deja al día si cambia el tamaño de la ventana). */
function limitZoomOut(map) {
  map.setMinZoom(Math.max(ZOOM_FLOOR, globeMinZoom(map)));
  if (!map.__minZoomBound) {
    map.__minZoomBound = true;
    map.on('resize', () => { if (map.getMinZoom() > ZOOM_FLOOR) map.setMinZoom(Math.max(ZOOM_FLOOR, globeMinZoom(map))); });
  }
}

/** Enciende el contorno del país y, al terminar, deja aparecer las unidades. */
function lightCountry(map) {
  limitZoomOut(map);
  cancelAnimationFrame(focusRaf);
  const t0 = performance.now();
  const RISE = 1200;
  const frame = (now) => {
    if (!globeActive) { focusRaf = 0; return; }
    const k = Math.min(1, (now - t0) / RISE);
    setFocusGlow(map, easeOutCubic(k));
    focusRaf = k < 1 ? requestAnimationFrame(frame) : 0;
  };
  focusRaf = requestAnimationFrame(frame);
  countryGlow?.show(focusCamera(map).zoom);
  setTimeout(() => { if (globeActive) { revealEntidades(map); revealUnidades(map); } }, 350);
}

/** Entrada: el globo aparece pequeño, gira y se acerca hasta que el país llena la pantalla; al llegar se ilumina el contorno. */
function introToCountry(map) {
  cancelAnimationFrame(focusRaf);
  setFocusGlow(map, 0);
  countryGlow?.hide();
  hideUnidades(map);
  hideEntidades(map);
  const cam = focusCamera(map);
  map.stop();
  map.setMinZoom(ZOOM_FLOOR);   // la entrada arranca con el globo pequeño; el tope vuelve al llegar (lightCountry)
  if (reducedMotion()) {
    map.jumpTo({ ...cam, pitch: 0, bearing: 0 });
    limitZoomOut(map);
    setFocusGlow(map, 1);
    countryGlow?.show(cam.zoom);
    revealEntidades(map);
    revealUnidades(map);
    return;
  }
  map.jumpTo({ ...INTRO_START, pitch: 0 });
  map.flyTo({ ...cam, pitch: 0, bearing: 0, duration: 3000, curve: 1.2, easing: easeInOutCubic, essential: true });
  map.once('moveend', () => { if (globeActive) lightCountry(map); });
}

// ---- modo ExE diagnósticos (exe-mode.js): otro "mapa" sobre el mismo globo. Al entrar se apagan las vistas normales (y se
// recuerdan), se oculta su ficha, leyenda, buscador y selector de país; al salir todo vuelve como estaba. exe-mode.js se carga
// al primer clic en la pestaña, así el arranque normal no cambia.
const MX = { iso: 'MX', name: 'México', bounds: [[-117.2, 14.4], [-86.6, 32.8]] };
let exeSaved = null;   // vistas de antes de entrar a ExE (null: fuera de ExE)
let exeMod = null;
const exeHost = () => ({
  map: mapInstance,
  globe,
  inExe: () => !!exeSaved,
  enter() {
    if (exeSaved || !mapInstance) return;
    exeSaved = { ...views };
    if (buscadorAbierto(globe)) { closeBuscador(globe); setLupa(false); }
    entCard?.hide();
    clearEntidadSelection(mapInstance);
    for (const k of Object.keys(views)) { views[k] = false; setView(mapInstance, k, false); }
    globe.classList.add('exe-on');
    syncModes();
    if (FOCUS_COUNTRY.iso !== 'MX') flyToCountry(mapInstance, MX);
  },
  exit() {
    if (!exeSaved || !mapInstance) return;
    Object.assign(views, exeSaved);
    exeSaved = null;
    globe.classList.remove('exe-on');
    syncModes();
    applyViews(mapInstance);
    flyToCountry(mapInstance, FOCUS_COUNTRY);   // vuelve a encuadrar el país y enciende su ficha, estados y unidades
  },
  /** Encuadre del país (ExE vuelve aquí desde un estado). */
  frameCountry(opts = {}) {
    if (!mapInstance) return;
    mapInstance.flyTo({ ...focusCamera(mapInstance), pitch: 0, bearing: 0, duration: reducedMotion() || opts.instant ? 0 : 1300, essential: true });
  },
  toast,
});

/** Menu superior Ventas | ExE: marca la vista activa (ExE tambien se sale con Escape desde el pais). */
function syncModes() {
  const ventas = globe?.querySelector('.gm-ventas'), exe = globe?.querySelector('.globe-modes .exe-tab');
  if (!ventas || !exe) return;
  ventas.classList.toggle('on', !exeSaved); ventas.setAttribute('aria-pressed', String(!exeSaved));
  exe.classList.toggle('on', !!exeSaved); exe.setAttribute('aria-pressed', String(!!exeSaved));
}

async function toggleExe(tab) {
  if (!mapInstance) return;
  tab.classList.add('busy');
  try {
    exeMod = exeMod || await import('./exe-mode.js');
    await exeMod.toggleExeMode(exeHost());
  } catch (e) {
    toast('ExE: ' + (e.message || e), 8000);
  } finally {
    tab.classList.remove('busy');
  }
}

// ---- modo reposo (botón de apagar del celular): la pantalla grande queda como un protector. Fuera todos los menús y controles
// y la ficha (CSS: #globe.reposo y html.simi-reposo); solo la leyenda de % de cumplimiento, plegada, y un velo de noche. El globo se aleja hasta ocupar REPOSO_FILL del lado corto y
// gira despacio. Tocar la pantalla (o apagar de nuevo desde el celular) lo restaura. En ExE el reposo se superpone: la ficha
// de ExE se queda como está y al salir sigue en ExE. Los vuelos de aquí no llevan { simiUser } (no son gestos del usuario:
// no sueltan estado ni municipio) y el giro es un jumpTo del centro, que no dispara 'zoom' ni 'drag'.
const REPOSO_FILL = 0.6;       // el globo, ~60 % del lado corto
const REPOSO_SPIN_DEG_S = 3;   // giro, grados de longitud por segundo
const REPOSO_FLY_MS = 2200;
let asleep = false, sleepSeq = 0, sleepPend = 0, spinRaf = 0, wakeBound = false;

function stopSpin() { cancelAnimationFrame(spinRaf); spinRaf = 0; }
function startSpin(map) {
  stopSpin();
  let last = performance.now();
  const tick = (now) => {
    if (!asleep || !globeActive) { spinRaf = 0; return; }
    const dt = Math.min(100, now - last);
    last = now;
    const c = map.getCenter();
    // hacia el este (la Tierra gira así): el centro se corre al oeste
    map.jumpTo({ center: [((c.lng - REPOSO_SPIN_DEG_S * dt / 1000 + 540) % 360) - 180, c.lat] });
    spinRaf = requestAnimationFrame(tick);
  };
  spinRaf = requestAnimationFrame(tick);
}

/** El toque que despierta no debe llegar al mapa (elegir un estado, abrir el menú de mantener…): durante un instante se
 *  descartan los eventos que quedan de ese mismo toque. */
function swallowRestOfTouch() {
  const eat = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
  const evs = ['pointerup', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click'];
  for (const t of evs) addEventListener(t, eat, { capture: true, passive: false });
  setTimeout(() => { for (const t of evs) removeEventListener(t, eat, { capture: true }); }, 450);
}
function onWakeTouch(e) {
  if (!asleep || !globe?.contains(e.target)) return;
  e.stopImmediatePropagation();
  if (e.cancelable) e.preventDefault();
  swallowRestOfTouch();
  setReposo(false);
}

/** En reposo la leyenda de cumplimiento se pliega (título, franja de rangos y avance); al despertar vuelve como estaba. */
function plegarLeyendas(on) {
  for (const lg of globe?.querySelectorAll('.cump-legend') || []) {
    if (on) {
      if (!('reposoAbierta' in lg.dataset)) lg.dataset.reposoAbierta = lg.classList.contains('collapsed') ? '' : '1';
      lg.classList.add('collapsed');
    } else if ('reposoAbierta' in lg.dataset) {
      if (lg.dataset.reposoAbierta) lg.classList.remove('collapsed');
      delete lg.dataset.reposoAbierta;
    }
  }
}

/** Quita lo del reposo (clases, giro, escucha del toque) sin tocar la cámara. */
function clearReposo() {
  asleep = false;
  sleepSeq++;
  stopSpin();
  plegarLeyendas(false);
  globe?.classList.remove('reposo');
  document.documentElement.classList.remove('simi-reposo');
  if (wakeBound) { removeEventListener('pointerdown', onWakeTouch, true); wakeBound = false; }
}

async function setReposo(on) {
  on = !!on;
  if (!on) sleepPend++;   // un despertar (toque, Escape, celular) cancela un reposo que aún espera al mapa
  if (on === asleep) return;
  if (!on) {
    const map = mapInstance;
    clearReposo();
    if (!map || !globeActive) return;
    map.stop();
    // la cámara vuelve al país: flyToCountry apaga y enciende sus capas, y al llegar deja el tope de alejar (lightCountry)
    if (exeSaved) {
      map.flyTo({ ...focusCamera(map), pitch: 0, bearing: 0, duration: reducedMotion() ? 0 : 1300, essential: true });
      map.once('moveend', () => { if (globeActive) limitZoomOut(map); });
    } else flyToCountry(map, FOCUS_COUNTRY);
    return;
  }
  if (!globeActive) return;
  const pend = ++sleepPend;
  const ready = await whenMapSettled();
  if (pend !== sleepPend || !ready || asleep || !globeActive || !mapInstance || !globe) return;   // cambió mientras esperaba
  const map = mapInstance;
  const mine = ++sleepSeq;
  asleep = true;
  if (buscadorAbierto(globe)) { closeBuscador(globe); setLupa(false); }
  gesturePending = null;
  if (!exeSaved) {
    // a nivel país con su ficha a la vista: se sueltan filtro, estado, municipio y unidad
    if (!unidadesGrupoFijo()) { grupoBounds = null; setUnidadesGrupo(null); }
    entCard?.hide();
    clearEntidadSelection(map);
    revealEntidades(map);
    entCard?.reveal();
  }
  plegarLeyendas(true);
  globe.classList.add('reposo');
  document.documentElement.classList.add('simi-reposo');
  addEventListener('pointerdown', onWakeTouch, true);
  wakeBound = true;
  map.stop();
  map.setMinZoom(ZOOM_FLOOR);   // el tope de alejar baja mientras dura el reposo; al salir lo devuelve lightCountry
  const to = { center: [map.getCenter().lng, 15], zoom: globeMinZoom(map, REPOSO_FILL), pitch: 0, bearing: 0 };
  if (reducedMotion()) {
    map.jumpTo(to);
    map.__userMoved = false;   // el salto cambia el zoom sin animar: 'zoom' lo marcaría como gesto del usuario y followZoom soltaría el nivel
    return;
  }   // movimiento reducido: sin vuelo y sin giro
  map.flyTo({ ...to, duration: REPOSO_FLY_MS, easing: easeInOutCubic, essential: true });
  map.once('moveend', () => { if (asleep && sleepSeq === mine) startSpin(map); });
}

/** Cierra el globo con fundido (el mapa queda cargado para reabrirlo al instante). */
export function closeGlobe() {
  if (!globeActive) return;
  globeActive = false;
  clearReposo();
  document.documentElement.classList.remove('globe-open');
  cancelAnimationFrame(focusRaf);
  focusRaf = 0;
  if (globe) globe.classList.remove('on');
  entCard?.sync();
  if (onGlobeClose) onGlobeClose();
}

/** Globo 3D de Mapbox a pantalla completa, sobre la misma página, enfocado en México. */
export async function openGlobe(onClose) {
  onGlobeClose = onClose || null;
  globeActive = true;
  // GPU: bajo el mapa (pantalla completa) el fondo del inicio seguia animado (orbes con blur de 70 px, estrellas, pedestal):
  // invisible pero repintando en cada cuadro, y cada repintado recalcula los vidrios con refraccion. ui.css lo pausa
  document.documentElement.classList.add('globe-open');
  if (globe) {
    globe.classList.add('on');
    entCard?.sync();
    if (mapInstance) {
      if (!globeUseSatellite() && !mapInstance.getSource('countries')) {
        mapInstance.setStyle(globeStyle());
        mapInstance.once('style.load', () => onGlobeStyleReady(mapInstance));
      } else introToCountry(mapInstance);
    }
    return;
  }
  try {
    const { token } = await (await fetch('/api/map-token')).json();
    if (!token) throw new Error('falta el token de Mapbox: ponlo como MAPBOX_TOKEN en el .env de la raíz (ver .env.example)');
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: MAPBOX + 'mapbox-gl.css' });
    await Promise.all([loadOnce(css), loadOnce(Object.assign(document.createElement('script'), { src: MAPBOX + 'mapbox-gl.js' }))]);
    globe = document.createElement('div');
    globe.id = 'globe';
    // la ficha nace oculta (CARD_ON_TAP de map-entidades.js) y con ella su botón de cerrar: mientras no se vea, este lo sustituye
    globe.innerHTML = '<div id="globeMap"></div><button type="button" class="globe-x" aria-label="Cerrar mapa" title="Cerrar mapa"><i class="ti ti-x" aria-hidden="true"></i></button>';
    globe.classList.add('card-hidden');
    globe.appendChild(createCumpLegend());
    // menu superior: cambia entre la vista inicial (Ventas: reporte de ventas) y las consultas ExE diagnosticos.
    // El boton de cerrar el mapa ya no flota aqui: va en la ficha de nivel pais (.ent-close, ver mas abajo)
    const modes = document.createElement('nav');
    modes.className = 'globe-modes';
    modes.setAttribute('aria-label', 'Vista del mapa');
    modes.innerHTML = `
      <button type="button" class="gm-ventas on" aria-pressed="true" title="Reporte de ventas"><i class="ti ti-chart-bar" aria-hidden="true"></i><span>Ventas</span></button>
      <button type="button" class="exe-tab" aria-pressed="false" title="Consultas ExE diagnósticos"><i class="ti ti-stethoscope" aria-hidden="true"></i><span>ExE</span></button>`;
    const exeTab = modes.querySelector('.exe-tab');
    exeTab.addEventListener('click', () => { if (!exeSaved) toggleExe(exeTab); });
    modes.querySelector('.gm-ventas').addEventListener('click', () => { if (exeSaved) toggleExe(exeTab); });
    globe.appendChild(modes);
    const card = createEntidadCard();
    entCard = card;
    globe.appendChild(card.el);
    bindUnidadHooks({ onSelect(p, c) { if (mapInstance) focusUnidad(mapInstance, p, c); } });
    bindMunicipioHooks({
      onSelect(stats) { card.showMunicipio(stats); },
      onClear() { if (!card.leaveMunicipio()) card.forgetMunicipio(); },
    });
    bindEntidadHooks({
      onLeave() { if (mapInstance) leaveEntidad(mapInstance); },
      // ruta de la ficha: "País" vuelve al país desde cualquier nivel en un clic (unidad, municipio, filtro y estado se sueltan)
      onHome() {
        if (!mapInstance) return;
        card.hide();
        clearEntidadSelection(mapInstance);
        flyToCountry(mapInstance, FOCUS_COUNTRY);
      },
      onFrameEstado() { if (mapInstance) frameEntidadSel(mapInstance); },
      onMunicipioLeave() { if (mapInstance) clearMunicipio(mapInstance); },
      // la flecha de la ficha de grupo (o cerrar la ficha): se quita el filtro y vuelven las unidades del estado o del país
      onGrupoLeave() {
        if (unidadesGrupoFijo()) return;   // el filtro del buscador abierto se queda hasta cerrar el buscador
        grupoBounds = null;
        setUnidadesGrupo(null);
        if (mapInstance && !frameEntidadSel(mapInstance)) flyToCountry(mapInstance, FOCUS_COUNTRY);
      },
      onSearch() {
        if (!globe) return;
        if (buscadorAbierto(globe)) { closeBuscador(globe); setLupa(false); return; }
        openSearch();
      },
      // botones de zoom y reencuadre (pantalla tactil: el pellizco no es la unica forma de acercar)
      // simiUser: el botón cuenta como gesto del usuario (alejar desde un municipio hasta el estado lo suelta, como la rueda)
      onZoom(dir) { mapInstance?.[dir > 0 ? 'zoomIn' : 'zoomOut']({ duration: reducedMotion() ? 0 : 450 }, { simiUser: true }); },
      onFrame() {
        if (!mapInstance) return;
        if (frameGrupo(mapInstance) || frameMunicipio(mapInstance) || frameEntidadSel(mapInstance)) return;
        // a nivel pais solo se recoloca la camara (sin apagar y volver a encender capas, como hace el vuelo de cambio de pais)
        mapInstance.stop();
        mapInstance.flyTo({ ...focusCamera(mapInstance), pitch: 0, bearing: 0, duration: reducedMotion() ? 0 : 1200, essential: true });
      },
      onTerreno() {
        if (globeUseSatellite()) return;
        terrenoMode = (terrenoMode + 1) % TERRENO_MODES.length;
        applyTerreno(mapInstance);
      },
      onView(kind, on) {
        views[kind] = on;
        if (!mapInstance) return;
        // con Unidades apagadas no puede quedar abierta una ficha de unidad sin su pin
        if (kind === 'unidades' && !on && card.isUnit()) card.leaveUnit();
        // Estados es solo visibilidad: apagarlo oculta polígonos, contorno y etiquetas (applyPaint con estadosOn en false) pero
        // no quita el estado elegido ni mueve la cámara; quien está a nivel de unidad o municipio se queda donde está
        setView(mapInstance, kind, on);
      },
      // al volver de un pin: se quita su radio y se vuelve al estado (o al país); al ocultar la ficha solo se quita el radio
      onUnitLeave(opts = {}) {
        if (!mapInstance) return;
        setProteccionSelected(mapInstance, '');
        // con un filtro del buscador se vuelve a sus unidades; con un municipio elegido, al municipio; si no, al estado o al país
        if (opts.fly !== false && !frameGrupo(mapInstance) && !frameMunicipio(mapInstance) && !frameEntidadSel(mapInstance)) flyToCountry(mapInstance, FOCUS_COUNTRY);
      },
    });
    document.body.appendChild(globe);
    trackPointer(globe);   // dedo o raton: las consultas al mapa y las inclinaciones lo miran (map-touch.js)
    touchDebug(globe, () => mapInstance);   // ?touchDebug=1: recuadro con los dedos, los toques y el zoom
    if (globeActive) requestAnimationFrame(() => { if (globe) { globe.classList.add('on'); entCard?.sync(); } });
    // cerrar el mapa: boton de la ficha de nivel pais (ventas o ExE); las fichas solo lo muestran en ese nivel
    globe.addEventListener('click', (e) => { if (e.target.closest?.('.ent-close, .globe-x')) closeGlobe(); });
    addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !globeActive) return;
      if (asleep) { setReposo(false); return; }   // en reposo, Escape solo despierta
      if (exeSaved) { exeMod?.exeEscape(); return; }   // en ExE, Escape sube un nivel (estado → país) y no cierra el globo
      if (!leaveEntidad(mapInstance)) closeGlobe();
    });
    mapboxgl.accessToken = token;
    mapInstance = new mapboxgl.Map({
      container: 'globeMap', style: globeStyle(), projection: 'globe',
      ...INTRO_START, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 },
      // toda la app asume el globo sin inclinar ni girar (cada vuelo repone pitch y bearing a 0): con dos dedos solo se hace zoom
      dragRotate: false, touchPitch: false, pitchWithRotate: false,
    });
    mapInstance.touchZoomRotate.disableRotation();
    // Mapbox 3.9 a veces lanza "feature index out of bounds" al buscar bajo el puntero justo mientras una fuente GeoJSON
    // cambia con setData (unidades, competencia, protección): el índice de la tesela vieja ya no cuadra con sus datos. Es un
    // error interno sin consecuencia (el siguiente movimiento encuentra bien), pero sale como "Uncaught" en consola. Los
    // eventos por capa (map.on('click', capa…)) y nuestras búsquedas pasan por este método: ese caso devuelve [] y sigue.
    const qrf = mapInstance.queryRenderedFeatures.bind(mapInstance);
    mapInstance.queryRenderedFeatures = (...args) => {
      try { return qrf(...args); } catch (e) {
        if (/feature index out of bounds/i.test(e?.message || '')) return [];
        throw e;
      }
    };
    // navegadores táctiles sin eventos touch* (solo pointer*): Mapbox no vería el pellizco; el puente se los traduce (map-touch.js)
    if (bridgeTouch(mapInstance.getCanvasContainer())) console.info('[simi-map] puente táctil: pointer → touch (el navegador no entrega touch*)');
    // con el dedo, el doble toque es un toque (map-touch.js): Mapbox no acerca con doble toque ni con toque y arrastre (en la
    // pantalla del proyecto los toques sueltos lo disparaban y el mapa se acercaba solo). Pellizco, botones y rueda siguen; el
    // doble clic del ratón también. (handlers es interno de Mapbox 3.9: si cambia, no se apaga nada)
    const taps = mapInstance.handlers?._handlersById;
    taps?.tapZoom?.disable?.();
    taps?.tapDragZoom?.disable?.();
    bindMapTheme(mapInstance);   // al cambiar de modo o tema: estilo propio, niebla y etiquetas (espera si el estilo aún carga)
    countryGlow = createOutlineGlow(mapInstance, outlineUrl());
    // el brillo del contorno sigue la colorimetría de cumplimiento del país enfocado (paintCountryFill la publica)
    mapInstance.on('paiscolor', (e) => countryGlow?.setColor(e.color));
    if (mapInstance.__focusColor) countryGlow.setColor(mapInstance.__focusColor);
    addCountryPicker(mapInstance);
    mapInstance.on('style.load', () => onGlobeStyleReady(mapInstance));
    mapInstance.on('error', (e) => toast('Mapa: ' + (e.error && e.error.message || 'error'), 8000));
  } catch (e) {
    globe?.remove(); globe = null; mapInstance = null;
    if (globeActive) { globeActive = false; if (onGlobeClose) onGlobeClose(); }
    toast('No se pudo abrir el mapa: ' + e.message, 9000);
  }
}
