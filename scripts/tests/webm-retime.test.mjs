// webm-retime.js: el WebM de MediaRecorder (tamanos desconocidos, marcas con tirones, BlockGroup con alfa) sale con marcas exactas,
// duracion e indice. Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const { retimeWebm, readWebm } = await import(pathToFileURL(path.join(WEB, 'webm-retime.js')).href);

const idBytes = (id) => { const b = []; while (id) { b.unshift(id & 255); id = Math.floor(id / 256); } return b; };
const size = (n) => { for (let len = 1; len <= 8; len++) if (n < 2 ** (7 * len) - 1) { const b = []; let v = n; for (let i = 0; i < len; i++) { b.unshift(v & 255); v = Math.floor(v / 256); } b[0] |= 1 << (8 - len); return b; } };
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const el = (id, body) => [...idBytes(id), ...size(body.length), ...body];
const elU = (id, body) => [...idBytes(id), ...UNKNOWN, ...body];
const uint = (id, n) => { const b = []; do { b.unshift(n & 255); n = Math.floor(n / 256); } while (n); return el(id, b); };
const block = (rel, data) => [0x81, (rel >> 8) & 255, rel & 255, 0x80, ...data];

function sample() {
  const info = el(0x1549a966, [...uint(0x2ad7b1, 1000000), ...el(0x4d80, [...Buffer.from('Chrome')])]);
  const tracks = el(0x1654ae6b, el(0xae, [...uint(0xd7, 1), ...uint(0x83, 1), ...el(0x86, [...Buffer.from('V_VP9')]), ...uint(0x53c0, 1)]));
  // cluster 1 (timecode 0): BlockGroup con alfa, SimpleBlock, BlockGroup; cluster 2 (timecode 48): tres mas. Marcas con tirones.
  const bg = (rel, d) => el(0xa0, [...el(0xa1, block(rel, d)), ...el(0x75a1, el(0xa6, [...uint(0xee, 1), ...el(0xa5, [9, 9])]))]);
  const c1 = elU(0x1f43b675, [...uint(0xe7, 0), ...bg(0, [1, 1]), ...el(0xa3, block(19, [2])), ...bg(31, [3, 3, 3])]);
  const c2 = elU(0x1f43b675, [...uint(0xe7, 48), ...el(0xa3, block(0, [4])), ...bg(21, [5]), ...el(0xa3, block(37, [6, 6]))]);
  const seg = elU(0x18538067, [...el(0x114d9b74, [0xec, 0x80]), ...info, ...tracks, ...c1, ...c2]);
  return new Uint8Array([...el(0x1a45dfa3, uint(0x4282, 0)), ...seg]);
}

test('retimeWebm: marcas exactas a 60 fps, duracion e indice; bloques y alfa intactos', () => {
  const src = sample();
  const before = readWebm(src);
  assert.equal(before.blocks.length, 6);
  const out = readWebm(retimeWebm(src, 60));
  assert.deepEqual(out.blocks.map((b) => b.time), [0, 17, 33, 50, 67, 83]);
  assert.deepEqual(out.blocks.map((b) => b.kind), ['group', 'simple', 'group', 'simple', 'group', 'simple']);
  assert.deepEqual(out.blocks.map((b) => [...b.data]), before.blocks.map((b) => [...b.data]));
  assert.ok(out.blocks.filter((b) => b.kind === 'group').every((b) => b.additions), 'el alfa (BlockAdditions) sigue');
  assert.equal(out.duration, 100);
  assert.equal(out.timecodeScale, 1000000);
  assert.equal(out.clusters, 1);
  assert.deepEqual(out.cues, [0]);
  assert.equal(out.tracks, 1);
});

test('retimeWebm closeLoop: copia el primer cuadro (clave) al final, en n/fps, para que el bucle dure exacto', () => {
  const src = sample();
  const out = readWebm(retimeWebm(src, 60, { closeLoop: true }));
  assert.deepEqual(out.blocks.map((b) => b.time), [0, 17, 33, 50, 67, 83, 100]);
  assert.deepEqual([...out.blocks[6].data], [...out.blocks[0].data]);
  assert.equal(out.blocks[6].kind, out.blocks[0].kind);
  assert.equal(out.duration, 100);
});

test('retimeWebm stamps: cuadros descartados por MediaRecorder no corren a los demas', () => {
  // se entregaron 8 cuadros (horas en stamps); el archivo trae 6 bloques con horas 0,19,31,48,69,85: faltan los cuadros 1 y 3
  const stamps = [0, 10, 19, 25, 31, 48, 69, 85];
  const out = readWebm(retimeWebm(sample(), 60, { stamps, closeLoop: true }));
  assert.deepEqual(out.blocks.map((b) => b.time), [0, 33, 67, 83, 100, 117, 133]);
  assert.ok(Math.abs(out.duration - 8000 / 60) < 1e-6);
});

test('retimeWebm: un archivo que no es WebM se rechaza', () => {
  assert.throws(() => retimeWebm(new Uint8Array([1, 2, 3, 4]), 60));
});
