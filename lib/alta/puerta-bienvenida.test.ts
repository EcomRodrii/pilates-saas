import { test } from 'node:test';
import assert from 'node:assert/strict';
import { puertaDeLaBienvenida } from './puerta-bienvenida.ts';
import { pantallaEnMovil } from '../gestion/direcciones.ts';

test('un estudio recién creado va directo a su bienvenida: en un teléfono, sin pasar por Tentare Manager', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  assert.equal(puertaDeLaBienvenida(ipad), '/dashboard');
  assert.equal(puertaDeLaBienvenida(undefined), '/dashboard');
  const enTelefono = puertaDeLaBienvenida(iphone);
  assert.equal(enTelefono, '/primeros-pasos');
  // Si algún día Manager pinta también esa dirección, aquí deja de haber bienvenida.
  assert.equal(pantallaEnMovil(enTelefono, new URLSearchParams()), null);
  assert.equal(pantallaEnMovil('/calendario', new URLSearchParams('primera=1')), null, 'y de la sala, a «Tu primera clase» del panel');
});
