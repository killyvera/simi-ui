// /api/simibot: pregunta limpia, tarjeta de n8n tal cual o armada del markdown, y errores con su status.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSimibot, aTarjeta, askSimibot } from '../../netlify/functions/lib/simibot-core.mjs';

const respuesta = (data, ok = true, status = 200) => async () => ({ ok, status, json: async () => data });

test('pregunta: obligatoria, ≤ 500 caracteres; sessionId solo letras, números, - y _', () => {
  assert.throws(() => sanitizeSimibot({}), /falta la pregunta/);
  assert.throws(() => sanitizeSimibot({ pregunta: '   ' }), /falta la pregunta/);
  assert.throws(() => sanitizeSimibot({ pregunta: 'x'.repeat(501) }), /demasiado larga/);
  assert.deepEqual(sanitizeSimibot({ pregunta: ' venta  de  jalisco ', sessionId: "a'; drop--" }), { pregunta: 'venta de jalisco', sessionId: 'adrop--' });
  assert.equal(sanitizeSimibot({ pregunta: 'x' }).sessionId, 'web');
});

test('aTarjeta: la tarjeta de SIMIBOT-UI pasa tal cual; el markdown de Presidencia se arma aquí', () => {
  const t = { ok: true, titulo: 'Venta Chile', voz: 'Chile…', cifra: null };
  assert.equal(aTarjeta(t), t);
  assert.equal(aTarjeta([t]), t);
  const md = aTarjeta({ output: { chat: '| A | Venta |\n|---|---|\n| Total | $5,000 |', voice: 'cinco mil' } });
  assert.equal(md.cifra.valor, 5000);
  assert.equal(aTarjeta({ raro: 1 }).ok, false);
});

test('askSimibot: errores con status (502 n8n caído, 504 se tardó)', async () => {
  const t = await askSimibot({ pregunta: 'venta' }, { url: 'x', fetchImpl: respuesta({ titulo: 'T', voz: 'v' }) });
  assert.equal(t.titulo, 'T');
  await assert.rejects(askSimibot({ pregunta: 'venta' }, { url: 'x', fetchImpl: respuesta({}, false, 500) }), (e) => e.status === 502);
  await assert.rejects(askSimibot({ pregunta: 'venta' }, { url: 'x', fetchImpl: async () => { throw new Error('ECONNREFUSED'); } }), (e) => e.status === 502);
  const lento = (u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), { name: 'AbortError' }))));
  await assert.rejects(askSimibot({ pregunta: 'venta' }, { url: 'x', fetchImpl: lento, timeoutMs: 20 }), (e) => e.status === 504);
  await assert.rejects(askSimibot({}, { url: 'x', fetchImpl: respuesta({}) }), (e) => e.status === 400);
});
