import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apuntarPagoEnMarcha, olvidarPagoEnMarcha, pagoAMedias } from './pago-a-medias.ts';

function almacen() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}
const navegador = () => ({ dispositivo: almacen(), pestana: almacen() });
const HORA = 3_600_000;

test('se le dice a quien pagaba, y a nadie más', () => {
  const s = navegador();
  apuntarPagoEnMarcha('cuenta-de-ana', s, 0);
  assert.equal(pagoAMedias('cuenta-de-ana', s, HORA), 'suyo');
  assert.equal(pagoAMedias('cuenta-de-berta', s, HORA), 'ajeno');
  assert.equal(pagoAMedias(null, s, HORA), 'ajeno');
});

test('la de una invitada se queda en su pestaña', () => {
  const s = navegador();
  apuntarPagoEnMarcha(null, s, 0);
  assert.equal(pagoAMedias(null, s, HORA), 'suyo');
  assert.equal(pagoAMedias(null, { dispositivo: s.dispositivo, pestana: almacen() }, HORA), null, 'otra pestaña no sabe nada');
  assert.equal(pagoAMedias('cuenta-de-berta', s, HORA), 'ajeno');
});

test('si la siguiente paga, la nota de la anterior no se pierde', () => {
  const s = navegador();
  apuntarPagoEnMarcha('cuenta-de-ana', s, 0);
  apuntarPagoEnMarcha('cuenta-de-berta', s, HORA);
  olvidarPagoEnMarcha('cuenta-de-berta', s, HORA);
  assert.equal(pagoAMedias('cuenta-de-berta', s, HORA), 'ajeno');
  assert.equal(pagoAMedias('cuenta-de-ana', s, HORA), 'suyo');
});

test('no guarda quién era', () => {
  const s = navegador();
  apuntarPagoEnMarcha('cuenta-de-ana', s, 0);
  assert.doesNotMatch([...s.dispositivo.m.values(), ...s.pestana.m.values()].join(), /ana/);
});

test('terminado el pago, o pasado un día, no hay nada que decir', () => {
  const s = navegador();
  apuntarPagoEnMarcha('x', s, 0);
  assert.equal(pagoAMedias('x', s, 25 * HORA), null);
  olvidarPagoEnMarcha('x', s, HORA);
  assert.equal(pagoAMedias('x', s, HORA), null);
  s.dispositivo.setItem('reservar-pago-a-medias', '{roto');
  assert.equal(pagoAMedias('x', s, 0), null);
});
