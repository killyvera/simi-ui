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

const THEMES = ['bubbles', 'space', 'glass'];
const MODES = ['dark', 'light'];
const REQUIRED = [
  '--bg', '--bg-center', '--surface', '--surface-raised', '--glass-blur',
  '--ink', '--ink-muted', '--ink-faint', '--ink-on-accent', '--line', '--line-strong', '--edge-neon',
  '--accent', '--accent-2', '--accent-3', '--ok', '--bad', '--warn', '--glow', '--shadow-2', '--halo',
  '--map-land', '--map-water', '--map-label', '--map-label-halo', '--map-fog', '--map-fog-high', '--map-space',
  '--map-stars', '--tile-filter', '--tone-text-l', '--tone-icon-l', '--ink-mix-pct',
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

// Tema de vidrio líquido del control remoto del celular: redefine solo fondo, superficies, lineas y acento sobre el oscuro por omision.
test('tema del control remoto: solo fondo, superficies, lineas y acento, con contraste AA', () => {
  const own = ALL.find((b) => b.selector === 'html[data-app="remote"]');
  assert.ok(own, 'falta el bloque html[data-app="remote"]');
  const allowed = ['--bg', '--bg-center', '--surface', '--surface-raised', '--card-btn', '--line', '--line-strong', '--edge-neon',
    '--accent', '--accent-3', '--accent-deep', '--accent-ink', '--glow', '--ink-muted',
    '--remote-bg-img', '--remote-veil', '--remote-glass', '--remote-glass-strong', '--remote-glass-line', '--remote-glass-blur',
    '--remote-glass-sheen', '--remote-glass-shine', '--remote-drop', '--remote-drop-edge', '--remote-knob', '--remote-knob-edge', '--remote-knob-ink',
    '--lg-light', '--lg-refraction', '--lg-depth', '--lg-dispersion', '--lg-frost', '--lg-splay'];
  for (const k of own.vars.keys()) assert.ok(allowed.includes(k), `el tema del control redefine ${k}`);
  // el celular no pone data-theme ni data-mode: hereda el bloque por omision (:root = Burbujas oscuro) y las constantes
  const vars = new Map([...block('bubbles', 'dark').vars, ...own.vars]);
  for (const [fg, min] of [['--ink', 4.5], ['--ink-muted', 4.5], ['--ink-soft', 4.5], ['--accent', 3]]) {
    const c = contrast(vars, fg);
    assert.ok(c >= min, `control remoto: ${fg} sobre --surface = ${c.toFixed(2)} (< ${min})`);
  }
  // texto del boton principal y de la tarjeta activa sobre su degradado (--accent-3 -> --accent-deep, sus dos extremos)
  for (const bg of ['--accent-3', '--accent-deep']) {
    const c = ratio(parseColor(vars.get('--accent-ink')), parseColor(vars.get(bg)));
    assert.ok(c >= 4.5, `control remoto: --accent-ink sobre ${bg} = ${c.toFixed(2)} (< 4.5)`);
  }
  // subtitulo de Dashboards en el color del acento, sobre el fondo
  const onBg = ratio(parseColor(vars.get('--accent')), parseColor(vars.get('--bg')));
  assert.ok(onBg >= 4.5, `control remoto: --accent sobre --bg = ${onBg.toFixed(2)} (< 4.5)`);
});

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
  // solo cambio la preferencia (oscuro -> auto con el sistema en oscuro): no repinta; si cambia el modo resuelto, si
  bus.dispatchEvent(new CustomEvent('modechange', { detail: { pref: 'auto', mode: 'dark', prevMode: 'dark' } }));
  assert.equal(n, 2);
  bus.dispatchEvent(new CustomEvent('modechange', { detail: { pref: 'light', mode: 'light', prevMode: 'dark' } }));
  assert.equal(n, 3);
  bus.dispatchEvent(new CustomEvent('themechange', { detail: 'space' }));
  assert.equal(n, 4);
  off();
  bus.dispatchEvent(new Event('modechange'));
  assert.equal(n, 4);
});

