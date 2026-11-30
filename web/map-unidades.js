/** Capa de unidades (JSON_BD → unidades.geojson): pin SVG + triángulo de cumplimiento y ficha. */
import { hitArea, isTouch } from './map-touch.js';
import { use3D, FOLLOW_POINTER } from './ui-mode.js';
import { addProteccionLayers, setProteccionFocus, setProteccionLive, setProteccionSelected } from './map-proteccion.js';
import { addCompetenciaLayers, setCompetenciaFocus, setCompetenciaLive } from './map-competencia.js';
import { getJson, getText } from './assets.js';
import { token } from './theme-tokens.js';

const ICON = {
  SNN: 'z_Ico_blue.svg', S1N: 'z_Ico_blue6.svg', S0N: 'z_Ico_blue6n.svg',
  S11: 'z_Ico_blue1.svg', S12: 'z_Ico_blue2.svg', S13: 'z_Ico_blue3.svg',
  S14: 'z_Ico_blue4.svg', S15: 'z_Ico_blue5.svg',
  S01: 'z_Ico_blue1n.svg', S02: 'z_Ico_blue2n.svg', S03: 'z_Ico_blue3n.svg',
  S04: 'z_Ico_blue4n.svg', S05: 'z_Ico_blue5n.svg',
  SN1: 'z_Ico_blue01.svg', SN2: 'z_Ico_blue02.svg', SN3: 'z_Ico_blue03.svg',
  SN4: 'z_Ico_blue04.svg', SN5: 'z_Ico_blue05.svg',
  FNN: 'z_Ico_green.svg', F1N: 'z_Ico_green6.svg', F0N: 'z_Ico_green6n.svg',
  F11: 'z_Ico_green1.svg', F12: 'z_Ico_green2.svg', F13: 'z_Ico_green3.svg',
  F14: 'z_Ico_green4.svg', F15: 'z_Ico_green5.svg',
  F01: 'z_Ico_green1n.svg', F02: 'z_Ico_green2n.svg', F03: 'z_Ico_green3n.svg',
  F04: 'z_Ico_green4n.svg', F05: 'z_Ico_green5n.svg',
  FN1: 'z_Ico_green01.svg', FN2: 'z_Ico_green02.svg', FN3: 'z_Ico_green03.svg',
  FN4: 'z_Ico_green04.svg', FN5: 'z_Ico_green05.svg',
};

// banda de colorimetría (0 = ≥105 % … 4 = <97 %, 5 = sin meta); el grupo usa Σ importe ÷ Σ meta como Digital Room
const RATIO = ['/', ['get', 'imp'], ['get', 'meta']];
const CLUSTER_BAND = [
  'case',
  ['any', ['!', ['to-boolean', ['get', 'meta']]], ['==', ['get', 'meta'], 0]], 0,
  ['>=', RATIO, 1.05], 0,
  ['>=', RATIO, 1.03], 1,
  ['>=', RATIO, 1], 2,
  ['>=', RATIO, 0.97], 3,
  4,
];
const POINT_BAND = [
  'case',
  ['!', ['has', 'cump']], 5,
  ['>=', ['get', 'cump'], 1.05], 0,
  ['>=', ['get', 'cump'], 1.03], 1,
  ['>=', ['get', 'cump'], 1], 2,
  ['>=', ['get', 'cump'], 0.97], 3,
  4,
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
}

function pct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return (n * 100).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
}

