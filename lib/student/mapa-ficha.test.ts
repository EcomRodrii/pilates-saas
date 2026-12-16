import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estudioParaMapa } from './mapa-ficha.ts';

const e = { slug: 'alma', nombre: 'Alma', direccion: ' Calle Larios 1 ', ciudad: 'Málaga' };

test('con token y dirección, un pin con la dirección que se geocodifica', () => {
  assert.deepEqual(estudioParaMapa('t', e), [{ slug: 'alma', nombre: 'Alma', color: null, direccion: 'Calle Larios 1', ciudad: 'Málaga' }]);
  assert.equal(estudioParaMapa('t', { ...e, ciudad: ' ' })[0].ciudad, null);
});

test('sin token o sin dirección no hay mapa', () => {
  assert.deepEqual(estudioParaMapa('', e), []);
  assert.deepEqual(estudioParaMapa('t', { ...e, direccion: '  ' }), []);
});

// La regresión real: la ficha pintaba solo el recuadro con el pin, con el token ya puesto.
test('la ficha de la clase pinta MapaFicha, y MapaFicha pinta el mapa de Apple', () => {
  const lee = (r: string) => readFileSync(new URL(r, import.meta.url), 'utf8');
  assert.match(lee('../../app/portal/[slug]/reservar/[claseId]/page.tsx'), /<MapaFicha estudio=\{estudio\}/);
  assert.match(lee('../../components/student/domain/MapaFicha.tsx'), /<MapaEstudios/);
});
