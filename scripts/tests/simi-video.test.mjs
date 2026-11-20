// simi-video.js: partes puras (clave del clip, recuadro de la cara y regla video/3D). Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const { videoKey, faceBox, canShowVideo } = await import(pathToFileURL(path.join(WEB, 'simi-video-core.js')).href);

const OK = { mapCorner: true, hasClip: true, settled: true, userOff: false, drag: false, intro: false, settle: false, menuBusy: false, active: false, sentiment: false };

test('canShowVideo: todo en reposo en la esquina del mapa -> video', () => {
  assert.equal(canShowVideo(OK), true);
});

test('canShowVideo: cualquier interaccion o cambio de estado -> 3D', () => {
  const flips = { mapCorner: false, hasClip: false, settled: false, userOff: true, drag: true, intro: true, settle: true, menuBusy: true, active: true, sentiment: true };
  for (const [k, v] of Object.entries(flips)) assert.equal(canShowVideo({ ...OK, [k]: v }), false, k);
});

test('faceBox: cuadrado alineado a pixeles de dispositivo que contiene el circulo', () => {
  const b = faceBox({ cx: 1294.3, cy: 612.7, r: 57.2, dpr: 1.5 });
  for (const v of [b.x, b.y, b.w, b.h]) assert.ok(Math.abs(v * 1.5 - Math.round(v * 1.5)) < 1e-9, 'entero en px de dispositivo: ' + v);
  assert.equal(b.w, b.h);
  assert.ok(b.x <= 1294.3 - 57.2 && b.y <= 612.7 - 57.2);
  assert.ok(b.x + b.w >= 1294.3 + 57.2 && b.y + b.h >= 612.7 + 57.2);
});

test('videoKey: cambia con tamano, densidad, casco y (solo con casco) el modo', () => {
  const base = { w: 1417, h: 707, dpr: 1, helmet: false, mode: 'dark', version: 1 };
  const k = videoKey(base);
  assert.notEqual(videoKey({ ...base, w: 1418 }), k);
  assert.notEqual(videoKey({ ...base, dpr: 2 }), k);
  assert.notEqual(videoKey({ ...base, helmet: true }), k);
  assert.notEqual(videoKey({ ...base, version: 2 }), k);
  assert.notEqual(videoKey({ ...base, lod: 0.3 }), k);
  assert.equal(videoKey({ ...base, lod: 1 }), k);
  assert.notEqual(videoKey({ ...base, bake: true }), k);
  assert.equal(videoKey({ ...base, mode: 'light' }), k);
  assert.notEqual(videoKey({ ...base, helmet: true, mode: 'light' }), videoKey({ ...base, helmet: true }));
});
