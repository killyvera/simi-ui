// street-map.js: calles de la ficha a nivel unidad con el estilo Mapbox Standard (vias por jerarquia, edificios, parques y
// lugares de interes con icono), en dia o noche segun el modo y con agua y areas verdes de los tokens del globo.
// Es un mapa Mapbox sin interaccion debajo del mapa Leaflet de la ficha: sigue su centro y zoom al terminar cada movimiento.
import { token, onModeChange } from './theme-tokens.js';

const STYLE = 'mapbox://styles/mapbox/standard';

/** Ajustes del estilo Standard para el modo actual (--street-*: tokens.css). */
function basemapConfig() {
  return {
    lightPreset: token('--street-preset') || 'day',
    show3dObjects: false,
    showPointOfInterestLabels: true,
    showTransitLabels: true,
    showRoadLabels: true,
    showPlaceLabels: true,
    colorWater: token('--street-water'),
    colorGreenspace: token('--street-green'),
  };
}

/**
 * Mapbox mide su contenedor con getBoundingClientRect y divide entre la escala que lee del transform de los ancestros. La ficha
 * esta inclinada en 3D (matrix3d): esa lectura da una escala casi cero y el lienzo crece sin fin (millones de px), la pagina se
 * congela y se disparan miles de peticiones. Aqui se usa el tamano de maquetacion del contenedor, que no depende de transforms.
 */
let CardMap = null;
function cardMapClass() {
  CardMap ||= class extends window.mapboxgl.Map {
    _updateContainerDimensions() {
      const el = this._container;
      if (!el) return;
      this._containerWidth = el.clientWidth || 400;
      this._containerHeight = el.clientHeight || 300;
    }
  };
  return CardMap;
}

/** true si el mapa Mapbox se puede usar (libreria cargada, token y WebGL). Sin eso la ficha usa las teselas de OpenStreetMap. */
export function streetMapAvailable() {
  const gl = window.mapboxgl;
  return !!(gl && gl.accessToken && (!gl.supported || gl.supported()));
}

/**
 * Crea las calles dentro de host (contenedor del mapa Leaflet `map`), ocultas hasta show().
 * Devuelve { show, hide, whenReady(cb), destroy }. whenReady llama a cb cuando la vista actual termino de cargar.
 */
export function createStreetMap(map, host) {
  const el = document.createElement('div');
  el.className = 'rm-streets';
  el.hidden = true;
  host.prepend(el);

  let gl = null;
  let on = false;
  let waiting = null;   // cb esperando a que cargue la vista actual

  // Leaflet usa teselas de 256 px y Mapbox de 512: el mismo encuadre es un nivel de zoom menos en Mapbox.
  // null mientras Leaflet no tiene vista (la ficha aun no se encuadra): el mapa Mapbox se crea con la primera vista.
  const view = () => {
    if (!map._loaded) return null;
    const c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom() - 1 };
  };
  const sync = () => {
    const v = on && view();
    if (!v) return;
    if (!gl) create(v);
    else gl.jumpTo(v);
  };

  const settle = () => {
    if (!waiting || !gl || !gl.loaded() || !gl.areTilesLoaded()) return;
    const cb = waiting;
    waiting = null;
    cb();
  };

  const create = (v) => {
    const Map = cardMapClass();
    gl = new Map({
      container: el, style: STYLE, ...v, interactive: false, attributionControl: false,
      config: { basemap: basemapConfig() }, fadeDuration: 0,
    });
    gl.on('idle', settle);
    gl.on('style.load', () => { for (const [k, v] of Object.entries(basemapConfig())) gl.setConfigProperty('basemap', k, v); });
  };

  // solo al terminar cada movimiento: durante el vuelo la ficha esta oculta y cada cuadro pediria teselas de otro zoom
  map.on('moveend zoomend resize viewreset', sync);
  const offMode = onModeChange(() => {
    if (!gl || !gl.isStyleLoaded()) return;
    for (const [k, v] of Object.entries(basemapConfig())) gl.setConfigProperty('basemap', k, v);
  });

  return {
    show() {
      if (on) return;
      on = true;
      el.hidden = false;
      gl?.resize();
      sync();
    },
    hide() {
      on = false;
      waiting = null;
      el.hidden = true;
    },
    /** cb cuando las calles de la vista actual estan cargadas (de inmediato si ya lo estan). */
    whenReady(cb) {
      waiting = cb;
      if (gl && !gl.isMoving() && gl.loaded() && gl.areTilesLoaded()) settle();
      else gl?.once('idle', settle);
    },
    destroy() {
      offMode();
      map.off('moveend zoomend resize viewreset', sync);
      gl?.remove();
      el.remove();
    },
  };
}
