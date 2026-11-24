// Léxico hablado: cómo se dicen los nombres de los datos (web/voice-lexicon.js).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const L = await import(pathToFileURL(path.join(WEB, 'voice-lexicon.js')).href);
const F = await import(pathToFileURL(path.join(WEB, 'voice-fuzzy.js')).href);
const formas = (s, l, c) => L.formasHabladas(s, l, c);
const tiene = (s, l, forma, c) => assert.ok(formas(s, l, c).includes(forma), `${l} → falta "${forma}": ${formas(s, l, c).join(' · ')}`);

test('razones sociales: sin forma legal, siglas deletreadas, inglés como se dicta', () => {
  tiene('RAZON SOCIAL', 'FARMACIAS SIHAMO, S.A. DE C.V.', 'sihamo');
  tiene('RAZON SOCIAL', 'FARMACIAS SIHAMO, S.A. DE C.V.', 'si amo');
  tiene('RAZON SOCIAL', 'BCC SALUD, S.A. DE C.V.', 'be ce ce salud');
  tiene('RAZON SOCIAL', 'H&H PHARMA SPA', 'hache y hache farma');
  tiene('RAZON SOCIAL', 'MURPHY SPA', 'morfi');
  tiene('RAZON SOCIAL', 'FARMACEUTICA Y SALUD INTEGRAL PRM, S. DE R.L. DE C.V.', 'farmaceutica y salud integral pe erre eme');
});

test('unidades: sin clave ni marca, con el estado abreviado expandido', () => {
  tiene('UNIDADES', '74229-MERIDA 81, YUC ', 'merida 81', '74229');
  tiene('UNIDADES', '74229-MERIDA 81, YUC ', 'merida 81 yucatan', '74229');
  tiene('UNIDADES', 'F0052 - DROGUERIAS DEL DR SIMI F0052 CHAPINERO 2', 'chapinero 2', 'F0052');
  tiene('UNIDADES', 'F0318-MALL ARAUCO ESTACION 2', 'mol arauco estacion 2', 'F0318');
  tiene('UNIDADES', '75057-CAMPESTRE ARAGON, G.A.M.', 'campestre aragon gustavo a madero', '75057');
  tiene('UNIDADES', '72461-AV. TALISMAN 1, MEX', 'avenida talisman 1', '72461');
});

test('contactos: abreviaturas, sin iniciales, nombre + apellido y apellidos', () => {
  tiene('CONTACTOS', 'MA. LUISA VALLEJO RAMIREZ', 'maria luisa vallejo ramirez');
  tiene('CONTACTOS', 'MA. LUISA VALLEJO RAMIREZ', 'maria vallejo');
  tiene('CONTACTOS', 'MA. LUISA VALLEJO RAMIREZ', 'vallejo ramirez');
  tiene('CONTACTOS', 'J. JESUS TAPIA ROGELIO', 'jesus tapia rogelio');
  assert.ok(!formas('CONTACTOS', 'J. JESUS TAPIA ROGELIO').some((f) => /^j /.test(f) && f !== 'j jesus tapia rogelio'));
});

test('lugares: abreviaturas, paréntesis y grafías indígenas', () => {
  tiene('MUNICIPIOS', 'GUSTAVO A. MADERO', 'gustavo a madero');
  tiene('MUNICIPIOS', 'Xochimilco', 'sochimilco');
  tiene('CIUDADES', 'CAJEME (CD. OBREGON)', 'cajeme');
  tiene('CIUDADES', 'CAJEME (CD. OBREGON)', 'ciudad obregon');
});

test('índices: forma exacta sin espacios y por sonido', () => {
  const rows = new Map([
    ['RAZON SOCIAL', [{ label: 'FARMACIAS SIHAMO, S.A. DE C.V.', doc: {} }, { label: 'GRUPO LUJOSA, S.A. DE C.V.', doc: {} }, { label: 'GRUPO LUJOMA, S.A. DE C.V.', doc: {} }]],
    ['MUNICIPIOS', [{ label: 'Benito Juárez', doc: { ent: 'QUINTANA ROO' } }, { label: 'Benito Juárez', doc: { ent: 'CIUDAD DE MEXICO' } }]],
  ]);
  const lex = L.crearLexico(rows);
  const q = (t) => F.consulta(t);
  assert.equal(lex.exacto.get(q('si amo').junto)[0].row.label, 'FARMACIAS SIHAMO, S.A. DE C.V.');
  assert.equal(lex.fon.get(q('shiamo').fon)[0].row.label, 'FARMACIAS SIHAMO, S.A. DE C.V.');
  assert.deepEqual(lex.fon.get(q('lujoza').fon).map((f) => f.row.label), ['GRUPO LUJOSA, S.A. DE C.V.']);
  assert.equal(lex.exacto.get(q('benito juarez').junto).length, 2);   // empate: se pregunta de qué estado
});

test('todo el catálogo real se arma y cada nombre tiene al menos una forma', () => {
  const U = JSON.parse(fs.readFileSync(path.join(WEB, 'map/unidades.geojson'), 'utf8')).features.map((f) => f.properties);
  for (const [s, k] of [['RAZON SOCIAL', 'razon'], ['CONTACTOS', 'contacto'], ['UNIDADES', 'name'], ['CIUDADES', 'ciudad']]) {
    for (const p of U) if (p[k]) assert.ok(L.formasHabladas(s, p[k], p.cve).length, `${s} sin forma: ${p[k]}`);
  }
});
