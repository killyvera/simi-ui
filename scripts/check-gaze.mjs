/**
 * Pruebas de la mirada de Simi (web/simi-gaze.js) y de su conexion en web/home.html. Node plano, sin dependencias ni navegador.
 * Cubre: sin objetivo -> null, limites y NaN/Infinity, movimiento reducido simulado (matchMedia falso y vivo), asentimiento (nudge)
 * amortiguado, release, y el bloque de rotacion de home.html EJECUTADO tal cual (identico al de antes cuando nadie fija la mirada).
 * Uso: node scripts/check-gaze.mjs      (sale con codigo 1 si algo falla)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { createGaze } = await import(pathToFileURL(path.join(root, 'web', 'simi-gaze.js')).href);

// ───────────────────────────── mini arnes ─────────────────────────────
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
let failures = 0, checks = 0;
const eq = (...a) => { checks++; assert.deepStrictEqual(...a); };
const ok = (...a) => { checks++; assert.ok(...a); };
const is = (...a) => { checks++; assert.strictEqual(...a); };
const near = (a, b, tol, msg) => { checks++; assert.ok(Math.abs(a - b) <= tol, `${msg || 'cerca'}: ${a} no esta a ${tol} de ${b}`); };
const finite = (o, msg) => { for (const [k, v] of Object.entries(o)) { checks++; assert.ok(typeof v === 'number' && Number.isFinite(v), `${msg || ''} ${k} = ${v}`); } };

/** matchMedia falso con .matches vivo (como el de un navegador); lo quita al terminar */
function withMedia(initial, fn) {
  const mql = { matches: initial };
  const prev = globalThis.matchMedia;
  globalThis.matchMedia = (q) => { mql.query = q; return mql; };
  try { return fn(mql); } finally { if (prev === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = prev; }
}
/** avanza `secs` segundos a `fps` y devuelve el cabeceo de cada cuadro */
function nods(g, secs, fps = 60, W = 1920, H = 1080) {
  const out = [];
  for (let i = 0; i < Math.round(secs * fps); i++) out.push(g.frame(1 / fps, W, H).nod);
  return out;
}
const peak = (a) => a.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);

// ───────────────────────────── sin objetivo / release ─────────────────────────────
test('sin objetivo: frame devuelve null y active es false', () => {
  const g = createGaze();
  is(g.active, false);
  is(g.frame(1 / 60, 1920, 1080), null);
  is(g.frame(1 / 60, 1920, 1080), null);
  g.nudge(0.2);   // sin objetivo no hay nada que asentir
  is(g.frame(1 / 60, 1920, 1080), null);
  g.release();    // soltar sin haber mirado no rompe
  is(g.active, false);
});

test('lookAt activa, release devuelve el control al puntero', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  is(g.active, true);
  ok(g.frame(1 / 60, 1920, 1080));
  g.release();
  is(g.active, false);
  is(g.frame(1 / 60, 1920, 1080), null);
  g.release();   // idempotente
  is(g.active, false);
  g.lookAt(100, 100);   // se puede volver a fijar
  is(g.active, true);
});

test('release borra el asentimiento pendiente', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  g.nudge(0.2);
  nods(g, 0.1);
  ok(Math.abs(g.frame(1 / 60, 1920, 1080).nod) > 0.01, 'deberia estar cabeceando');
  g.release();
  g.lookAt(960, 540);
  is(g.frame(1 / 60, 1920, 1080).nod, 0);
});

test('las instancias no comparten estado', () => {
  const a = createGaze(), b = createGaze();
  a.lookAt(10, 10);
  is(b.active, false);
  is(b.frame(1 / 60, 800, 600), null);
  a.nudge(0.2);
  b.lookAt(400, 300);
  is(b.frame(1 / 60, 800, 600).nod, 0);
});

// ───────────────────────────── geometria ─────────────────────────────
test('lookAt: px de viewport a NDC (el mismo que el puntero de home.html)', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  let f = g.frame(1 / 60, 1920, 1080);
  near(f.x, 0, 1e-12); near(f.y, 0, 1e-12);
  g.lookAt(0, 0);
  f = g.frame(1 / 60, 1920, 1080);
  near(f.x, -1, 1e-12); near(f.y, 1, 1e-12);   // arriba a la izquierda: y positivo = arriba
  g.lookAt(1920, 1080);
  f = g.frame(1 / 60, 1920, 1080);
  near(f.x, 1, 1e-12); near(f.y, -1, 1e-12);
  g.lookAt(1311, 540);   // centro de la zona del celular a 1080p
  near(g.frame(1 / 60, 1920, 1080).x, 0.365625, 1e-9);
});

