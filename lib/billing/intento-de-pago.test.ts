import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVE_INTENTO_DE_PAGO, intentoDePago, olvidarIntentoDePago } from './intento-de-pago.ts';
import { olvidarRastroDeInvitada } from '../reservar/datos-invitada.ts';

let guardado: Map<string, string>;
const poner = (s: unknown) => { Object.defineProperty(globalThis, 'localStorage', { value: s, configurable: true, writable: true }); };
beforeEach(() => {
  guardado = new Map();
  poner({
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => { guardado.set(k, v); },
    removeItem: (k: string) => { guardado.delete(k); },
  });
});
afterEach(() => { Reflect.deleteProperty(globalThis, 'localStorage'); });
const HORA = 3600_000;

test('el mismo valor mientras se use, aunque recargue o abra otra pestaña, y otro a los dos días sin usarlo', () => {
  const uno = intentoDePago(0)!;
  assert.match(uno, /^[0-9a-f-]{36}$/);
  assert.equal(intentoDePago(47 * HORA), uno);
  assert.equal(intentoDePago(94 * HORA), uno, 'cada uso lo renueva');
  assert.notEqual(intentoDePago(142 * HORA), uno);
});

test('al cerrar sesión o cambiar de cuenta se olvida: quien venga después empieza otro', () => {
  const uno = intentoDePago();
  olvidarRastroDeInvitada();
  assert.equal(guardado.has(CLAVE_INTENTO_DE_PAGO), false);
  assert.notEqual(intentoDePago(), uno);
});

test('sin almacén, bloqueado o con algo ilegible dentro: se paga igual', () => {
  guardado.set(CLAVE_INTENTO_DE_PAGO, '{no es json');
  assert.match(intentoDePago()!, /^[0-9a-f-]{36}$/);
  poner({ getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); }, removeItem() { throw new Error('bloqueado'); } });
  assert.equal(intentoDePago(), undefined, 'uno que no se puede guardar no reconocería nada después');
  olvidarIntentoDePago();
  Reflect.deleteProperty(globalThis, 'localStorage');
  assert.equal(intentoDePago(), undefined);
  olvidarIntentoDePago();
});
