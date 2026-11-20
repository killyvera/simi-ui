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

test('menisco: fuerte a 1-2 px del filo, hacia dentro, y el contorno exacto se atenua', () => {
  const left = px(2, H / 2), right = px(W - 3, H / 2), top = px(W / 2, 2), bottom = px(W / 2, H - 3);
  assert.ok(left.r > 190, 'filo izquierdo empuja a la derecha (R alto)');
  assert.ok(right.r < 66, 'filo derecho empuja a la izquierda (R bajo)');
  assert.ok(top.g > 190 && bottom.g < 66, 'arriba empuja abajo, abajo empuja arriba');
  assert.ok(Math.abs(left.g - 128) <= 4, 'en el filo lateral el desplazamiento vertical es minimo');
  assert.ok(px(0, H / 2).r < left.r, 'los ultimos 2 px del contorno se atenuan (sin franjas)');
});

test('la fuerza cae con la profundidad y el centro del bisel ya es plano', () => {
  const near = px(2, H / 2).r, mid = px(6, H / 2).r, inner = px(16, H / 2).r;
  assert.ok(near > mid && mid > inner && inner === 128);
});
