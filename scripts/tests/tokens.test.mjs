// tokens.css: los 4 bloques tema x modo definen el mismo juego de tokens, con contraste de texto suficiente,
// y la colorimetria de datos no cambia por modo. Tambien la utilidad web/theme-tokens.js.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

const THEMES = ['bubbles', 'space'];
const MODES = ['dark', 'light'];
const REQUIRED = [
  '--bg', '--bg-sky-1', '--bg-sky-2', '--bg-sky-3', '--bg-sky-4', '--surface', '--surface-2', '--surface-raised', '--glass-blur',
  '--ink', '--ink-muted', '--ink-faint', '--ink-on-accent', '--line', '--line-strong', '--edge-neon',
  '--accent', '--accent-2', '--accent-3', '--ok', '--bad', '--warn', '--glow', '--shadow-1', '--shadow-2', '--halo',
  '--map-land', '--map-water', '--map-label', '--map-label-halo', '--map-fog', '--map-fog-high', '--map-space',
  '--map-stars', '--tile-filter',
];

/** Bloques { selector, vars: Map } de una hoja (sin comentarios ni anidamiento). */
function blocks(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    vars: new Map([...m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)].map((d) => [d[1], d[2].trim()])),
  }));
}

let tokensCss = '';
try { tokensCss = read('tokens.css'); } catch { /* el primer test lo reporta */ }
const ALL = blocks(tokensCss);
const modeBlock = (t, m) => ALL.find((b) => b.selector.split(',').some((s) => s.includes(`[data-theme="${t}"]`) && s.includes(`[data-mode="${m}"]`)));
// Constantes: tokens con el mismo valor en todos los temas y modos; viven una sola vez en un bloque `:root` aparte.
const CONSTANTS = ['--ink-on-accent', '--hi', '--ink-on-warm', '--rock-shade', '--rock-ink', '--lo', '--tag-bg',
  '--galaxy-bg', '--galaxy-band', '--galaxy-nebula', '--galaxy-dust', '--galaxy-star', '--galaxy-star-2', '--galaxy-bright'];
const rootVars = new Map(ALL.filter((b) => b.selector === ':root').flatMap((b) => [...b.vars]));
// Un bloque tema x modo visto como lo ve el navegador: sus tokens propios mas las constantes de :root.
const block = (t, m) => {
  const b = modeBlock(t, m);
  return b && { ...b, own: b.vars, vars: new Map([...rootVars, ...b.vars]) };
};

