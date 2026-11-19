// check-colors.mjs: detecta colores fijos (hex, rgb, rgba, hsl) en CSS/JS, ignorando comentarios, var() y data: URLs.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findColors, MIGRATED, ALLOW } from '../check-colors.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'check-colors.mjs');

test('detecta hex y rgba en css', () => {
  assert.equal(findColors('.a{color:#fff;background:rgba(0,0,0,.5)}', 'css').length, 2);
});

test('detecta #rrggbb, #rrggbbaa, rgb( y hsl(', () => {
  const r = findColors('a{color:#a1b2c3;b:#a1b2c3dd;c:rgb(1,2,3);d:hsl(10 20% 30%)}', 'css');
  assert.equal(r.length, 4);
});

test('reporta numero de linea y texto', () => {
  const r = findColors('.a{}\n.b{color:#fff}\n', 'css');
  assert.deepEqual(r, [{ line: 2, text: '#fff' }]);
});

test('ignora comentarios', () => {
  assert.equal(findColors('/* #fff */ .a{}', 'css').length, 0);
  assert.equal(findColors('/* a\n#fff\n*/ .a{color:#000}', 'css')[0].line, 3);
  assert.equal(findColors("// #fff\n/* rgba(0,0,0,1) */ const a = 1;", 'js').length, 0);
});

test('ignora var()', () => {
  assert.equal(findColors('color:var(--ink)', 'css').length, 0);
});

test('un fallback dentro de var() cuenta', () => {
  assert.equal(findColors('color:var(--ink, #fff)', 'css').length, 1);
});

test('detecta en js', () => {
  assert.equal(findColors("const c = '#4cc9ff';", 'js').length, 1);
});

test('js: // dentro de una cadena no es comentario', () => {
  assert.equal(findColors("const u = 'http://x'; const c = '#fff';", 'js').length, 1);
});

test('ignora colores dentro de data: URLs', () => {
  const css = `a{background:url("data:image/svg+xml,%3Csvg fill='%23fff' stroke='#000'%3E%3C/svg%3E") no-repeat;color:#123}`;
  assert.deepEqual(findColors(css, 'css').map((h) => h.text), ['#123']);
  assert.equal(findColors(`const s = "data:image/svg+xml;utf8,<svg fill='#fff'/>";`, 'js').length, 0);
});

test('no confunde palabras con hex', () => {
  assert.equal(findColors('a{margin:1px}#abcdefg{} .x1{}', 'css').length, 0);
});

test('funciones de color sin importar mayusculas, tambien oklch, oklab, lab, lch, hwb y color()', () => {
  const r = findColors('a{a:RGB(1,2,3);b:Hsl(1 2% 3%);c:oklch(.5 .1 10);d:OKLAB(.5 0 0);e:lab(50 1 1);f:lch(50 1 1);g:hwb(1 2% 3%);h:color(display-p3 1 0 0)}', 'css');
  assert.deepEqual(r.map((h) => h.text), ['RGB(', 'Hsl(', 'oklch(', 'OKLAB(', 'lab(', 'lch(', 'hwb(', 'color(display-p3']);
});

test('la sintaxis relativa que parte de un token o de currentColor no cuenta; la que parte de un color fijo si', () => {
  assert.equal(findColors('a{color:oklab(from var(--acc) min(l, .4) a b)} @supports (color: oklab(from currentColor l a b)) {}', 'css').length, 0);
  assert.deepEqual(findColors('a{color:oklab(from #fff l a b)}', 'css').map((h) => h.text), ['oklab(', '#fff']);
});

test('three.js: Color( y 0x no cuentan (avatar y escena fuera del sistema de temas)', () => {
  assert.equal(findColors('const c = new THREE.Color(0xffffff); mat.color.set(0x4cc9ff);', 'js').length, 0);
});

