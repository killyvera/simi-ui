import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings, lensSpec, isChromium, SETTINGS_DEFAULTS, GLASS, DROP } from '../../web/remote/remote-glass.js';

test('readSettings: lee --lg-* y acota; sin valor quedan los de fábrica', () => {
  const vals = { '--lg-refraction': ' 30', '--lg-dispersion': '99', '--lg-frost': 'x', '--lg-splay': '2' };
  assert.deepEqual(readSettings((k) => vals[k] || ''), { refraction: 30, dispersion: 40, frost: SETTINGS_DEFAULTS.frost, splay: 4 });
  assert.deepEqual(readSettings(), { ...SETTINGS_DEFAULTS });
});

test('lensSpec: dispersión separa R > G > B, el bisel no pasa de la mitad del lado y los controles chicos refractan menos', () => {
  const s = { refraction: 26, dispersion: 16, frost: 4, splay: 24 };
  const big = lensSpec(408, 360, s);
  assert.equal(big.physics, 'meniscus');
  assert.equal(big.bezel, 24);
  assert.ok(big.scales[0] > big.scales[1] && big.scales[1] > big.scales[2]);
  assert.ok(Math.abs(big.scales[1] - 26) < 1e-9);
  assert.equal(big.blur, 2);
  const small = lensSpec(56, 56, s);
  assert.ok(small.scales[1] < big.scales[1]);
  assert.equal(lensSpec(20, 20, s).bezel, 10);
  // gota: lente esférica
  assert.equal(lensSpec(56, 56, s, true).physics, 'sphere');
  // sin refracción ni dispersión: escalas en 0
  assert.deepEqual(lensSpec(100, 100, { ...s, refraction: 0 }).scales, [0, 0, 0]);
});

test('isChromium: Chromium sí; Safari, Firefox e iOS (aunque sea Chrome en iPhone) no', () => {
  assert.equal(isChromium({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', userAgentData: { brands: [{ brand: 'Chromium' }] } }, {}), true);
  assert.equal(isChromium({ userAgent: 'Mozilla/5.0 (Macintosh) Version/18 Safari/605' }, {}), false);
  assert.equal(isChromium({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/130 Mobile Safari' }, { chrome: {} }), false);
  assert.equal(isChromium({ userAgent: 'Firefox/130' }, {}), false);
});

test('selectores: vidrio en los componentes y gota en la opción activa', () => {
  for (const s of ['.top', '.tabs-g', '.card', '.tl', '.tp', '.dc', '.rec', '.primary']) assert.ok(GLASS.split(', ').includes(s), s);
  assert.match(DROP, /#tab-mic\[data-rec\]/);
  assert.match(DROP, /aria-selected="true"/);   // la pestaña elegida es una gota transparente con lente
});
