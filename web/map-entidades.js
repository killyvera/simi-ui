// Capa ADM1 (estados / regiones / departamentos) y ficha lateral.
// Los polígonos y las métricas salen de Digital Room ya unidos en /map/entidades.geojson.
import { cumpColor, normEnt, setUnidadesEntity, unidadesPointerLayers, unidadesGrupoFijo } from './map-unidades.js';
import { mountCountryMap } from './report-map.js';
import { createIcons3D } from './icon3d.js';
import { hitArea, canHover, mouseOnly } from './map-touch.js';
import { use3D, onUiChange, FOLLOW_POINTER } from './ui-mode.js';
import { growProteccion, setProteccionSelected, M_PER_PX } from './map-proteccion.js';
import { applyMunicipios, ensureMunicipios, setMunicipiosEntity, followMunicipioZoom } from './map-municipios.js';
import { getJson } from './assets.js';
import { formatMoney, moneyHtml, currencyOf } from './money.js';
import { overlayPaint, FILL_OPACITY } from './map-theme.js';
import { token, toneInk, onModeChange } from './theme-tokens.js';

// Minimapa de la cabecera de la ficha: país, estado o unidad, según lo que el globo tiene elegido.
const minimaps = new Set();
let minimapFocus = null;   // { entity, unit } que el globo está mostrando
function mountMinimap(host, iso, cumpl) {
  if (!host) return;
  minimaps.add(host);
  mountCountryMap(host, { iso, official: { cumpl } }, minimapFocus);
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
// capas de calles que se revelan al acercarse: [id, propiedad de opacidad, opacidad al estar del todo visibles]
const STREET_LAYERS = [
  ['water-local', 'fill-opacity', 1],
  ['buildings', 'fill-opacity', 0.85],
  ['roads-casing', 'line-opacity', 1],
  ['roads-street', 'line-opacity', 1],
  ['roads-main', 'line-opacity', 1],
  ['roads-highway', 'line-opacity', 1],
  ['road-names', 'text-opacity', 1],
  ['rail-lines', 'line-opacity', 0.9],
  ['transit-stops', 'icon-opacity', 1],
  ['transit-stops', 'text-opacity', 1],
  ['poi-labels', 'icon-opacity', 1],
  ['poi-labels', 'text-opacity', 1],
];

// fondo bajo las calles: [id, opacidad lejos, opacidad a nivel calle]
const GROUND_LAYERS = [
  ['countries-fill', 0.92, 1],
  ['terreno-vegetacion', 0.6, 0.06],
  ['terreno-relieve', 0.3, 0.05],
  ['classic-cover', 1, 0.35],
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

let cache = null;
let card = null;
const hooks = { onLeave() {}, onView() {}, onUnitLeave() {}, onMunicipioLeave() {}, onGrupoLeave() {}, onSearch() {}, onTerreno() {}, onHome() {}, onFrameEstado() {} };
// nombre de cada campo del buscador que puede filtrar el mapa (la ficha lo usa de encabezado)
const GRUPO_LABEL = { razon: 'Razón social', contacto: 'Contacto', ciudad: 'Ciudad', direccion: 'Dirección' };
// selector de vistas a la izquierda de la ficha: encendida = 3D (elevada), apagada = 2D (plana)
const VIEWS = [
  { key: 'unidades', label: 'Unidades', icon: 'ti-map-pin', color: 'var(--data-view-unidades)' },
  { key: 'paises', label: 'Países', icon: 'ti-world', color: 'var(--data-view-paises)' },
  { key: 'estados', label: 'Estados', icon: 'ti-map-2', color: 'var(--data-view-estados)' },
  { key: 'competencia', label: 'Competencia', icon: 'ti-building-store', color: 'var(--data-view-competencia)', on: false },
];
// acciones de la misma columna (pantalla tactil: zoom y reencuadre con un toque, ademas del pellizco)
const ACTS = [
  { act: 'zoomin', icon: 'zoom-in', label: 'Acercar' },
  { act: 'zoomout', icon: 'zoom-out', label: 'Alejar' },
  { act: 'frame', icon: 'focus-centered', label: 'Encuadrar' },
];

function loadData() {
  if (cache) return cache;
  cache = Promise.all([
    getJson('/map/entidades.geojson'),
    getJson('/map/paises-data.json'),
  ]).then(([geo, paises]) => ({ geo, paises }));
  cache.catch(() => { cache = null; });
  return cache;
}

// moneda de la ficha: la del pais del mapa (setEntidadesCountry); la ficha de pais, estado o unidad la toma de su dato
let fichaCur = 'MXN';
function money(v, digits = 0, cur = fichaCur, sign = false) {
  return formatMoney(v, cur, { digits, sign });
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

// Una sola ficha para país, estado y unidad: mismas filas y mismo tamaño. Lo que falta sale con un guion.
const DASH = '—';
const orDash = (v) => (v == null || v === '' ? DASH : v);
// los formateadores convierten null en 0; aquí null se queda null para mostrar el guion
const m = (v, d, cur, sign) => (v == null || v === '' ? null : money(v, d, cur, sign));
const t = (v) => (v == null || v === '' ? null : tickets(v));
const pr = (v) => (v == null || v === '' ? null : pctRatio(v));
const pa = (v) => (v == null || v === '' ? null : pctAlready(v));
// radio de protección de la unidad (metros): la misma cifra que dibuja el círculo del mapa
const protText = (v) => (Number(v) > 0 ? Math.round(Number(v)).toLocaleString('es-MX') + ' m' : 'Sin protección');

/** Normaliza el dato de cada nivel a la misma forma. Los campos que no existen en ese nivel quedan en null. */
function fichaData(kind, p) {
  if (kind === 'unidad') {
    return { cur: p.pais ? currencyOf(p.pais) : null, importe: p.imp, meta: p.meta, cumpl: p.cump, crec: p.crec, tick: p.tckAcum, farm: 1, pxf: null, pxn: p.pxn, exc: null, desab7: null, desabSF: null, inv: null, prot: p.prot };
  }
  const imp = Number(p.Imp);
  const exc = Number(p.Exc);
  return {
    cur: p.iso ? currencyOf(p.iso) : null,
    importe: p.Imp, meta: p.Meta, cumpl: p.CumpMeta, crec: p.CrecTodas, tick: p.Tick, farm: p.NoFar, pxf: p.PxF, pxn: p.PxN,
    exc: Number.isFinite(exc) && imp > 0 ? exc / imp : null,
    desab7: p.PorCientoDesab, desabSF: p.PorCientoDesabSinFaltante, inv: p.Inv,
  };
}

function ctyRow(label, value, trend) {
  const icon = trend && value != null ? `<i class="ti ti-trend-${trend}" aria-hidden="true"></i>` : '';
  return `<p><span>${esc(label)}</span><b class="${value == null ? '' : trend || ''}">${icon}${moneyHtml(orDash(value))}</b></p>`;
}
function ctyTile(color, icon, label, value) {
  return `<div class="cty-tile" style="--t:${color}"><i class="ti ti-${icon}" aria-hidden="true"></i><span>${esc(label)}</span><b>${moneyHtml(orDash(value))}</b></div>`;
}
function fichaHtml(d) {
  const cur = d.cur || fichaCur;
  const imp = Number(d.importe);
  const meta = Number(d.meta);
  const cumpl = Number(d.cumpl);
  const width = Number.isFinite(cumpl) ? Math.max(0, Math.min(cumpl, 1)) * 100 : 0;
  const diff = Number.isFinite(imp) && Number.isFinite(meta) ? imp - meta : null;
  const crec = Number(d.crec);
  const trend = Number.isFinite(crec) ? (crec < 0 ? 'down' : 'up') : null;
  const delta = trend
    ? `<span class="cty-delta ${trend}"><i class="ti ti-caret-${trend}-filled" aria-hidden="true"></i>${esc(pr(d.crec))}<em class="cty-vs">vs. mes anterior</em></span>`
    : `<span class="cty-delta">${DASH}<em class="cty-vs">vs. mes anterior</em></span>`;
  const tiles = [
    ctyTile('var(--data-tile-farm)', 'building-store', 'Farmacias', t(d.farm)),
    ctyTile('var(--data-tile-tick)', 'shopping-cart', 'Tickets', t(d.tick)),
    ctyTile('var(--data-tile-pxf)', 'file-invoice', 'Promedio por farmacia', m(d.pxf, 0, cur)),
    ctyTile('var(--data-tile-pxn)', 'receipt', 'Promedio por nota', m(d.pxn, 1, cur)),
  ].join('');
  const list = ctyRow('Crecimiento AvA', pr(d.crec), trend)
    + ctyRow('Excedente', pr(d.exc), 'up')
    + ctyRow('Desabasto a 7 días', pa(d.desab7), 'down')
    + ctyRow('Desabasto sin faltante', pa(d.desabSF), 'down')
    + ctyRow('Inventario', m(d.inv, 0, cur))
    + (d.prot !== undefined ? ctyRow('Radio de protección', protText(d.prot)) : '');
  return `
    <div class="cty-hero">
      <span class="cty-label">Importe proyectado</span>
      <strong class="cty-big">${moneyHtml(orDash(m(d.importe, 0, cur)))}</strong>
      ${delta}
    </div>
    <div class="cty-meter">
      <div class="cty-meter-top"><span>Meta</span><b>${moneyHtml(orDash(m(d.meta, 0, cur)))}</b></div>
      <div class="cty-bar"><i style="width:${width.toFixed(1)}%"></i></div>
      <div class="cty-meter-foot"><span>${esc(orDash(pr(d.cumpl)))} del objetivo</span><b class="${diff != null && diff > 0 ? 'down' : 'up'}">${moneyHtml(orDash(m(diff, 0, cur, true)))}</b></div>
    </div>
    <div class="cty-tiles">${tiles}</div>
    <div class="cty-list">${list}</div>`;
}
/** Contenido de la ficha: su HTML y sus cifras (data: viaja en 'simi-cump-focus'; el control remoto arma con ellas el indicador). */
function ficha(d) {
  return { html: fichaHtml(d), data: { ...d, cur: d.cur || fichaCur } };
}

// Ficha bajo demanda: la ficha (país, estado, municipio, unidad) y su columna de botones nacen ocultas y aparecen solo al
// tocar un estado, un municipio o un marcador. El zoom con gestos sigue cambiando su contenido sin mostrarla. Con false
// vuelve el comportamiento anterior (ficha siempre visible); nada más cambia.
const CARD_ON_TAP = true;

export function createEntidadCard() {
  const el = document.createElement('aside');
  el.className = 'ent-card';
  if (CARD_ON_TAP) el.dataset.tap = '';
  let revealed = !CARD_ON_TAP;   // la ficha se ve (además de tener contenido, .on)
  // La ficha cabe siempre en el alto libre de la pantalla: de CARD_TOP (bajo el menú Ventas | ExE) a CARD_BOTTOM (sobre el
  // avatar de Simi), en fracciones del alto de la ventana. Si su contenido es más alto, se escala (--card-z) en vez de recortarse;
  // nunca crece más que el resto de la interfaz (--mz). En celular (≤ 760 px) va abajo, como antes.
  const CARD_TOP = 0.09, CARD_BOTTOM = 0.8;
  let fitRaf = 0;
  const fit = () => {
    fitRaf = 0;
    if (innerWidth <= 760) { el.style.removeProperty('--card-z'); return; }
    const globeEl = el.closest('#globe');
    const mz = parseFloat(globeEl ? getComputedStyle(globeEl).getPropertyValue('--mz') : '') || 1;
    const z = parseFloat(el.style.getPropertyValue('--card-z')) || mz;
    const h = el.getBoundingClientRect().height / z;   // alto sin escala (getBoundingClientRect ya trae el zoom)
    if (!h) return;
    const next = Math.min(mz, (innerHeight * (CARD_BOTTOM - CARD_TOP)) / h);
    el.style.setProperty('--card-z', next.toFixed(3));
  };
  const fitSoon = () => { if (!fitRaf) fitRaf = requestAnimationFrame(fit); };
  addEventListener('resize', fitSoon);
  /** El globo sabe si la ficha está a la vista (muestra su botón de cerrar flotante mientras no). */
  const markGlobe = () => el.closest('#globe')?.classList.toggle('card-hidden', !(revealed && el.classList.contains('on')));
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Datos de la entidad');
  el.innerHTML = `
    <div class="ent-tilt">
    <div class="ent-panel">
      <span class="ent-sheen" aria-hidden="true"></span>
      <div class="cty-mini" hidden aria-hidden="true"></div>
      <header>
        <div><nav class="ent-crumbs" aria-label="Ruta" hidden></nav><span class="ent-kicker"></span><h3></h3><small class="ent-periodo"></small></div>
        <button type="button" class="ent-x" hidden aria-label="Volver un nivel" title="Volver un nivel"><i class="ti ti-arrow-back-up" aria-hidden="true"></i></button>
        <button type="button" class="ent-close" hidden aria-label="Cerrar mapa" title="Cerrar mapa"><i class="ti ti-x" aria-hidden="true"></i></button>
      </header>
      <div class="ent-rows"></div>
      <p class="ent-note"></p>
    </div>
    <div class="ent-views" role="group" aria-label="Vistas del mapa">
      ${VIEWS.map((v) => `<button type="button" data-view="${v.key}" data-icon="${v.icon.replace(/^(ti )?ti-/, '')}" class="${v.on === false ? '' : 'on'}" style="--vc:${v.color}" aria-pressed="${v.on !== false}" aria-label="${v.label}" title="${v.label}"><span class="ent-ic" aria-hidden="true"><i class="ti ${v.icon}" aria-hidden="true"></i></span><span class="ent-lb" aria-hidden="true">${v.label}</span></button>`).join('')}
      <button type="button" class="ent-search" data-icon="search" style="--vc:var(--data-view-action)" aria-label="Buscar" title="Buscar unidad, estado o municipio"><span class="ent-ic" aria-hidden="true"><i class="ti ti-search" aria-hidden="true"></i></span><span class="ent-lb" aria-hidden="true">Buscar</span></button>
      <button type="button" class="ent-terreno on" data-icon="mountain" style="--vc:var(--data-view-terreno)" aria-label="Fondo del mapa: Terreno" title="Cambiar el fondo del mapa"><span class="ent-ic" aria-hidden="true"><i class="ti ti-mountain" aria-hidden="true"></i></span><span class="ent-lb" aria-hidden="true">Terreno</span></button>
      ${ACTS.map((a, i) => `<button type="button" class="ent-act${i === 0 ? ' ent-sep' : ''}" data-act="${a.act}" data-icon="${a.icon}" style="--vc:var(--data-view-action)" aria-label="${a.label}" title="${a.label}"><span class="ent-ic" aria-hidden="true"><i class="ti ti-${a.icon}" aria-hidden="true"></i></span><span class="ent-lb" aria-hidden="true">${a.label}</span></button>`).join('')}
    </div>
    </div>`;
  const kicker = el.querySelector('.ent-kicker');
  const title = el.querySelector('h3');
  const when = el.querySelector('.ent-periodo');
  const rows = el.querySelector('.ent-rows');
  const note = el.querySelector('.ent-note');
  const back = el.querySelector('.ent-x');
  back.addEventListener('click', () => { if (!card.leaveUnit() && !card.leaveMunicipio() && !card.leaveGrupo()) hooks.onLeave(); });
  // ruta País › Estado › Municipio (o filtro) › Unidad: cada nivel de arriba es un botón que lleva directo a él, en un solo clic
  const crumbsEl = el.querySelector('.ent-crumbs');
  crumbsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-go]');
    if (b) card.goTo(b.dataset.go);
  });
  const viewsEl = el.querySelector('.ent-views');
  let viewIcons = null, viewCanvas = null;
  viewsEl.addEventListener('click', (e) => {
    const all = [...viewsEl.children];
    if (e.target.closest('button.ent-search')) { viewIcons?.pulse(all.indexOf(e.target.closest('button'))); hooks.onSearch(); return; }
    const ter = e.target.closest('button.ent-terreno');
    if (ter) { viewIcons?.pulse(all.indexOf(ter)); hooks.onTerreno(); return; }   // un clic = el siguiente fondo del ciclo
    const act = e.target.closest('button[data-act]');
    if (act) {   // acercar, alejar y reencuadrar: acciones, no interruptores
      viewIcons?.pulse(all.indexOf(act));
      if (act.dataset.act === 'frame') hooks.onFrame(); else hooks.onZoom(act.dataset.act === 'zoomin' ? 1 : -1);
      return;
    }
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    setView(btn, !btn.classList.contains('on'));
  });
  function setView(btn, on) {
    if (!btn) return;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    viewIcons?.pulse([...viewsEl.children].indexOf(btn));   // el icono 3D responde al clic como los demas
    hooks.onView(btn.dataset.view, on);
  }
  // iconos de las vistas: piezas 3D como las del inicio (ajuste 'icons') o planos en 2D. Se dibujan solo con la ficha
  // visible y el globo abierto; si el 3D no carga, quedan los iconos de la fuente.
  const unmountViewIcons = () => {
    viewIcons?.dispose(); viewIcons = null;
    viewCanvas?.remove(); viewCanvas = null;
    viewsEl.classList.remove('icons3d');
  };
  // tinte del icono 3D: el color de dato (--vc) oscurecido en claro hasta --tone-icon-l sin cambiar el tono, para que se vea sobre el
  // cristal blanco (>= 3:1); en oscuro el tope es 1 y queda el color tal cual
  const iconInk = (vc) => toneInk(vc, parseFloat(token('--tone-icon-l')));
  const mountViewIcons = () => {
    if (viewIcons || !el.parentElement) return;
    viewCanvas = document.createElement('canvas');
    viewCanvas.className = 'ent-views3d';
    viewCanvas.setAttribute('aria-hidden', 'true');
    el.parentElement.appendChild(viewCanvas);   // el globo cubre la pantalla: el lienzo cuadra con los huecos
    try {
      const mine = createIcons3D(viewCanvas, [...viewsEl.children].map((b) => {
        const action = b.classList.contains('ent-search') || b.hasAttribute('data-act');
        return {
          el: b.querySelector('.ent-ic'), name: b.dataset.icon, colors: [iconInk(getComputedStyle(b).getPropertyValue('--vc').trim() || token('--data-view-action'))],
          hover: () => (FOLLOW_POINTER && canHover && b.matches(':hover')) || b.matches(':focus-visible'),   // sin efectos hover (táctil)
          off: () => !action && !b.classList.contains('on'),   // la lupa, el zoom y el encuadre no son interruptores: nunca se atenúan
        };
      }));
      viewIcons = mine;
      mine.ready.then(() => { if (viewIcons !== mine) return; viewsEl.classList.add('icons3d'); sync(); },
                      () => { if (viewIcons === mine) unmountViewIcons(); });
    } catch (e) { unmountViewIcons(); }
  };
  // el lienzo solo corre con la ficha en pantalla y el globo abierto; con el tema 2D se quita
  const sync = () => {
    markGlobe();
    syncRuta();
    if (!use3D('icons')) { if (viewIcons) unmountViewIcons(); return; }
    const shown = el.classList.contains('on') && revealed && !!el.closest('#globe.on');
    if (!viewIcons) { if (shown) mountViewIcons(); return; }
    if (shown) viewIcons.start(); else viewIcons.stop();
  };
  onUiChange(sync);
  onModeChange(() => { if (viewIcons) { unmountViewIcons(); sync(); } });   // el tinte depende del modo: se vuelven a montar con el nuevo (la ficha es una sola, vive toda la sesion)
  // la ficha y su columna de botones (.ent-tilt) se inclinan juntas hacia el raton, como una sola pieza; con el dedo o con el
  // ajuste de cartas en 2D (ui-mode.js) se quedan planas
  const tilt = el.querySelector('.ent-tilt');
  const panel = el.querySelector('.ent-panel');
  tilt.addEventListener('pointermove', (e) => {
    if (!FOLLOW_POINTER || !mouseOnly(e) || !use3D('cards')) return;
    const r = panel.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    tilt.style.setProperty('--ry', (x * 14).toFixed(2) + 'deg');
    tilt.style.setProperty('--rx', (-y * 12).toFixed(2) + 'deg');
    tilt.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
    tilt.style.setProperty('--px', (-x * 16).toFixed(1) + 'px');   // el fondo se desplaza un poco contra el puntero
    tilt.style.setProperty('--py', (-y * 12).toFixed(1) + 'px');
  });
  tilt.addEventListener('pointerleave', () => {
    for (const v of ['--ry', '--rx', '--mx', '--px', '--py']) tilt.style.removeProperty(v);
  });
  let swapTimer = 0;
  let current = null;
  let before = null;        // ficha de estado o país a la que volver desde un municipio o una unidad
  let unitParent = null;    // ficha desde la que se abrió la unidad (municipio o estado): a ella vuelve la flecha de la unidad
  let countryTitle = '';    // nombre del país enfocado: primer paso de la ruta
  /** Niveles por encima de la ficha `next`, del país hacia abajo: [{ go, label }]. */
  const crumbsFor = (next) => {
    if (next.home) return [];
    const out = [{ go: 'pais', label: countryTitle || 'País' }];
    if (next.ent) return out;
    if (before?.ent) out.push({ go: 'estado', label: before.title });
    if (next.unit && unitParent?.muni) out.push({ go: 'padre', label: unitParent.title });
    if (next.unit && unitParent?.grupo) out.push({ go: 'padre', label: unitParent.title });
    return out;
  };
  const crumbsHtml = (list) => list.map((c) => `<button type="button" data-go="${c.go}" title="Ir a ${esc(c.label)}">${esc(c.label)}</button>`).join('<i aria-hidden="true">›</i>');
  const paintCrumbs = (next) => {
    const list = crumbsFor(next);
    crumbsEl.hidden = !list.length;
    crumbsEl.innerHTML = crumbsHtml(list);
    paintRuta(next, list);
  };
  // la misma ruta, arriba a la izquierda sobre el mapa: se ve aunque la ficha esté oculta y deja volver entre lugares en un toque
  const ruta = document.createElement('nav');
  ruta.className = 'map-ruta';
  ruta.setAttribute('aria-label', 'Ubicación en el mapa');
  ruta.hidden = true;
  ruta.innerHTML = '<div class="ent-crumbs" hidden></div><span class="map-ruta-kicker"></span><strong class="map-ruta-title"></strong>';
  ruta.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-go]');
    if (b) card.goTo(b.dataset.go);
  });
  let rutaVisible = false;
  const paintRuta = (next, list) => {
    if (!ruta.isConnected) el.parentElement?.appendChild(ruta);
    const rc = ruta.querySelector('.ent-crumbs');
    rc.hidden = !list.length;
    rc.innerHTML = crumbsHtml(list);
    ruta.querySelector('.map-ruta-kicker').textContent = next.home ? '' : (next.kicker || '');   // en el país el rótulo es "Reporte de ventas": sobra
    ruta.querySelector('.map-ruta-title').textContent = next.title || '';
    ruta.style.setProperty('--acc', next.accent || 'var(--data-acc-default)');
    rutaVisible = !!next.title;
  };
  const syncRuta = () => { ruta.hidden = !(rutaVisible && el.classList.contains('on')); };
  const paint = (next) => {
    current = next;
    clearTimeout(swapTimer);   // un intercambio pendiente no puede pintar contenido viejo encima de este
    const apply = () => {
      el.style.setProperty('--acc', next.accent || 'var(--data-acc-default)');
      paintCrumbs(next);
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
      el.querySelector('.ent-close').hidden = !next.country || !!next.back;   // cerrar el mapa: solo en la ficha del pais
      el.classList.toggle('is-country', !!next.country);
      el.classList.add('on');
      el.classList.remove('swap');
      sync();
      fitSoon();   // otro contenido, otro alto
      // la leyenda de cumplimiento (map-unidades.js) lleva su barra al color de lo que se muestra
      document.dispatchEvent(new CustomEvent('simi-cump-focus', { detail: { color: next.accent, title: next.title, cump: next.cump, data: next.data } }));
    };
    if (!el.classList.contains('on') || reducedMotion()) { apply(); return; }
    el.classList.add('swap');
    clearTimeout(swapTimer);
    swapTimer = setTimeout(apply, 180);
  };
  card = {
    el,
    showCountry(p) {
      if (!p) { clearTimeout(swapTimer); el.classList.remove('on'); sync(); return; }
      before = null;
      countryTitle = p.name || p.pais || '';
      paint({
        home: true,
        country: true,
        mini: { iso: p.iso, cumpl: p.CumpMeta },
        accent: cumpColor(p.CumpMeta),
        cump: p.CumpMeta,   // % de cumplimiento (la barra de la leyenda llega hasta aquí)
        kicker: 'Reporte de ventas',
        title: p.name || p.pais || '',
        periodo: periodo(p.Periodo),
        ...ficha(fichaData('pais', p)),
        note: 'Toca un estado para ver su detalle.',
        back: false,
      });
    },
    showEntity(p) {
      before = null;
      paint({
        ent: true,
        country: true,
        mini: p.iso ? { iso: p.iso, cumpl: p.CumpMeta } : null,
        accent: p.hasData === false ? 'var(--data-band-none)' : cumpColor(p.CumpMeta),
        cump: p.CumpMeta,   // % de cumplimiento (la barra de la leyenda llega hasta aquí)
        kicker: LEVEL[p.iso] || 'Entidad',
        title: p.nombre || '',
        periodo: periodo(p.Periodo),
        ...ficha(fichaData('estado', p)),
        note: p.hasData === false ? 'Este polígono aún no tiene métricas en el corte.' : '',
        back: true,
      });
    },
    showUnit(p, c) {
      if (current && !current.unit) {
        unitParent = current;                        // la flecha de la unidad vuelve al municipio, al grupo filtrado o al estado
        if (!current.muni && !current.grupo) before = current;   // municipio y grupo no pisan la ficha de estado: su flecha la necesita
      }
      setMinimapFocus({ entity: minimapFocus?.entity || null, unit: c ? { lon: c[0], lat: c[1], color: cumpColor(p.cump), ind: p.ind } : null });
      paint({
        unit: true,
        country: true,
        mini: p.pais ? { iso: p.pais, cumpl: p.cump } : null,
        accent: cumpColor(p.cump),
        cump: p.cump,   // % de cumplimiento (la barra de la leyenda llega hasta aquí)
        kicker: p.div === 'SUC' ? 'Sucursal' : p.div === 'FRA' ? 'Franquicia' : 'Unidad',
        title: p.name || p.cve || '',
        periodo: '',
        ...ficha(fichaData('unidad', p)),
        note: '',
        back: true,
      });
    },
    /** Municipio elegido dentro del estado: la ficha muestra sus totales (sumados de sus unidades). */
    showMunicipio(m) {
      if (current && !current.unit && !current.muni && !current.grupo) before = current;   // desde un grupo filtrado se vuelve al estado
      paint({
        muni: true,
        country: true,
        mini: null,
        accent: cumpColor(m.cump),
        cump: m.cump,   // % de cumplimiento (la barra de la leyenda llega hasta aquí)
        kicker: 'Municipio',
        title: m.name || '',
        periodo: '',
        ...ficha({ importe: m.imp, meta: m.meta, cumpl: m.cump, crec: null, tick: m.tick, farm: m.units, pxf: m.pxf, pxn: m.pxn, exc: null, desab7: null, desabSF: null, inv: null }),
        note: m.units ? '' : 'Ninguna unidad cae dentro de este municipio.',
        back: true,
      });
    },
    isMunicipio() { return !!current?.muni; },
    /** El municipio se soltó mientras se ve una unidad suya (p. ej. al alejar a mano): sale de la ruta y de la flecha. */
    forgetMunicipio() {
      if (!unitParent?.muni) return;
      unitParent = before;
      if (current) paintCrumbs(current);
    },
    /** Resultado del buscador (razón social, contacto, ciudad, dirección): la ficha muestra el filtro y los totales de sus
     *  unidades. Es excluyente con municipio y unidad: lo que hubiera elegido se apaga aquí mismo. */
    showGrupo({ field, label, stats }) {
      if (current?.unit) {   // la unidad deja de estar elegida sin volar: el encuadre lo pone el grupo
        hooks.onUnitLeave({ fly: false });
        setMinimapFocus({ entity: minimapFocus?.entity || null, unit: null });
      }
      if (current?.muni) hooks.onMunicipioLeave();
      unitParent = null;
      if (current && !current.unit && !current.muni && !current.grupo) before = current;
      const n = stats.units || 0;
      paint({
        grupo: true,
        country: true,
        mini: null,
        accent: cumpColor(stats.cump),
        cump: stats.cump,   // % de cumplimiento (la barra de la leyenda llega hasta aquí)
        kicker: GRUPO_LABEL[field] || 'Filtro',
        title: label || '',
        periodo: '',
        ...ficha({ importe: stats.imp, meta: stats.meta, cumpl: stats.cump, crec: null, tick: stats.tick, farm: n, pxf: stats.pxf, pxn: stats.pxn, exc: null, desab7: null, desabSF: null, inv: null }),
        note: n ? `Solo se ven las ${n.toLocaleString('es-MX')} unidades de este filtro. Vuelve para ver todas.` : 'Ninguna unidad coincide con este filtro.',
        back: true,
      });
    },
    isGrupo() { return !!current?.grupo; },
    /** Refleja en el botón el fondo activo del mapa (terreno, satélite, colores o ninguno). */
    setTerreno({ label, on, hidden = false }) {
      const btn = viewsEl.querySelector('button.ent-terreno');
      if (!btn) return;
      btn.hidden = hidden;
      btn.classList.toggle('on', on);
      btn.querySelector('.ent-lb').textContent = label;
      btn.setAttribute('aria-label', 'Fondo del mapa: ' + label);
    },
    /** Quita el filtro del buscador y vuelve a la ficha del estado o del país. */
    leaveGrupo() {
      if (!current?.grupo) return false;
      current = null;
      clearTimeout(swapTimer);
      hooks.onGrupoLeave();
      if (before) paint(before); else { el.classList.remove('on'); sync(); }
      return true;
    },
    /** Quita el municipio elegido y vuelve a la ficha del estado. */
    leaveMunicipio() {
      if (!current?.muni) return false;
      current = null;
      clearTimeout(swapTimer);
      hooks.onMunicipioLeave();
      if (before) paint(before); else { el.classList.remove('on'); sync(); }
      return true;
    },
    isUnit() { return !!current?.unit; },
    /** Un paso de la ruta: 'pais' vuelve al país; 'estado' deja unidad, municipio o filtro y encuadra el estado; 'padre' deja
     *  la unidad y vuelve al municipio o filtro desde el que se abrió. */
    goTo(level) {
      if (level === 'pais') { hooks.onHome(); return; }
      card.leaveUnit();
      if (level !== 'estado') return;
      card.leaveMunicipio();
      card.leaveGrupo();
      hooks.onFrameEstado();
    },
    /** Cierra la ficha de unidad y vuelve a la de entidad o pais. */
    leaveUnit({ fly = true } = {}) {
      if (!current?.unit) return false;
      // la ficha deja de ser de unidad antes de avisar: si el aviso oculta la ficha (hide), no vuelve a avisar
      current = null;
      clearTimeout(swapTimer);
      hooks.onUnitLeave({ fly });   // la unidad deja de estar elegida: se quita su radio (fly: false al alejar a mano)
      setMinimapFocus({ entity: minimapFocus?.entity || null, unit: null });
      const back = unitParent || before;   // se lee después del aviso: si este ocultó la ficha, no vuelve nada
      unitParent = null;
      if (back) paint(back); else { el.classList.remove('on'); sync(); }
      return true;
    },
    /** Muestra la ficha (y sus botones): un toque sobre un estado, un municipio o un marcador. */
    reveal() {
      if (revealed) return;
      revealed = true;
      el.classList.add('revealed');
      sync();
    },
    /** Vuelve a ocultarla (de vuelta al país): su contenido se queda al día para el siguiente toque. */
    conceal() {
      if (!CARD_ON_TAP || !revealed) return;
      revealed = false;
      el.classList.remove('revealed');
      sync();
    },
    isRevealed() { return revealed; },
    /** Qué muestra la ficha (nivel y nombre): si un toque no lo cambia, el toque la oculta o la muestra. */
    contentKey() { return current ? (current.kicker || '') + '|' + (current.title || '') : ''; },
    hide() {
      if (current?.unit) hooks.onUnitLeave({ fly: false });   // al ocultar la ficha solo se quita el radio, sin vuelo
      const wasMuni = !!current?.muni, wasGrupo = !!current?.grupo || !!unitParent?.grupo;
      current = null; before = null; unitParent = null; clearTimeout(swapTimer); el.classList.remove('on', 'swap');
      sync();
      if (wasMuni) hooks.onMunicipioLeave();
      if (wasGrupo) hooks.onGrupoLeave();
    },
    sync,
  };
  return card;
}