test('alias: --sec-summary y --sec-kpi son var() de --accent-3 y --warn; --win-shadow usa --shadow-2', () => {
  for (const t of THEMES) for (const m of MODES) {
    const b = block(t, m);
    assert.equal(b.vars.get('--sec-summary'), 'var(--accent-3)', `${t} ${m}`);
    assert.equal(b.vars.get('--sec-kpi'), 'var(--warn)', `${t} ${m}`);
    assert.match(b.vars.get('--win-shadow'), /var\(--shadow-2\)/, `${t} ${m}`);
  }
});

test('color-scheme sigue al modo resuelto', () => {
  assert.match(tokensCss, /html\[data-mode="light"\]\s*\{\s*color-scheme:\s*light;?\s*\}/);
  assert.match(tokensCss, /html\[data-mode="dark"\]\s*\{\s*color-scheme:\s*dark;?\s*\}/);
});

test('ui.css importa tokens.css como primera regla (home.html viejo en cache sin el <link>)', () => {
  const ui = read('ui.css').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.match(ui, /^@import url\("tokens\.css"\);/);
});

// ---- color de dato como texto o icono en claro: mismo tono, contraste suficiente (ui.css .ent-kicker y .cty-tile i, iconInk) ----
const toHex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
function oklabHue(c) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [c.r, c.g, c.b].map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return Math.atan2(B, A) * 180 / Math.PI;
}
// el tono se compara con 2° de margen: al redondear a 8 bits un color de poco croma (#d6f5e2) se mueve ~1°
const withA = (c, a) => ({ ...c, a });
// color-mix(in srgb, x p, y) con alfa premultiplicado
const mixA = (x, p, y) => { const a = p * x.a + (1 - p) * y.a; const ch = (k) => (p * x.a * x[k] + (1 - p) * y.a * y[k]) / a; return { r: ch('r'), g: ch('g'), b: ch('b'), a }; };

test('en claro el color de dato oscurecido conserva el tono y se lee (texto 4.5:1, icono 3:1); en oscuro queda igual', async () => {
  globalThis.document = { documentElement: {} };
  const { toneInk } = await import(pathToFileURL(path.join(WEB, 'theme-tokens.js')).href);
  const d = (n) => rootVars.get(n);
  const kick = [0, 1, 2, 3, 4].map((i) => d('--data-band-' + i)).concat(d('--data-band-none'), d('--data-acc-default'));
  const tiles = ['farm', 'tick', 'pxf', 'pxn'].map((k) => d('--data-tile-' + k));
  const views = ['unidades', 'paises', 'estados', 'competencia', 'action', 'terreno'].map((k) => d('--data-view-' + k));
  for (const t of THEMES) {
    const dark = block(t, 'dark');
    for (const c of [...kick, ...tiles, ...views]) {
      assert.equal(toneInk(c, Number(dark.vars.get('--tone-text-l'))), c);
      assert.equal(toneInk(c, Number(dark.vars.get('--tone-icon-l'))), c);
    }
    const v = block(t, 'light').vars;
    const textL = Number(v.get('--tone-text-l')), iconL = Number(v.get('--tone-icon-l'));
    const hi = parseColor(v.get('--card-hi')), btn = parseColor(v.get('--card-btn'));
    for (const backName of ['--map-water', '--map-land']) {
      const back = parseColor(v.get(backName));
      for (const accHex of [...kick, v.get('--card-accent')]) {
        const acc = parseColor(accHex);
        const panel = over(mixA(acc, 0.18, withA(hi, 0.84)), back);   // .ent-panel arriba: acento 18 % sobre --card-hi 84 %
        const sheen = over(withA(acc, 0.32), panel);   // peor caso: centro del brillo (.ent-sheen) sobre el rotulo
        const fg = parseColor(toneInk(accHex, textL));
        assert.ok(Math.abs(oklabHue(fg) - oklabHue(acc)) < 2, `${t}: ${accHex} -> ${toHex(fg)} cambia de tono ${oklabHue(acc).toFixed(2)} -> ${oklabHue(fg).toFixed(2)}`);
        for (const bg of [panel, sheen]) {
          const r = ratio(fg, bg);
          assert.ok(r >= 4.5, `${t} ${backName}: rotulo ${accHex} -> ${toHex(fg)} = ${r.toFixed(2)} (< 4.5)`);
        }
        for (const tHex of tiles) {
          const tc = parseColor(tHex), fi = parseColor(toneInk(tHex, iconL));
          const r = ratio(fi, over(withA(tc, 0.2), panel));   // .cty-tile: su color al 20 % sobre la ficha
          assert.ok(r >= 3, `${t}: icono de mosaico ${tHex} = ${r.toFixed(2)} (< 3)`);
        }
      }
      for (const vHex of views) {
        const vc = parseColor(vHex), fi = parseColor(toneInk(vHex, iconL));
        assert.ok(Math.abs(oklabHue(fi) - oklabHue(vc)) < 2, `${t}: ${vHex} cambia de tono`);
        const off = over(withA(btn, 0.86), back);   // boton apagado
        const on3d = mixA(vc, 0.58, hi);   // encendido (3D): arriba del degradado
        const on2d = over(mixA(vc, 0.22, withA(btn, 0.9)), back);   // encendido (2D)
        for (const [name, bg] of [['apagado', off], ['encendido', on3d], ['encendido 2D', on2d]]) {
          const r = ratio(fi, bg);
          assert.ok(r >= 3, `${t} ${backName}: icono de vista ${vHex} ${name} = ${r.toFixed(2)} (< 3)`);
        }
      }
    }
  }
});