function pxn(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return Math.round(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function tickets(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('es-MX', { maximumFractionDigits: 0 });
}

function row(label, value) {
  return `<p><b>${label}</b><b>${value}</b></p>`;
}

/** Filas de la ficha de una unidad (misma info que tenia la infowindow). */
export function unidadRowsHtml(p) {
  const bogota = p.estado === 'BOGOTA';
  const razon = p.razon ? String(p.razon).split(',')[0].trim() : '';
  const contacto = p.contacto ? String(p.contacto).slice(0, 20) : '-';
  const div = p.div || 'SIN DIVISION';
  let body = row('División', esc(div));
  body += row('Estado', esc(p.estado || 'SIN ESTADO'));
  if (!bogota) {
    body += row('Municipio', esc(p.mun || 'SIN MUNICIPIO'));
    body += row('Razón social', esc(razon || 'SIN RAZON SOCIAL'));
    body += row('Contacto', esc(contacto));
    body += row('Protección', p.prot ? esc(p.prot) + ' m' : 'SIN PROTECCION');
  }
  body += row('Importe proy.', money(p.imp));
  if (!bogota) {
    body += row('Cump. meta', p.cump == null || p.cump === '' ? '-' : pct(p.cump));
    body += row('% Crec. AA', p.crec == null || p.crec === '' ? '-' : pct(p.crec));
    body += row('PxN', pxn(p.pxn));
  } else {
    if (p.impAcum) body += row('Importe acum.', money(p.impAcum));
    if (p.tckAcum) body += row('Tickets acum.', tickets(p.tckAcum));
  }
  return body;
}

const hooks = { onSelect() {} };
export function bindUnidadHooks(next) { Object.assign(hooks, next || {}); }

/** Color de la banda de cumplimiento (sin meta: gris). */
export function cumpColor(cump) {
  if (cump == null || cump === '' || !Number.isFinite(Number(cump))) return dataColor('--data-band-none');
  return BANDS[bandOf(Number(cump))]?.color || dataColor('--data-band-none');
}

// colorimetría de cumplimiento (--data-* de tokens.css): igual en todos los modos, así que se lee una vez y se guarda
const dataColors = new Map();
function dataColor(name) {
  let c = dataColors.get(name);
  if (!c) { c = token(name); if (c) dataColors.set(name, c); }
  return c;
}

function withViewBox(svg) {
  if (/viewBox\s*=/i.test(svg)) return svg;
  return svg.replace(/<svg\b([^>]*)>/i, (full, attrs) => {
    const w = (/\bwidth="([\d.]+)"/i.exec(attrs) || [])[1] || '36';
    const h = (/\bheight="([\d.]+)"/i.exec(attrs) || [])[1] || '50';
    return `<svg${attrs} viewBox="0 0 ${w} ${h}">`;
  });
}

function opaquePixels(image) {
  const data = image.data;
  let n = 0;
  for (let i = 3; i < data.length; i += 16) if (data[i] > 16) n++;
  return n;
}

async function rasterSvg(url) {
  const svg = withViewBox(await getText(url));
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const scale = 2;
  const w = 36 * scale;
  const h = 50 * scale;
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  } catch (e) {
    bitmap = null;
  }
  if (!bitmap) {
    const obj = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(url));
        el.src = obj;
      });
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const image = canvas.getContext('2d').getImageData(0, 0, w, h);
      if (!opaquePixels(image)) throw new Error('svg vacio ' + url);
      return { image, pixelRatio: scale };
    } finally {
      URL.revokeObjectURL(obj);
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (opaquePixels(image)) return { image, pixelRatio: scale };
  const obj = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(url));
      el.src = obj;
    });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, w, h);
    const painted = ctx.getImageData(0, 0, w, h);
    if (!opaquePixels(painted)) throw new Error('svg vacio ' + url);
    return { image: painted, pixelRatio: scale };
  } finally {
    URL.revokeObjectURL(obj);
  }
}

function iconImageExpr() {
  const expr = ['match', ['get', 'ind']];
  for (const code of Object.keys(ICON)) expr.push(code, ['image', code]);
  expr.push(['image', 'SNN']);
  return expr;
}

export const BANDS = [
  { min: 1.05, label: '≥ 105 %', note: 'Supera meta' },
  { min: 1.03, label: '103 – 104.9 %', note: 'Muy bien' },
  { min: 1, label: '100 – 102.9 %', note: 'En meta' },
  { min: 0.97, label: '97 – 99.9 %', note: 'Cerca' },
  { min: -Infinity, label: '< 97 %', note: 'Debajo' },
].map((b, i) => Object.defineProperty(b, 'color', { enumerable: true, get: () => dataColor('--data-band-' + i) }));   // --data-band-0..4

export function unidadIcon(ind) { return '/map/icons/' + (ICON[ind] || ICON.SNN); }

const PIN_KEY = [
  ['z_Ico_blue.svg', 'Sucursal', 'pin azul'],
  ['z_Ico_green.svg', 'Franquicia', 'pin verde'],
  ['z_Ico_green1.svg', 'Crece vs año ant.', '▲ arriba'],
  ['z_Ico_blue5n.svg', 'Decrece vs año ant.', '▼ abajo'],
  ['z_Ico_green6.svg', 'Sin meta', '▲ gris'],
  ['z_Ico_blue03.svg', 'Sin dato de crec.', 'sin ▲'],
];

let legendEl = null;

/** Posición (0–1) de un cumplimiento en la tira de la leyenda: cinco tramos iguales, de < 97 % a ≥ 105 %, con los cortes de
 *  BANDS. Los extremos se estiran a 85 % y 115 % para que algo fuera de escala no quede pegado al borde. */
const SCALE = [0.85, 0.97, 1, 1.03, 1.05, 1.15];
function scalePos(c) {
  if (!Number.isFinite(c)) return 0;
  if (c <= SCALE[0]) return 0;
  for (let i = 0; i < SCALE.length - 1; i++) {
    if (c <= SCALE[i + 1]) return (i + (c - SCALE[i]) / (SCALE[i + 1] - SCALE[i])) / (SCALE.length - 1);
  }
  return 1;
}
const SHOW_PIN_KEY = false;   // sección "Pin de la unidad" de la leyenda de cumplimiento (apagada por ahora)

