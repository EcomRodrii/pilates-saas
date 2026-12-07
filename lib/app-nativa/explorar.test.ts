import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciudadesDe, cuandoClase, filtrarExplorar, listables } from './explorar.ts';

const E = [
  { slug: 'a', nombre: 'Núcleo Reformer', ciudad: 'Málaga', pagina_publica_oculta: false },
  { slug: 'b', nombre: 'Alba Pilates', ciudad: 'Valencia', pagina_publica_oculta: null },
  { slug: 'c', nombre: 'Oculto', ciudad: 'Valencia', pagina_publica_oculta: true },
  { slug: null, nombre: 'Sin dirección', ciudad: 'Madrid', pagina_publica_oculta: false },
];

test('no se lista un estudio con la página oculta ni sin dirección', () => {
  assert.deepEqual(listables(E).map((e) => e.slug), ['a', 'b']);
});

test('se busca sin tildes ni mayúsculas, por nombre o por ciudad', () => {
  const l = listables(E) as { nombre: string; ciudad: string | null }[];
  assert.equal(filtrarExplorar(l, 'nucleo', null).length, 1);
  assert.equal(filtrarExplorar(l, 'MALAGA', null).length, 1);
  assert.equal(filtrarExplorar(l, '', 'valencia').length, 1);
  assert.equal(filtrarExplorar(l, 'nucleo', 'Valencia').length, 0);
});

test('las ciudades salen sin repetir y ordenadas', () => {
  assert.deepEqual(ciudadesDe([{ ciudad: 'Valencia' }, { ciudad: 'Málaga' }, { ciudad: 'malaga ' }, { ciudad: null }]), ['Málaga', 'Valencia']);
});

test('«hoy» y «mañana» son los de Madrid, no los del servidor', () => {
  // 23:30 UTC del día 5 ya es día 6 en Madrid.
  const ahora = new Date('2026-12-05T23:30:00Z');
  assert.equal(cuandoClase('2026-12-06T17:00:00Z', ahora), 'Hoy 18:00');
  assert.equal(cuandoClase('2026-12-07T08:30:00Z', ahora), 'Mañana 09:30');
  assert.match(cuandoClase('2026-12-10T17:00:00Z', ahora), /^jue 18:00$/);
});
