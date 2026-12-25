import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarClases, coincide } from './buscar-reglas.ts';

test('coincide: sin tildes ni mayúsculas, palabras a medias y en cualquier orden', () => {
  assert.ok(coincide('angeles', 'María de los Ángeles'));
  assert.ok(coincide('ferr ANA', 'Ana Ferrer'));
  assert.ok(!coincide('ana lopez', 'Ana Ferrer'));
  assert.ok(!coincide('   ', 'Ana Ferrer'), 'sin texto no responde nadie');
  assert.ok(coincide('sala', null, undefined, 'Sala 1'));
});

test('buscarClases: solo lo que queda por dar, por clase, por quién la da o por sala, y en orden', () => {
  const ahora = Date.parse('2026-12-22T10:00:00Z');
  const c = (id: string, hora: string, tipo: string, instructora: string | null, sala: string | null) =>
    ({ id, tipo, instructora, sala, inicio: `2026-12-22T${hora}:00Z`, fin: new Date(Date.parse(`2026-12-22T${hora}:00Z`) + 55 * 60_000).toISOString() });
  const clases = [
    c('tarde', '18:00', 'Reformer', 'Ana Ferrer', 'Sala 1'),
    c('en-curso', '09:30', 'Reformer', 'Noa P.', null),
    c('terminada', '08:00', 'Reformer', 'Ana Ferrer', 'Sala 1'),
    c('mat', '12:00', 'Mat', 'Ana Ferrer', 'Sala 2'),
  ];
  const ids = (q: string, tope?: number) => buscarClases(clases, q, ahora, tope).map((x) => x.id);
  assert.deepEqual(ids('reformer'), ['en-curso', 'tarde']);
  assert.deepEqual(ids('ana'), ['mat', 'tarde']);
  assert.deepEqual(ids('sala 2'), ['mat']);
  assert.deepEqual(ids('reformer', 1), ['en-curso']);
  assert.deepEqual(ids(''), []);
});
