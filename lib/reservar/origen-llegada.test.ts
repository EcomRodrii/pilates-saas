import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarOrigen, origenDeLlegada, MAX_ORIGEN } from './origen-llegada.ts';
import { ETIQUETA_VALIDA } from '../widgets/config.ts';

const url = (q: string) => new URLSearchParams(q);

test('normalizarOrigen: una etiqueta de widget pasa intacta', () => {
  assert.equal(normalizarOrigen('web-horario'), 'web-horario');
  assert.equal(normalizarOrigen('Flyer_Gym'), 'Flyer_Gym');
});

test('normalizarOrigen: vacío o que no es texto es null', () => {
  for (const v of [null, undefined, '', '   ', 42, {}, ['web-horario']]) assert.equal(normalizarOrigen(v), null);
  assert.equal(normalizarOrigen('---'), null);
  assert.equal(normalizarOrigen('¿?¡!'), null);
});

test('normalizarOrigen: un correo nunca se guarda', () => {
  assert.equal(normalizarOrigen('persona@example.com'), null);
  assert.equal(normalizarOrigen(' flyer @ gym '), null);
});

test('normalizarOrigen: espacios y símbolos pasan a guion, sin guiones en los bordes', () => {
  assert.equal(normalizarOrigen('  flyer gimnasio  '), 'flyer-gimnasio');
  assert.equal(normalizarOrigen('<script>alert(1)</script>'), 'script-alert-1-script');
  assert.equal(normalizarOrigen('=HYPERLINK("x")'), 'HYPERLINK-x');
  assert.equal(normalizarOrigen('instagram/stories'), 'instagram-stories');
});

test('normalizarOrigen: se corta al máximo y el resultado siempre cumple ETIQUETA_VALIDA', () => {
  const largo = normalizarOrigen('a'.repeat(500));
  assert.equal(largo?.length, MAX_ORIGEN);
  // El corte no deja un guion colgando.
  assert.equal(normalizarOrigen(`${'a'.repeat(MAX_ORIGEN - 1)} bcd`), 'a'.repeat(MAX_ORIGEN - 1));
  for (const v of ['web-horario', 'flyer gimnasio', 'x'.repeat(90), 'ñandú-ÁÉ', 'a b/c?d=e&f']) {
    const n = normalizarOrigen(v);
    if (n !== null) assert.match(n, ETIQUETA_VALIDA);
  }
});

test('origenDeLlegada: manda ?ref=', () => {
  assert.equal(origenDeLlegada(url('ref=web-horario&utm_source=instagram')), 'web-horario');
});

test('origenDeLlegada: sin ref, utm_source y utm_campaign', () => {
  assert.equal(origenDeLlegada(url('utm_source=instagram')), 'instagram');
  assert.equal(origenDeLlegada(url('utm_source=instagram&utm_medium=social&utm_campaign=navidad 2026')), 'instagram-navidad-2026');
});

test('origenDeLlegada: una campaña sin fuente no es origen', () => {
  assert.equal(origenDeLlegada(url('utm_campaign=navidad')), null);
});

test('origenDeLlegada: un ref inservible deja paso a las UTM', () => {
  assert.equal(origenDeLlegada(url('ref=persona@example.com&utm_source=google')), 'google');
});

test('origenDeLlegada: fuente y campaña juntas tampoco pasan del máximo', () => {
  const n = origenDeLlegada(url(`utm_source=${'s'.repeat(30)}&utm_campaign=${'c'.repeat(30)}`));
  assert.equal(n?.length, MAX_ORIGEN);
});

test('origenDeLlegada: sin parámetros, null', () => {
  assert.equal(origenDeLlegada(url('')), null);
  assert.equal(origenDeLlegada(null), null);
});

test('normalizarOrigen: tampoco un correo con arroba de ancho completo ni un teléfono', () => {
  assert.equal(normalizarOrigen('ana\uFF20example.com'), null);
  assert.equal(normalizarOrigen('+34612345678'), null);
  assert.equal(normalizarOrigen('612 34 56 78'), null);
  assert.equal(normalizarOrigen('(+34) 612-345-678'), null);
  // Cifras dentro de una etiqueta normal siguen valiendo.
  assert.equal(normalizarOrigen('flyer-2026'), 'flyer-2026');
  assert.equal(normalizarOrigen('soc-1734567890123'), 'soc-1734567890123');
  assert.equal(normalizarOrigen('12345678'), '12345678');
});