// Fondo Simi Space y vidrio (RF-314). Peor caso: detrás de la superficie hay una línea blanca de la imagen (255, 255, 255).
// Se compone en orden real: blanco -> velo (--remote-veil) -> vidrio (--remote-glass o -strong, el seleccionado); el texto
// va encima. El blur no cambia el color medio, así que no entra en la cuenta.
test('fondo del control remoto: tokens de vidrio y contraste AA del texto sobre vidrio + velo con línea blanca detrás', () => {
  const own = ALL.find((b) => b.selector === 'html[data-app="remote"]');
  const vars = new Map([...block('bubbles', 'dark').vars, ...own.vars]);
  for (const k of ['--remote-bg-img', '--remote-veil', '--remote-glass', '--remote-glass-strong', '--remote-glass-line']) assert.ok(vars.has(k), `falta ${k}`);
  assert.equal(vars.get('--remote-glass-blur'), 'blur(4px)');
  assert.match(vars.get('--remote-bg-img'), /url\("\/remote\/fondo-simi-space\.webp"\)[\s\S]*gradient/, 'imagen sobre un degradado de respaldo');
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const black = { r: 0, g: 0, b: 0, a: 1 };
  const glass = parseColor(vars.get('--remote-glass')).a;
  assert.ok(glass >= 0.08 && glass <= 0.12, `--remote-glass debe ser ~8-12 % de blanco (${glass})`);
  for (const [name, backdrop] of [['línea blanca', white], ['negro', black]]) {
    for (const g of ['--remote-glass', '--remote-glass-strong']) {
      const base = over(parseColor(vars.get(g)), over(parseColor(vars.get('--remote-veil')), backdrop));
      // el vidrio fuerte (seleccionado/activo) solo lleva --ink; los textos secundarios van sobre el vidrio normal
      for (const fg of g === '--remote-glass' ? ['--ink', '--ink-soft', '--ink-muted'] : ['--ink']) {
        const c = ratio(parseColor(vars.get(fg)), base);
        assert.ok(c >= 4.5, `${fg} sobre ${g} + velo + ${name} = ${c.toFixed(2)} (< 4.5)`);
      }
    }
  }
  // sin transparencia: superficies opacas y sin blur
  const m = /@media \(prefers-reduced-transparency: reduce\)\s*\{[\s\S]*?html\[data-app="remote"\]\s*\{([^}]*)\}/.exec(tokensCss);
  assert.ok(m, 'falta @media (prefers-reduced-transparency: reduce) en tokens.css');
  assert.match(m[1], /--remote-glass-blur:\s*none/);
  for (const k of ['--remote-glass', '--remote-glass-strong', '--remote-veil']) assert.equal(parseColor(new Map([...m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()])).get(k)).a, 1, `${k} opaco`);
});
