// Capa ADM1 (estados / regiones / departamentos) y ficha lateral.
// Los polígonos y las métricas salen de Digital Room ya unidos en /map/entidades.geojson.
import { cumpColor, setUnidadesEntity, unidadRowsHtml, unidadesPointerLayers } from './map-unidades.js';
import { mountCountryMap } from './report-map.js';

// Minimapa de la cabecera de la ficha: país, estado o unidad, según lo que el globo tiene elegido.
const minimaps = new Set();
let minimapFocus = null;   // { entity, unit } que el globo está mostrando
function mountMinimap(host, iso, cumpl) {
  if (!host) return;
  minimaps.add(host);
  mountCountryMap(host, { iso, official: { cumpl }, all: [] }, minimapFocus);
}

/** El globo avisa lo que muestra (país, estado o unidad) y los minimapas se encuadran igual. */
export function setMinimapFocus(focus) {
  minimapFocus = focus;
  for (const h of minimaps) {
    if (!h.isConnected) minimaps.delete(h);
    else h.__mapLive?.focus?.(focus);
  }
}

const LEVEL = { MX: 'Estado', CL: 'Región', CO: 'Departamento' };
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const STREET_LAYERS = [
  ['roads-main', 'line-opacity'],
  ['roads-street', 'line-opacity'],
  ['road-names', 'text-opacity'],
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

let cache = null;
let card = null;
const hooks = { onLeave() {} };

function loadData() {
  if (cache) return cache;
  cache = Promise.all([
    fetch('/map/entidades.geojson').then((r) => { if (!r.ok) throw new Error('entidades ' + r.status); return r.json(); }),
    fetch('/map/paises-data.json').then((r) => { if (!r.ok) throw new Error('paises-data ' + r.status); return r.json(); }),
  ]).then(([geo, paises]) => ({ geo, paises }));
  cache.catch(() => { cache = null; });
  return cache;
}

function money(v, digits = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: digits, minimumFractionDigits: digits });
}
function pctRatio(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return (n * 100).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
}
function pctAlready(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
}
function tickets(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(n).toLocaleString('es-MX');
}
function periodo(v) {
  const s = String(v || '');
  if (!/^\d{6}$/.test(s)) return s;
  return `${MONTHS[Number(s.slice(4)) - 1] || s.slice(4)} ${s.slice(0, 4)}`;
}

function rowsFor(p) {
  const colombia = p.iso === 'CO';
  const pairs = [
    ['Farmacias', tickets(p.NoFar)],
    ['Importe proyectado', money(p.Imp)],
    ['Meta', money(p.Meta)],
    ['Cumplimiento', pctRatio(p.CumpMeta)],
  ];
  if (!colombia) pairs.push(['Crecimiento AvA', pctRatio(p.CrecTodas)]);
  pairs.push(
    ['Tickets', tickets(p.Tick)],
    ['Promedio por farmacia', money(p.PxF)],
    ['Promedio por nota', money(p.PxN, 1)],
  );
  if (colombia) {
    pairs.push(['Importe acumulado', money(p.ImpAcum)], ['Tickets acumulados', tickets(p.TcksAcum)]);
  } else {
    const exc = Number(p.Exc);
    const imp = Number(p.Imp);
    pairs.push(
      ['Inventario', money(p.Inv)],
      ['Excedente', Number.isFinite(exc) && imp > 0 ? pctRatio(exc / imp) : null],
      ['Desabasto a 7 días', pctAlready(p.PorCientoDesab)],
      ['Desabasto sin faltante', pctAlready(p.PorCientoDesabSinFaltante)],
    );
  }
  return pairs.filter(([, value]) => value != null).map(([label, value]) => `<p><b>${esc(label)}</b><b>${esc(value)}</b></p>`).join('');
}