test('ganancias por defecto, personalizadas y acotadas', () => {
  const g = createGaze();
  g.lookAt(100, 100);
  const d = g.frame(1 / 60, 1920, 1080);
  eq({ yawK: d.yawK, yawMax: d.yawMax, pitchK: d.pitchK, pitchMax: d.pitchMax, bias: d.bias, rate: d.rate },
    { yawK: 0.45, yawMax: 0.5, pitchK: 0.3, pitchMax: 0.3, bias: 0, rate: 5 });
  g.lookAt(100, 100, { yawK: 0.6, rate: 8, bias: 0.05 });
  const c = g.frame(1 / 60, 1920, 1080);
  eq([c.yawK, c.rate, c.bias, c.pitchK], [0.6, 8, 0.05, 0.3]);   // lo no indicado conserva el valor por defecto
  g.lookAt(100, 100, { yawK: 1e9, yawMax: -5, pitchK: 99, pitchMax: 9, bias: 7, rate: 0 });
  const e = g.frame(1 / 60, 1920, 1080);
  eq([e.yawK, e.yawMax, e.pitchK, e.pitchMax, e.bias, e.rate], [2, 0, 2, 0.6, 0.5, 0.5]);
  g.lookAt(100, 100);   // la ultima llamada manda: sin opts vuelve a los valores por defecto
  is(g.frame(1 / 60, 1920, 1080).yawK, 0.45);
});

test('opts basura se ignora (cadenas, NaN, Infinity, no objetos)', () => {
  const g = createGaze();
  for (const opts of ['x', 5, true, NaN, [], { yawK: 'alto', yawMax: NaN, pitchK: Infinity, pitchMax: -Infinity, bias: null, rate: undefined, lead: 'mucho' }]) {
    g.lookAt(500, 500, opts);
    const f = g.frame(1 / 60, 1920, 1080);
    eq([f.yawK, f.yawMax, f.pitchK, f.pitchMax, f.bias, f.rate], [0.45, 0.5, 0.3, 0.3, 0, 5]);
    finite(f);
  }
});

test('un punto muy fuera de la ventana queda acotado', () => {
  const g = createGaze();
  g.lookAt(1e7, -1e7);
  let f = g.frame(1 / 60, 1920, 1080);
  eq([f.x, f.y], [3, 3]);
  g.lookAt(-1e7, 1e7);
  f = g.frame(1 / 60, 1920, 1080);
  eq([f.x, f.y], [-3, -3]);
});

test('lead: adelanta la mirada hacia donde va el scroll, acotado a 15 % del alto', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  const base = g.frame(1 / 60, 1920, 1080).y;
  g.lookAt(960, 540, { lead: 100 });   // + = abajo
  near(g.frame(1 / 60, 1920, 1080).y, base - 100 / 540, 1e-12);
  g.lookAt(960, 540, { lead: -100 });
  near(g.frame(1 / 60, 1920, 1080).y, base + 100 / 540, 1e-12);
  g.lookAt(960, 540, { lead: 5000 });
  near(g.frame(1 / 60, 1920, 1080).y, base - (0.15 * 1080) / 540, 1e-12);
  g.lookAt(960, 540, { lead: -5000 });
  near(g.frame(1 / 60, 1920, 1080).y, base + (0.15 * 1080) / 540, 1e-12);
  g.lookAt(960, 540, { lead: NaN });
  is(g.frame(1 / 60, 1920, 1080).y, base);
});

// ───────────────────────────── NaN / Infinity ─────────────────────────────
test('lookAt ignora NaN/Infinity/no numeros: no activa y no pisa el objetivo anterior', () => {
  const g = createGaze();
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '300', {}]) {
    g.lookAt(bad, 100);
    g.lookAt(100, bad);
    g.lookAt(bad, bad);
  }
  is(g.active, false);
  is(g.frame(1 / 60, 1920, 1080), null);
  g.lookAt(480, 270);
  g.lookAt(NaN, 10); g.lookAt(10, Infinity);   // un rect de un elemento ya quitado del DOM
  const f = g.frame(1 / 60, 1920, 1080);
  near(f.x, -0.5, 1e-12); near(f.y, 0.5, 1e-12);
});