/** Card de colorimetría (equivalente al tabulador “% CUMPLIMIENTO META” de Digital Room). */
export function createCumpLegend() {
  const el = document.createElement('aside');
  el.className = 'cump-legend';
  el.setAttribute('aria-label', 'Colorimetría de unidades por cumplimiento de meta');
  const bands = BANDS.map((b, i) => `
    <li style="--c:${b.color};--i:${i}" data-band="${i}">
      <i aria-hidden="true"></i><span>${b.label}</span><em>${b.note}</em><b class="cl-n">–</b>
    </li>`).join('');
  // la sección "Pin de la unidad" está apagada (SHOW_PIN_KEY): la leyenda deja solo la colorimetría. true la vuelve a mostrar
  const pins = PIN_KEY.map(([file, label, hint], i) => `
    <li style="--i:${i}"><img src="/map/icons/${file}" alt="" width="18" height="25"><span>${label}<small>${hint}</small></span></li>`).join('');
  const strip = BANDS.map((b, i) => `<li style="--c:${b.color}" data-band="${i}" title="${b.note}">${b.label.replace(/ /g, '').replace('–', ' a ').replace('≥', '≥').replace('%', '')}</li>`).reverse().join('');
  el.innerHTML = `
    <div class="cl-card">
      <span class="cl-sheen" aria-hidden="true"></span>
      <header>
        <div><span class="cl-kicker">Unidades</span><h4>% Cumplimiento meta</h4></div>
        <button type="button" class="cl-toggle" aria-expanded="true" aria-label="Contraer leyenda"><i class="ti ti-chevron-down" aria-hidden="true"></i></button>
      </header>
      <ul class="cl-strip" aria-hidden="true">${strip}</ul>
      <div class="cl-progress" aria-hidden="true"><i></i></div>
      <p class="cl-focus" aria-live="polite"><b></b><span></span></p>
      <p class="cl-status" role="status">Cargando unidades…</p>
      <div class="cl-body"><div>
        <ul class="cl-bands">${bands}</ul>
        ${SHOW_PIN_KEY ? `<h5>Pin de la unidad</h5><ul class="cl-pins">${pins}</ul>` : ''}
        <p class="cl-note">Grupos: Σ importe ÷ Σ meta</p>
      </div></div>
    </div>`;
  el.classList.add('loading');
  const card = el.querySelector('.cl-card');
  const toggle = el.querySelector('.cl-toggle');
  const setOpen = (open) => {
    el.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Contraer leyenda' : 'Expandir leyenda');
  };
  toggle.addEventListener('click', () => setOpen(el.classList.contains('collapsed')));
  if (matchMedia('(max-width: 560px)').matches) setOpen(false);
  card.addEventListener('pointermove', (e) => {
    if (!FOLLOW_POINTER || (e.pointerType || 'mouse') !== 'mouse' || !use3D('cards')) return;   // la inclinacion sigue al raton; con el dedo o en 2D la leyenda se queda quieta
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    card.style.setProperty('--ry', (x * 14).toFixed(2) + 'deg');
    card.style.setProperty('--rx', (-y * 12).toFixed(2) + 'deg');
    card.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  card.addEventListener('pointerleave', () => {
    card.style.removeProperty('--ry');
    card.style.removeProperty('--rx');
    card.style.removeProperty('--mx');
  });
  // La barra de la leyenda sigue a la selección: lo que muestra la ficha (país, estado, municipio o unidad, map-entidades.js)
  // avisa con su color y su % de cumplimiento. Con la leyenda contraída, la barra (el degradado de las cinco bandas, en el
  // mismo orden que la tira: de < 97 % a ≥ 105 %) se llena animada solo hasta ese %, con una marca de su color al final;
  // la banda se resalta en la tira y debajo van el nombre, el % y la banda. Expandida, el degradado se ve completo.
  document.addEventListener('simi-cump-focus', (e) => {
    const { color, title, cump } = e.detail || {};
    const band = BANDS.findIndex((b) => b.color.toLowerCase() === String(color || '').toLowerCase());
    el.classList.toggle('has-sel', band >= 0);
    if (band < 0) return;
    el.style.setProperty('--sel', color);
    for (const li of el.querySelectorAll('.cl-strip li')) li.classList.toggle('sel', Number(li.dataset.band) === band);
    el.style.setProperty('--pct', (scalePos(Number(cump)) * 100).toFixed(1) + '%');
    el.querySelector('.cl-focus b').textContent = title || '';
    const pct = Number.isFinite(Number(cump)) && cump !== null && cump !== '' ? (Number(cump) * 100).toLocaleString('es-MX', { maximumFractionDigits: 1 }) + ' % · ' : '';
    el.querySelector('.cl-focus span').textContent = pct + BANDS[band].note;
    // reinicia el barrido aunque el color sea el mismo: la nueva selección se nota
    el.classList.remove('sel-anim');
    void el.offsetWidth;
    el.classList.add('sel-anim');
  });
  legendEl = el;
  prefetchUnidades().then(
    (r) => { el.classList.remove('loading'); countryCounts(r); },
    () => { el.classList.remove('loading'); el.classList.add('failed'); setStatus('No se pudieron cargar las unidades'); },
  );
  return el;
}

function setStatus(text) {
  const s = legendEl?.querySelector('.cl-status');
  if (s) s.textContent = text;
}

function countUp(node, to, ms = 650) {
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString('es-MX');
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function litLegend(band, count) {
  if (!legendEl) return;
  if (band === 5) { legendEl.querySelector('.cl-pins')?.classList.add('lit'); return; }
  const li = legendEl.querySelector(`.cl-bands li[data-band="${band}"]`);
  if (!li) return;
  li.classList.add('lit');
  countUp(li.querySelector('.cl-n'), count);
}

function resetLegend() {
  if (!legendEl) return;
  legendEl.classList.remove('revealed');
  legendEl.querySelectorAll('.lit').forEach((n) => n.classList.remove('lit'));
  legendEl.querySelectorAll('.cl-n').forEach((n) => { n.textContent = '–'; });
}

export function bandOf(cump) {
  if (cump == null) return 5;
  return BANDS.findIndex((b) => cump >= b.min);
}

let prefetched = null;
let allFeatures = [];   // todas las unidades (para agregar por municipio)

/** Unidades del archivo vigente, para sumar lo que cae dentro de un municipio. */
export function unidadesDeGlobo() { return allFeatures; }

/** Descarga anticipada (al iniciar la app, sin esperar al mapa): datos de unidades e íconos ya rasterizados. */
export function prefetchUnidades() {
  if (prefetched) return prefetched;
  prefetched = (async () => {
    const data = await getJson('/map/unidades.geojson');
    allFeatures = data.features || [];
    const icons = {};
    const fails = [];
    await Promise.all(Object.entries(ICON).map(async ([code, file]) => {
      try { icons[code] = await rasterSvg('/map/icons/' + file); } catch (e) { fails.push(code + ': ' + (e.message || e)); }
    }));
    if (fails.length) console.warn('[simi] iconos de unidad sin raster', fails);
    const counts = [0, 0, 0, 0, 0, 0];
    const byCountry = {};
    for (const f of data.features || []) {
      const p = f.properties || {};
      p.ent = normEnt(p.estado);
      const b = bandOf(p.cump);
      counts[b]++;
      (byCountry[p.pais] ||= [0, 0, 0, 0, 0, 0])[b]++;
    }
    return { data, icons, counts, byCountry, total: (data.features || []).length };
  })();
  prefetched.catch(() => { prefetched = null; });
  return prefetched;
}

const BAND_COUNT = 6;
const REVEAL_STEP = 420;
const clusterId = (b) => 'unidades-cl-' + b;
const ringId = (b, j) => `unidades-cl-${b}-r${j}`;
const countId = (b) => 'unidades-n-' + b;
const pointId = (b) => 'unidades-pt-' + b;
const POINT_IDS = Array.from({ length: BAND_COUNT }, (_, b) => pointId(b));
let revealTimers = [];

// grupo como en Digital Room: núcleo sólido y aros concéntricos. Menos de 5 unidades no se agrupa.
// El diámetro sube en 5, 10, 100, 1 000, 10 000, 100 000 y 1 000 000. Aros: 1 (<10), 2 (<100) o 3.
const CLUSTER_SIZES = [48, 53, 60, 70, 82, 94, 106];
const CLUSTER_TEXT = [11, 12, 13, 14, 16, 18, 20];
const CORE = { f: 0.22, opacity: 0.96 };
const RINGS = [
  { f: 0.34, opacity: 0.55, blur: 0.12, min: 5 },
  { f: 0.48, opacity: 0.28, blur: 0.3, min: 10 },
  { f: 0.62, opacity: 0.14, blur: 0.55, min: 100 },
];
const sizeFor = (prop, vals) => ['step', ['get', prop], vals[0], 10, vals[1], 100, vals[2], 1000, vals[3], 10000, vals[4], 100000, vals[5], 1000000, vals[6]];
const bySize = (vals) => sizeFor('point_count', vals);
const radiusFor = (f) => bySize(CLUSTER_SIZES.map((d) => +(d * f).toFixed(1)));
const CORE_RADIUS = radiusFor(CORE.f);
const RING_RADIUS = RINGS.map((r) => radiusFor(r.f));
const LIGHT_BANDS = new Set([1, 2, 3]);
const CLUSTER_IDS = BANDS.flatMap((_, b) => [clusterId(b), ...RINGS.map((_, j) => ringId(b, j))]);
const COUNT_IDS = Array.from({ length: BAND_COUNT }, (_, b) => countId(b));
export const normEnt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
let focusEnt = '';
let focusMun = null;   // predicado de municipio elegido: solo se ven las unidades que cumplen
// Fijo (pinUnidadesGrupo): mientras el buscador del mapa siga abierto su filtro no lo quita la navegación (zoom, elegir estado o
// municipio, cambiar de país, volver al país); solo cerrar el buscador o elegir otro resultado. Sin fijar, como antes.
let grupoPinned = false;
let focusGrupo = null; // predicado de un resultado del buscador (razón social, contacto, ciudad, dirección): manda sobre estado y municipio
let unidadesMap = null;
let unidadesView = true;   // vista "Unidades" del selector: apagada, no se encienden grupos ni pines

/** Capas que reciben el click antes que un polígono de entidad. */
export function unidadesPointerLayers() {
  return [...CLUSTER_IDS, ...COUNT_IDS, ...POINT_IDS];
}

/** ¿Hay un pin de unidad bajo el punto? */
function pinAt(map, point) {
  const layers = POINT_IDS.filter((id) => map.getLayer(id));
  return layers.length > 0 && map.queryRenderedFeatures(hitArea(point), { layers }).length > 0;
}

/** Unidad dentro del foco actual (país, y estado, municipio o filtro del buscador): lo que se ve en el mapa y lo que cuenta la leyenda. */
function inFocus(f) {
  const p = f.properties || {};
  if (p.pais !== countryIso) return false;
  if (focusGrupo) return focusGrupo(f);   // un filtro del buscador enseña todas sus unidades del país, estén en el estado que estén
  if (focusEnt && p.ent !== focusEnt) return false;
  if (focusMun && !focusMun(f)) return false;
  return true;
}

function applyUnidadesFocus() {
  const map = unidadesMap;
  const src = map?.getSource?.('unidades');
  const data = map?.__simiUnidades?.data;
  if (!src || !data) return;
  const features = (data.features || []).filter(inFocus);
  src.setData({ type: 'FeatureCollection', features });
  // la leyenda cuenta lo mismo que se ve: al elegir estado, municipio o filtro sus números pasan a ser los de ese nivel
  if (legendEl?.classList.contains('revealed')) {
    const counts = focusCounts(features);
    for (let b = 0; b < BAND_COUNT - 1; b++) {
      const n = legendEl.querySelector(`.cl-bands li[data-band="${b}"] .cl-n`);
      if (n) countUp(n, counts[b]);
    }
  }
  // la competencia sigue el mismo foco (antes que protección: el país ya está al día cuando protección avisa de la unidad elegida)
  setCompetenciaFocus(map, { iso: countryIso, ent: focusEnt, mun: focusMun, grupo: !!focusGrupo });
  setProteccionFocus(map, features);
}

function clearReveal() {
  revealTimers.forEach(clearTimeout);
  revealTimers = [];
}

function tx(animate, duration, delay = 0) {
  return { duration: animate ? duration : 0, delay: animate ? delay : 0 };
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

/** Escala el radio (dato por grupo, sin transición nativa) cuadro a cuadro: from → 1. */
function growRadius(map, id, base, from, ms, delay, ease) {
  const t0 = performance.now() + delay;
  const frame = (now) => {
    if (!map.getLayer(id)) return;
    const k = Math.min(1, Math.max(0, (now - t0) / ms));
    const s = from + (1 - from) * ease(k);
    map.setPaintProperty(id, 'circle-radius', k >= 1 ? base : ['*', s, base]);
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Onda de un grupo: el núcleo rebota y cada aro se abre hacia fuera, uno tras otro. */
function ripple(map, core, rings, coreRadius, ringRadii, { coreFrom = 0.35, ringFrom = 0.5, ms = 900 } = {}) {
  growRadius(map, core, coreRadius, coreFrom, 620, 0, easeOutBack);
  rings.forEach((id, j) => growRadius(map, id, ringRadii[j], ringFrom, ms, 110 * (j + 1), easeOutCubic));
}

function rippleBand(map, b, opts) {
  ripple(map, clusterId(b), RINGS.map((_, j) => ringId(b, j)), CORE_RADIUS, RING_RADIUS, opts);
}

function paintFamily(map, b, on, animate, ids, coreOpacity) {
  const set = (id, prop, value, t) => {
    if (!map.getLayer(id)) return;
    map.setPaintProperty(id, prop + '-transition', t);
    map.setPaintProperty(id, prop, value);
  };
  const layers = [ids.core, ...ids.rings, ids.count];
  if (on) for (const id of layers) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  set(ids.core, 'circle-opacity', on ? coreOpacity : 0, tx(animate, 380));
  RINGS.forEach((r, j) => set(ids.rings[j], 'circle-opacity', on ? r.opacity : 0, tx(animate, 700, on ? 110 * (j + 1) : 0)));
  set(ids.count, 'text-opacity', on ? 1 : 0, tx(animate, 500, on ? 260 : 0));
  if (!on) for (const id of layers) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  if (on && animate) ripple(map, ids.core, ids.rings, ids.coreRadius, ids.ringRadii, {});
}

/** Una banda de colorimetría: grupos (núcleo + aros), números y pines. */
function setBand(map, b, on, animate) {
  if (b < BANDS.length) {
    paintFamily(map, b, on, animate, {
      core: clusterId(b), rings: RINGS.map((_, j) => ringId(b, j)), count: countId(b),
      coreRadius: CORE_RADIUS, ringRadii: RING_RADIUS,
    }, CORE.opacity);
  }
  const set = (id, prop, value, t) => {
    if (!map.getLayer(id)) return;
    map.setPaintProperty(id, prop + '-transition', t);
    map.setPaintProperty(id, prop, value);
  };
  if (map.getLayer(pointId(b))) map.setLayoutProperty(pointId(b), 'visibility', on ? 'visible' : 'none');
  set(pointId(b), 'icon-opacity', on ? 1 : 0, tx(animate, 800, on ? 120 : 0));
}

function runReveal(map, counts) {
  clearReveal();
  map.__simiRevealed = false;
  // el foco puede cambiar a media onda (p. ej. un resultado del buscador de otro país: el filtro llega al terminar el vuelo,
  // mientras las bandas aún se encienden). Cada banda y el total se cuentan con el foco de ese momento, no con el del inicio
  const live = () => (map.__simiUnidades ? countryCounts(map.__simiUnidades) : counts);
  for (let b = 0; b < BAND_COUNT; b++) {
    revealTimers.push(setTimeout(() => {
      setBand(map, b, true, true);
      litLegend(b, live()[b]);
    }, b * REVEAL_STEP));
  }
  revealTimers.push(setTimeout(() => {
    const now = live();
    for (let b = 0; b < BAND_COUNT - 1; b++) {
      const n = legendEl?.querySelector(`.cl-bands li[data-band="${b}"] .cl-n`);
      if (n && n.textContent !== now[b].toLocaleString('es-MX')) countUp(n, now[b]);
    }
    legendEl?.classList.add('revealed');
    map.__simiRevealed = true;
    map.__simiZoomLevel = Math.round(map.getZoom());
  }, BAND_COUNT * REVEAL_STEP + 400));
}

/** Al cambiar de nivel de zoom los grupos se reagrupan: una onda corta de aros acompaña el cambio. */
function onZoomLevel(map) {
  if (!map.__simiRevealed) return;
  const level = Math.round(map.getZoom());
  if (level === map.__simiZoomLevel) return;
  map.__simiZoomLevel = level;
  for (let b = 0; b < BANDS.length; b++) rippleBand(map, b, { coreFrom: 0.75, ringFrom: 0.6, ms: 650 });
}

/** Oculta grupos y pines al iniciar el vuelo del globo (si las capas aún no existen, nacen ocultas). */
export function hideUnidades(map) {
  map.__simiUnidadesOn = false;
  setProteccionLive(map, false);
  setCompetenciaLive(map, false);
  map.__simiRevealed = false;
  clearReveal();
  for (let b = 0; b < BAND_COUNT; b++) setBand(map, b, false, false);
  resetLegend();
}

/** Al llegar al país: las bandas se encienden una a una en el mapa y en la card. Si los datos aún cargan, espera. */
export function revealUnidades(map) {
  map.__simiUnidadesOn = true;
  setProteccionLive(map, unidadesView);
  setCompetenciaLive(map, true);   // la competencia no depende de la vista Unidades
  if (!unidadesView) return;
  if (map.__simiUnidades) runReveal(map, countryCounts(map.__simiUnidades));
  else setStatus('Cargando unidades…');
}

/** Vista "Unidades" del selector: al apagarla se ocultan grupos, pines y círculos; al encenderla vuelven con la onda. */
export function setUnidadesView(map, on) {
  unidadesView = !!on;
  if (!map) return;
  if (!unidadesView) {
    clearReveal();
    map.__simiRevealed = false;
    for (let b = 0; b < BAND_COUNT; b++) setBand(map, b, false, false);
    setProteccionLive(map, false);
    resetLegend();
    return;
  }
  if (map.__simiUnidadesOn) {
    setProteccionLive(map, true);
    if (map.__simiUnidades) runReveal(map, countryCounts(map.__simiUnidades));
  }
}

let countryIso = 'MX';

/** País enfocado en el globo: la card cuenta solo sus unidades. Cambiar de país quita el filtro del buscador. */
export function setUnidadesCountry(iso) {
  countryIso = iso;
  focusEnt = '';
  if (!grupoPinned) focusGrupo = null;
  applyUnidadesFocus();
}

/** Municipio elegido: solo se ven las unidades para las que pred(unidad) es true. null quita el filtro.
 *  Elegir un municipio es navegación: apaga el filtro del buscador para que no se pisen. */
export function setUnidadesMunicipio(pred) {
  focusMun = pred || null;
  if (pred && !grupoPinned) focusGrupo = null;
  applyUnidadesFocus();
}

/** Vacío muestra todas las unidades del país, también las que no caen en un polígono. Elegir estado quita el filtro del buscador. */
export function setUnidadesEntity(ent) {
  focusEnt = ent || '';
  if (!grupoPinned) focusGrupo = null;
  applyUnidadesFocus();
}

/** Resultado del buscador (razón social, contacto, ciudad, dirección): solo se ven las unidades para las que pred es true,
 *  en todo el país. null quita el filtro y vuelven las del estado o municipio elegido. */
export function setUnidadesGrupo(pred) {
  focusGrupo = pred || null;
  applyUnidadesFocus();
}
export const unidadesGrupoActivo = () => !!focusGrupo;
/** Fija (o suelta) el filtro del buscador frente a la navegación; quitarlo con setUnidadesGrupo(null) siempre funciona. */
export function pinUnidadesGrupo(on) { grupoPinned = !!on; }
export const unidadesGrupoFijo = () => grupoPinned && !!focusGrupo;

/** Totales de una lista de unidades, como los calcula el mapa para municipios y grupos: el cumplimiento es Σ importe ÷ Σ meta
 *  (solo de unidades con meta), igual que los grupos de pines. */
export function statsDeUnidades(list) {
  let impAll = 0, impMeta = 0, meta = 0, tick = 0, n = 0;
  for (const u of list) {
    const p = u.properties || {};
    n++;
    tick += Number(p.tckAcum) || 0;
    const imp = Number(p.imp) || 0;
    impAll += imp;
    if (Number(p.meta) > 0) { impMeta += imp; meta += Number(p.meta); }
  }
  return {
    units: n,
    imp: n ? impAll : null,
    meta: meta || null,
    cump: meta > 0 ? impMeta / meta : null,
    tick: n ? tick : null,
    pxf: n ? impAll / n : null,
    pxn: tick > 0 ? impAll / tick : null,
  };
}

/** Unidades por banda de las del foco (todas las del país si no hay estado, municipio ni filtro) y el total en la leyenda. */
function focusCounts(features) {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const f of features) counts[bandOf(f.properties?.cump)]++;
  const total = features.length;
  // solo el número: "11 unidades" (antes "… en el filtro / en el municipio / en el estado / listas")
  setStatus(total.toLocaleString('es-MX') + (total === 1 ? ' unidad' : ' unidades'));
  return counts;
}

function countryCounts(pre) {
  const tagged = Object.keys(pre.byCountry || {}).some((k) => k !== 'undefined');   // datos sin país: se cuenta todo
  if (!tagged) { setStatus(pre.total.toLocaleString('es-MX') + ' unidades'); return pre.counts; }
  return focusCounts((pre.data.features || []).filter(inFocus));
}

export async function loadUnidadesLayer(map) {
  if (map.getSource('unidades')) return;
  const pre = await prefetchUnidades();
  if (map.getSource('unidades')) return;
  const { data, icons } = pre;
  for (const [code, { image, pixelRatio }] of Object.entries(icons)) {
    if (!map.hasImage(code)) map.addImage(code, image, { pixelRatio });
  }
  const iconsOk = map.hasImage('SNN');
  map.addSource('unidades', {
    type: 'geojson',
    data,
    cluster: true,
    clusterRadius: 48,
    clusterMaxZoom: 11,
    clusterMinPoints: 5,
    clusterProperties: {
      imp: ['+', ['to-number', ['get', 'imp']]],
      meta: ['+', ['to-number', ['get', 'meta']]],
    },
  });
  addProteccionLayers(map);
  try { addCompetenciaLayers(map); } catch (e) { console.warn('[simi] competencia', e); }   // un fallo de la capa no deja el globo sin unidades; va sobre los radios y bajo las unidades; sus datos llegan solos (no se espera aquí)
  for (let j = RINGS.length - 1; j >= 0; j--) {
    BANDS.forEach((band, b) => {
      map.addLayer({
        id: ringId(b, j),
        type: 'circle',
        source: 'unidades',
        filter: ['all', ['has', 'point_count'], ['>=', ['get', 'point_count'], RINGS[j].min], ['==', CLUSTER_BAND, b]],
        paint: {
          'circle-color': band.color,
          'circle-radius': RING_RADIUS[j],
          'circle-blur': RINGS[j].blur,
          'circle-opacity': 0,
          'circle-pitch-alignment': 'map',
        },
      });
    });
  }
  BANDS.forEach((band, b) => {
    map.addLayer({
      id: clusterId(b),
      type: 'circle',
      source: 'unidades',
      filter: ['all', ['has', 'point_count'], ['==', CLUSTER_BAND, b]],
      paint: {
        'circle-color': band.color,
        'circle-radius': CORE_RADIUS,
        'circle-opacity': 0,
        'circle-pitch-alignment': 'map',
      },
    });
  });
  BANDS.forEach((_, b) => {
    map.addLayer({
      id: countId(b),
      type: 'symbol',
      source: 'unidades',
      filter: ['all', ['has', 'point_count'], ['==', CLUSTER_BAND, b]],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': bySize(CLUSTER_TEXT),
        'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
        'text-allow-overlap': true,
      },
      paint: { 'text-color': dataColor(LIGHT_BANDS.has(b) ? '--data-on-light' : '--data-on-dark'), 'text-opacity': 0 },
    });
  });
  if (iconsOk) {
    for (let b = 0; b < BAND_COUNT; b++) {
      map.addLayer({
        id: pointId(b),
        type: 'symbol',
        source: 'unidades',
        filter: ['all', ['!', ['has', 'point_count']], ['==', POINT_BAND, b]],
        layout: {
          'icon-image': iconImageExpr(),
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.55, 6, 0.8, 12, 1],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': true,
        },
        paint: { 'icon-opacity': 0 },
      });
    }
  }
  map.__simiUnidades = pre;
  unidadesMap = map;
  applyUnidadesFocus();
  // las capas nacen visibles con opacidad 0: si la vista está apagada, se ocultan de verdad (no reciben clics)
  if (!unidadesView) for (let b = 0; b < BAND_COUNT; b++) setBand(map, b, false, false);
  if (map.__simiUnidadesOn && unidadesView) runReveal(map, countryCounts(pre));
  const pointer = (on) => () => { map.getCanvas().style.cursor = on ? 'pointer' : ''; };
  const coreIds = BANDS.map((_, b) => clusterId(b));
  map.on('click', (e) => {
    // clic en mapa vacío quita el círculo elegido; en un pin o en un grupo no cambia
    const area = hitArea(e.point);   // con el dedo, una caja alrededor del toque (map-touch.js)
    if (!pinAt(map, e.point) && !map.queryRenderedFeatures(area, { layers: CLUSTER_IDS }).length) setProteccionSelected(map, '');
    // con el dedo, un pin cerca del toque (sin dar exacto en su icono) tambien es la unidad: el oyente exacto de abajo no lo vio
    if (isTouch() && !map.queryRenderedFeatures(e.point, { layers: POINT_IDS.filter((id) => map.getLayer(id)) }).length) {
      const near = map.queryRenderedFeatures(area, { layers: POINT_IDS.filter((id) => map.getLayer(id)) })[0];
      if (near) { hooks.onSelect(near.properties, near.geometry?.coordinates); return; }
    }
    const hit = map.queryRenderedFeatures(area, { layers: coreIds })[0]
      || map.queryRenderedFeatures(area, { layers: CLUSTER_IDS })[0];
    // un pin bajo el clic es la unidad: no se expande el grupo que tenga encima (los dos vuelos se pisarían)
    if (!hit || pinAt(map, e.point)) return;
    map.getSource('unidades').getClusterExpansionZoom(hit.properties.cluster_id, (err, zoom) => {
      if (err) return;
      map.easeTo({ center: hit.geometry.coordinates, zoom });
    });
  });
  for (const id of CLUSTER_IDS) {
    map.on('mouseenter', id, pointer(true));
    map.on('mouseleave', id, pointer(false));
  }
  map.on('zoomend', () => onZoomLevel(map));
  for (const id of POINT_IDS) {
    map.on('click', id, (e) => {
      const f = e.features?.[0];
      if (!f) return;
      e.originalEvent?.stopPropagation?.();
      // el vuelo a la unidad, su radio y la ficha los lleva focusUnidad (map-entidades.js) vía este hook
      hooks.onSelect(f.properties, f.geometry?.coordinates);
    });
    map.on('mouseenter', id, pointer(true));
    map.on('mouseleave', id, pointer(false));
  }
}
