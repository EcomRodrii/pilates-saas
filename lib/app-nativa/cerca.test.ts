import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmEntre, porCercania, textoDistancia } from './cerca.ts';

const madrid = { lat: 40.4168, lng: -3.7038 };
const barcelona = { lat: 41.3874, lng: 2.1686 };

test('Madrid–Barcelona son unos 500 km', () => {
  const km = kmEntre(madrid, barcelona);
  assert.ok(km > 480 && km < 520, String(km));
});

test('ordena por cercanía y deja al final los que no se sabe dónde están', () => {
  const orden = porCercania(['sin', 'bcn', 'mad', 'sin2'], (x) => x, { bcn: barcelona, mad: madrid }, madrid);
  assert.deepEqual(orden.map((o) => o.item), ['mad', 'bcn', 'sin', 'sin2']);
});

test('la distancia se lee', () => {
  assert.equal(textoDistancia(0.02), '100 m');
  assert.equal(textoDistancia(0.43), '400 m');
  assert.equal(textoDistancia(2.34), '2,3 km');
  assert.equal(textoDistancia(504.2), '504 km');
});