test('frame: W/H invalidos devuelven null sin lanzar; dt invalido no contamina', () => {
  const g = createGaze();
  g.lookAt(500, 500);
  for (const [W, H] of [[0, 1080], [1920, 0], [-1, 1080], [1920, -1], [NaN, 1080], [1920, NaN], [Infinity, 1080], [1920, Infinity], [undefined, undefined], ['1920', '1080']]) {
    is(g.frame(1 / 60, W, H), null, `W=${W} H=${H}`);
  }
  g.nudge(0.1);
  for (const dt of [NaN, Infinity, -Infinity, -1, 0, undefined, null, 'x']) finite(g.frame(dt, 1920, 1080), `dt=${dt}`);
  is(g.active, true);
});

test('fuzz: ninguna combinacion produce un numero no finito ni fuera de rango', () => {
  const g = createGaze();
  const pool = [0, 1, -1, 0.5, 1e-9, 1e9, -1e9, 1e300, -1e300, Number.MAX_VALUE, Number.MIN_VALUE, NaN, Infinity, -Infinity, undefined, null, 'a', 960, 540, 1920, 1080];
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = () => pool[Math.floor(rnd() * pool.length)];
  let frames = 0;
  for (let i = 0; i < 20000; i++) {
    const r = rnd();
    if (r < 0.3) g.lookAt(pick(), pick(), rnd() < 0.5 ? { yawK: pick(), yawMax: pick(), pitchK: pick(), pitchMax: pick(), bias: pick(), rate: pick(), lead: pick() } : undefined);
    else if (r < 0.4) g.nudge(pick());
    else if (r < 0.43) g.release();
    else {
      const f = g.frame(pick(), pick(), pick());
      if (f) {
        frames++;
        finite(f, `iter ${i}`);
        ok(Math.abs(f.x) <= 3 && Math.abs(f.y) <= 3, 'NDC acotado');
        ok(Math.abs(f.nod) <= 0.5, 'cabeceo acotado: ' + f.nod);
        ok(f.rate >= 0.3 && f.rate <= 30 && f.yawK <= 2 && f.pitchK <= 2 && f.yawMax <= 1 && f.pitchMax <= 0.6 && Math.abs(f.bias) <= 0.5);
      }
    }
  }
  ok(frames > 100, 'el fuzz tiene que haber producido cuadros con objetivo (' + frames + ')');
});

// ───────────────────────────── movimiento reducido ─────────────────────────────
test('movimiento reducido: sin adelanto ni asentimiento, menos cabeceo y mas pausada', () => {
  withMedia(true, () => {
    const g = createGaze();
    g.lookAt(960, 540, { lead: 100, pitchK: 0.3, rate: 5 });
    g.nudge(0.2);
    const f = g.frame(1 / 60, 1920, 1080);
    near(f.y, 0, 1e-12, 'el adelanto se ignora');
    is(f.nod, 0);
    near(f.pitchK, 0.12, 1e-12);
    near(f.rate, 3, 1e-12);
    is(f.yawK, 0.45);   // seguir mirando al celular (yaw) se conserva: es la regla 2
    for (const n of nods(g, 1)) is(n, 0);
  });
});

test('movimiento reducido es vivo: se lee en cada cuadro y vuelve a la normalidad', () => {
  withMedia(false, (mql) => {
    const g = createGaze();
    g.lookAt(960, 540, { lead: 100 });
    near(g.frame(1 / 60, 1920, 1080).y, -100 / 540, 1e-12);
    mql.matches = true;
    near(g.frame(1 / 60, 1920, 1080).y, 0, 1e-12);
    g.nudge(0.2);   // ignorado mientras dure el ajuste
    mql.matches = false;
    is(g.frame(1 / 60, 1920, 1080).nod, 0);
    g.nudge(0.2);   // ya vale
    ok(nods(g, 0.2).some((n) => n > 0.05));
    is(mql.query, '(prefers-reduced-motion: reduce)');
  });
});