/** Elige un estado por su nombre (lo usa el buscador). Devuelve false si ese estado no está cargado. */
export function selectEntidadByNombre(map, nombre) {
  const want = normEnt(nombre);
  for (const [id, props] of map.__entById || []) {
    if (normEnt(props.nombre) === want) { selectEntidad(map, { id, properties: props }); return true; }
  }
  return false;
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

// Vistas del selector: "Países" y "Estados" son interruptores independientes. Con los dos encendidos (predeterminado) la
// narrativa del zoom arranca en el país: su relleno con su colorimetría, y al acercar nacen los estados, luego los municipios
// y las unidades. Con solo "Estados" arranca ya en los estados: se ven desde el nivel país y el país les cede el relleno.
// Con "Estados" apagado la capa de estados no se ve ni recibe el puntero, a ningún zoom.
let estadosOn = true;       // la capa de estados existe en pantalla
let estadosView = false;    // los estados se ven desde el nivel país (Estados encendido y Países apagado)
// los estados reciben el puntero desde el nivel país, aunque con "Países" su relleno aún no se vea: al pasar se ilumina su
// contorno y un clic lleva directo al estado, sin tener que acercar antes (un paso menos para llegar a la unidad)
const zoomShown = (map) => estadosOn && (map.__entReveal || 0) > 0.5;

/** Pais con el color de su cumplimiento de meta; se desvanece cuando aparecen las entidades. */
export function paintCountryFill(map) {
  if (!map.getLayer('focus-fill')) return;
  const iso = map.__entIso || 'MX';
  const pais = (map.__entPaises || []).find((p) => p.iso === iso);
  const color = cumpColor(pais?.CumpMeta);
  if (map.__focusColor !== color) { map.__focusColor = color; map.setPaintProperty('focus-fill', 'fill-color', color); map.fire('paiscolor', { color }); }
  const t = map.__focusT || 0;
  // el relleno del país cede su sitio a los estados en cuanto estos se ven: desde el nivel país con "Estados", al acercar con "Países"
  // (con la capa de estados apagada no hay quien lo reemplace: el país conserva su relleno a cualquier zoom)
  const yield_ = !estadosOn ? 0 : estadosView ? Math.max(map.__entZoom || 0, map.__entReveal || 0) : (map.__entZoom || 0);
  map.setPaintProperty('focus-fill', 'fill-opacity', +(FILL_OPACITY * t * (1 - 0.9 * yield_)).toFixed(3));
}

// En claro el mapa (sobre todo el fondo Clásico) es claro y las bandas claras (menta, amarillo) se perdían: el relleno sube un
// poco y el contorno usa el mismo color oscurecido sin cambiar el tono (regla de temas: en claro se agrega borde, no otro relleno)
const lightMode = () => document.documentElement.dataset.mode === 'light';

/** line-color de los contornos: cada color de banda con su luminosidad limitada a --tone-icon-l (1 en oscuro = el color tal cual). */
function lineInk(map) {
  const maxL = parseFloat(token('--tone-icon-l'));
  const colors = new Set();
  for (const p of map.__entById?.values() || []) if (/^#[0-9a-f]{6}$/i.test(p.color || '')) colors.add(p.color);
  if (!colors.size || !(maxL < 1)) return ['get', 'color'];
  const pairs = [];
  for (const c of colors) pairs.push(c, toneInk(c, maxL));
  return ['match', ['get', 'color'], ...pairs, ['get', 'color']];
}

function paintLines(map) {
  if (!map.getLayer('ent-line')) return;
  const ink = lineInk(map);
  map.setPaintProperty('ent-line', 'line-color', ink);
  map.setPaintProperty('ent-hi', 'line-color', ink);
  map.setPaintProperty('ent-line', 'line-width', lightMode() ? 1.7 : 1.15);
}

// Colorimetría al acercar: el estado que se mira (el elegido o, en pleno gesto, el que queda al centro de la vista: "focus")
// se pinta con su color de cumplimiento todo el camino. Cuando ya casi llena la pantalla (su encuadre) el relleno empieza a
// desvanecerse y en FADE_SPAN niveles más desaparece; el contorno, con su color, se queda un nivel más y luego también se
// va. Así al nivel de las unidades el pin queda limpio, sin color encima. Al alejar es el mismo camino al revés.
const FADE_SPAN = 1.5;
const LINE_FADE_AFTER = 1;   // el contorno empieza a irse un nivel después que el relleno

/** fade: 0 = color pleno, 1 = sin relleno (encuadre del estado que se mira superado en FADE_SPAN niveles). */
function fillPaint(reveal, fade, dim, zf) {
  const k = lightMode() ? 1.6 : 1;   // en claro el relleno de datos se nota menos sobre la tierra clara
  const keep = 1 - fade;
  const full = FILL_OPACITY;   // todos los estados a color pleno (país, el que se mira y los de alrededor)
  const calm = (full * reveal * zf * keep).toFixed(3);
  const hot = (full * reveal * keep).toFixed(3);
  const over = (full * reveal * zf * keep).toFixed(3);
  const low = (0.085 * k * reveal * zf * keep).toFixed(3);   // los demás mientras hay uno elegido: atenuados para destacarlo
  return ['case',
    ['boolean', ['feature-state', 'selected'], false], Number(hot),
    ['boolean', ['feature-state', 'focus'], false], Number(hot),
    ['boolean', ['feature-state', 'hover'], false], Number(over),
    dim ? Number(low) : Number(calm),
  ];
}

function linePaint(reveal, lineFade, zf) {
  const keep = 1 - lineFade;
  const base = (0.55 * reveal * zf * keep).toFixed(3);
  const sel = Number((0.95 * reveal * keep).toFixed(3));
  return ['case',
    ['boolean', ['feature-state', 'selected'], false], sel,
    ['boolean', ['feature-state', 'focus'], false], sel,
    ['boolean', ['feature-state', 'hover'], false], Number((0.8 * reveal * zf * keep).toFixed(3)),
    Number(base),
  ];
}

/** Zoom de encuadre de cada estado (depende del tamaño de la ventana: se olvida al cambiarlo). */
const frameCache = new Map();
function cachedFrame(map, id) {
  if (!frameCache.has(id)) {
    const p = map.__entById?.get(id);
    frameCache.set(id, p ? entityFrameZoom(map, p) : null);
  }
  return frameCache.get(id);
}

/** El estado que se mira: el elegido o el del centro de la vista (desde medio nivel sobre el país). null a nivel país. */
function focusOf(map) {
  const sel = map.__entSelected;
  if (sel) return { id: sel.id, frame: sel.frameZoom };
  const base = map.__entBaseZoom;
  if (!estadosOn || base == null || map.getZoom() < base + COUNTRY_KEEP || !map.getLayer('ent-fill')) return null;
  const f = map.queryRenderedFeatures(viewCenter(map).point, { layers: ['ent-fill'] })[0];
  if (!f || f.id == null) return null;
  const frame = cachedFrame(map, f.id);
  return frame == null ? null : { id: f.id, frame };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** A nivel país: hasta medio nivel sobre su encuadre (COUNTRY_KEEP), sin estado elegido. */
function atCountryLevel(map) {
  return !map.__entSelected && map.__entBaseZoom != null && map.getZoom() < map.__entBaseZoom + COUNTRY_KEEP;
}

/** Recalcula el estado que se mira y cuánto se desvanecen relleno y contorno. true si algo cambió (hay que repintar). */
function updateFocusFade(map) {
  map.__viewCenterPt = viewCenter(map).pt;   // map-municipios.js mira el mismo centro (null fuera del globo)
  const f = focusOf(map);
  const z = map.getZoom();
  const fade = f ? clamp01((z - f.frame) / FADE_SPAN) : 0;
  const lineFade = f ? clamp01((z - f.frame - LINE_FADE_AFTER) / FADE_SPAN) : 0;
  const id = f && !map.__entSelected ? f.id : null;   // el elegido ya se pinta como tal
  let changed = false;
  if (id !== map.__entFocusId) {
    clearState(map, map.__entFocusId, 'focus');
    if (id != null) map.setFeatureState({ source: 'entidades', id }, { focus: true });
    map.__entFocusId = id;
    changed = true;
  }
  if (Math.abs(fade - (map.__entFade || 0)) > 0.02 || (fade !== map.__entFade && (fade === 0 || fade === 1))) { map.__entFade = fade; changed = true; }
  if (Math.abs(lineFade - (map.__entLineFade || 0)) > 0.02 || (lineFade !== map.__entLineFade && (lineFade === 0 || lineFade === 1))) { map.__entLineFade = lineFade; changed = true; }
  return changed;
}

function applyPaint(map) {
  if (!map.getLayer('ent-fill')) return;
  const reveal = estadosOn ? (map.__entReveal || 0) : 0;   // capa de estados apagada: ni polígonos ni etiquetas
  const fade = map.__entFade || 0;
  const lineFade = map.__entLineFade || 0;
  const dim = !!map.__entSelected;
  const zf = +(map.__entZoom = zoomFactor(map)).toFixed(2);
  paintCountryFill(map);
  const dur = reducedMotion() ? 0 : 650;
  map.setPaintProperty('ent-fill', 'fill-opacity-transition', { duration: dur });
  map.setPaintProperty('ent-line', 'line-opacity-transition', { duration: dur });
  // polígonos (relleno con su colorimetría y contorno): con "Estados" se ven desde el nivel país, sin esperar al zoom;
  // con "Países" nacen al acercar. Las etiquetas siempre llegan al acercar (abajo), para no amontonarse con los pines
  const zp = estadosView ? 1 : zf;
  map.setPaintProperty('ent-fill', 'fill-opacity', fillPaint(reveal, fade, dim, zp));
  map.setPaintProperty('ent-line', 'line-opacity', linePaint(reveal, lineFade, zp));
  map.setPaintProperty('ent-hi', 'line-opacity', ['case',
    ['boolean', ['feature-state', 'selected'], false], reveal * (1 - lineFade),
    ['boolean', ['feature-state', 'hover'], false], reveal * 0.7,   // también a nivel país: es la pista de que el estado se puede elegir
    0,
  ]);
  // la etiqueta de región llega a opacidad plena apenas el polígono se ve (zf > 0); la del país se apaga
  // antes de que aparezcan las regiones, así nunca se enciman
  if (map.getLayer('ent-label')) {
    map.setPaintProperty('ent-label', 'text-opacity-transition', { duration: dur });
    map.setPaintProperty('ent-label', 'text-opacity', Number(Math.min(1, reveal * zf * 3).toFixed(3)));
  }
  if (map.getLayer('pais-label')) {
    map.setPaintProperty('pais-label', 'text-opacity-transition', { duration: dur });
    map.setPaintProperty('pais-label', 'text-opacity', Number(((1 - Math.min(1, reveal * zf * 6)) * (map.__focusT || 0)).toFixed(3)));
  }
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
  for (const id of ['ent-fill', 'ent-line', 'ent-hi', 'ent-label', 'pais-label']) if (map.getLayer(id)) map.setFilter(id, filter);
}

function setStreet(map, t) {
  const next = Math.max(0, Math.min(1, t));
  if (Math.abs(next - (map.__entStreet || 0)) < 0.035 && next !== 0 && next !== 1) return;
  map.__entStreet = next;
  const dur = reducedMotion() ? 0 : 700;
  for (const [id, prop, max] of STREET_LAYERS) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, prop + '-transition', { duration: dur });
    map.setPaintProperty(id, prop, next * max);
  }
  // a nivel calle el fondo es como el de un mapa de calles: tierra solida y la vegetacion y el relieve del modo "Terreno"
  // muy tenues (si no, tinen de verde calles y edificios). Satelite y "Colores" van encima y no cambian.
  for (const [id, base, keep] of GROUND_LAYERS) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, 'fill-opacity-transition', { duration: dur });
    map.setPaintProperty(id, 'fill-opacity', base + (keep - base) * next);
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
    const faded = updateFocusFade(map);
    if (faded || Math.abs(zoomFactor(map) - (map.__entZoom || 0)) > 0.02) applyPaint(map);
    applyMunicipios(map);
  };
  map.on('move', () => { if (!raf) raf = requestAnimationFrame(tick); });
  map.on('resize', () => frameCache.clear());
}

