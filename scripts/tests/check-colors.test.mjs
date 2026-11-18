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
