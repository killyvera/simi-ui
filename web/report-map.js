// report-map.js: mapa plano del país para la ficha (fondo) y la portada de Resumen. Sin teselas, salvo a nivel
// unidad (calles de OpenStreetMap). El mapa se dibuja a BIG veces el tamaño de la carta y su escala la anima CSS
// (ver .cty-mini en ui.css): así el zoom del fondo es suave y las formas se ven nítidas.
import { cumpColor, unidadIcon } from './map-unidades.js';

const BIG = 3.1;             // el mapa ocupa BIG veces la carta; la animación CSS lo muestra entre 2.3 y 3.1
const ENTITY_SHARE = 1.8;    // el estado elegido ocupa 1.8 veces la carta, centrado
const FLY_MS = 2400;         // vuelo lento entre niveles
const FADE_MS = 550;        // igual que la transición de opacidad del fondo (.5 s): el fondo anterior se desvanece antes de cambiar de nivel
const PIN_AT = [0.65, 0.44];   // el pin de la unidad cae arriba a la derecha de su caja (fracción de la caja), entre el texto
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletP) {
    leafletP = new Promise((resolve, reject) => {
      document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: LEAFLET + 'leaflet.min.css' }));
      const js = Object.assign(document.createElement('script'), { src: LEAFLET + 'leaflet.min.js' });
      js.onload = () => resolve(window.L);
      js.onerror = () => { leafletP = null; reject(new Error('leaflet')); };
      document.head.appendChild(js);
    });
  }
  return leafletP;
}

// caja de la masa principal del país: las islas lejanas (Pascua, Juan Fernández) no ensanchan el encuadre
function mainBounds(L, rings) {
  const box = (ring) => ring.reduce((b, [la, lo]) => [Math.min(b[0], la), Math.min(b[1], lo), Math.max(b[2], la), Math.max(b[3], lo)], [90, 180, -90, -180]);
  const main = box(rings.reduce((a, rg) => (rg.length > a.length ? rg : a), rings[0]));
  const pad = 3;
  const kept = rings.map(box).filter((b) => !(b[2] < main[0] - pad || b[0] > main[2] + pad || b[3] < main[1] - pad || b[1] > main[3] + pad));
  return L.latLngBounds(kept.flatMap((b) => [[b[0], b[1]], [b[2], b[3]]]));
}

const cached = new Map();
const getJson = (url) => {
  if (!cached.has(url)) {
    cached.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }));
  }
  return cached.get(url);
};

/**
 * Dibuja el país dentro de host. Cada llamada reemplaza a la anterior.
 * focus: { entity: { eid, bounds: [[s, w], [n, e]], color } | null, unit: { lat, lon, color, ind } | null }
 * El control queda en host.__mapLive (focus y destroy). El host recibe "ready" (país) o "full" (estado/unidad)
 * cuando ya tiene su encuadre; la transición de opacidad la pone el CSS.
 */
export async function mountCountryMap(host, S, focus = null) {
  const token = host.__mapToken = (host.__mapToken || 0) + 1;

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

  // unidad: calles de OpenStreetMap con su crédito, y el icono de la unidad; solo en ese nivel
  const streets = L.tileLayer(TILES, { className: 'rm-tiles', maxZoom: 18 });
  const credit = L.control.attribution({ prefix: false });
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

    shape.setStyle(ent || unit ? { opacity: 0, fillOpacity: 0 } : { opacity: 1, fillOpacity: 0.85 });
    entLayer.setStyle((ft) => {
      const on = !unit && ent && ft.properties?.eid === ent.eid;
      const c = ft.properties?.color || '#7fc8f0';
      return { opacity: on ? 0.9 : 0, weight: 0.45, color: c, fillColor: c, fillOpacity: on ? 0.6 : 0 };
    });

    const key = unit ? `${unit.lat},${unit.lon},${unit.ind}` : '';
    if (key !== pinKey) {
      pinKey = key;
      streetsReady = false;     // cambió la unidad o se salió: se esperan las calles de la nueva vista
      unitLayer.clearLayers();
    }
    if (unit) { streets.addTo(map); credit.addTo(map); } else { streets.remove(); credit.remove(); }
    host.classList.toggle('is-unit', !!unit);
    host.classList.toggle('is-entity', !!ent && !unit);

    if (!sized()) { pendingReveal = null; return; }   // oculta: el ResizeObserver encuadra al mostrarse

    map.invalidateSize();
    const animate = !instant && !reduced;
    if (unit) map.flyTo(centerFor([unit.lat, unit.lon], 16.1), 16.1, { duration: dur, animate });
    else if (ent) map.flyToBounds(L.latLngBounds(ent.bounds), { padding: entityPad(), duration: dur, animate });
    else map.flyToBounds(frame, { padding: [16, 16], duration: dur, animate });

    let flown = !animate;
    const reveal = () => {
      if (seq !== revealSeq || !flown) return;
      if (unit) {
        if (!streetsReady) return;                       // esperamos las calles: no hay pin ni fondo todavía
        if (!unitLayer.getLayers().length) {
          // el pin del globo: icono SVG por propiedad ind (triángulo incluido), en su posición del geojson
          L.marker([unit.lat, unit.lon], {
            interactive: false,
            icon: L.divIcon({ className: 'rm-pin', html: `<img src="${unidadIcon(unit.ind)}" alt="">`, iconSize: [60, 60], iconAnchor: [30, 60] }),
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

  host.__mapLive = {
    destroy() { clearTimeout(settleT); ro.disconnect(); map.remove(); },
    focus: (f) => apply(f),
  };
  apply(focus, true);
}