// ---- color: #rgb, #rrggbb, #rrggbbaa, rgb()/rgba() ----
function parseColor(s) {
  s = s.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  throw new Error('color no reconocido: ' + s);
}
const over = (c, base) => ({ r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a), a: 1 });
function luminance({ r, g, b }) {
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** Contraste de `fg` sobre `--surface`, ambos compuestos sobre `--bg` (opaco). */
function contrast(vars, fg) {
  const bg = parseColor(vars.get('--bg'));
  assert.equal(bg.a, 1, '--bg debe ser opaco');
  const surface = over(parseColor(vars.get('--surface')), bg);
  return ratio(over(parseColor(vars.get(fg)), surface), surface);
}

test('cada tema define todos los tokens en ambos modos', () => {
  assert.ok(tokensCss, 'falta web/tokens.css');
  const sets = [];
  for (const t of THEMES) for (const m of MODES) {
    const b = block(t, m);
    assert.ok(b, `falta el bloque ${t} ${m}`);
    for (const name of REQUIRED) assert.ok(b.vars.has(name), `${t} ${m}: falta ${name}`);
    sets.push([...b.own.keys()].sort());
  }
  for (const s of sets.slice(1)) assert.deepEqual(s, sets[0], 'los 4 bloques deben definir el mismo juego de tokens');
});

for (const m of MODES) {
  test(`contraste de texto en ${m === 'light' ? 'claro' : 'oscuro'}`, () => {
    for (const t of THEMES) {
      const b = block(t, m);
      assert.ok(b, `falta el bloque ${t} ${m}`);
      for (const [fg, min] of [['--ink', 4.5], ['--ink-muted', 4.5], ['--accent', 3], ...(m === 'light' ? [['--ink-faint', 4.5], ['--warn-ink', 4.5]] : [])]) {
        const c = contrast(b.vars, fg);
        assert.ok(c >= min, `${t} ${m}: ${fg} sobre --surface = ${c.toFixed(2)} (< ${min})`);
      }
    }
  });
}

test('las constantes viven una sola vez en :root, no en los bloques por modo', () => {
  for (const name of CONSTANTS) {
    assert.ok(rootVars.has(name), `falta la constante ${name} en :root`);
    for (const t of THEMES) for (const m of MODES) assert.ok(!block(t, m).own.has(name), `${t} ${m} repite la constante ${name}`);
  }
});

test('en claro el texto sobre el acento se lee (boton activo, mensaje del usuario)', () => {
  for (const t of THEMES) {
    const b = block(t, 'light');
    assert.ok(b, `falta el bloque ${t} light`);
    for (const [fg, bg] of [['--ink-on-accent', '--accent'], ['--accent-ink', '--accent'], ['--ink-on-accent', '--msg-2']]) {
      const c = ratio(parseColor(b.vars.get(fg)), parseColor(b.vars.get(bg)));
      assert.ok(c >= 4.5, `${t} light: ${fg} sobre ${bg} = ${c.toFixed(2)} (< 4.5)`);
    }
  }
});

test('en claro no hay estrellas ni filtro de teselas', () => {
  for (const t of THEMES) {
    const b = block(t, 'light');
    assert.ok(b, `falta el bloque ${t} light`);
    assert.equal(Number(b.vars.get('--map-stars')), 0);
    assert.equal(b.vars.get('--tile-filter'), 'none');
  }
});

test('los datos no cambian por modo', () => {
  const data = ALL.filter((b) => [...b.vars.keys()].some((k) => k.startsWith('--data-')));
  assert.ok(data.length, 'tokens.css debe definir --data-*');
  for (const b of data) assert.ok(!b.selector.includes('data-mode'), `--data-* dentro de "${b.selector}"`);
});

test('tokens.css es la unica fuente de los tokens (ui.css, glass.css y themes.css no los redefinen)', () => {
  const owned = new Set(blocks(tokensCss).flatMap((b) => [...b.vars.keys()]));
  for (const f of ['ui.css', 'glass.css', 'themes.css']) {
    for (const b of blocks(read(f))) for (const k of b.vars.keys()) assert.ok(!owned.has(k), `${f} redefine ${k} en "${b.selector}"`);
  }
});

test('home.html carga tokens.css antes que ui.css, y la lista de archivos lo incluye', () => {
  const html = read('home.html');
  const i = html.indexOf('href="tokens.css"');
  assert.ok(i >= 0 && i < html.indexOf('href="ui.css"'));
  const files = read('app-files.js');
  assert.ok(files.includes("'/tokens.css'") && files.includes("'/theme-tokens.js'"));
});

// ---- utilidad JS (fakes en globalThis) ----
test('theme-tokens.js: token, tokenNumber y onModeChange', async () => {
  const vals = { '--map-land': '  #1a2438 ', '--map-stars': ' 0.7', '--hi': '#fff', '--tint': 'rgb(130, 190, 255)',
    '--pal': ' #ff6ad5, rgba(1, 2, 3, .5) ,#fff' };
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (n) => vals[n] ?? '' });
  const bus = new EventTarget();
  globalThis.addEventListener = bus.addEventListener.bind(bus);
  globalThis.removeEventListener = bus.removeEventListener.bind(bus);
  const { token, tokenNumber, tokenList, tokenAlpha, onModeChange } = await import(pathToFileURL(path.join(WEB, 'theme-tokens.js')).href);
  assert.equal(token('--map-land'), '#1a2438');
  assert.deepEqual(tokenList('--pal'), ['#ff6ad5', 'rgba(1, 2, 3, .5)', '#fff']);
  assert.deepEqual(tokenList('--nada'), []);
  assert.equal(tokenAlpha('--hi', 0.5), '#ffffff80');
  assert.equal(tokenAlpha('--tint', 1), '#82beffff');
  assert.equal(tokenAlpha('--map-land', 0), '#1a243800');
  assert.equal(tokenNumber('--map-stars'), 0.7);
  assert.ok(Number.isNaN(tokenNumber('--nada')));
  let n = 0;
  const off = onModeChange(() => n++);
  bus.dispatchEvent(new Event('modechange'));
  bus.dispatchEvent(new Event('themechange'));
  assert.equal(n, 2);
  off();
  bus.dispatchEvent(new Event('modechange'));
  assert.equal(n, 2);
});
