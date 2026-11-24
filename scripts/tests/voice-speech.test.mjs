// Cómo se dicen y se entienden números, claves de unidad y nombres del mapa (web/voice-speech.js).
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const S = await import(pathToFileURL(path.join(WEB, 'voice-speech.js')).href);
const w = (n) => S.numeroAPalabras(n).join(' ');

test('números en palabras (español de México)', () => {
  assert.equal(w(0), 'cero');
  assert.equal(w(7), 'siete');
  assert.equal(w(16), 'dieciséis');
  assert.equal(w(21), 'veintiuno');
  assert.equal(w(54), 'cincuenta y cuatro');
  assert.equal(w(100), 'cien');
  assert.equal(w(101), 'ciento uno');
  assert.equal(w(473), 'cuatrocientos setenta y tres');
  assert.equal(w(1000), 'mil');
  assert.equal(w(21000), 'veintiún mil');
  assert.equal(w(71005), 'setenta y un mil cinco');
  assert.equal(w(74005), 'setenta y cuatro mil cinco');
  assert.equal(w(78665), 'setenta y ocho mil seiscientos sesenta y cinco');
  assert.equal(w(1500000), 'un millón quinientos mil');
  assert.equal(w(2000001), 'dos millones uno');
  assert.equal(w(846500000), 'ochocientos cuarenta y seis millones quinientos mil');
});

test('texto para el TTS: cifras, porcentajes y dinero en palabras', () => {
  assert.equal(S.textoAVoz('54%'), 'cincuenta y cuatro por ciento');
  assert.equal(S.textoAVoz('$1,500,000'), 'un millón quinientos mil pesos');
  assert.equal(S.textoAVoz('Tenemos 7 unidades'), 'Tenemos siete unidades');
  assert.equal(S.textoAVoz('93.9% del objetivo'), 'noventa y tres punto nueve por ciento del objetivo');
  assert.equal(S.numeroATexto('3.05'), 'tres punto cero cinco');
});

test('claves de unidad: número si es solo cifras, letra por letra si lleva letras o ceros', () => {
  assert.equal(S.claveAPalabras('473').join(' '), 'cuatrocientos setenta y tres');
  assert.equal(S.claveAPalabras('74005').join(' '), 'setenta y cuatro mil cinco');
  assert.equal(S.claveAPalabras('FC0411').join(' '), 'efe ce cero cuatro uno uno');
  assert.equal(S.claveAPalabras('F0317').join(' '), 'efe cero tres uno siete');
  assert.equal(S.claveAPalabras('CL0123').join(' '), 'ce ele cero uno dos tres');
  assert.equal(S.claveAPalabras('0070').join(' '), 'cero cero siete cero');
});

test('dictado: palabras de número y letras de clave a cifras', () => {
  assert.equal(S.normalizarDictado('abre la unidad cuatro siete tres'), 'abre la unidad 473');
  assert.equal(S.normalizarDictado('abre la unidad cuatrocientos setenta y tres'), 'abre la unidad 473');
  assert.equal(S.normalizarDictado('unidad 4 7 3'), 'unidad 473');
  assert.equal(S.normalizarDictado('la unidad efe ce cero cuatro uno uno'), 'la unidad fc0411');
  assert.equal(S.normalizarDictado('la unidad FC 0411'), 'la unidad fc0411');
  assert.equal(S.normalizarDictado('unidad efe 317'), 'unidad f317');
  assert.equal(S.normalizarDictado('setenta y cuatro mil cinco'), '74005');
  assert.equal(S.normalizarDictado('cero cero siete cero'), '0070');
  assert.equal(S.normalizarDictado('muéstrame San Mateo uno'), 'muestrame san mateo 1');
  // "y" y "un" fuera de un número no se tocan
  assert.equal(S.normalizarDictado('arica y parinacota'), 'arica y parinacota');
  assert.equal(S.normalizarDictado('muéstrame un estado'), 'muestrame un estado');
  assert.equal(S.claveEnTexto('abre la unidad fc0411'), 'fc0411');
  assert.equal(S.claveEnTexto('muestrame jalisco'), '');
});

