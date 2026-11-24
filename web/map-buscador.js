// map-buscador.js: buscador del globo, migrado de Digital Room (js/search/src/fuseFilter). Igual que allá:
//  - Fuse.js sobre los campos de cada registro (dirección, estado, ciudad, municipio, contacto, unidad, razón social).
//  - Los resultados se agrupan POR CAMPO, no por registro: cada coincidencia aporta sus valores a la sección de su campo,
//    sin repetir valores, ordenados (UNIDADES por el número de la clave) y con su total en el encabezado.
//  - Secciones plegables con +/−; UNIDADES arranca abierta, las demás cerradas (como en Digital Room).
//  - Textos normalizados (sin acentos, minúsculas) para buscar; el texto que se muestra es el original.
import Fuse from './vendor/fuse/fuse.mjs';
import { unidadesDeGlobo } from './map-unidades.js';
import { municipiosData } from './map-municipios.js';
import { getJson } from './assets.js';
import { createIcons3D } from './icon3d.js';
import { use3D, onUiChange, FOLLOW_POINTER } from './ui-mode.js';
import { canHover, mouseOnly } from './map-touch.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// mismas llaves y opciones que FUSE_BROWSER_OPTIONS de Digital Room (js/core/src/helpers/08-busqueda-handshake.js).
// Sin pesos ni ignoreLocation: así el orden y el número de coincidencias son los de Digital Room.
// El título de la unidad ya contiene su clave, por eso no hay llave de clave aparte.
const KEYS = ['sDireccion', 'sEstado', 'sCiudad', 'sMun', 'sContacto', 'sUnidad', 'sRazon'];
const OPTIONS = { keys: KEYS, threshold: 0.7, includeScore: true, minMatchCharLength: 2, findAllMatches: true, isCaseSensitive: false };

// secciones en el orden de Digital Room (sortObjectSets) y el campo del registro que alimenta cada una
const SECTIONS = [
  { title: 'PAÍSES', field: 'pais' },
  { title: 'DIRECCIONES', field: 'direccion', key: 'direccion' },
  { title: 'ESTADOS', field: 'estado', key: 'estado' },
  { title: 'CIUDADES', field: 'ciudad', key: 'ciudad' },
  { title: 'MUNICIPIOS', field: 'mun', key: 'municipio' },
  { title: 'CONTACTOS', field: 'contacto', key: 'contacto' },
  { title: 'UNIDADES', field: 'unidad', key: 'unidad' },
  { title: 'RAZON SOCIAL', field: 'razon', key: 'razon' },
];
const MAX_PER_SECTION = 200;

let indexP = null;     // índice: se construye la primera vez que se abre el buscador
let municipios = [];   // municipios para resolver el nombre de un municipio a su clave

async function buildIndex() {
  const [ent, muni, paises] = await Promise.all([
    getJson('/map/entidades.geojson'),
    municipiosData(),
    getJson('/map/paises.json'),
  ]);
  municipios = muni.features.map((f) => ({ cve: f.properties.cve, name: f.properties.nombre, ent: f.properties.ent }));
  const docs = [];
  for (const p of paises) docs.push({ pais: p.name, iso: p.iso, bounds: p.bounds });
  for (const f of ent.features) {
    const p = f.properties;
    docs.push({ estado: p.nombre, ent: p.nombre, iso: p.iso, bounds: [[p.bw, p.bs], [p.be, p.bn]] });
  }
  for (const m of municipios) docs.push({ mun: m.name, ent: m.ent, cve: m.cve });
  for (const u of unidadesDeGlobo()) {
    const p = u.properties;
    docs.push({
      unidad: p.name, cve: p.cve, razon: p.razon, mun: p.mun, estado: p.estado, ciudad: p.ciudad,
      contacto: p.contacto, direccion: p.direccion, coords: u.geometry.coordinates, props: p,
    });
  }
  // texto normalizado solo para buscar, y las palabras de cada registro para la búsqueda con errores de escritura
  for (const d of docs) {
    d.sCve = norm(d.cve); d.sUnidad = norm(d.unidad); d.sRazon = norm(d.razon); d.sMun = norm(d.mun);
    d.sEstado = norm(d.estado); d.sCiudad = norm(d.ciudad); d.sContacto = norm(d.contacto); d.sDireccion = norm(d.direccion);
    d.all = [d.sCve, d.sUnidad, d.sRazon, d.sMun, d.sEstado, d.sCiudad, d.sContacto, d.sDireccion].join(' | ');
    d.words = [...new Set(d.all.split(/[^a-z0-9]+/).filter(Boolean))];
  }
  return { fuse: new Fuse(docs, OPTIONS), docs };
}

