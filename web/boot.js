// boot.js: arranque de la home como una aplicacion. Antes de mostrar nada descarga TODO lo que la app usa (motor 3D, modulos,
// modelo, iconos, datos del mapa, fuentes) con una barra de progreso y un registro de cada elemento; despues importa home.js,
// que termina de montar la escena y llama a boot.finish(). Asi la entrada ocurre con todo en memoria: sin tirones por descargas
// o analisis de datos a mitad de la animacion, y si algo falla se ve que fallo y como reintentar, no una pantalla a medias.
//
//   import { boot } from './boot.js';
//   boot.step('Montando la escena');                 // linea informativa en el registro y en "ahora"
//   await boot.track(promesa, 'Rasterizando pines');  // un trabajo mas, con su marca al terminar
//   await boot.finish();                              // espera lo pendiente y esconde la pantalla (resuelve al acabar el fundido)
//   boot.fail(error);                                 // error que impide seguir: mensaje y boton Reintentar
//
// Consola: cada elemento sale como [simi:carga]. window.simiCarga.text() devuelve el registro para pegarlo en un reporte.
// ?carga=1 deja la pantalla abierta al terminar (con un boton Entrar) para revisar el registro; ?carga=0 la salta.
import './app-files.js';
import { createProgress } from './boot-progress.js';
import { getJson, getText, getBuffer, fetchTracked } from './assets.js';

const F = self.SIMI_FILES;
const T0 = performance.now();
const params = new URLSearchParams(location.search);
const KEEP = params.get('carga') === '1';
const SKIP = params.get('carga') === '0';
const SLOW_AFTER = 45_000;   // sin terminar a los 45 s: aviso con Reintentar (la carga sigue)

// ---------- pantalla ----------
const root = document.getElementById('boot');
const el = (sel) => root?.querySelector(sel);
const ui = { now: el('.boot-now'), pct: el('.boot-pct'), rail: el('.boot-rail i'), log: el('.boot-log'), err: el('.boot-err'), errMsg: el('.boot-err p'), retry: el('.boot-retry'), copy: el('.boot-copy'), enter: el('.boot-enter') };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const progress = createProgress();
const entries = [];        // registro completo (para consola y soporte)
const pending = [];        // promesas de todo lo que se sigue
let seq = 0, raf = 0, nowLabel = 'Preparando', finished = false, failed = false;

const fmtBytes = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b > 0 ? b + ' B' : '');
const fmtMs = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms');

