// liquid-glass.js: el mapa de lente curva el fondo solo cerca del filo, hacia dentro, y deja el centro intacto.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';

// el modulo engancha listeners al cargar: en node no hay DOM, basta con no fallar
globalThis.addEventListener = () => {};
globalThis.document = { body: null, documentElement: { dataset: {} } };
const { lensMapData } = await import('../../web/liquid-glass.js');

const W = 80, H = 40, R = 20, BEZEL = 12;
const map = lensMapData(W, H, R, BEZEL);
const px = (x, y) => { const i = (y * W + x) * 4; return { r: map[i], g: map[i + 1], b: map[i + 2], a: map[i + 3] }; };

test('tamaño y canales: RGBA de w×h, azul neutro y alfa pleno', () => {
  assert.equal(map.length, W * H * 4);
  assert.deepEqual([px(5, 5).b, px(5, 5).a], [128, 255]);
});

test('el centro no se desplaza', () => {
  const c = px(W / 2, H / 2);
  assert.deepEqual([c.r, c.g], [128, 128]);
});

test('cerca del filo el desplazamiento es fuerte y apunta hacia dentro', () => {
  const left = px(0, H / 2), right = px(W - 1, H / 2), top = px(W / 2, 0), bottom = px(W / 2, H - 1);
  assert.ok(left.r > 200, 'filo izquierdo empuja a la derecha (R alto)');
  assert.ok(right.r < 56, 'filo derecho empuja a la izquierda (R bajo)');
  assert.ok(top.g > 200 && bottom.g < 56, 'arriba empuja abajo, abajo empuja arriba');
  // en la pastilla el extremo es un semicírculo: a media altura la normal es casi horizontal
  assert.ok(Math.abs(left.g - 128) <= 4, 'en el filo lateral el desplazamiento vertical es mínimo');
});

test('la fuerza crece al acercarse al filo', () => {
  const near = px(2, H / 2).r, mid = px(8, H / 2).r, inner = px(16, H / 2).r;
  assert.ok(near > mid && mid >= inner && inner >= 128);
});
