import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustesCambiados, ajustesDe, crearHistorial, deshacer, mover, registrar, rehacer } from './borrador.ts';
import { CAMPOS_PUBLICABLES } from '../theme-publicar-campos.ts';
import type { BloqueHome } from '../portal-home-bloques.ts';

test('todo ajuste del editor se puede publicar suelto', () => {
  for (const clave of Object.keys(ajustesDe({}))) {
    assert.ok((CAMPOS_PUBLICABLES as readonly string[]).includes(clave), clave);
  }
});

test('solo se publica lo que ha cambiado', () => {
  const antes = ajustesDe({ reservarTitular: 'Hola', redesSociales: { instagram: 'a' } });
  assert.deepEqual(ajustesCambiados(antes, { ...antes }), {});
  assert.deepEqual(ajustesCambiados(antes, { ...antes, reservarCta: 'Ya' }), { reservarCta: 'Ya' });
});

test('los anclados ni se mueven ni ceden su sitio', () => {
  const b = ['a', 'b', 'c'].map((id) => ({ id }) as unknown as BloqueHome);
  const anclado = (x: BloqueHome) => x.id === 'a';
  assert.deepEqual(mover(b, 'c', 'b', anclado).map((x) => x.id), ['a', 'c', 'b']);
  assert.equal(mover(b, 'c', 'a', anclado), b);
  assert.equal(mover(b, 'a', 'c', anclado), b);
});

test('deshacer y rehacer, y teclear en un campo es un solo paso', () => {
  let h = crearHistorial('');
  h = registrar(h, 'H', 'titulo');
  h = registrar(h, 'Ho', 'titulo');
  assert.equal(deshacer(h).presente, '');
  assert.equal(rehacer(deshacer(h)).presente, 'Ho');
  assert.equal(deshacer(crearHistorial('x')).presente, 'x');
});