function clearState(map, id, key) {
  if (id == null || !map.getSource('entidades')) return;
  try { map.setFeatureState({ source: 'entidades', id }, { [key]: false }); } catch (e) { /* el id ya no está */ }
}

export function clearEntidadSelection(map) {
  // el minimapa vuelve al país aunque no hubiera entidad elegida (p. ej. una unidad elegida desde el país)
  setMinimapFocus(null);
  card?.conceal();   // a nivel país la ficha vuelve a ocultarse hasta el siguiente toque
  const sel = map?.__entSelected;
  if (!sel) return false;
  clearState(map, sel.id, 'selected');
  map.__entSelected = null;
  setMinimapFocus(null);
  setUnidadesEntity('');
  setMunicipiosEntity(map, '');
  setStreet(map, 0);
  updateFocusFade(map);
  applyPaint(map);
  card?.hide();
  return true;
}

function selectEntidad(map, feature, { fly = true } = {}) {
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
  setMunicipiosEntity(map, p.nombre);
  ensureMunicipios(map);
  card?.showEntity(p);
  updateFocusFade(map);
  applyPaint(map);
  if (!fly) return;
  const motion = reducedMotion();
  if (motion) map.jumpTo({ ...(cam || {}), pitch: 0, bearing: 0 });
  else map.fitBounds(bounds, { padding: padding(), duration: 1500, pitch: 0, bearing: 0, essential: true });
}

