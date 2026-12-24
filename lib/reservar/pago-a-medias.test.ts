import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apuntarPagoEnMarcha, olvidarPagoEnMarcha, pagoAMedias } from './pago-a-medias.ts';

function almacen() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}
const HORA = 3_600_000;

test('se le dice a quien pagaba, y a nadie más', () => {
  const a = almacen();
  apuntarPagoEnMarcha('cuenta-de-ana', a, 0);
  assert.equal(pagoAMedias('cuenta-de-ana', a, HORA), 'suyo');
  assert.equal(pagoAMedias('cuenta-de-berta', a, HORA), 'ajeno');
  assert.equal(pagoAMedias(null, a, HORA), 'ajeno');
});

test('no guarda quién era', () => {
  const a = almacen();
  apuntarPagoEnMarcha('cuenta-de-ana', a, 0);
  assert.doesNotMatch([...a.m.values()].join(), /ana/);
});

test('terminado el pago, o pasado un día, no hay nada que decir', () => {
  const a = almacen();
  apuntarPagoEnMarcha('x', a, 0);
  assert.equal(pagoAMedias('x', a, 25 * HORA), null);
  olvidarPagoEnMarcha(a);
  assert.equal(pagoAMedias('x', a, 0), null);
  a.setItem('reservar-pago-a-medias', '{roto');
  assert.equal(pagoAMedias('x', a, 0), null);
});