function paint() {
  raf = 0;
  if (!root) return;
  const f = progress.fraction();
  if (ui.rail) ui.rail.style.width = (f * 100).toFixed(1) + '%';
  if (ui.pct) ui.pct.innerHTML = Math.floor(f * 100) + '<small>%</small>';
  if (ui.now) ui.now.textContent = nowLabel;
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

/** Linea del registro. meta: texto a la derecha (tamano, tiempo). */
function line(entry) {
  if (!ui.log) return;
  if (!entry.li) {
    entry.li = document.createElement('li');
    entry.li.innerHTML = '<span class="lb"></span><span class="mt"></span>';
    ui.log.appendChild(entry.li);
    while (ui.log.children.length > 10) ui.log.firstChild.remove();
  }
  entry.li.className = entry.state;
  entry.li.querySelector('.lb').innerHTML = entry.label + (entry.detail ? '<small>' + entry.detail + '</small>' : '');
  entry.li.querySelector('.mt').textContent = entry.meta || '';
}

function record(entry) {
  const tag = { pending: '…', done: '✓', warn: '△', fail: '✗', info: '·' }[entry.state] || '·';
  const msg = `[simi:carga] ${tag} ${entry.label}${entry.detail ? ' ' + entry.detail : ''}${entry.meta ? ' · ' + entry.meta : ''}`;
  if (entry.state === 'fail') console.error(msg, entry.error || '');
  else if (entry.state === 'warn') console.warn(msg, entry.error || '');
  else if (entry.state !== 'pending') console.info(msg);
}

/**
 * Un elemento seguido: { label, weight, optional }. Devuelve { update(loaded,total), done(bytes), fail(err), promise? }.
 * optional: su fallo se anota en ambar y la app sigue; si no, el fallo lo decide quien lo pidio (p. ej. home.js llama a boot.fail).
 */
function item(label, { weight = 50_000, optional = true, detail = '', kind = '' } = {}) {
  const id = 'i' + (seq++);
  progress.add({ id, weight });
  const entry = { id, label, detail, state: 'pending', t0: performance.now(), meta: '', optional, kind };
  entries.push(entry);
  nowLabel = label;
  line(entry); schedule();
  return {
    update(loaded, total) { progress.update(id, loaded, total); if (total) { entry.meta = fmtBytes(loaded) + ' de ' + fmtBytes(total); line(entry); } schedule(); },
    detail(text) { entry.detail = text; line(entry); },
    done(bytes) {
      if (entry.state !== 'pending') return;
      progress.done(id); entry.state = 'done';
      entry.meta = [bytes ? fmtBytes(bytes) : '', fmtMs(performance.now() - entry.t0)].filter(Boolean).join(' · ');
      line(entry); record(entry); schedule();
    },
    fail(err) {
      if (entry.state !== 'pending') return;
      progress.fail(id); entry.state = optional ? 'warn' : 'fail'; entry.error = err;
      entry.meta = optional ? 'se omite' : 'error';
      entry.detail = (err && (err.message || String(err))) || 'no se pudo cargar';
      line(entry); record(entry); schedule();
    },
  };
}

/** Sigue una promesa como un elemento mas. */
function track(promise, label, opts) {
  const it = item(label, opts);
  const p = Promise.resolve(promise).then((v) => { it.done(opts?.bytes); return v; }, (e) => { it.fail(e); throw e; });
  pending.push(p.catch(() => {}));
  return p;
}

/** Linea informativa (sin progreso): que esta pasando ahora. */
function step(label) {
  nowLabel = label;
  const entry = { label, state: 'info', t0: performance.now(), meta: fmtMs(performance.now() - T0) };
  entries.push(entry); line(entry); record(entry); schedule();
}

// ---------- descargas ----------
/** Varias tareas con un tope de simultaneas, en orden. */
async function pool(list, limit, fn) {
  const queue = list.slice();
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); });
  await Promise.all(workers);
}

/** Un <link rel="modulepreload">: el navegador trae el modulo (y lo compila) en paralelo con todo lo demas; import() despues no espera. */
function preloadModule(url, it) {
  return new Promise((ok) => {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = url;
    link.crossOrigin = 'anonymous';
    const timer = setTimeout(() => { it.done(); ok(false); }, 30_000);   // sin evento (o navegador sin soporte): no bloquea; import() dira la verdad
    link.onload = () => { clearTimeout(timer); it.done(); ok(true); };
    link.onerror = () => { clearTimeout(timer); it.fail(new Error('no se pudo descargar')); ok(false); };
    document.head.appendChild(link);
  });
}

function modules() {
  const supported = document.createElement('link').relList?.supports?.('modulepreload');
  if (!supported) { step('El navegador no precarga módulos: los trae al importar'); return Promise.resolve(); }
  const jobs = [];
  jobs.push(preloadModule(F.cdn.three, item('Motor 3D (three.js)', { weight: 1_250_000, optional: false })));
  for (const u of F.cdn.threeAddons) jobs.push(preloadModule(u, item('Complemento 3D', { weight: 60_000, detail: u.split('/').pop(), optional: false })));
  // los modulos propios van agrupados en una linea con contador: son muchos y pequenos
  const own = F.modules.filter((m) => !['/boot.js', '/boot-progress.js', '/assets.js', '/app-files.js', '/pwa.js'].includes(m));
  const group = item('Módulos de la interfaz', { weight: 18_000 * own.length, optional: false });
  let n = 0;
  const one = (u) => new Promise((ok) => {
    const link = document.createElement('link');
    link.rel = 'modulepreload'; link.href = u;
    const fin = () => { n++; group.detail(n + ' de ' + own.length); group.update(n * 18_000, own.length * 18_000); ok(); };
    link.onload = fin; link.onerror = fin;
    setTimeout(fin, 30_000);
    document.head.appendChild(link);
  });
  jobs.push(Promise.all(own.map(one)).then(() => group.done()));
  const all = Promise.all(jobs);
  pending.push(all);
  return all;
}