test('nombres de sucursal sin clave ni marca, bien escritos', () => {
  assert.equal(S.nombreUnidad('F0052 - DROGUERIAS DEL DR SIMI F0052 CHAPINERO 2', 'F0052'), 'Chapinero 2');
  assert.equal(S.nombreUnidad('F0056 - DROGUERIAS DEL DR SIMI F0056-CANDELARIA 2', 'F0056'), 'Candelaria 2');
  assert.equal(S.nombreUnidad('72379-SAN MATEO 1, COYOACAN ', '72379'), 'San Mateo 1, Coyoacán');
  assert.equal(S.nombreUnidad('F0317-ALTO HOSPICIO 7', 'F0317'), 'Alto Hospicio 7');
  assert.equal(S.nombreBonito('FARMACIAS SIHAMO, S.A. DE C.V.'), 'Farmacias Sihamo, S.A. de C.V.');
  assert.equal(S.nombreBonito('MURPHY SPA'), 'Murphy SpA');
  assert.deepEqual(S.partesClave('FC0411'), { letras: 'fc', num: 411 });
  assert.deepEqual(S.partesClave('0070'), { letras: '', num: 70 });
});

test('entidades habladas: todas las de los datos, bien escritas y con su artículo', () => {
  const geo = JSON.parse(fs.readFileSync(path.join(WEB, 'map/entidades.geojson'), 'utf8'));
  for (const f of geo.features) {
    const key = f.properties.nombre.toUpperCase();
    assert.ok(S.ENTIDADES_HABLADAS[key], 'sin forma hablada: ' + f.properties.nombre);
  }
  assert.deepEqual(S.fraseEntidad('MORELOS').trozos, ['Te muestro', 'el estado de', 'Morelos']);
  assert.equal(S.fraseEntidad('CIUDAD DE MEXICO').texto, 'Te muestro la Ciudad de México.');
  assert.equal(S.fraseEntidad('VII DEL MAULE').texto, 'Te muestro la región del Maule.');
  assert.equal(S.fraseEntidad('BOGOTA').texto, 'Te muestro Bogotá.');
  assert.equal(S.frasePais('CO').texto, 'Vamos a Colombia.');
  assert.deepEqual(S.fraseUnidad('473', 'Coyoacán 1').trozos, ['Aquí está la unidad', 'cuatrocientos', 'setenta', 'y tres']);
});

test('inventario de trozos: cubre toda frase que se pueda armar', () => {
  const inv = new Set(S.inventarioTrozos());
  const geo = JSON.parse(fs.readFileSync(path.join(WEB, 'map/entidades.geojson'), 'utf8'));
  for (const f of geo.features) for (const t of S.fraseEntidad(f.properties.nombre).trozos) assert.ok(inv.has(t), 'falta trozo ' + t);
  for (const iso of ['MX', 'CL', 'CO']) for (const t of S.frasePais(iso).trozos) assert.ok(inv.has(t), 'falta trozo ' + t);
  const units = JSON.parse(fs.readFileSync(path.join(WEB, 'map/unidades.geojson'), 'utf8')).features;
  for (const u of units) for (const t of S.fraseUnidad(u.properties.cve).trozos) assert.ok(inv.has(t), `falta trozo "${t}" (unidad ${u.properties.cve})`);
  // ids de archivo únicos
  const ids = [...inv].map(S.idTrozo);
  assert.equal(new Set(ids).size, ids.length);
});

test('frases por trozos: artículo pegado al nombre, "y" pegada a la cifra, cantidades', () => {
  assert.deepEqual(S.fraseEntidad('CIUDAD DE MEXICO').trozos, ['Te muestro', 'la Ciudad de México']);
  assert.deepEqual(S.fraseEntidad('VII DEL MAULE').trozos, ['Te muestro', 'la región del', 'Maule']);
  assert.deepEqual(S.trozosCantidad(54, 'por ciento'), ['cincuenta', 'y cuatro', 'por ciento']);
  assert.deepEqual(S.trozosCantidad(1500000, 'pesos'), ['un', 'millón', 'quinientos', 'mil', 'pesos']);
  const inv = new Set(S.inventarioTrozos());
  for (const n of [0, 7, 31, 54, 99, 473, 1001, 21000, 71005, 999999, 1500000, 846500000]) for (const t of S.trozosCantidad(n)) assert.ok(inv.has(t), `falta "${t}" (${n})`);
});