test('sin matchMedia (Node, navegadores viejos) o con uno que lanza, se comporta como sin reduccion', () => {
  const prev = globalThis.matchMedia;
  try {
    delete globalThis.matchMedia;
    let g = createGaze();
    g.lookAt(960, 540, { lead: 50 });
    g.nudge(0.1);
    ok(g.frame(1 / 60, 1920, 1080).y < 0);
    globalThis.matchMedia = () => { throw new Error('no soportado'); };
    g = createGaze();
    g.lookAt(960, 540, { lead: 50 });
    ok(g.frame(1 / 60, 1920, 1080).y < 0);
    globalThis.matchMedia = () => null;
    g = createGaze();
    g.lookAt(960, 540, { lead: 50 });
    ok(g.frame(1 / 60, 1920, 1080).y < 0);
  } finally { if (prev === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = prev; }
});

// ───────────────────────────── asentimiento ─────────────────────────────
test('nudge: baja la cabeza, sube a un pico proporcional, rebasa poco y asienta en menos de 1 s', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  g.nudge(0.12);
  const a = nods(g, 2);
  const p = peak(a);
  ok(p > 0.12 * 0.75 && p < 0.12 * 0.95, 'pico entre 75 % y 95 % de lo pedido: ' + p);
  ok(a.slice(0, 20).every((v) => v >= 0), 'la primera fase siempre baja la cabeza (+)');
  const under = Math.min(...a);
  ok(under > -0.2 * p, 'el rebase al otro lado es menor al 20 % del pico: ' + under);
  ok(a.slice(60).every((v) => Math.abs(v) < 0.03 * p), 'a 1 s ya esta por debajo del 3 % del pico');
  near(a[a.length - 1], 0, 1e-4);
  console.log(`    pico del asentimiento: ${(p / 0.12 * 100).toFixed(0)} % de lo pedido; rebase ${(under / p * 100).toFixed(0)} %; < 3 % a ${(a.findIndex((v, i) => a.slice(i).every((x) => Math.abs(x) < 0.03 * p)) / 60).toFixed(2)} s`);
});

test('nudge negativo levanta la cabeza y el pico escala con el pedido', () => {
  const g = createGaze();
  g.lookAt(960, 540);
  g.nudge(-0.1);
  const p = peak(nods(g, 1));
  ok(p < -0.06, 'pico negativo: ' + p);
  const h = createGaze();
  h.lookAt(960, 540);
  h.nudge(0.2);
  near(peak(nods(h, 1)) / 0.2, Math.abs(p) / 0.1, 0.02, 'proporcional');
});

test('nudge sin argumento usa 0.12; con NaN/Infinity/no numero se ignora', () => {
  const a = createGaze(), b = createGaze();
  a.lookAt(1, 1); b.lookAt(1, 1);
  a.nudge(); b.nudge(0.12);
  eq(nods(a, 1), nods(b, 1));
  const c = createGaze();
  c.lookAt(1, 1);
  for (const bad of [NaN, Infinity, -Infinity, 'x', null, {}]) c.nudge(bad);
  for (const n of nods(c, 0.5)) is(n, 0);
});

test('nudge: pico casi igual a 30, 60 y 144 fps; dt enorme (pestana oculta) no dispara el muelle', () => {
  const peaks = [30, 60, 144].map((fps) => { const g = createGaze(); g.lookAt(1, 1); g.nudge(0.12); return peak(nods(g, 1.5, fps)); });
  ok(Math.max(...peaks) - Math.min(...peaks) < 0.12 * 0.03, 'picos parecidos (el muelle no depende de los fps): ' + peaks.join(', '));
  const g = createGaze();
  g.lookAt(1, 1);
  g.nudge(0.12);
  for (let i = 0; i < 5; i++) ok(Math.abs(g.frame(30, 1920, 1080).nod) < 0.2, 'un dt de 30 s se acota');
});

test('nudge acumulado en rafaga queda acotado (los asentimientos no se suman sin fin)', () => {
  const g = createGaze();
  g.lookAt(1, 1);
  let m = 0;
  for (let i = 0; i < 400; i++) { g.nudge(0.3); m = Math.max(m, Math.abs(g.frame(1 / 60, 1920, 1080).nod)); }
  ok(m <= 0.3 + 1e-12, 'tope del cabeceo (0.3 rad): ' + m);
  const tail = nods(g, 1.5);
  ok(Math.abs(tail[tail.length - 1]) < 1e-3, 'y vuelve a cero');
});