function fonts() {
  if (!document.fonts?.load) return;
  for (const f of F.fonts) {
    const it = item(f.label, { weight: 400_000 });
    const timeout = new Promise((ok) => setTimeout(() => ok('timeout'), 8000));
    const p = Promise.race([document.fonts.load(f.test).then((faces) => (faces.length ? 'ok' : 'none')), timeout])
      .then((r) => { if (r === 'ok') it.done(); else it.fail(new Error(r === 'timeout' ? 'tarda demasiado' : 'no está declarada todavía')); });
    pending.push(p.catch(() => {}));
  }
}

function data() {
  const getters = { json: getJson, text: getText, buffer: getBuffer };
  const p = pool(F.data, 4, (d) => {
    const it = item(d.label, { weight: d.weight, optional: d.url !== '/model/head_rigged.glb', detail: d.url.split('/').pop(), kind: 'data' });
    let bytes = 0;
    return getters[d.as](d.url, { onProgress: (loaded, total) => { bytes = loaded; it.update(loaded, total); } })
      .then(() => it.done(bytes), (e) => it.fail(e));
  });
  pending.push(p);
  return p;
}

function svgGroup(label, urls) {
  const it = item(label, { weight: 12_000 * urls.length });
  let n = 0, bytes = 0;
  const p = pool(urls, 6, (u) => getText(u).then((t) => { bytes += t.length; }, () => {}).then(() => { n++; it.detail(n + ' de ' + urls.length); it.update(n * 12_000, urls.length * 12_000); }))
    .then(() => it.done(bytes));
  pending.push(p.catch(() => {}));
  return p;
}

function mapbox() {
  // solo calienta la cache (service worker o cache HTTP): stage.js lo inserta como <script> cuando se abre el mapa
  for (const u of F.cdn.mapbox) {
    const js = u.endsWith('.js');
    const it = item(js ? 'Mapa (Mapbox GL)' : 'Estilos del mapa', { weight: js ? 1_700_000 : 110_000, detail: u.split('/').pop() });
    let bytes = 0;
    const p = fetchTracked(u, { as: 'text', retries: 1, onProgress: (l, t) => { bytes = l; it.update(l, t); } }).then(() => it.done(bytes), (e) => it.fail(e));
    pending.push(p);
  }
}

// ---------- fin, error, aviso ----------
let slowTimer = 0;
function showError(msg, { slow = false } = {}) {
  if (!ui.err) return;
  ui.err.hidden = false;
  ui.err.classList.toggle('slow', slow);
  ui.errMsg.innerHTML = msg;
  if (ui.enter) ui.enter.hidden = true;
  root.classList.toggle('stalled', slow);
}

function hide() {
  return new Promise((ok) => {
    if (!root) return ok();
    root.classList.add('out');
    root.setAttribute('aria-hidden', 'true');
    const end = () => { root.remove(); ok(); };
    if (reduced) end(); else setTimeout(end, 520);
  });
}

/** Espera lo pendiente y esconde la pantalla. Resuelve cuando termino el fundido (ahi empieza la entrada de la app). */
async function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(slowTimer);
  nowLabel = 'Esperando lo que falta';
  schedule();
  await Promise.allSettled(pending);
  const s = progress.summary();
  const total = fmtMs(performance.now() - T0);
  step(s.failed ? `Listo en ${total} (${s.failed} elemento${s.failed > 1 ? 's' : ''} omitido${s.failed > 1 ? 's' : ''})` : 'Listo en ' + total);
  nowLabel = 'Listo';
  paint();
  dispatchEvent(new CustomEvent('simi-boot-done', { detail: { ms: performance.now() - T0, summary: s } }));
  document.documentElement.dataset.boot = 'done';
  // datos que no llegaron (mapa, reportes): la app abre igual, pero se dice claro por que faltan y como arreglarlo. Si el
  // servidor no respondio es que la pagina salio de la copia guardada del service worker con el servidor apagado o sin red.
  const lostData = entries.filter((e) => e.kind === 'data' && e.state === 'warn');
  const offline = lostData.some((e) => e.error?.offline) || navigator.onLine === false;
  if (lostData.length && ui.enter) {
    const n = lostData.length;
    const why = offline
      ? (navigator.onLine === false ? 'No hay conexión a internet.' : 'El servidor no responde: la app se abrió desde la copia guardada.'
        + (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? ' Si corre en tu equipo, arranca <b>iniciar.bat</b> y reintenta.' : ''))
      : 'El servidor devolvió un error al pedirlos.';
    showError(`<b>${n === 1 ? 'Un dato no se pudo descargar' : n + ' datos no se pudieron descargar'}</b> (${lostData.map((e) => e.label).join(', ')}). ${why} El mapa y los reportes saldrán incompletos hasta que vuelvas a cargar.`, { slow: true });
    ui.enter.hidden = false; ui.enter.textContent = 'Entrar igual';
    await new Promise((ok) => ui.enter.addEventListener('click', ok, { once: true }));
  } else if (KEEP && ui.enter) {
    ui.err.hidden = false; ui.err.classList.add('slow');
    ui.errMsg.innerHTML = 'Registro de carga (<b>?carga=1</b>). La app ya está lista.';
    ui.retry.hidden = true; ui.enter.hidden = false;
    await new Promise((ok) => ui.enter.addEventListener('click', ok, { once: true }));
  }
  await hide();
}