/** Estado de la unidad: el mismo criterio que el filtro de unidades por entidad. */
function entidadDeUnidad(map, p) {
  const ent = p.ent ?? normEnt(p.estado);
  for (const [id, props] of map.__entById || []) {
    if (props.iso === p.pais && normEnt(props.nombre) === ent) return { id, properties: props };
  }
  return null;
}

const UNIT_ZOOM = 16;   // a este zoom ya se ven las calles y sus nombres

/** Zoom al que se ve la unidad con su radio entero: el diámetro cabe en la pantalla visible (sin las fichas), con tope en
 *  UNIT_ZOOM, donde ya se ven las calles. Sin radio, UNIT_ZOOM. */
function unitZoomFor(c, prot) {
  const r = Number(prot) || 0;
  if (!c || r <= 0) return UNIT_ZOOM;
  const pad = padding();
  const fitPx = Math.min(innerWidth - pad.left - pad.right, innerHeight - pad.top - pad.bottom) * 0.9;
  const z = Math.log2(fitPx * M_PER_PX * Math.cos(c[1] * Math.PI / 180) / (2 * r));
  return Math.max(10, Math.min(UNIT_ZOOM, z));
}

/** Centro de cámara para que la unidad quede en el centro del hueco libre (entre las fichas) y no en el del lienzo.
 *  Se calcula con la proyección Mercator (512 px por tile, como M_PER_PX), así el mapa no guarda ningún padding. */