// ---- búsqueda con errores de escritura (distancia de Levenshtein con transposiciones, OSA) ----

/** Distancia de edición entre a y b, cortada en `cap`: si pasa de cap devuelve cap + 1. */
function editDistance(a, b, cap) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length] <= cap ? prev[b.length] : cap + 1;
}

// tolerancia por longitud: palabras cortas exactas (o por prefijo), largas un poco más flexibles
const tolerance = (t) => (t.length <= 3 ? 0 : t.length <= 5 ? 1 : 2);
/** ¿La palabra w corresponde al término t? Por prefijo (escribiendo) o con errores de escritura. */
function wordMatches(w, t) {
  if (w.startsWith(t)) return true;
  const tol = tolerance(t);
  return tol > 0 && editDistance(w, t, tol) <= tol;
}
/** Cada término de la búsqueda aparece (con o sin errores) en alguna palabra del texto. */
const allTokensMatch = (words, tokens) => tokens.every((t) => words.some((w) => wordMatches(w, t)));
const wordsOf = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

function ready() {
  if (!indexP) indexP = buildIndex().catch((e) => { indexP = null; throw e; });
  return indexP;
}


/**
 * Resultados agrupados por campo. Cada sección: { title, key, items: [{ label, doc, field }] }, valores sin repetir.
 * Un registro aporta a cada sección el valor de su campo; por eso buscar "tingam" trae municipios, unidades y
 * sus ciudades o razones sociales, igual que el panel de Digital Room.
 */
export async function buscar(query) {
  const q = norm(query);
  if (q.length < 2) return [];
  const { fuse, docs } = await ready();
  const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  // 1) Fuse recupera los registros (orden de Digital Room); 2) además entran los que tienen cada término
  //    con errores de escritura ("rogrer jimenes" → ROGER JIMENEZ), aunque Fuse no los haya traído
  const hits = fuse.search(q, { limit: 400 }).map((h) => h.item);
  const seen = new Set(hits);
  for (const d of docs) {
    if (seen.has(d)) continue;
    if (d.all.includes(q) || (tokens.length && allTokensMatch(d.words, tokens))) { seen.add(d); hits.push(d); }
  }
  const groups = new Map(SECTIONS.map((s) => [s.title, new Map()]));
  for (const doc of hits) {
    for (const s of SECTIONS) {
      const value = doc[s.field];
      // como en Digital Room (renderComponent) el valor se muestra si el campo contiene el texto buscado;
      // con errores de escritura, si cada término aparece en alguna palabra del campo (con la tolerancia de arriba)
      if (!value) continue;
      if (!norm(value).includes(q) && !(tokens.length && allTokensMatch(wordsOf(value), tokens))) continue;
      const bag = groups.get(s.title);
      const id = norm(value);
      if (!bag.has(id)) bag.set(id, { label: String(value), doc, field: s.key });
    }
  }
  return SECTIONS.map((s) => {
    let items = [...groups.get(s.title).values()];
    if (s.title === 'UNIDADES') {
      // primero las claves que empiezan con lo escrito (473 → 473-…), luego por número como en Digital Room;
      // las claves con letras (F0473-…) no cuentan como número 0
      const key = (label) => {
        const seg = norm(label).split('-')[0].trim();
        const n = parseInt(seg, 10);
        return { starts: seg.startsWith(q) ? 0 : 1, num: Number.isFinite(n) && /^\d+$/.test(seg) ? n : Infinity };
      };
      items.sort((a, b) => {
        const ka = key(a.label), kb = key(b.label);
        return ka.starts - kb.starts || ka.num - kb.num || a.label.localeCompare(b.label, 'es');
      });
    }
    else items.sort((a, b) => a.label.localeCompare(b.label, 'es'));
    return { title: s.title, key: s.key || 'pais', items: items.slice(0, MAX_PER_SECTION) };
  }).filter((s) => s.items.length);
}

let catalogoP = null;
/**
 * Todos los valores de cada sección, sin repetir, como filas del buscador: Map título → [{ label, doc, field }]. Para quien
 * califica los candidatos por su cuenta (la voz, voice-nlu.js + voice-fuzzy.js) en lugar de usar el orden de Fuse.
 * Un mismo nombre en dos países son dos filas (cada una con su doc).
 */