// ───────────────────────────── conexion en home.html ─────────────────────────────
const home = fs.readFileSync(path.join(root, 'web', 'home.html'), 'utf8');

test('home.html: cableado de la mirada', () => {
  ok(/import \{ createGaze \} from '\.\/simi-gaze\.js';/.test(home), 'importa createGaze');
  is((home.match(/createGaze\(\)/g) || []).length, 1, 'una sola instancia');
  ok(/createSentiment\(s, \{ onLayout: layout\('sentiment'\), gaze, onAsk: /.test(home), 'se la pasa a Sentiment');
  ok(/if \(!sentiment\.isOpen\) gaze\.release\(\);/.test(home), 'red de seguridad');
  is((home.match(/gaze\.frame\(dt, W, H\)/g) || []).length, 1, 'frame una vez por cuadro');
  ok(/if \(!sentiment\?\.isOpen\) return null;/.test(home), 'el hueco de Simi existe siempre que Sentiment este abierto (horizontal o vertical)');
  ok(!/\(sentiment\?\.isOpen && sentiment\.docked\)/.test(home), 'Sentiment ya no usa el dock de Resumen: Simi va en su hueco de la derecha');
  ok(home.includes("'--dock-d', '--dock-cx'") && home.includes("'--dock-left', Math.round(d.left)"), 'variables del dock');
  // --dock-left la usa Resumen (summary.css); Sentiment ya no la lee
  ok(/st\.setProperty\('--dock-left'/.test(home));
});

/** el bloque REAL de rotacion de home.html (de `const gz` a `nodApplied = nodNow`) como funcion: recibe y devuelve nodApplied, que en la pagina es una variable del bucle */
const runner = (() => {
  const a = home.indexOf('const gz = gaze.frame(dt, W, H);');
  const end = 'nodApplied = nodNow;';
  const b = home.indexOf(end, a);
  assert.ok(a > 0 && b > a, 'no se encontro el bloque de rotacion en home.html');
  return new Function('gaze', 'dt', 'W', 'H', 'THREE', 'mouse', 'ax', 'ay', 'rk', 'g', 'vel', 's', 'nodApplied',
    home.slice(a, b + end.length) + '\nreturn nodApplied;');
})();
const THREE = { MathUtils: { clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)) } };
const newSimi = () => ({ root: { rotation: { x: 0, y: 0, z: 0 } } });

/** lo que hacia home.html ANTES de este paquete (referencia para comprobar que sin mirada no cambia ni un bit) */
function before(s, mouse, ax, ay, rk, g, vel) {
  const yaw = THREE.MathUtils.clamp((mouse.x - ax) * 0.35, -0.4, 0.4) * rk + g.bias;
  const pitch = THREE.MathUtils.clamp(-(mouse.y - ay) * 0.2, -0.25, 0.25) * rk;
  s.root.rotation.y += (yaw - s.root.rotation.y) * 0.05;
  s.root.rotation.x += (pitch + vel.y * 0.5 - s.root.rotation.x) * 0.05;
}

test('home.html sin mirada: el giro es identico bit a bit al de antes (puntero)', () => {
  const gaze = createGaze();
  const a = newSimi(), b = newSimi();
  let nodApplied = 0, seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 3000; i++) {
    const mouse = { x: rnd() * 2 - 1, y: rnd() * 2 - 1 }, ax = rnd() * 2 - 1, ay = rnd() * 2 - 1;
    const rk = rnd() < 0.5 ? 1 : 0.6, g = { bias: rnd() < 0.5 ? 0.1 : 0 }, vel = { x: rnd() - 0.5, y: rnd() - 0.5 };
    nodApplied = runner(gaze, 1 / 60 + rnd() * 0.02, 1920, 1080, THREE, mouse, ax, ay, rk, g, vel, a, nodApplied);
    before(b, mouse, ax, ay, rk, g, vel);
    is(a.root.rotation.y, b.root.rotation.y);
    is(a.root.rotation.x, b.root.rotation.x);
    is(nodApplied, 0);
  }
});