function cameraCenterFor(map, c, zoom) {
  const pad = padding();
  const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const dx = (pad.left + (W - pad.left - pad.right) / 2) - W / 2;   // hueco libre respecto al centro del lienzo
  const dy = (pad.top + (H - pad.top - pad.bottom) / 2) - H / 2;
  const world = 512 * Math.pow(2, zoom);
  const lat0 = c[1] * Math.PI / 180;
  const ux = (c[0] + 180) / 360 * world;
  const uy = (0.5 - Math.log((1 + Math.sin(lat0)) / (1 - Math.sin(lat0))) / (4 * Math.PI)) * world;
  const cx = ux - dx, cy = uy - dy;
  const n = Math.PI - 2 * Math.PI * cy / world;
  return [cx / world * 360 - 180, 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))];
}

/** Vuelo a la unidad (c es el centro de cámara), con la misma animación que una entidad. */
function flyUnidad(map, c, zoom) {
  if (!c) return;
  const to = { center: c, zoom, pitch: 0, bearing: 0 };
  if (reducedMotion()) map.jumpTo(to);
  else map.flyTo({ ...to, duration: 1500, essential: true });
}

/** Espera pendiente de un pin: un pin nuevo la reemplaza, y el radio solo crece con la cámara ya sobre la unidad
 *  (un vuelo interrumpido también emite moveend, así que no basta con escuchar el primero). */
