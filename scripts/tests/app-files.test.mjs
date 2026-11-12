// La lista unica de archivos (web/app-files.js) debe cubrir todo lo que importa la home y no apuntar a nada que no exista.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
globalThis.self = globalThis;
await import(pathToFileURL(path.join(WEB, 'app-files.js')).href);
const F = globalThis.SIMI_FILES;
const { SLUGS } = await import(pathToFileURL(path.join(WEB, 'map-competencia.js')).href);

const exists = (u) => fs.existsSync(path.join(WEB, u.replace(/^\//, '')));

/** Modulos locales que alcanza `entry` siguiendo import ... from './x.js' e import('./x.js'). */
function reach(entry, seen = new Set()) {
  const file = path.join(WEB, entry.replace(/^\//, ''));
  if (seen.has(entry) || !fs.existsSync(file)) return seen;
  seen.add(entry);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/import(?:[^'"]*?from)?\s*\(?\s*['"](\.\/[^'"]+)['"]/g)) reach('/' + m[1].slice(2), seen);
  return seen;
}

test('todo lo listado existe en web/', () => {
  const urls = [...F.styles, ...F.modules, ...F.data.map((d) => d.url), ...F.mapIcons, ...F.compIcons, ...F.icons];
  const missing = urls.filter((u) => !exists(u));
  assert.deepEqual(missing, []);
});

test('sin repetidos', () => {
  const all = [...F.styles, ...F.modules, ...F.data.map((d) => d.url), ...F.mapIcons, ...F.compIcons, ...F.icons];
  assert.equal(new Set(all).size, all.length);
});

test('los modulos que alcanza home.js (y el arranque) estan todos en la lista', () => {
  const wanted = new Set([...reach('/home.js'), ...reach('/boot.js'), ...reach('/pwa.js')]);
  const listed = new Set(F.modules);
  const missing = [...wanted].filter((u) => !listed.has(u));
  assert.deepEqual(missing, []);
});

test('los estilos de la lista son los que enlaza home.html', () => {
  const html = fs.readFileSync(path.join(WEB, 'home.html'), 'utf8');
  const linked = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]).filter((h) => !/^https?:/.test(h)).map((h) => (h.startsWith('/') ? h : '/' + h));
  for (const h of linked) assert.ok(F.styles.includes(h), h + ' no esta en styles');
});

test('los pines del mapa de la lista son los de la tabla ICON de map-unidades.js', () => {
  const src = fs.readFileSync(path.join(WEB, 'map-unidades.js'), 'utf8');
  const icons = new Set([...src.matchAll(/'(z_Ico_[a-z0-9]+\.svg)'/g)].map((m) => '/map/icons/' + m[1]));
  assert.deepEqual([...icons].sort(), [...F.mapIcons].sort());
});

test('los logos de competencia son los de SLUGS de map-competencia.js, en su orden', () => {
  assert.deepEqual(F.compIcons, SLUGS.map((s) => '/map/icons/comp-' + s + '.png'));
});