export function catalogo() {
  if (!catalogoP) {
    catalogoP = ready().then(({ docs }) => {
      const out = new Map(SECTIONS.map((s) => [s.title, new Map()]));
      for (const doc of docs) {
        for (const s of SECTIONS) {
          const value = doc[s.field];
          if (!value) continue;
          // estados y municipios: solo los de sus capas (los de las unidades pueden venir escritos distinto)
          if (doc.props && (s.title === 'ESTADOS' || s.title === 'MUNICIPIOS')) continue;
          // municipios: el mismo nombre en varios estados son filas distintas (Benito Juárez está en 7)
          const id = norm(value) + '|' + (doc.iso || doc.props?.pais || '') + (s.title === 'MUNICIPIOS' ? '|' + norm(doc.ent) : '');
          const bag = out.get(s.title);
          if (!bag.has(id)) bag.set(id, { label: String(value), doc, field: s.key || 'pais' });
        }
      }
      return new Map([...out].map(([t, m]) => [t, [...m.values()]]));
    }).catch((e) => { catalogoP = null; throw e; });
  }
  return catalogoP;
}

/** Municipio por su nombre y estado (para elegirlo desde un resultado de MUNICIPIOS). */
export function municipioDe(name, ent) {
  const n = norm(name), e = norm(ent);
  return municipios.find((m) => norm(m.name) === n && norm(m.ent) === e) || municipios.find((m) => norm(m.name) === n) || null;
}

/** Panel del buscador dentro de `container`. onPick(fila) cuando se elige un valor. */
/** ¿Está abierto el buscador dentro de container? */
export function buscadorAbierto(container) { return !!container.querySelector('.buscador'); }
/** El buscador abierto (su { close, setPicked, focus }) o null. */
export function buscadorApi(container) { return container.querySelector('.buscador')?._api || null; }

/** Cierra el buscador (quita sus escuchas). */
export function closeBuscador(container) {
  const p = container.querySelector('.buscador');
  if (p) p._close ? p._close() : p.remove();
}

// El buscador se queda abierto hasta cerrarlo a mano (X, Escape) o por voz: sus resultados filtran el mapa mientras tanto.
// Antes se cerraba al tocar fuera (con true vuelve) y al elegir un resultado.
const CLOSE_ON_OUTSIDE = false;