let arriveWait = null;
function growWhenArrived(map, c, zoom) {
  if (arriveWait) { arriveWait.map.off('moveend', arriveWait.fn); arriveWait = null; }
  const at = () => {
    const ctr = map.getCenter();
    return Math.abs(ctr.lng - c[0]) < 1e-4 && Math.abs(ctr.lat - c[1]) < 1e-4 && Math.abs(map.getZoom() - zoom) < 0.01;
  };
  if (at()) { growProteccion(map); return; }
  const fn = () => {
    if (!at()) return;
    map.off('moveend', fn);
    if (arriveWait?.fn === fn) arriveWait = null;
    growProteccion(map);
  };
  arriveWait = { map, fn };
  map.on('moveend', fn);
}

/** Pin de unidad: deja seleccionado su estado (al que se vuelve con el botón de vuelta), acerca la unidad y su radio crece al llegar. */
export function focusUnidad(map, p, c) {
  const feature = entidadDeUnidad(map, p);
  if (feature) selectEntidad(map, feature, { fly: false });
  card.showUnit(p, c);
  setProteccionSelected(map, p.cve);
  const zoom = c ? unitZoomFor(c, p.prot) : UNIT_ZOOM;   // el zoom de llegada depende del radio: el anillo entero debe caber
  const aim = c ? cameraCenterFor(map, c, zoom) : null;   // la unidad queda en el hueco libre, no bajo las fichas
  if (aim) growWhenArrived(map, aim, zoom);
  map.__unitZoom = zoom;   // alejarse a mano por debajo de este zoom suelta la unidad (followZoom)
  flyUnidad(map, aim, zoom);
}

// Navegación con el zoom (pellizco, rueda o los botones Acercar/Alejar): país → estado → municipio al acercar y unidad →
// municipio → estado → país al alejar, siempre sobre lo que queda al centro de la vista. Se entra a un nivel a medio zoom de
// su encuadre y se sale un zoom por debajo (la diferencia evita parpadeos). La unidad se elige con un toque y se suelta al
// alejarse 1.5 niveles de su llegada. Solo cuentan los gestos del usuario: los vuelos de la app no cambian de nivel.
const ENTER_BELOW = 0.5;
const LEAVE_BELOW = 1;
const UNIT_LEAVE_BELOW = 1.5;
const COUNTRY_KEEP = 0.6;   // hasta medio nivel sobre el encuadre del país se está a nivel país
const NAV_SETTLE_MS = 350;   // reposo tras el último gesto antes de cambiar de nivel

