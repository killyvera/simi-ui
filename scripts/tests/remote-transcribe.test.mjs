import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTranscriber, isLocalUrl } = require('../../server/remote-transcribe.js');

test('isLocalUrl acepta hosts propios', () => {
  for (const u of ['http://127.0.0.1:9000', 'http://192.168.1.5/x', 'http://whisper.local', 'http://10.0.0.2', 'http://172.16.0.1', 'http://172.31.255.1', 'http://localhost:8080', 'http://[::1]:9000']) assert.equal(isLocalUrl(u), true, u);
});

test('isLocalUrl rechaza hosts externos y valores inválidos', () => {
  for (const u of ['https://api.openai.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://192.169.1.1', 'http://evil.local.example.com', 'ftp://127.0.0.1', 'http://127.0.0.1.evil.com', 'http://192.168.1.1@evil.com', 'no es url', '', undefined]) assert.equal(isLocalUrl(u), false, String(u));
});

test('sin url o con url externa no hay motor', () => {
  assert.equal(createTranscriber({}).available, false);
  assert.equal(createTranscriber({ url: 'https://api.openai.com/v1', fetch: async () => { throw new Error('no debe llamarse'); } }).available, false);
});

test('motor local: manda el buffer con el Content-Type y devuelve { texto }', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ text: 'hola' }) }; };
  const t = createTranscriber({ url: 'http://127.0.0.1:9000/asr', fetch: fakeFetch });
  assert.equal(t.available, true);
  const buf = Buffer.from([1, 2, 3]);
  assert.deepEqual(await t.transcribe(buf, 'audio/webm'), { texto: 'hola' });
  assert.equal(calls[0].url, 'http://127.0.0.1:9000/asr');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'audio/webm');
  assert.equal(calls[0].init.body, buf);
});

test('el motor falla (HTTP de error o respuesta sin text) → rechaza', async () => {
  const t1 = createTranscriber({ url: 'http://127.0.0.1:9000', fetch: async () => ({ ok: false, status: 500 }) });
  await assert.rejects(t1.transcribe(Buffer.from([1]), 'audio/ogg'));
  const t2 = createTranscriber({ url: 'http://127.0.0.1:9000', fetch: async () => ({ ok: true, json: async () => ({}) }) });
  await assert.rejects(t2.transcribe(Buffer.from([1]), 'audio/ogg'));
});

test('el motor no responde → rechaza por tiempo límite; fetch recibe redirect:error y una señal', async () => {
  let init;
  const colgado = (u, i) => { init = i; return new Promise((_, rej) => i.signal.addEventListener('abort', () => rej(i.signal.reason))); };
  const t = createTranscriber({ url: 'http://127.0.0.1:9000', fetch: colgado, timeoutMs: 50 });
  await assert.rejects(t.transcribe(Buffer.from([1]), 'audio/webm'));
  assert.equal(init.redirect, 'error');
});
