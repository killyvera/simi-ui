// exe-muni-match.js une filas de la base con polígonos de municipio como exeGeoBoundaries.js de Digital Room.
// Ejecutar: node --test scripts/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMunicipioKey, municipioNameVariants, matchMunicipios } from '../../web/exe-muni-match.js';

const f = (cve, nombre) => ({ properties: { cve, nombre } });

test('normalizeMunicipioKey quita acentos, coma, MUNICIPIO / MPIO y puntos', () => {
  assert.equal(normalizeMunicipioKey('  Gustavo A. Madero, Ciudad de México '), 'GUSTAVO A MADERO');
  assert.equal(normalizeMunicipioKey('Puebla Municipio'), 'PUEBLA');
  assert.equal(normalizeMunicipioKey('Tehuacán Mpio.'), 'TEHUACAN');
});

test('variantes incluyen los alias del legado', () => {
  assert.ok(municipioNameVariants('LEON').includes('León de los Aldama'));
  assert.ok(municipioNameVariants('Cintalapa').includes('Cintalapa de Figueroa'));
});

test('une por nombre exacto aunque cambien acentos y mayúsculas', () => {
  const m = matchMunicipios([f('21114', 'Puebla'), f('21156', 'Tehuacán')],
    [{ municipioinegi: 'PUEBLA', total: 10 }, { municipioinegi: 'TEHUACAN', total: 4 }], 'PUEBLA');
  assert.equal(m.get('21114').total, 10);
  assert.equal(m.get('21156').total, 4);
});

test('LEÓN no pinta MOROLEÓN y el alias une LEON con León de los Aldama', () => {
  const rows = [{ municipioinegi: 'LEON', total: 100 }];
  const m = matchMunicipios([f('11020', 'León de los Aldama'), f('11021', 'Moroleón')], rows, 'GUANAJUATO');
  assert.equal(m.get('11020')?.total, 100);
  assert.equal(m.has('11021'), false);
});

test('prefijo: une solo si es inequívoco y de largo parecido', () => {
  const rows = [{ municipioinegi: 'SAN JUAN', total: 5 }];
  // "SAN JUAN DEL RIO" es mucho más largo (8/16 < 75 %): no se une
  assert.equal(matchMunicipios([f('22016', 'San Juan del Río')], rows, 'QUERETARO').size, 0);
  // nombre recortado en la base pero de largo parecido: une (22/28 ≥ 75 %)
  const m = matchMunicipios([f('99001', 'Tlaltizapán de Zapata Sur')], [{ municipioinegi: 'TLALTIZAPAN DE ZAPATA', total: 3 }], 'MORELOS');
  assert.equal(m.get('99001')?.total, 3);
});

test('la fila homónima del estado no se reparte a otros polígonos por prefijo', () => {
  const rows = [{ municipioinegi: 'PUEBLA', total: 50 }];
  const m = matchMunicipios([f('21114', 'Puebla'), f('21999', 'Pueblanueva')], rows, 'PUEBLA');
  assert.equal(m.get('21114')?.total, 50);
  assert.equal(m.has('21999'), false);
});

test('municipio_key también sirve de clave y gana la fila con más casos', () => {
  const rows = [{ municipio_key: 'TEHUACAN', municipioinegi: 'Tehuacán', total: 2 }, { municipioinegi: 'TEHUACAN', total: 9 }];
  assert.equal(matchMunicipios([f('21156', 'Tehuacán')], rows, 'PUEBLA').get('21156').total, 9);
});
