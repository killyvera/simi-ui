// Atajo de voz para consultas de venta: qué se pide (planDatos), cómo se dice (hablarDatos) y la lista blanca del servidor.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { planDatos, hablarDatos, dinero } from '../../web/voice-datos.js';
import { sanitizeDatosParams, buildDatosSql, cuotaAlcanzada } from '../../netlify/functions/lib/datos-core.mjs';

const TECHO = 202612;
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim();
/** Un resultado de understand() de mentira: intención, piezas de datos y, si se nombró, estado o país. */
const U = (dictado, intent, datos = {}, extra = {}) => ({ intent, dictado: norm(dictado), text: dictado, datos, estado: '', estadoIso: '', pais: '', ...extra });

test('venta: total de México por defecto, negocio, país y estado', () => {
  assert.deepEqual(planDatos(U('dame la venta', 'datos.venta'), null, TECHO), { q: 'venta', params: { negocio: 'MEX' } });
  assert.deepEqual(planDatos(U('cómo va simipet', 'datos.venta', { negocio: 'SIMIPET' }), null, TECHO), { q: 'venta', params: { negocio: 'SIMIPET' } });
  assert.deepEqual(planDatos(U('la venta de colombia', 'datos.venta', {}, { pais: 'CO' }), null, TECHO), { q: 'venta', params: { negocio: 'COL' } });
  assert.deepEqual(planDatos(U('la venta de jalisco', 'datos.venta', {}, { estado: 'JALISCO', estadoIso: 'MX' }), null, TECHO),
    { q: 'venta', params: { negocio: 'MEX', estado: 'JALISCO' } });
  assert.deepEqual(planDatos(U('la venta de octubre', 'datos.venta', { periodo: 'octubre' }), null, TECHO), { q: 'venta', params: { periodo: 202610, negocio: 'MEX' } });
  assert.deepEqual(planDatos(U('la venta del mes pasado', 'datos.venta'), null, TECHO), { q: 'venta', params: { periodo: 'anterior', negocio: 'MEX' } });
});

test('lo que el atajo no sabe va al chat (null)', () => {
  for (const [t, i, d] of [
    ['dame la venta de holbox', 'datos.venta'], ['la venta de la unidad 473', 'datos.venta'], ['cuánto vendimos ayer', 'datos.venta'],
    ['la venta de paracetamol', 'datos.venta'], ['la venta por producto', 'datos.venta_desglose', { desglose: 'producto' }],
    ['el top de productos', 'datos.top'], ['compara contra el año pasado', 'datos.comparar'], ['la meta del mes', 'datos.cuota'],
    ['la venta de diciembre 2027', 'datos.venta'], ['grafícalo', 'datos.grafica'], ['la venta en piezas', 'datos.venta'],
  ]) assert.equal(planDatos(U(t, i, d), null, TECHO), null, t);
});

test('desglose, top, cuota y comparar', () => {
  assert.deepEqual(planDatos(U('la venta por estado', 'datos.venta_desglose', { desglose: 'estado' }), null, TECHO), { q: 'desglose', params: { por: 'estado' } });
  assert.deepEqual(planDatos(U('la venta de estados unidos por canal', 'datos.venta_desglose', { negocio: 'USA', desglose: 'canal' }), null, TECHO),
    { q: 'desglose', params: { por: 'canal' } });
  assert.deepEqual(planDatos(U('el top 10 de unidades', 'datos.top'), null, TECHO), { q: 'top', params: { por: 'unidad', n: 10 } });
  assert.deepEqual(planDatos(U('los cinco estados que más venden', 'datos.top'), null, TECHO), { q: 'top', params: { por: 'estado', n: 5 } });
  assert.deepEqual(planDatos(U('en qué cuota vamos', 'datos.cuota'), null, TECHO), { q: 'cuota', params: {} });
  assert.deepEqual(planDatos(U('compara contra el mes anterior', 'datos.comparar'), null, TECHO), { q: 'comparar', params: { negocio: 'MEX' } });
});

test('refinar cambia una pieza de la pregunta anterior', () => {
  const prev = { q: 'venta', params: { negocio: 'MEX' } };
  assert.deepEqual(planDatos(U('y de chile', 'datos.refinar', {}, { pais: 'CL' }), prev, TECHO), { q: 'venta', params: { negocio: 'CHL' } });
  assert.deepEqual(planDatos(U('del mes anterior', 'datos.refinar'), prev, TECHO), { q: 'venta', params: { negocio: 'MEX', periodo: 'anterior' } });
  assert.deepEqual(planDatos(U('ahora por estado', 'datos.refinar', { desglose: 'estado' }), prev, TECHO), { q: 'desglose', params: { por: 'estado' } });
  assert.equal(planDatos(U('del mes anterior', 'datos.refinar'), null, TECHO), null);
});

test('cifras como se dicen', () => {
  assert.equal(dinero(7564000183.23), '7,564 millones de pesos');
  assert.equal(dinero(42534762.96, 'USD'), '42.5 millones de dólares');
  assert.equal(dinero(870853.38, 'USD'), '871 mil dólares');
  const venta = hablarDatos({ q: 'venta', params: { negocio: 'MEX' } },
    { rows: [{ periodo: 202611, proyeccion: 7564000183.23, acumulado: 6938346925.28, filas: '75870' }], meta: { moneda: 'MXN', params: { negocio: 'MEX', periodo: 'actual' } } });
  assert.match(venta, /México en noviembre es de 7,564 millones de pesos; el acumulado va en 6,938 millones/);
  const cuota = hablarDatos({ q: 'cuota', params: {} }, { rows: [{ periodo: 202611, proyeccion: 7564000183.23 }],
    meta: { moneda: 'MXN', params: { periodo: 'actual' }, cuota: cuotaAlcanzada({ proyeccion: 7564000183.23, baja: 6.8e9, media: 7.1e9, alta: 7.4e9, super: 7.7e9 }) } });
  assert.match(cuota, /cuota alta.*98\.2 por ciento de la cuota super; faltan 136 millones/);
});

