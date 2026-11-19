// report-map.js: mapa plano del país para la ficha (fondo) y la portada de Resumen. Sin teselas, salvo a nivel
// unidad (calles: street-map.js, o teselas de OpenStreetMap si no hay Mapbox). El mapa se dibuja a BIG veces el tamaño de la carta y su escala la anima CSS
// (ver .cty-mini en ui.css): así el zoom del fondo es suave y las formas se ven nítidas.
import { cumpColor } from './map-unidades.js';
import { createStreetMap, streetMapAvailable } from './street-map.js';
import { BIG, ENTITY_SHARE, FLY_MS, FADE_MS, PIN_AT, TILES, loadLeaflet, getJson, mainBounds, countryStyle, entityStyle, pinIcon } from './map-core.js';

/**
 * Dibuja el país dentro de host. Cada llamada reemplaza a la anterior.
 * focus: { entity: { eid, bounds: [[s, w], [n, e]], color } | null, unit: { lat, lon, color, ind } | null }
 * El control queda en host.__mapLive (focus y destroy). El host recibe "ready" (país) o "full" (estado/unidad)
 * cuando ya tiene su encuadre; la transición de opacidad la pone el CSS.
 */
export async function mountCountryMap(host, S, focus = null) {
  const token = host.__mapToken = (host.__mapToken || 0) + 1;
  // mismo país y mismo cumplimiento: el mapa ya existe, solo se reaplica el foco (sin recrear ni re-cargar nada)
  const key = `${S.iso}|${S.official.cumpl}`;
  if (host.__mapLive && host.__mapKey === key) { host.__mapLive.focus(focus, true); return; }

  let L, outline, ents;
  try {
    [L, outline, ents] = await Promise.all([
      loadLeaflet(),
      getJson(`/map/outline-${S.iso.toLowerCase()}.json`),
      getJson('/map/entidades.geojson'),
    ]);
  } catch (err) {
    console.error('[simi] mapa del país', err);
    if (token === host.__mapToken) host.innerHTML = '<p class="rm-msg">No se pudo cargar el mapa.</p>';
    return;
  }
  if (token !== host.__mapToken || !host.isConnected) return;

  // el mapa anterior se quita solo cuando el nuevo ya tiene datos: así no hay un cuadro en blanco
  host.__mapLive?.destroy();
  host.__mapLive = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = L.map(host, {
    zoomControl: false, attributionControl: false, zoomSnap: 0.05, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, maxZoom: 18,
  });

  // país: contorno fino y relleno con su color de colorimetría de cumplimiento
  const paisColor = cumpColor(S.official.cumpl);
  const rings = outline.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]));
  const shape = L.polygon(rings, { className: 'rm-outline', color: paisColor, weight: 0.6, fillColor: paisColor, fillOpacity: 0.85, interactive: false }).addTo(map);

  // estados: ocultos hasta que se elige uno; ese se pinta con su colorimetría
  const feats = ents.features.filter((f) => f.properties?.iso === S.iso);
  const entLayer = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    interactive: false,
    style: () => ({ className: 'rm-ent', weight: 0.45, opacity: 0, fillOpacity: 0 }),
  }).addTo(map);

  // unidad: calles con su crédito, y el icono de la unidad; solo en ese nivel. Con Mapbox, el estilo Standard (street-map.js);
  // sin Mapbox (sin token o sin WebGL), las teselas de OpenStreetMap
  const vector = streetMapAvailable() ? createStreetMap(map, host) : null;
  const streets = L.tileLayer(TILES, { className: 'rm-tiles', maxZoom: 18 });
  const credit = L.control.attribution({ prefix: false });
  if (vector) credit.addAttribution('&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> ');
  credit.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  const unitLayer = L.layerGroup().addTo(map);

  const dur = reduced ? 0 : FLY_MS / 1000;
  const frame = mainBounds(L, rings);
  const sized = () => host.clientWidth > 0 && host.clientHeight > 0;

  // centro del mapa para que el pin quede en PIN_AT de la caja, no en el centro donde tapa el texto
  const centerFor = (ll, z) => {
    const w = host.clientWidth, h = host.clientHeight;
    return map.unproject(map.project(ll, z).add(L.point((0.5 - PIN_AT[0]) * w, (0.5 - PIN_AT[1]) * h)), z);
  };
  // estado: su caja ocupa ENTITY_SHARE/BIG del mapa, centrada
  const entityPad = () => {
    const share = ENTITY_SHARE / BIG;
    return [host.clientWidth * (1 - share) / 2, host.clientHeight * (1 - share) / 2];
  };

  let current = null;
  let settleT = 0;
  let pinKey = '';           // unidad con pin: el pin cambia solo cuando cambia la unidad
  let revealSeq = 0;         // cada aplicación invalida las revelaciones pendientes de la anterior
  let streetsReady = false;  // calles cargadas para la vista actual (Leaflet avisa con 'load' al terminar)
  let pendingReveal = null;  // revelación esperando a las calles

  // las calles terminaron de cargar: si hay una revelación pendiente, se completa ahora
  streets.on('load', () => { streetsReady = true; pendingReveal?.(); });

  /**
   * Aplica un foco. Capas y clases quedan al día siempre (también con la ficha oculta). El fondo de estado o unidad
   * aparece solo cuando todo está listo: terminó el vuelo y, en nivel unidad, cargaron las calles. El pin se
   * agrega en ese mismo momento, nunca antes, así no se ve sobre un fondo sin textura.
   */
  let lastKind = null;
  const kindOf = (f) => (f?.unit ? 'unit' : f?.entity ? 'ent' : 'pais');

  /** Dibuja el foco con el fondo ya oculto: capas, pin y encuadre; el fondo aparece al tener todo listo. */
  const render = (f, instant, seq) => {
    const ent = f?.entity || null;
    const unit = f?.unit || null;
    const cls = ent || unit ? 'full' : 'ready';

    shape.setStyle(countryStyle(ent, unit));
    entLayer.setStyle((ft) => entityStyle(ft, ent, unit));

    const key = unit ? `${unit.lat},${unit.lon},${unit.ind}` : '';
    if (key !== pinKey) {
      pinKey = key;
      streetsReady = false;     // cambió la unidad o se salió: se esperan las calles de la nueva vista
      unitLayer.clearLayers();
    }
    if (unit) { if (vector) vector.show(); else streets.addTo(map); credit.addTo(map); }
    else { vector?.hide(); streets.remove(); credit.remove(); }
    host.classList.toggle('is-unit', !!unit);
    host.classList.toggle('is-entity', !!ent && !unit);

    if (!sized()) { pendingReveal = null; return; }   // oculta: el ResizeObserver encuadra al mostrarse

    map.invalidateSize();
    const animate = !instant && !reduced;
    if (unit) map.flyTo(centerFor([unit.lat, unit.lon], 16.1), 16.1, { duration: dur, animate });
    else if (ent) map.flyToBounds(L.latLngBounds(ent.bounds), { padding: entityPad(), duration: dur, animate });
    else map.flyToBounds(frame, { padding: [16, 16], duration: dur, animate });

    let flown = !animate;
    let vectorReady = false;   // calles de Mapbox cargadas en el encuadre final
    const reveal = () => {
      if (seq !== revealSeq || !flown) return;
      if (unit) {
        // esperamos las calles: no hay pin ni fondo todavía
        if (vector) {
          if (!vectorReady) { vector.whenReady(() => { vectorReady = true; reveal(); }); return; }
        } else if (!streetsReady) return;
        if (!unitLayer.getLayers().length) {
          // el pin del globo: icono SVG por propiedad ind (triángulo incluido), en su posición del geojson
          L.marker([unit.lat, unit.lon], {
            interactive: false,
            icon: pinIcon(L, unit),
          }).addTo(unitLayer);
        }
      }
      host.classList.add(cls);
      pendingReveal = null;
    };
    pendingReveal = reveal;
    if (flown) reveal();
    else settleT = setTimeout(() => { flown = true; reveal(); }, dur * 1000 + 80);
  };

  /**
   * Aplica un foco. Si cambia el nivel (país, estado o unidad) y el fondo estaba visible, primero se desvanece por
   * completo y después se dibuja el nuevo: así no se superponen el estado anterior y la unidad.
   */
  const apply = (f, instant = false) => {
    current = f;
    const seq = ++revealSeq;
    clearTimeout(settleT);
    const kind = kindOf(f);
    const visible = host.classList.contains('ready') || host.classList.contains('full');
    const switching = lastKind !== null && kind !== lastKind && visible && !instant && !reduced;
    lastKind = kind;
    host.classList.remove('ready', 'full');
    if (switching) {
      settleT = setTimeout(() => { if (seq === revealSeq) render(current, false, seq); }, FADE_MS);
      return;
    }
    render(f, instant, seq);
  };

  // se re-encuadra solo cuando cambia el tamaño (la ficha aparece o la ventana cambia), sin animar
  const ro = new ResizeObserver(() => { if (sized()) apply(current, true); });
  ro.observe(host);

  host.__mapKey = key;
  host.__mapLive = {
    destroy() { clearTimeout(settleT); ro.disconnect(); vector?.destroy(); map.remove(); },
    focus: (f, instant = false) => apply(f, instant),
  };
  apply(focus, true);
}
