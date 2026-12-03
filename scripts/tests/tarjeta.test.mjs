// Tarjeta de datos del mapa: markdown de SIMIBOT-PRESIDENCIA → formato de tarjeta (netlify/functions/lib/tarjeta-core.mjs).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownATarjeta, parseImporte, tarjetaError } from '../../netlify/functions/lib/tarjeta-core.mjs';

// respuestas reales de Presidencia (2026-12-03)
const JALISCO = 'La venta de Jalisco en Diciembre 2026 fue:\n\n## Ventas en Jalisco - Diciembre 2026\n\n| Negocio | Lugar | Proyeccion | Acumulado |\n|---|---|---:|---:|\n| SUCURSALES | AV. JALISCO | $2,899,440 | $76,478 |\n| SUCURSALES | AV. JALISCO 2 | $1,515,718 | $39,980 |\n| **Total** | | **$8,679,381** | **$228,934** |\n\nEn Diciembre 2026, Jalisco sumo $8,679,381 proyectados y $228,934 acumulados.';
const USA = 'La venta proyectada en Estados Unidos por canal para diciembre 2026 fue:\n\n## 🇺🇸 Ventas por canal en Estados Unidos (diciembre 2026)\n\n| Canal      | Proyección (USD) | TotalPeriodo (USD) |\n|------------|------------------|--------------------|\n| SHOPIFY    | $49,813          | $83,404            |\n| SIMILANDIA | $33,591          | $83,404            |\n\n💡 El total proyectado fue de $83,404 dólares.';
const SIMIPET = 'La venta de SIMIPET al 2 de diciembre de 2026 es la siguiente:\n\n## 🐾 Venta SIMIPET (2 de diciembre 2026)\n\n| Fecha        | Proyección   | Acumulado   |\n|--------------|-------------|-------------|\n| 2026-12-02   | $103,664    | $6,463      |\n\n💡 SIMIPET proyecta $103,664 pesos.';

test('parseImporte: cifra y moneda', () => {
  assert.deepEqual(parseImporte('$7,564,000,073 MXN'), { valor: 7564000073, moneda: 'MXN' });
  assert.deepEqual(parseImporte('$870,853 USD'), { valor: 870853, moneda: 'USD' });
  assert.deepEqual(parseImporte('$49,813', 'USD'), { valor: 49813, moneda: 'USD' });
  assert.equal(parseImporte('SHOPIFY'), null);
  assert.equal(parseImporte('2026-12-02'), null);
});

test('renglón Total: cifra principal, secundarias y desglose sin el total', () => {
  const t = markdownATarjeta(JALISCO, 'La venta de Jalisco suma $8,679,381.');
  assert.equal(t.titulo, 'Ventas en Jalisco');
  assert.equal(t.periodo, 'Diciembre 2026');
  assert.deepEqual(t.cifra, { etiqueta: 'Proyeccion', valor: 8679381, moneda: 'MXN' });
  assert.deepEqual(t.secundarias, [{ etiqueta: 'Acumulado', valor: 228934, moneda: 'MXN' }]);
  assert.deepEqual(t.tabla.columnas, ['Negocio', 'Lugar', 'Proyeccion', 'Acumulado']);
  assert.equal(t.tabla.filas.length, 2);
  assert.equal(t.voz, 'La venta de Jalisco suma $8,679,381.');
  assert.match(t.texto, /Jalisco sumo/);
});

test('sin total: tabla de canales con la moneda del encabezado, sin cifra', () => {
  const t = markdownATarjeta(USA, 'voz');
  assert.equal(t.titulo, 'Ventas por canal en Estados Unidos');
  assert.equal(t.periodo, 'Diciembre 2026');
  assert.equal(t.cifra, null);
  assert.deepEqual(t.tabla.filas.map((f) => f[0]), ['SHOPIFY', 'SIMILANDIA']);
  assert.doesNotMatch(t.texto, /💡/);
});

test('un solo renglón: es la cifra (no hay tabla que mostrar)', () => {
  const t = markdownATarjeta(SIMIPET, '');
  assert.deepEqual(t.cifra, { etiqueta: 'Proyección', valor: 103664, moneda: 'MXN' });
  assert.deepEqual(t.secundarias, [{ etiqueta: 'Acumulado', valor: 6463, moneda: 'MXN' }]);
  assert.equal(t.tabla, null);
  assert.equal(t.periodo, 'Diciembre 2026');
  assert.ok(t.voz.length > 0, 'sin voz del agente: se arma del texto');
});

test('Chile, Colombia y USA en USD aunque el agente diga pesos; título sin el periodo', () => {
  const md = 'La venta proyectada de Chile en diciembre 2026 es:\n\n## Venta Chile — Diciembre 2026\n\n| Periodo | Proyección | Acumulado |\n|---|---|---|\n| 202612 | $38,525,556 | $1,044,240 |\n\nChile proyecta $38.5 millones de pesos.';
  const t = markdownATarjeta(md, '');
  assert.equal(t.titulo, 'Venta Chile');
  assert.deepEqual(t.cifra, { etiqueta: 'Proyección', valor: 38525556, moneda: 'USD' });
  assert.equal(t.secundarias[0].moneda, 'USD');
  assert.equal(markdownATarjeta('| Estado | Venta |\n|---|---|\n| Total | $5,000 |').cifra.moneda, 'MXN');
});

test('sin tabla (saludo, no encontré): solo texto y voz', () => {
  const t = markdownATarjeta('No encontré ventas para Holbox en diciembre 2026.', 'No encontré ventas para Holbox.');
  assert.equal(t.cifra, null);
  assert.equal(t.tabla, null);
  assert.equal(t.voz, 'No encontré ventas para Holbox.');
  assert.match(t.titulo, /No encontré ventas para Holbox/);
});

test('más de 10 renglones: muestra 10 y dice cuántos hay', () => {
  const filas = Array.from({ length: 14 }, (_, i) => `| E${i} | $${(i + 1) * 1000} |`).join('\n');
  const t = markdownATarjeta(`| Estado | Venta |\n|---|---|\n${filas}\n| Total | $105,000 |`);
  assert.equal(t.tabla.filas.length, 10);
  assert.equal(t.tabla.total, 14);
  assert.equal(t.cifra.valor, 105000);
});

test('\\n escritos como texto se vuelven saltos de línea', () => {
  const t = markdownATarjeta('## Venta\\n\\n| A | B |\\n|---|---|\\n| Total | $5,000 |');
  assert.equal(t.cifra.valor, 5000);
});

test('tarjetaError tiene el mismo formato', () => {
  const t = tarjetaError('No pude consultar.');
  assert.equal(t.ok, false);
  assert.equal(t.cifra, null);
  assert.equal(t.voz, 'No pude consultar.');
});