test('home.html con mirada: Simi gira hacia el celular, ignora el puntero y asiente sin que el suavizado lo recorte', () => {
  const gaze = createGaze();
  const W = 1920, H = 1080, ax = -0.622, ay = 0, vel = { x: 0, y: 0 }, g = { bias: 0.1 };   // Simi a 1080p en el dock
  let nodApplied = 0;
  const run = (s, frames, mouse = { x: 0, y: 0 }, rk = 1) => { for (let i = 0; i < frames; i++) nodApplied = runner(gaze, 1 / 60, W, H, THREE, mouse, ax, ay, rk, g, vel, s, nodApplied); };
  const s = newSimi();
  gaze.lookAt(1311, 540);   // centro de la zona del celular a 1080p
  run(s, 180, { x: -1, y: 1 });   // el puntero (arriba a la izquierda, lejos del celular) se ignora
  near(s.root.rotation.y, 0.4444, 0.002, 'yaw hacia el celular (~25 grados, igual que Resumen)');
  near(s.root.rotation.x, 0, 0.002, 'a la altura de Simi no cabecea');
  gaze.lookAt(1311, 40);   // un elemento en lo alto del celular: levanta la cabeza (rotation.x negativo = el frente sube)
  run(s, 180);
  ok(s.root.rotation.x < -0.2 && s.root.rotation.x >= -0.3, 'cabeza arriba: ' + s.root.rotation.x);
  gaze.lookAt(1311, 1040);
  run(s, 180);
  ok(s.root.rotation.x > 0.2 && s.root.rotation.x <= 0.3, 'cabeza abajo: ' + s.root.rotation.x);
  // con casco (rk 0.6) gira menos para no rozar la pared, pero sigue mirando al celular
  const t = newSimi();
  gaze.lookAt(1311, 540);
  run(t, 180, { x: 0, y: 0 }, 0.6);
  near(t.root.rotation.y, 0.4444 * 0.6, 0.002);
  // asentimiento: el pico en rotation.x es el del muelle (no lo reduce el suavizado) y luego vuelve a su sitio
  const u = newSimi();
  run(u, 120);
  const base = u.root.rotation.x;
  gaze.nudge(0.12);
  let top = 0;
  for (let i = 0; i < 90; i++) { run(u, 1); top = Math.max(top, u.root.rotation.x - base); }
  ok(top > 0.12 * 0.6, 'el asentimiento se ve completo: ' + top);
  near(u.root.rotation.x, base, 0.003, 'y vuelve a su sitio');
});

test('home.html: al soltar la mirada el asentimiento se apaga solo y vuelve al puntero sin NaN', () => {
  const gaze = createGaze();
  const s = newSimi();
  let nodApplied = 0;
  const step = (dt = 1 / 60) => { nodApplied = runner(gaze, dt, 1920, 1080, THREE, { x: 0.2, y: -0.1 }, -0.6, 0, 1, { bias: 0.1 }, { x: 0, y: 0 }, s, nodApplied); };
  gaze.lookAt(1311, 540);
  for (let i = 0; i < 60; i++) step();
  gaze.nudge(0.3);
  for (let i = 0; i < 6; i++) step();
  ok(Math.abs(nodApplied) > 0.02, 'cabeceando al soltar: ' + nodApplied);
  gaze.release();
  for (let i = 0; i < 90; i++) step();
  is(nodApplied, 0);
  for (let i = 0; i < 600; i++) step();
  near(s.root.rotation.y, (0.2 + 0.6) * 0.35 + 0.1, 0.002, 'yaw del puntero + bias del dock');
  near(s.root.rotation.x, 0.02, 0.002, 'pitch del puntero');
  step(30);   // un dt gigante tras una pestana oculta no rompe nada
  finite(s.root.rotation);
});

// ───────────────────────────── ejecucion ─────────────────────────────
for (const { name, fn } of tests) {
  try { await fn(); console.log('  ok   ' + name); }
  catch (e) {
    failures++;
    console.log('  FALLA ' + name + '\n' + String(e && e.stack ? e.message : e).split('\n').map((l) => '        ' + l).join('\n'));
  }
}
console.log(`\n${tests.length - failures}/${tests.length} grupos bien, ${checks} comprobaciones`);
if (failures) { console.log(failures + ' grupo(s) con fallas'); process.exit(1); }
console.log('todo bien');
