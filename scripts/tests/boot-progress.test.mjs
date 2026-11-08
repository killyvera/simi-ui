// Prueba del progreso ponderado de la pantalla de carga (web/boot-progress.js). Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgress } from '../../web/boot-progress.js';

test('arranca en 0 y llega a 1 cuando todo termina', () => {
  const p = createProgress([{ id: 'a', weight: 100 }, { id: 'b', weight: 300 }]);
  assert.equal(p.fraction(), 0);
  p.done('a');
  assert.equal(p.fraction(), 0.25);
  p.done('b');
  assert.equal(p.fraction(), 1);
});

test('los bytes recibidos avanzan la barra en proporcion a su peso', () => {
  const p = createProgress([{ id: 'a', weight: 100 }, { id: 'b', weight: 100 }]);
  p.update('a', 50);
  assert.equal(p.fraction(), 0.25);
});

test('el tamano real sustituye al estimado sin que la barra retroceda', () => {
  const p = createProgress([{ id: 'a', weight: 100 }, { id: 'b', weight: 100 }]);
  p.done('a');                      // 0.5 con los pesos estimados
  p.update('b', 0, 900);            // b resulta mucho mas grande: 100/1000 seria 0.1
  assert.equal(p.fraction(), 0.5);  // la barra no retrocede
  p.update('b', 900, 900);
  assert.equal(p.fraction(), 1);
});

test('un fallo cuenta como terminado para que la barra no se quede a medias', () => {
  const p = createProgress([{ id: 'a', weight: 100 }, { id: 'b', weight: 100 }]);
  p.fail('a');
  assert.equal(p.fraction(), 0.5);
  assert.equal(p.state('a'), 'fail');
});

test('ids desconocidos se agregan sobre la marcha con el peso dado', () => {
  const p = createProgress([{ id: 'a', weight: 100 }]);
  p.add({ id: 'z', weight: 100 });
  p.done('a');
  assert.equal(p.fraction(), 0.5);
  assert.equal(p.remaining().map((x) => x.id).join(), 'z');
});

test('resumen: cuenta hechos, fallidos y pendientes', () => {
  const p = createProgress([{ id: 'a', weight: 1 }, { id: 'b', weight: 1 }, { id: 'c', weight: 1 }]);
  p.done('a'); p.fail('b');
  assert.deepEqual(p.summary(), { total: 3, done: 1, failed: 1, pending: 1 });
});