/** Centro del hueco libre entre las fichas (donde mira el usuario), en px y en coordenadas. */
function viewCenter(map) {
  const pad = padding();
  const el = map.getContainer();
  const x = (pad.left + el.clientWidth - pad.right) / 2;
  const y = (pad.top + el.clientHeight - pad.bottom) / 2;
  let pt = null;
  try {
    const ll = map.unproject([x, y]);
    if (Number.isFinite(ll.lng) && Number.isFinite(ll.lat)) pt = [ll.lng, ll.lat];
  } catch (e) { /* fuera del globo: sin centro geográfico */ }
  return { point: [x, y], pt };
}

/** Zoom al que se encuadra un estado (el mismo de selectEntidad). */
function entityFrameZoom(map, p) {
  return map.cameraForBounds([[p.bw, p.bs], [p.be, p.bn]], { padding: padding() })?.zoom;
}

/** zoomingOut: el gesto alejó la vista. Al alejar solo se sale de niveles: pasar sobre otro estado o municipio de camino al
 *  país no lo elige. */
function followZoom(map, zoomingOut) {
  // con un filtro del buscador abierto la navegación por niveles se pausa: acercar o alejar no elige estado ni municipio
  if (!card || !map.__entOn || card.isGrupo() || unidadesGrupoFijo()) return;
  const z = map.getZoom();
  let fromUnit = false;
  if (card.isUnit()) {
    if (map.__unitZoom == null || z >= map.__unitZoom - UNIT_LEAVE_BELOW) return;
    map.__unitZoom = null;
    card.leaveUnit({ fly: false });
    fromUnit = true;
  }
  const sel = map.__entSelected;
  // a nivel país (medio nivel sobre su encuadre) no queda ningún estado elegido: en los estados grandes su encuadre está casi
  // al del país y "un nivel por debajo" no llegaba nunca
  const countryLevel = map.__entBaseZoom != null && z < map.__entBaseZoom + COUNTRY_KEEP;
  if (sel && (z < sel.frameZoom - LEAVE_BELOW || countryLevel)) {
    // de vuelta al país, sin vuelo: la ficha vuelve a la del país
    clearEntidadSelection(map);
    card.showCountry((map.__entPaises || []).find((p) => p.iso === (map.__entIso || 'MX')));
    return;
  }
  if (!estadosOn || !map.getLayer('ent-fill')) return;
  const { point, pt } = viewCenter(map);
  const f = map.queryRenderedFeatures(point, { layers: ['ent-fill'] })[0];
  if (f && f.id !== sel?.id && !zoomingOut) {
    const frame = entityFrameZoom(map, propsOf(map, f));
    if (frame != null && z >= frame - ENTER_BELOW && !countryLevel) selectEntidad(map, f, { fly: false });
  }
  // la primera vez que se entra a un estado sus municipios aún se cargan: se decide al tenerlos (si la vista no se movió)
  if (map.__entSelected && pt) {
    const sel2 = map.__entSelected;
    ensureMunicipios(map).then(() => {
      if (map.__entSelected === sel2 && !map.isMoving()) followMunicipioZoom(map, pt, { enter: !zoomingOut, fromBelow: fromUnit });
    }, () => {});
  }
}

/** Marca los movimientos hechos por el usuario y, al terminar cada uno, ajusta el nivel (followZoom). */
function watchZoomNavigation(map) {
  if (map.__zoomNavBound) return;
  map.__zoomNavBound = true;
  // la rueda y el pellizco no animan (isEasing false) y en mapbox v3 llegan sin originalEvent; los botones sí animan y se marcan
  // con simiUser. Arrastrar también cuenta: al mover la vista a otro estado, el nivel lo sigue
  const mark = (e) => { if (e.simiUser || e.originalEvent || !map.isEasing()) map.__userMoved = true; };
  map.on('zoom', mark);
  map.on('drag', mark);
  // Cambiar de nivel cuesta (ficha, filtro de unidades, municipios: 100–250 ms en escritorio, más en una pantalla táctil). Si se
  // hiciera al terminar cada gesto, el siguiente pellizco arrancaría con el hilo ocupado y el zoom se sentiría trabado. Por eso
  // el nivel se ajusta cuando el usuario descansa: sin dedos en la pantalla y NAV_SETTLE_MS sin moverse. Un gesto nuevo lo pospone
  let touches = 0;
  let timer = 0;
  const canvas = map.getCanvasContainer();
  const run = () => {
    timer = 0;
    if (touches > 0 || map.isMoving()) return;   // touchend o el siguiente moveend lo vuelven a programar
    if (!map.__userMoved) return;
    map.__userMoved = false;
    const z = map.getZoom();
    const from = map.__navZoom ?? z;   // zoom al terminar el último ajuste: así una serie de pellizcos cuenta como un solo gesto
    map.__navZoom = z;
    followZoom(map, z < from - 0.05);
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(run, NAV_SETTLE_MS); };
  canvas.addEventListener('touchstart', (e) => { touches = e.touches.length; clearTimeout(timer); }, { passive: true });
  canvas.addEventListener('touchend', (e) => { touches = e.touches.length; if (!touches && map.__userMoved) later(); }, { passive: true });
  canvas.addEventListener('touchcancel', (e) => { touches = e.touches.length; if (!touches && map.__userMoved) later(); }, { passive: true });
  map.on('movestart', () => clearTimeout(timer));
  map.on('moveend', () => {
    // los vuelos de la app (sin gesto pendiente) dejan el zoom de partida del siguiente gesto
    if (!map.__userMoved) { map.__navZoom = map.getZoom(); return; }
    later();
  });
}

/** Encuadra el estado seleccionado. Devuelve false si no hay ninguno. */
export function frameEntidadSel(map) {
  const sel = map?.__entSelected;
  if (!sel) return false;
  const bounds = [[sel.bw, sel.bs], [sel.be, sel.bn]];
  map.fitBounds(bounds, { padding: padding(), duration: reducedMotion() ? 0 : 1500, pitch: 0, bearing: 0, essential: true });
  return true;
}

function hitUnits(map, point) {
  const layers = unidadesPointerLayers().filter((id) => map.getLayer(id));
  return layers.length > 0 && map.queryRenderedFeatures(hitArea(point), { layers }).length > 0;
}