test('nombres de color en propiedades de color (css y cadenas de js)', () => {
  assert.deepEqual(findColors('a{color:white;border:1px solid Red;outline-color:navy;box-shadow:0 0 2px black}', 'css').map((h) => h.text), ['white', 'Red', 'navy', 'black']);
  assert.deepEqual(findColors("el.innerHTML = '<b style=\"color:red\">x</b>'; const o = { fill: 'white' };", 'js').map((h) => h.text), ['red', 'white']);
});

test('nombres de color: no cuentan transparent, currentColor, inherit, none, var(), ni las mascaras ni otras propiedades', () => {
  assert.equal(findColors('a{color:currentColor;background:transparent;border:none;outline:inherit;fill:initial;stroke:unset;color:var(--white)}', 'css').length, 0);
  assert.equal(findColors('a{-webkit-mask:linear-gradient(black, transparent);mask-image:radial-gradient(white, black);font-family:Gold}', 'css').length, 0);
  assert.equal(findColors('a{--x:red}', 'css').length, 0);
});

test('marca check-colors: allow <motivo> en la misma linea (js y css); sin motivo no vale', () => {
  assert.equal(findColors("const a = '#fff';   // check-colors: allow la meta no resuelve var()", 'js').length, 0);
  assert.equal(findColors('a{color:#fff} /* check-colors: allow muestra fija */', 'css').length, 0);
  assert.deepEqual(findColors("const a = '#fff'; // check-colors: allow\nconst b = '#000';", 'js'), [{ line: 1, text: '#fff' }, { line: 2, text: '#000' }]);
  assert.deepEqual(findColors("// check-colors: allow motivo\nconst b = '#000';", 'js'), [{ line: 2, text: '#000' }]);   // solo su propia linea
});

test('themes.js ya no esta exento entero: lo cubre la marca en la linea de THEME_COLOR', () => {
  assert.ok(!ALLOW.some((a) => a.file === 'themes.js'));
  assert.ok(MIGRATED.includes('themes.js'));
  const src = fs.readFileSync(new URL('../../web/themes.js', import.meta.url), 'utf8');
  assert.deepEqual(findColors(src, 'js'), []);
  assert.ok(findColors(src.replace(/check-colors: allow/g, 'x'), 'js').length >= 2, 'sin la marca, THEME_COLOR cuenta');
});

test('ALLOW y MIGRATED tienen la forma esperada', () => {
  assert.ok(Array.isArray(MIGRATED));
  for (const a of ALLOW) assert.ok(a.file && a.reason, 'file y reason');
  for (const f of ['tokens.css', 'sentiment-data.js', 'map-competencia.js', 'index.html', 'editor.html', 'animador.html', 'demo-avatar.html']) {
    assert.ok(ALLOW.some((a) => a.file === f), f);
  }
});

test('los archivos de MIGRATED pasan: la CLI sale con 0', () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('la CLI sale con 1 e imprime archivo:linea si hay hallazgo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  const f = path.join(dir, 'x.css');
  fs.writeFileSync(f, '.a{}\n.b{color:#fff}\n');
  const r = spawnSync(process.execPath, [SCRIPT, f], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /x\.css:2/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('MIGRATED y ALLOW cubren todos los CSS y JS que carga la app (app-files.js)', async () => {
  globalThis.self = globalThis;
  await import(new URL('../../web/app-files.js', import.meta.url).href);
  const app = [...self.SIMI_FILES.styles, ...self.SIMI_FILES.modules].map((f) => f.slice(1)).filter((f) => !f.startsWith('vendor/'));
  const covered = new Set([...MIGRATED, ...ALLOW.map((a) => a.file)]);
  const missing = app.filter((f) => !covered.has(f));
  assert.deepEqual(missing, [], 'archivos de la app fuera de MIGRATED/ALLOW');
});

test('todo lo de MIGRATED existe y nada esta a la vez en MIGRATED y ALLOW', () => {
  const web = path.resolve(path.dirname(SCRIPT), '..', 'web');
  for (const f of MIGRATED) assert.ok(fs.existsSync(path.join(web, f)), `no existe web/${f}`);
  for (const a of ALLOW) assert.ok(!MIGRATED.includes(a.file), `${a.file} esta en MIGRATED y en ALLOW`);
});