/** Error que impide seguir: se queda la pantalla con el mensaje y Reintentar. */
function fail(err) {
  if (failed) return;
  failed = true;
  clearTimeout(slowTimer);
  root?.classList.remove('stalled');
  const msg = (err && (err.message || String(err))) || 'error desconocido';
  const entry = { label: 'No se pudo arrancar', detail: msg, state: 'fail', meta: 'error', error: err };
  entries.push(entry); line(entry); record(entry);
  nowLabel = 'Detenido';
  paint();
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const how = err?.offline
    ? (navigator.onLine === false ? 'No hay conexión a internet: conéctate y reintenta.'
      : 'El servidor no responde.' + (local ? ' Si la app corre en tu equipo, arranca <b>iniciar.bat</b> (http://localhost:8080) y reintenta.' : ' Espera un momento y reintenta.'))
    : 'Revisa la conexión y vuelve a intentarlo; si sigue igual, copia el registro y compártelo con soporte.';
  showError(`<b>No se pudo cargar la app.</b> ${msg}. ${how}`);
}

function text() {
  const head = `Dr. Simi · registro de carga · ${new Date().toISOString()} · ${navigator.userAgent}\n${location.href}\n`;
  return head + entries.map((e) => `${{ pending: '…', done: '✓', warn: '△', fail: '✗', info: '·' }[e.state]} ${e.label}${e.detail ? ' ' + e.detail : ''}${e.meta ? ' · ' + e.meta : ''}`).join('\n');
}

ui.retry?.addEventListener('click', () => location.reload());
ui.copy?.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(text()); ui.copy.textContent = 'Copiado'; } catch (e) { ui.copy.textContent = 'No se pudo copiar'; }
  setTimeout(() => { ui.copy.textContent = 'Copiar registro'; }, 1800);
});

export const boot = { step, track, finish, fail, entries, text };
self.simiCarga = { entries, text, print: () => console.table(entries.map((e) => ({ estado: e.state, elemento: e.label, detalle: e.detail, medida: e.meta }))) };

// ---------- arranque ----------
async function run() {
  if (SKIP) { root?.remove(); finished = true; document.documentElement.dataset.boot = 'done'; dispatchEvent(new CustomEvent('simi-boot-done', { detail: { ms: 0, skipped: true } })); }
  step('Arranque');
  // 1) codigo: el navegador descarga el motor 3D y los modulos a la vez (sin cascada); 2) fuentes; 3) datos, iconos y Mapbox.
  modules();
  fonts();
  data();
  svgGroup('Iconos 3D del inicio', F.icons3d.map(F.cdn.tablerIcon));
  svgGroup('Pines del mapa', F.mapIcons);
  mapbox();
  slowTimer = setTimeout(() => {
    if (finished || failed) return;
    const left = progress.remaining().length;
    showError(`<b>Está tardando más de lo normal.</b> Quedan ${left} elemento${left === 1 ? '' : 's'} por llegar; la carga sigue. Si no avanza, vuelve a intentarlo.`, { slow: true });
  }, SLOW_AFTER);
  try {
    await import('./home.js');   // monta la escena; al terminar llama a boot.finish()
  } catch (e) {
    fail(e);
  }
}
run();