function bind(map) {
  if (map.__entBound) return;
  map.__entBound = true;
  // al cambiar de modo: contornos (oscurecidos en claro) y relleno se vuelven a pintar
  onModeChange(() => { paintLines(map); applyPaint(map); });
  let hover = null;
  // resaltar el estado bajo el ratón: solo con FOLLOW_POINTER (ui-mode.js). La interfaz es táctil: sin hover, ni contorno que
  // se remarca al pasar ni relleno que cambia; el toque elige directo
  if (FOLLOW_POINTER) map.on('mousemove', 'ent-fill', (e) => {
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
  if (FOLLOW_POINTER) map.on('mouseleave', 'ent-fill', () => {
    clearState(map, hover, 'hover');
    hover = null;
    map.getCanvas().style.cursor = '';
    applyPaint(map);
  });
  let swallowed = false;
  map.on('click', 'ent-fill', (e) => {
    if (hitUnits(map, e.point) || !zoomShown(map)) return;
    if (unidadesGrupoFijo()) return;   // filtro del buscador abierto: tocar un estado no lo elige (sus pines sí se tocan)
    // a nivel país un toque abre la ficha del país (la reveal de abajo): a los estados se entra acercando o tocando ya cerca
    if (atCountryLevel(map)) return;
    const feature = e.features?.[0];
    if (!feature) return;
    swallowed = true;
    selectEntidad(map, feature);
  });
  // Toque sobre un estado, un municipio, un marcador o el país: alterna la ficha (CARD_ON_TAP), en todos los niveles. Si el
  // toque no cambió lo que muestra (el mismo país, estado, municipio o unidad) y ya se veía, se oculta; si se ocultaba o el
  // toque llevó a otra cosa (otro estado, un municipio, una unidad), se muestra con eso. En el vacío no hace nada.
  // Lo que había antes del toque se toma al apoyar el dedo: los manejadores del clic cambian la ficha antes que este
  let beforeTap = null;
  const snapTap = () => { beforeTap = { key: card?.contentKey(), shown: !!card?.isRevealed() }; };
  map.on('mousedown', snapTap);
  map.on('touchstart', snapTap);
  map.on('click', (e) => {
    // un grupo de unidades (burbuja con número) solo acerca el mapa: no abre la ficha aunque haya un estado debajo
    const groups = unidadesPointerLayers().filter((id) => !/-pt-/.test(id) && map.getLayer(id));
    if (groups.length && map.queryRenderedFeatures(hitArea(e.point), { layers: groups }).length) return;
    const tapLayers = ['ent-fill', 'mun-fill', 'focus-fill', ...unidadesPointerLayers().filter((id) => /-pt-/.test(id))].filter((id) => map.getLayer(id));
    if (!tapLayers.length || !map.queryRenderedFeatures(hitArea(e.point), { layers: tapLayers }).length) return;
    const snap = beforeTap;
    setTimeout(() => {   // tras los demás manejadores del clic (estado, municipio, unidad)
      if (snap?.shown && card?.contentKey() === snap.key) card.conceal();
      else card?.reveal();
    }, 0);
  });
  map.on('click', (e) => {
    if (swallowed) { swallowed = false; return; }
    if (e.simiHandled) return;   // otra capa ya subió de nivel con este clic: un clic, un nivel
    if (card?.isUnit()) {
      const hit = map.queryRenderedFeatures(hitArea(e.point), { layers: unidadesPointerLayers().filter((id) => map.getLayer(id)) });
      if (!hit.length) { e.simiHandled = true; card.leaveUnit(); }   // leaveUnit ya avisa con onUnitLeave
      return;
    }
    // con un municipio elegido, el clic fuera de él lo resuelve map-municipios.js (vuelve al estado, no al país): el polígono
    // del estado está oculto bajo los municipios y aquí parecería un clic fuera del estado
    if (card?.isMunicipio()) return;
    if (!map.__entSelected) return;
    const layers = ['ent-fill', ...unidadesPointerLayers()].filter((id) => map.getLayer(id));
    if (map.queryRenderedFeatures(hitArea(e.point), { layers }).length) return;
    hooks.onLeave();
  });
  watchStreets(map);
  watchZoomNavigation(map);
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

/** Corte horizontal más largo dentro del polígono: ahí cabe mejor el nombre, aunque la entidad sea cóncava. */
function widestChord(rings) {
  let s = Infinity;
  let n = -Infinity;
  for (const [, y] of rings[0]) { s = Math.min(s, y); n = Math.max(n, y); }
  let best = null;
  for (let i = 1; i < 24; i++) {
    const y = s + ((n - s) * i) / 24;
    const xs = [];
    for (const ring of rings) {
      for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) {
        const [x1, y1] = ring[j];
        const [x2, y2] = ring[k];
        if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const len = xs[q + 1] - xs[q];
      if (!best || len > best.len) best = { len, pt: [(xs[q] + xs[q + 1]) / 2, y] };
    }
  }
  return best;
}

/** Punto del nombre: la cuerda más larga entre todas las partes de la entidad (MultiPolygon incluido). */
function labelPoint(geometry) {
  if (!geometry) return null;
  const parts = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  let best = null;
  for (const rings of parts) {
    const c = widestChord(rings);
    if (c && (!best || c.len > best.len)) best = c;
  }
  return best?.pt || null;
}

/** Una etiqueta por entidad con su nombre, en un punto dentro del polígono. */
export function labelsOf(geo) {
  const features = [];
  for (const f of geo.features || []) {
    const pt = labelPoint(f.geometry);
    if (!pt || !f.properties?.nombre) continue;
    features.push({ type: 'Feature', properties: { nombre: f.properties.nombre, iso: f.properties.iso }, geometry: { type: 'Point', coordinates: pt } });
  }
  return { type: 'FeatureCollection', features };
}

// Contornos de detalle completo (los originales de Digital Room sin simplificar, scripts/build-geometry-hd.mjs): el mapa nace
// con entidades.geojson (reducido, ~0.4 MB) y cambia a estos en cuanto llegan. Si no llegan, se queda con el reducido.
const HD_FILE = '/map/entidades-hd.geojson';
let hdGeoms = null;   // promesa de { eid → geometría }; null tras un fallo, para reintentar la próxima vez

let hdNow = null;     // el mismo diccionario ya descargado (para quien no puede esperar, como la capa de estados de ExE)

/** Pide ya los contornos de detalle de los estados (warmup.js, con el mapa abierto o no). */
export function prefetchEntidadesHd() { return loadHd(); }

/** Contornos de detalle de los estados si ya llegaron ({ eid → geometría }); null si aún no. */
export function entidadesHdNow() { return hdNow; }

function loadHd() {
  if (!hdGeoms) {
    hdGeoms = getJson(HD_FILE);
    hdGeoms.then((hd) => { hdNow = hd; }, () => {});
    hdGeoms.catch((e) => { hdGeoms = null; console.warn('[simi] contornos de detalle de los estados: se usan los reducidos', e); });
  }
  return hdGeoms;
}

/** Copia de data con la geometría de detalle de cada estado que la tenga (no toca data: lo comparten la ficha y el resumen). */
function withHd(data, hd) {
  return { ...data, features: (data.features || []).map((f) => (hd[f.properties?.eid] ? { ...f, geometry: hd[f.properties.eid] } : f)) };
}

/** Cambia la fuente a los contornos de detalle cuando llegan (también tras un estilo nuevo, que vuelve a nacer reducido). */
function upgradeToHd(map, data) {
  loadHd().then((hd) => {
    if (map.getSource('entidades') && map.__entData === data) map.getSource('entidades').setData(withHd(data, hd));
  }, () => {});
}

function addLayers(map, data) {
  for (const f of data.features || []) if (f.properties) f.properties.id = f.id;
  remember(map, data);
  map.__entData = data;
  if (map.getSource('entidades')) {
    map.getSource('entidades').setData(data);
    map.getSource('entidades-labels').setData(labelsOf(data));
    paintLines(map);
    upgradeToHd(map, data);
    return;
  }
  map.addSource('entidades', { type: 'geojson', data, promoteId: 'id' });
  upgradeToHd(map, data);
  map.addSource('entidades-labels', { type: 'geojson', data: labelsOf(data) });
  // bajo los pines de competencia (si ya existen) y, si no, bajo las unidades
  const before = map.getLayer('competencia-pins') ? 'competencia-pins'
    : map.getLayer('unidades-cl-0-r2') ? 'unidades-cl-0-r2' : undefined;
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
  map.addLayer({
    id: 'ent-label',
    type: 'symbol',
    source: 'entidades-labels',
    filter,
    layout: {
      'text-field': ['get', 'nombre'],
      'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 7, 13],
      'text-max-width': 7,
      // nunca se ocultan por colisión con otra etiqueta, calle o unidad: siguen visibles mientras el polígono esté
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: {
      ...overlayPaint()['ent-label'],   // color y halo del modo (map-theme.js)
      'text-halo-width': 1.4,
      'text-opacity': 0,
      'text-opacity-transition': { duration: 0 },
    },
  }, before);
  bind(map);
  paintLines(map);
}

/** Un nombre por país, en el centro de su contorno (mismo criterio que las regiones). */
async function addPaisLabels(map, paises) {
  if (map.getSource('pais-labels')) return;
  const feats = await Promise.all(paises.map(async (p) => {
    const outline = await getJson(`/map/outline-${p.iso.toLowerCase()}.json`).catch(() => null);
    const pt = outline?.rings && labelPoint({ type: 'MultiPolygon', coordinates: outline.rings.map((ring) => [ring]) });
    return pt ? { type: 'Feature', properties: { nombre: p.name, iso: p.iso }, geometry: { type: 'Point', coordinates: pt } } : null;
  }));
  if (!map.getStyle() || map.getSource('pais-labels')) return;
  map.addSource('pais-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: feats.filter(Boolean) } });
  map.addLayer({
    id: 'pais-label',
    type: 'symbol',
    source: 'pais-labels',
    filter: ['==', ['get', 'iso'], map.__entIso || 'MX'],
    layout: {
      visibility: map.__paisesOn === false ? 'none' : 'visible',   // vista Países del selector (stage.js)
      'text-field': ['get', 'nombre'],
      'text-transform': 'uppercase',
      'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, 12, 6, 17],
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: {
      ...overlayPaint()['pais-label'],   // color y halo del modo (map-theme.js)
      'text-halo-width': 1.4,
      'text-opacity': 0,
      'text-opacity-transition': { duration: 0 },
    },
  });
}

export async function loadEntidadesLayer(map) {
  const { geo, paises } = await loadData();
  map.__entPaises = paises;
  paintCountryFill(map);
  if (!map.getStyle()) return;
  addLayers(map, geo);
  await addPaisLabels(map, paises);
  setFilter(map);
  if (map.__entOn) revealEntidades(map);
}

export function setEntidadesCountry(map, iso, baseZoom) {
  map.__entIso = iso;
  fichaCur = currencyOf(iso);
  if (baseZoom != null) map.__entBaseZoom = baseZoom;
  paintCountryFill(map);
  clearEntidadSelection(map);
  setFilter(map);
}

/** Vista "Estados" del selector: `on` enciende o apaga la capa; `fromCountry` (Países apagado) la muestra desde el nivel país
 *  en vez de hacerla nacer al acercar. */
export function setEntidadesView(map, on, fromCountry = false) {
  estadosOn = !!on;
  estadosView = estadosOn && !!fromCountry;
  if (!map) return;
  applyPaint(map);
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
