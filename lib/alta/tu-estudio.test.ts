import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRECIO_CADENA_MES, aHoraCorta, diasDe, erroresDonde, horarioGuardado, limpiarDonde, sedesDeOnbCentros, tuEstudioGuardado } from './tu-estudio.ts';
import { OPCIONES_CENTROS } from '../onboarding/asistente-rapido.ts';
import { PLAN_INFO } from '../billing/entitlements.ts';

test('sedes: las respuestas que ya hay guardadas se entienden', () => {
  assert.deepEqual(OPCIONES_CENTROS.map(sedesDeOnbCentros), [
    { tipo: 'una' }, { tipo: 'varias', total: 2 }, { tipo: 'varias', total: 4 }, { tipo: 'varias', total: 5 },
  ]);
  assert.equal(sedesDeOnbCentros(null), null);
});

test('el precio de Cadena sale del catálogo de planes, nunca escrito a mano', () => {
  assert.equal(PRECIO_CADENA_MES, PLAN_INFO.CADENA.precioMes);
});

test('la dirección es opcional: solo hace falta el nombre, y un código postal a medias sigue sin valer', () => {
  const nada = { nombre: 'Lucía', direccion: '', codigoPostal: '', ciudad: '' };
  assert.deepEqual(erroresDonde(nada), {});
  assert.deepEqual(Object.keys(erroresDonde({ ...nada, nombre: ' ' })), ['nombre']);
  assert.match(erroresDonde({ ...nada, codigoPostal: '2801' }).codigoPostal ?? '', /5 cifras/);
  assert.match(erroresDonde({ ...nada, codigoPostal: '99999' }).codigoPostal ?? '', /ninguna provincia/);
  assert.deepEqual(erroresDonde({ ...nada, codigoPostal: ' 28 012 ' }), {});
});

test('lo que se guarda va sin espacios de más y con un tope', () => {
  assert.deepEqual(
    limpiarDonde({ nombre: '  Lucía   Vega ', direccion: ' Calle  Mayor 1 ', codigoPostal: ' 28 012 ', ciudad: ' Madrid ' }),
    { nombre: 'Lucía Vega', direccion: 'Calle Mayor 1', codigoPostal: '28012', ciudad: 'Madrid' },
  );
  assert.equal(limpiarDonde({ nombre: 'a'.repeat(200), direccion: '', codigoPostal: '', ciudad: '' }).nombre.length, 80);
});

test('un estudio sin horario por día no cuenta como guardado, y sus días son los de serie', () => {
  assert.equal(horarioGuardado([]), false);
  assert.equal(diasDe(null).length, 7);
  assert.equal(aHoraCorta('09:00:00'), '09:00');
  assert.equal(aHoraCorta(null), '');
});

test('el alta cuenta como terminada solo con el sello puesto en la base de datos', () => {
  assert.equal(tuEstudioGuardado({ bienvenidaVistaEn: null }), false);
  assert.equal(tuEstudioGuardado({ bienvenidaVistaEn: undefined }), false);
  assert.equal(tuEstudioGuardado({ bienvenidaVistaEn: '2026-12-27T01:00:00Z' }), true);
});
