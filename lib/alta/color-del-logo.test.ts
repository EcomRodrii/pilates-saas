import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorConMasPresencia } from './color-del-logo.ts';

const pixeles = (...tramos: [number, number, number, number, number][]) =>
  tramos.flatMap(([veces, ...rgba]) => Array.from({ length: veces }, () => rgba).flat());

test('gana el color que más se repite, aunque el fondo blanco, el negro o el gris ocupen más', () => {
  assert.equal(colorConMasPresencia(pixeles([900, 255, 255, 255, 255], [300, 20, 20, 20, 255], [200, 128, 128, 128, 255], [120, 47, 111, 143, 255], [40, 168, 90, 62, 255])), '#2F6F8F');
});

test('lo transparente no cuenta, y unas motas sueltas no son un color de marca', () => {
  assert.equal(colorConMasPresencia(pixeles([500, 200, 30, 30, 0])), null);
  assert.equal(colorConMasPresencia(pixeles([1588, 255, 255, 255, 255], [12, 200, 30, 30, 255])), null);
  assert.equal(colorConMasPresencia([]), null);
});
