// datos-tarjeta-html.js: el HTML de la tarjeta de ventas es el mismo que armaba map-datos-card.js antes de separarlo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tarjetaHtml, cargandoHtml } from '../../web/datos-tarjeta-html.js';

const TARJETA = {
  titulo: 'Venta <script>', periodo: 'mayo', fuente: 'sql',
  cifra: { etiqueta: 'Venta', valor: 1234567, moneda: 'MXN' },
  secundarias: [{ etiqueta: 'Meta', valor: 2000000, moneda: 'MXN' }],
  tabla: { columnas: ['Estado', 'Venta'], filas: [['Jalisco', '$1,234'], ['Sonora', 'x']], total: 5 },
  nota: 'Nota & más',
};

// cadenas fijadas leyendo lo que producía map-datos-card.js antes del cambio
const CARGANDO_LENTO = `
  <header>
    <div><span class="datos-kicker">Ventas</span><h3>Consultando</h3></div>
    <button type="button" class="datos-x" aria-label="Cerrar la respuesta" title="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>
  </header><p class="datos-pregunta">«¿venta?»</p>
    <p class="datos-espera"><span class="datos-pulso" aria-hidden="true"></span>Consultando a Simi… puede tardar unos segundos</p>`;
const LISTA = `
  <header>
    <div><span class="datos-kicker">Ventas · directo</span><h3>Venta &lt;script&gt;</h3><small>mayo</small></div>
    <button type="button" class="datos-x" aria-label="Cerrar la respuesta" title="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>
  </header><div class="datos-cifra"><small>Venta</small><strong>$1,234,567 <small class="cur">MXN</small></strong></div><dl class="datos-sec"><div><dt>Meta</dt><dd>$2,000,000 <small class="cur">MXN</small></dd></div></dl><div class="datos-tabla"><table><thead><tr><th scope="col">Estado</th><th scope="col">Venta</th></tr></thead>
      <tbody><tr><td>Jalisco</td><td class="num">$1,234</td></tr><tr><td>Sonora</td><td>x</td></tr></tbody></table>
      <small>Los primeros 2 de 5.</small></div><p class="datos-nota">Nota &amp; más</p>`;

test('tarjetaHtml con cifra, secundarias, tabla y nota es idéntico al de antes', () => {
  assert.equal(tarjetaHtml(TARJETA), LISTA);
});

test('cargandoHtml es idéntico al de antes', () => {
  assert.equal(cargandoHtml('¿venta?', { lento: true }), CARGANDO_LENTO);
  assert.match(cargandoHtml('q'), /Consultando…<\/p>/);
});

test('un <script> en el título sale escapado', () => {
  const html = tarjetaHtml(TARJETA);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('Venta &lt;script&gt;'));
});