// Ficha de país con el mismo orden que el reporte: importe, meta, tarjetas de cifras y crecimiento.
function ctyRow(label, value, trend) {
  if (value == null) return '';
  const icon = trend ? `<i class="ti ti-trend-${trend}" aria-hidden="true"></i>` : '';
  return `<p><span>${esc(label)}</span><b class="${trend || ''}">${icon}${esc(value)}</b></p>`;
}
function ctyTile(color, icon, label, value) {
  if (value == null) return '';
  return `<div class="cty-tile" style="--t:${color}"><i class="ti ti-${icon}" aria-hidden="true"></i><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}
function countryHtml(p) {
  const colombia = p.iso === 'CO';
  const imp = Number(p.Imp);
  const meta = Number(p.Meta);
  const cumpl = Number(p.CumpMeta);
  const width = Number.isFinite(cumpl) ? Math.max(0, Math.min(cumpl, 1)) * 100 : 0;
  const diff = Number.isFinite(imp) && Number.isFinite(meta) ? imp - meta : null;
  const ava = Number(p.CrecTodas);
  const avaTrend = Number.isFinite(ava) ? (ava < 0 ? 'down' : 'up') : null;
  const exc = Number(p.Exc);
  const delta = !colombia && avaTrend
    ? `<span class="cty-delta ${avaTrend}"><i class="ti ti-caret-${avaTrend}-filled" aria-hidden="true"></i>${esc(pctRatio(p.CrecTodas))}<em class="cty-vs">vs. mes anterior</em></span>`
    : '';
  const tiles = [
    ctyTile('#3ddc97', 'building-store', 'Farmacias', tickets(p.NoFar)),
    ctyTile('#4aa8ff', 'shopping-cart', 'Tickets', tickets(p.Tick)),
    ctyTile('#a98bff', 'file-invoice', 'Promedio por farmacia', money(p.PxF)),
    ctyTile('#ffd54a', 'receipt', 'Promedio por nota', money(p.PxN, 1)),
  ].join('');
  const list = colombia
    ? ctyRow('Importe acumulado', money(p.ImpAcum)) + ctyRow('Tickets acumulados', tickets(p.TcksAcum))
    : ctyRow('Crecimiento AvA', pctRatio(p.CrecTodas), avaTrend)
      + ctyRow('Excedente', Number.isFinite(exc) && imp > 0 ? pctRatio(exc / imp) : null, 'up')
      + ctyRow('Desabasto a 7 días', pctAlready(p.PorCientoDesab), 'down')
      + ctyRow('Desabasto sin faltante', pctAlready(p.PorCientoDesabSinFaltante), 'down')
      + ctyRow('Inventario', money(p.Inv));
  return `
    <div class="cty-hero">
      <span class="cty-label">Importe proyectado</span>
      <strong class="cty-big">${esc(money(p.Imp))}</strong>
      ${delta}
    </div>
    <div class="cty-meter">
      <div class="cty-meter-top"><span>Meta</span><b>${esc(money(p.Meta))}</b></div>
      <div class="cty-bar"><i style="width:${width.toFixed(1)}%"></i></div>
      <div class="cty-meter-foot"><span>${esc(pctRatio(p.CumpMeta))} del objetivo</span><b class="${diff < 0 ? 'down' : 'up'}">${esc(money(diff))}</b></div>
    </div>
    ${tiles ? `<div class="cty-tiles">${tiles}</div>` : ''}
    <div class="cty-list">${list}</div>`;
}

export function createEntidadCard() {
  const el = document.createElement('aside');
  el.className = 'ent-card';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Datos de la entidad');
  el.innerHTML = `
    <div class="ent-panel">
      <span class="ent-sheen" aria-hidden="true"></span>
      <header>
        <div class="cty-mini" hidden aria-hidden="true"></div>
        <div><span class="ent-kicker"></span><h3></h3><small class="ent-periodo"></small></div>
        <button type="button" class="ent-x" hidden aria-label="Volver al país"><i class="ti ti-arrow-back-up" aria-hidden="true"></i></button>
      </header>
      <div class="ent-rows"></div>
      <p class="ent-note"></p>
    </div>`;
  const kicker = el.querySelector('.ent-kicker');
  const title = el.querySelector('h3');
  const when = el.querySelector('.ent-periodo');
  const rows = el.querySelector('.ent-rows');
  const note = el.querySelector('.ent-note');
  const back = el.querySelector('.ent-x');
  back.addEventListener('click', () => { if (!card.leaveUnit()) hooks.onLeave(); });
  const panel = el.querySelector('.ent-panel');
  panel.addEventListener('pointermove', (e) => {
    const r = panel.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    panel.style.setProperty('--ry', (x * 14).toFixed(2) + 'deg');
    panel.style.setProperty('--rx', (-y * 12).toFixed(2) + 'deg');
    panel.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  panel.addEventListener('pointerleave', () => {
    panel.style.removeProperty('--ry');
    panel.style.removeProperty('--rx');
    panel.style.removeProperty('--mx');
  });
  let swapTimer = 0;
  let current = null;
  let before = null;
  const paint = (next) => {
    current = next;
    const apply = () => {
      el.style.setProperty('--acc', next.accent || '#7ec8ff');
      kicker.textContent = next.kicker;
      title.textContent = next.title;
      when.textContent = next.periodo ? 'Corte ' + next.periodo : '';
      rows.innerHTML = next.html;
      const mini = el.querySelector('.cty-mini');
      mini.hidden = !next.mini;
      el.classList.toggle('has-mini', !!next.mini);
      if (next.mini) mountMinimap(mini, next.mini.iso, next.mini.cumpl);
      note.textContent = next.note || '';
      back.hidden = !next.back;
      el.classList.toggle('is-country', !!next.country);
      el.classList.add('on');
      el.classList.remove('swap');
    };
    if (!el.classList.contains('on') || reducedMotion()) { apply(); return; }
    el.classList.add('swap');
    clearTimeout(swapTimer);
    swapTimer = setTimeout(apply, 180);
  };
  card = {
    el,
    showCountry(p) {
      if (!p) { el.classList.remove('on'); return; }
      before = null;
      paint({
        country: true,
        mini: { iso: p.iso, cumpl: p.CumpMeta },
        accent: cumpColor(p.CumpMeta),
        kicker: 'Reporte de ventas',
        title: p.name || p.pais || '',
        periodo: periodo(p.Periodo),
        html: countryHtml(p),
        note: 'Acerca el mapa para ver las entidades.',
        back: false,
      });
    },
    showEntity(p) {
      before = null;
      paint({
        mini: p.iso ? { iso: p.iso, cumpl: p.CumpMeta } : null,
        accent: p.hasData === false ? '#8fa6c4' : cumpColor(p.CumpMeta),
        kicker: LEVEL[p.iso] || 'Entidad',
        title: p.nombre || '',
        periodo: periodo(p.Periodo),
        html: p.hasData === false ? '' : rowsFor(p),
        note: p.hasData === false ? 'Este polígono aún no tiene métricas en el corte.' : '',
        back: true,
      });
    },
    showUnit(p, c) {
      if (current && !current.unit) before = current;
      setMinimapFocus({ entity: minimapFocus?.entity || null, unit: c ? { lon: c[0], lat: c[1], color: cumpColor(p.cump) } : null });
      paint({
        unit: true,
        mini: p.pais ? { iso: p.pais, cumpl: p.cump } : null,
        accent: cumpColor(p.cump),
        kicker: p.div === 'SUC' ? 'Sucursal' : p.div === 'FRA' ? 'Franquicia' : 'Unidad',
        title: p.name || p.cve || '',
        periodo: '',
        html: unidadRowsHtml(p),
        note: '',
        back: true,
      });
    },
    isUnit() { return !!current?.unit; },
    /** Cierra la ficha de unidad y vuelve a la de entidad o pais. */
    leaveUnit() {
      if (!current?.unit) return false;
      setMinimapFocus({ entity: minimapFocus?.entity || null, unit: null });
      if (before) paint(before); else el.classList.remove('on');
      return true;
    },
    hide() { current = null; before = null; el.classList.remove('on', 'swap'); },
  };
  return card;
}

export function bindEntidadHooks(next) {
  Object.assign(hooks, next || {});
}

function padding() {
  return innerWidth < 760
    ? { top: 112, bottom: 148, left: 24, right: 24 }
    : { top: 72, bottom: 108, left: 330, right: 360 };
}

// Las entidades nacen al acercar: de medio nivel por encima del encuadre del pais a 1.4 niveles mas.
function zoomFactor(map) {
  const base = map.__entBaseZoom;
  if (base == null) return 0;
  const k = (map.getZoom() - base - 0.5) / 1.4;
  return k <= 0 ? 0 : k >= 1 ? 1 : easeOut(k);
}

const zoomShown = (map) => (map.__entZoom || 0) > 0.12;

/** Pais con el color de su cumplimiento de meta; se desvanece cuando aparecen las entidades. */
export function paintCountryFill(map) {
  if (!map.getLayer('focus-fill')) return;
  const iso = map.__entIso || 'MX';
  const pais = (map.__entPaises || []).find((p) => p.iso === iso);
  const color = cumpColor(pais?.CumpMeta);
  if (map.__focusColor !== color) { map.__focusColor = color; map.setPaintProperty('focus-fill', 'fill-color', color); map.fire('paiscolor', { color }); }
  const t = map.__focusT || 0;
  map.setPaintProperty('focus-fill', 'fill-opacity', +(0.5 * t * (1 - 0.9 * (map.__entZoom || 0))).toFixed(3));
}

function fillPaint(reveal, street, dim, zf) {
  const calm = (0.2 * reveal * zf * (1 - 0.7 * street)).toFixed(3);
  const hot = (0.46 * reveal).toFixed(3);
  const over = (0.34 * reveal * zf).toFixed(3);
  const low = (0.07 * reveal * zf).toFixed(3);
  return ['case',
    ['boolean', ['feature-state', 'selected'], false], Number(hot),
    ['boolean', ['feature-state', 'hover'], false], Number(over),
    dim ? Number(low) : Number(calm),
  ];
}

function linePaint(reveal, street, zf) {
  const base = (0.55 * reveal * zf * (1 - 0.35 * street)).toFixed(3);
  return ['case',
    ['boolean', ['feature-state', 'selected'], false], Number((0.95 * reveal).toFixed(3)),
    ['boolean', ['feature-state', 'hover'], false], Number((0.8 * reveal * zf).toFixed(3)),
    Number(base),
  ];
}

function applyPaint(map) {
  if (!map.getLayer('ent-fill')) return;
  const reveal = map.__entReveal || 0;
  const street = map.__entStreet || 0;
  const dim = !!map.__entSelected;
  const zf = +(map.__entZoom = zoomFactor(map)).toFixed(2);
  paintCountryFill(map);
  const dur = reducedMotion() ? 0 : 650;
  map.setPaintProperty('ent-fill', 'fill-opacity-transition', { duration: dur });
  map.setPaintProperty('ent-line', 'line-opacity-transition', { duration: dur });
  map.setPaintProperty('ent-fill', 'fill-opacity', fillPaint(reveal, street, dim, zf));
  map.setPaintProperty('ent-line', 'line-opacity', linePaint(reveal, street, zf));
  map.setPaintProperty('ent-hi', 'line-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], reveal,
    ['boolean', ['feature-state', 'hover'], false], reveal * 0.7 * zf,
    0,
  ]);
}

function animateReveal(map, to) {
  const from = map.__entReveal || 0;
  if (reducedMotion()) { map.__entReveal = to; applyPaint(map); return; }
  const t0 = performance.now();
  const ms = to > from ? 900 : 420;
  const frame = (now) => {
    if ((to > 0 && !map.__entOn) || (to === 0 && map.__entOn)) return;
    const k = Math.min(1, (now - t0) / ms);
    map.__entReveal = from + (to - from) * easeOut(k);
    applyPaint(map);
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function setFilter(map) {
  const filter = ['==', ['get', 'iso'], map.__entIso || 'MX'];
  for (const id of ['ent-fill', 'ent-line', 'ent-hi']) if (map.getLayer(id)) map.setFilter(id, filter);
}

function setStreet(map, t) {
  const next = Math.max(0, Math.min(1, t));
  if (Math.abs(next - (map.__entStreet || 0)) < 0.035 && next !== 0 && next !== 1) return;
  map.__entStreet = next;
  const dur = reducedMotion() ? 0 : 700;
  for (const [id, prop] of STREET_LAYERS) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, prop + '-transition', { duration: dur });
    map.setPaintProperty(id, prop, id === 'road-names' ? next : Math.min(1, next * 0.92));
  }
  if (map.getLayer('countries-fill')) {
    map.setPaintProperty('countries-fill', 'fill-opacity-transition', { duration: dur });
    map.setPaintProperty('countries-fill', 'fill-opacity', 0.92 - 0.5 * next);
  }
  applyPaint(map);
}

function streetTarget(map) {
  if (!map.__entOn) return 0;
  const sel = map.__entSelected;
  if (!sel) {
    // sin entidad elegida las calles dependen solo del zoom: asoman dos niveles por encima del encuadre del pais
    const base = map.__entBaseZoom;
    if (base == null) return 0;
    return Math.max(0, Math.min(1, (map.getZoom() - base - 2) / 1.7));
  }
  const frame = sel.frameZoom;
  const z = map.getZoom();
  if (frame == null || z < frame + 0.2) return 0;
  const w = map.getContainer().clientWidth;
  const h = map.getContainer().clientHeight;
  const corners = [[sel.bw, sel.bs], [sel.be, sel.bs], [sel.be, sel.bn], [sel.bw, sel.bn]];
  let outside = 0;
  for (const c of corners) {
    const p = map.project(c);
    if (p.x < 16 || p.y < 16 || p.x > w - 16 || p.y > h - 16) outside++;
  }
  if (!outside) return 0;
  return Math.min(1, (z - frame) / 1.7);
}

function watchStreets(map) {
  if (map.__entStreetWatch) return;
  map.__entStreetWatch = true;
  let raf = 0;
  const tick = () => {
    raf = 0;
    setStreet(map, streetTarget(map));
    if (Math.abs(zoomFactor(map) - (map.__entZoom || 0)) > 0.02) applyPaint(map);
  };
  map.on('move', () => { if (!raf) raf = requestAnimationFrame(tick); });
}

function clearState(map, id, key) {
  if (id == null || !map.getSource('entidades')) return;
  try { map.setFeatureState({ source: 'entidades', id }, { [key]: false }); } catch (e) { /* el id ya no está */ }
}

export function clearEntidadSelection(map) {
  const sel = map?.__entSelected;
  if (!sel) return false;
  clearState(map, sel.id, 'selected');
  map.__entSelected = null;
  setMinimapFocus(null);
  setUnidadesEntity('');
  setStreet(map, 0);
  applyPaint(map);
  card?.hide();
  return true;
}

function selectEntidad(map, feature) {
  const p = propsOf(map, feature);
  const prev = map.__entSelected;
  if (prev?.id === feature.id) return;
  if (prev) clearState(map, prev.id, 'selected');
  map.setFeatureState({ source: 'entidades', id: feature.id }, { selected: true });
  const bounds = [[p.bw, p.bs], [p.be, p.bn]];
  const cam = map.cameraForBounds(bounds, { padding: padding() });
  map.__entSelected = { id: feature.id, bw: p.bw, bs: p.bs, be: p.be, bn: p.bn, frameZoom: cam?.zoom ?? map.getZoom() };
  setMinimapFocus({ entity: { eid: p.eid, bounds: [[p.bs, p.bw], [p.bn, p.be]], color: p.color || cumpColor(p.CumpMeta) }, unit: null });
  setUnidadesEntity(String(p.eid || '').split('|')[1] || '');
  card?.showEntity(p);
  applyPaint(map);
  const motion = reducedMotion();
  if (motion) map.jumpTo({ ...(cam || {}), pitch: 0, bearing: 0 });
  else map.fitBounds(bounds, { padding: padding(), duration: 1500, pitch: 0, bearing: 0, essential: true });
}

function hitUnits(map, point) {
  const layers = unidadesPointerLayers().filter((id) => map.getLayer(id));
  return layers.length > 0 && map.queryRenderedFeatures(point, { layers }).length > 0;
}

function bind(map) {
  if (map.__entBound) return;
  map.__entBound = true;
  let hover = null;
  map.on('mousemove', 'ent-fill', (e) => {
    const id = e.features?.[0]?.id;
    if (id == null || !zoomShown(map)) return;
    if (hover !== id) {
      clearState(map, hover, 'hover');
      hover = id;
      map.setFeatureState({ source: 'entidades', id }, { hover: true });
      applyPaint(map);
    }
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', 'ent-fill', () => {
    clearState(map, hover, 'hover');
    hover = null;
    map.getCanvas().style.cursor = '';
    applyPaint(map);
  });
  let swallowed = false;
  map.on('click', 'ent-fill', (e) => {
    if (hitUnits(map, e.point) || !zoomShown(map)) return;
    const feature = e.features?.[0];
    if (!feature) return;
    swallowed = true;
    selectEntidad(map, feature);
  });
  map.on('click', (e) => {
    if (swallowed) { swallowed = false; return; }
    if (card?.isUnit()) {
      const hit = map.queryRenderedFeatures(e.point, { layers: unidadesPointerLayers().filter((id) => map.getLayer(id)) });
      if (!hit.length) card.leaveUnit();
      return;
    }
    if (!map.__entSelected) return;
    const layers = ['ent-fill', ...unidadesPointerLayers()].filter((id) => map.getLayer(id));
    if (map.queryRenderedFeatures(e.point, { layers }).length) return;
    hooks.onLeave();
  });
  watchStreets(map);
}

function remember(map, geo) {
  map.__entById = new Map();
  for (const f of geo.features || []) map.__entById.set(f.id, f.properties);
}

function propsOf(map, feature) {
  const bag = map.__entById;
  if (!bag) return feature?.properties || {};
  return bag.get(feature.id) || bag.get(Number(feature.id)) || feature.properties || {};
}

function addLayers(map, data) {
  for (const f of data.features || []) if (f.properties) f.properties.id = f.id;
  remember(map, data);
  if (map.getSource('entidades')) {
    map.getSource('entidades').setData(data);
    return;
  }
  map.addSource('entidades', { type: 'geojson', data, promoteId: 'id' });
  const before = map.getLayer('unidades-cl-0-r2') ? 'unidades-cl-0-r2' : undefined;
  const filter = ['==', ['get', 'iso'], map.__entIso || 'MX'];
  map.addLayer({
    id: 'ent-fill',
    type: 'fill',
    source: 'entidades',
    filter,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0, 'fill-opacity-transition': { duration: 0 } },
  }, before);
  map.addLayer({
    id: 'ent-line',
    type: 'line',
    source: 'entidades',
    filter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 1.15, 'line-opacity': 0 },
  }, before);
  map.addLayer({
    id: 'ent-hi',
    type: 'line',
    source: 'entidades',
    filter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 3.2, 'line-opacity': 0, 'line-blur': 0.6 },
  }, before);
  bind(map);
}

export async function loadEntidadesLayer(map) {
  const { geo, paises } = await loadData();
  map.__entPaises = paises;
  paintCountryFill(map);
  if (!map.getStyle()) return;
  addLayers(map, geo);
  setFilter(map);
  if (map.__entOn) revealEntidades(map);
}

export function setEntidadesCountry(map, iso, baseZoom) {
  map.__entIso = iso;
  if (baseZoom != null) map.__entBaseZoom = baseZoom;
  paintCountryFill(map);
  clearEntidadSelection(map);
  setFilter(map);
}

export function hideEntidades(map) {
  map.__entOn = false;
  clearEntidadSelection(map);
  animateReveal(map, 0);
  card?.hide();
}

export function revealEntidades(map) {
  map.__entOn = true;
  if (!map.getSource('entidades')) return;
  setFilter(map);
  animateReveal(map, 1);
  const pais = (map.__entPaises || []).find((p) => p.iso === (map.__entIso || 'MX'));
  card?.showCountry(pais);
}
