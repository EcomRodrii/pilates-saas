import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorParaReporte, errorSinValoresDeFila, quitarValoresDeFila } from './errores-valores-fila.ts';
import { detalle } from './errores-servidor-aviso.ts';

// Datos inventados con la forma de los reales.
const FILA_SALUD = 'Failing row contains (c-1, studio-1, socio-1, LESION, Hernia discal L5 operada, RODILLA, {sin flexión}, ALTA, ACTIVA, 2026-01-01, null, null, tiene dolor al sentarse, u-1, 2026-01-01 10:00:00+00)';
const UNICA = 'Key (socio_id, etiqueta)=(socio-1, Hernia discal L5) already exists.';
const FECHA = 'invalid input syntax for type date: "me duele la rodilla izquierda"';

test('quita el contenido de la fila en CHECK/NOT NULL y deja el aviso', () => {
  const salida = quitarValoresDeFila(FILA_SALUD);
  for (const dato of ['Hernia', 'sin flexión', 'dolor al sentarse', 'socio-1']) assert.ok(!salida.includes(dato), salida);
  assert.match(salida, /Failing row contains/);
});

test('en UNIQUE conserva los nombres de columna y quita los valores', () => {
  const salida = quitarValoresDeFila(UNICA);
  assert.ok(!salida.includes('Hernia') && !salida.includes('socio-1'), salida);
  assert.match(salida, /Key \(socio_id, etiqueta\)/);
  assert.match(salida, /already exists/);
});

test('quita el valor que Postgres no supo interpretar', () => {
  const salida = quitarValoresDeFila(FECHA);
  assert.ok(!salida.includes('rodilla'), salida);
  assert.match(salida, /invalid input syntax for type date/);
});

test('un error de PostgREST de una tabla de salud sale sin la ficha, con el código', () => {
  const postgrest = { message: 'new row for relation "condiciones_salud" violates check constraint "x"', code: '23514', details: FILA_SALUD, hint: null };
  const limpio = errorSinValoresDeFila(postgrest);
  const texto = `${limpio.message} ${limpio.stack ?? ''}`;
  assert.ok(!texto.includes('Hernia') && !texto.includes('dolor al sentarse'), texto);
  assert.match(limpio.message, /23514/);
  assert.match(limpio.message, /condiciones_salud/);
});

test('el log del servidor (detalle) tampoco lleva la ficha', () => {
  const salida = detalle({ message: 'duplicate key', code: '23505', details: UNICA });
  assert.ok(!salida.includes('Hernia'), salida);
  assert.match(salida, /code=23505/);
});

test('un Error corriente conserva su stack; uno con details se sustituye', () => {
  const normal = new Error('fallo de red inventado');
  assert.equal(errorParaReporte(normal), normal);
  const conDetails = Object.assign(new Error('violates check'), { details: FILA_SALUD });
  assert.notEqual(errorParaReporte(conDetails), conDetails);
  assert.ok(!errorParaReporte(conDetails).message.includes('Hernia'));
});

test('jsonb, arrays y números: quita el valor que Postgres repite', () => {
  const salida = [
    'Token "Hernia discal L5" is invalid.',
    'malformed array literal: "{embarazo de 20 semanas}"',
    'value "tomo ibuprofeno" is out of range for type integer',
  ].map(quitarValoresDeFila).join(' | ');
  for (const dato of ['Hernia', 'embarazo', 'ibuprofeno']) assert.ok(!salida.includes(dato), salida);
  assert.match(salida, /is invalid/);
  assert.match(salida, /out of range for type integer/);
});