/** opts.picked: abre ya con un valor elegido (p. ej. desde una orden de voz), plegado como tras elegirlo. */
export function openBuscador(container, onPick, onClose, opts = {}) {
  closeBuscador(container);
  const panel = document.createElement('section');
  panel.className = 'buscador';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Buscar en el mapa');
  // mismo contrato que la ficha (map-entidades.js): .bus-tilt se inclina en 3D y queda plano en 2D; los iconos de la lupa y
  // del cierre son huecos (.bus-ic con data-icon) que en 3D dibuja icon3d.js y en 2D muestra la fuente
  panel.innerHTML = `
    <div class="bus-tilt"><div class="bus-panel">
      <span class="bus-sheen" aria-hidden="true"></span>
      <div class="bus-top">
        <span class="bus-ic" data-icon="search" aria-hidden="true"><i class="ti ti-search" aria-hidden="true"></i></span>
        <input type="search" autocomplete="off" spellcheck="false" placeholder="Buscar" aria-label="Buscar">
        <button type="button" class="bus-x" aria-label="Cerrar buscador"><span class="bus-ic" data-icon="x" aria-hidden="true"><i class="ti ti-x" aria-hidden="true"></i></span></button>
      </div>
      <div class="bus-results" aria-live="polite" hidden></div>
    </div></div>`;
  container.appendChild(panel);
  const input = panel.querySelector('input');
  const out = panel.querySelector('.bus-results');
  const expanded = { UNIDADES: true };   // estado de las secciones, como sectionState de Digital Room
  let rows = [];                         // filas visibles, para resolver el clic
  let timer = 0, seq = 0, sections = [];

  // ---- iconos 3D (ajuste 'icons' de ui-mode.js): un lienzo sobre el globo, como .ent-views3d ----
  let icons = null, canvas = null;
  const slots = [...panel.querySelectorAll('.bus-ic')];
  const unmountIcons = () => {
    icons?.dispose(); icons = null;
    canvas?.remove(); canvas = null;
    panel.classList.remove('icons3d');
  };
  const mountIcons = () => {
    if (icons || !panel.isConnected) return;
    canvas = document.createElement('canvas');
    canvas.className = 'bus-icons3d';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);
    try {
      // sin colores propios: la pieza toma --accent del tema y cambia con él (themechange)
      const mine = createIcons3D(canvas, slots.map((el) => ({
        el, name: el.dataset.icon,
        hover: () => { const b = el.closest('button'); return !!b && ((FOLLOW_POINTER && canHover && b.matches(':hover')) || b.matches(':focus-visible')); },
      })));
      icons = mine;
      mine.ready.then(() => { if (icons !== mine) return; panel.classList.add('icons3d'); mine.start(); },
                      () => { if (icons === mine) unmountIcons(); });
    } catch (e) { unmountIcons(); }
  };
  const syncIcons = () => { if (use3D('icons')) mountIcons(); else unmountIcons(); };
  const offUi = onUiChange(syncIcons);
  syncIcons();

  // ---- inclinación con el ratón (ajuste 'cards'); con el dedo o en 2D se queda plano ----
  const tilt = panel.querySelector('.bus-tilt');
  const vars = ['--ry', '--rx', '--mx'];
  tilt.addEventListener('pointermove', (e) => {
    if (!FOLLOW_POINTER || !mouseOnly(e) || !use3D('cards')) return;
    const r = tilt.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    tilt.style.setProperty('--ry', (x * 8).toFixed(2) + 'deg');
    tilt.style.setProperty('--rx', (-y * 6).toFixed(2) + 'deg');
    tilt.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  tilt.addEventListener('pointerleave', () => { for (const v of vars) tilt.style.removeProperty(v); });

  const close = () => {
    clearTimeout(timer); seq++;
    offUi(); unmountIcons();
    panel.remove();
    document.removeEventListener('keydown', onKey, true);
    container.removeEventListener('pointerdown', onOutside, true);
    onClose?.();
  };
  panel._close = close;
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  // sin teclado (pantalla tactil) se cierra con la X o tocando fuera; la lupa ya alterna por su cuenta
  const onOutside = (e) => { if (!panel.contains(e.target) && !(e.target.closest && e.target.closest('.ent-search'))) close(); };
  if (CLOSE_ON_OUTSIDE) container.addEventListener('pointerdown', onOutside, true);
  panel.querySelector('.bus-x').addEventListener('click', () => { icons?.pulse(1); close(); });

  // sin avisos: con el campo vacío (o una sola letra) el panel es solo el campo; con resultados, las listas
  function draw() {
    rows = [];
    if (input.value.trim().length < 2) { out.hidden = true; out.innerHTML = ''; return; }
    out.hidden = false;
    if (!sections.length) { out.innerHTML = '<p class="bus-empty">Sin resultados</p>'; return; }
    out.innerHTML = sections.map((s) => {
      const open = !!expanded[s.title];
      // encabezado de lista desplegable: todo el renglón la abre o la cierra; la flecha gira según el estado
      const head = `<button type="button" class="bus-head" data-sec="${esc(s.title)}" aria-expanded="${open}"><span class="bus-title">${esc(s.title)}</span><span class="bus-count">${s.items.length}</span><i class="ti ti-chevron-down bus-chev" aria-hidden="true"></i></button>`;
      if (!open) return head;
      const list = s.items.map((it) => {
        const idx = rows.push({ section: s.title, ...it }) - 1;
        return `<button type="button" class="bus-item" data-row="${idx}">${esc(it.label)}</button>`;
      }).join('');
      return `${head}<div class="bus-list">${list}</div>`;
    }).join('');
  }

  async function run() {
    const mine = ++seq;
    const next = await buscar(input.value);
    if (mine !== seq) return;   // llegó una búsqueda más nueva (o se cerró el panel)
    sections = next;
    draw();
  }

  input.addEventListener('input', () => { clearTimeout(timer); icons?.pulse(0); timer = setTimeout(run, 180); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = out.querySelector('.bus-item'); if (first) first.click(); }
  });
  out.addEventListener('click', (e) => {
    const head = e.target.closest('.bus-head');
    if (head) {
      const title = head.dataset.sec;
      expanded[title] = !expanded[title];
      draw();
      return;
    }
    const btn = e.target.closest('.bus-item');
    if (!btn) return;
    const row = rows[Number(btn.dataset.row)];
    if (!row) return;
    setPicked(row.label);   // el buscador sigue abierto, plegado al valor elegido: su filtro se queda en el mapa
    onPick(row);
  });
  // elegido: el campo muestra el valor y la lista se pliega para dejar ver el mapa; tocar el campo la vuelve a abrir
  function setPicked(label) {
    clearTimeout(timer); seq++;
    input.value = label;
    out.hidden = true;
    panel.classList.add('picked');
    input.blur();
  }
  input.addEventListener('focus', () => {
    if (!panel.classList.contains('picked')) return;
    panel.classList.remove('picked');
    run();
  });
  input.addEventListener('input', () => panel.classList.remove('picked'));
  const api = { close, setPicked, focus: () => input.focus() };
  panel._api = api;
  if (opts.picked) setPicked(opts.picked); else input.focus();
  return api;
}
