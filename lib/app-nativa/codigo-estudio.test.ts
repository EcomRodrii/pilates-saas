import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoDeEstudio, leerEntradaDeEstudio, normalizarCodigo } from './codigo-estudio.ts';

test('el código es estable, de 6 y sin caracteres que se confunden', () => {
  assert.equal(codigoDeEstudio('studio-demo'), codigoDeEstudio('studio-demo'));
  for (let i = 0; i < 500; i++) assert.match(codigoDeEstudio(`studio-${i}`), /^[A-HJKMNP-Z2-9]{6}$/);
});

test('no se repite entre muchos estudios', () => {
  const codigos = new Set(Array.from({ length: 5000 }, (_, i) => codigoDeEstudio(`studio-${i}`)));
  assert.equal(codigos.size, 5000);
});

test('se escribe como sea', () => {
  const c = codigoDeEstudio('studio-demo');
  assert.equal(normalizarCodigo(` ${c.slice(0, 3).toLowerCase()}-${c.slice(3)} `), c);
  assert.equal(normalizarCodigo('abc'), null);
  assert.equal(normalizarCodigo('ABCDE0'), null);
});

test('un QR de la app o de la página de reservas dice qué estudio es', () => {
  assert.deepEqual(leerEntradaDeEstudio('https://www.tentare.app/portal/estudio-demo'), { slug: 'estudio-demo' });
  assert.deepEqual(leerEntradaDeEstudio('https://www.tentare.app/reservar/Estudio-Demo?x=1'), { slug: 'estudio-demo' });
  assert.equal(leerEntradaDeEstudio('https://example.com/otra-cosa'), null);
  assert.equal(leerEntradaDeEstudio('WIFI:S:casa;;'), null);
});