test('cuota: niveles y guarda de umbrales incoherentes', () => {
  assert.deepEqual(cuotaAlcanzada({ proyeccion: 6805373812, baja: 6.35e9, media: 6.65e9, alta: 6.9e9, super: 7.15e9 }).nivel, 'MEDIA');
  const raro = cuotaAlcanzada({ proyeccion: 7.0e9, baja: 6.35e9, media: 6.65e9, alta: 6.9e9, super: 71.5e9 });   // 202609: un cero de más
  assert.equal(raro.nivel, 'ALTA');
  assert.equal(raro.pct, null);
});

test('servidor: lista blanca de parámetros', () => {
  assert.deepEqual(sanitizeDatosParams('venta', {}, TECHO), { periodo: 'actual', negocio: 'MEX' });
  assert.throws(() => sanitizeDatosParams('venta', { negocio: "MEX'; DROP TABLE x;--" }, TECHO), /negocio/);
  assert.throws(() => sanitizeDatosParams('venta', { estado: "JALISCO' OR '1'='1" }, TECHO), /estado/);
  assert.throws(() => sanitizeDatosParams('venta', { negocio: 'USA', estado: 'JALISCO' }, TECHO), /México/);
  assert.throws(() => sanitizeDatosParams('venta', { periodo: '202613' }, TECHO), /periodo/);
  assert.throws(() => sanitizeDatosParams('venta', { periodo: 202701 }, TECHO), /periodo/);
  assert.throws(() => sanitizeDatosParams('top', { por: 'estado', n: 50 }, TECHO), /n no/);
  assert.throws(() => sanitizeDatosParams('desglose', { por: 'producto' }, TECHO), /desglose/);
  assert.throws(() => sanitizeDatosParams('borrar', {}, TECHO), /desconocida/);
});

test('servidor: SQL de venta respeta las reglas del negocio', () => {
  const sql = buildDatosSql('venta', sanitizeDatosParams('venta', { estado: 'JALISCO' }, TECHO), TECHO);
  assert.match(sql, /MAX\(periodo::int\) FROM public\.ventas_sucursales WHERE pais = 'MEX' AND periodo::int <= 202612/);
  assert.match(sql, /t\.pais = 'MEX' AND t\.estadoinegi = 'JALISCO'/);
  assert.match(sql, /SUM\(t\.impproy\)/);
  const usa = buildDatosSql('venta', sanitizeDatosParams('venta', { negocio: 'USA' }, TECHO), TECHO);
  assert.match(usa, /canal = 'EVENTO'.*THEN 0 ELSE t\.impproy/);
  assert.match(usa, /SUM\(t\.imp\)/);
  assert.match(buildDatosSql('venta', sanitizeDatosParams('venta', { negocio: 'SIMIPET' }, TECHO), TECHO), /SUM\(t\.total_acum\)/);
});

test('tarjeta del atajo: venta, desglose y cuota con el mismo formato que n8n', async () => {
  const { datosATarjeta } = await import('../../web/voice-datos.js');
  const venta = datosATarjeta({ q: 'venta', params: { negocio: 'MEX' } },
    { rows: [{ periodo: 202611, proyeccion: 7564000183.23, acumulado: 6938346925.28, filas: '75870' }], meta: { moneda: 'MXN', params: { negocio: 'MEX', periodo: 'actual' } } });
  assert.equal(venta.fuente, 'sql');
  assert.equal(venta.titulo, 'Venta de México');
  assert.equal(venta.periodo, 'Noviembre 2026');
  assert.deepEqual(venta.cifra, { etiqueta: 'Proyección', valor: 7564000183.23, moneda: 'MXN' });
  assert.equal(venta.secundarias[0].etiqueta, 'Acumulado');
  assert.doesNotMatch(venta.voz, /\[/, 'la voz va sin la expresión de Simi');
  const usa = datosATarjeta({ q: 'desglose', params: { por: 'canal' } },
    { rows: [{ periodo: 202611, etiqueta: 'CVS', proyeccion: 295000 }, { periodo: 202611, etiqueta: 'EVENTO', proyeccion: null, acumulado: 1200 }], meta: { moneda: 'USD', params: { por: 'canal' } } });
  assert.equal(usa.titulo, 'Estados Unidos por canal');
  assert.deepEqual(usa.tabla.filas, [['Cvs', '$295,000 USD'], ['Evento', '$1,200 USD (acumulado)']]);
  const cuota = datosATarjeta({ q: 'cuota', params: {} }, { rows: [{ periodo: 202611, proyeccion: 7564000183.23 }],
    meta: { moneda: 'MXN', params: { periodo: 'actual' }, cuota: cuotaAlcanzada({ proyeccion: 7564000183.23, baja: 6.8e9, media: 7.1e9, alta: 7.4e9, super: 7.7e9 }) } });
  assert.match(cuota.nota, /Cuota alta · 98\.2 % de la cuota super/);
  assert.equal(cuota.secundarias[0].etiqueta, 'Falta para super');
});
