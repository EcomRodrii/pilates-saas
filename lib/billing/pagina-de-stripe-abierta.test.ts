import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVE_PAGINA_DE_STRIPE, olvidarPaginaDeStripe, paginaDeStripeAnterior, recordarPaginaDeStripe } from './pagina-de-stripe-abierta.ts';
import { olvidarRastroDeInvitada } from '../reservar/datos-invitada.ts';

let guardado: Map<string, string>;
const almacen = () => ({
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => { guardado.set(k, v); },
  removeItem: (k: string) => { guardado.delete(k); },
});
const poner = (s: unknown) => { Object.defineProperty(globalThis, 'sessionStorage', { value: s, configurable: true, writable: true }); };
beforeEach(() => { guardado = new Map(); poner(almacen()); });
afterEach(() => { Reflect.deleteProperty(globalThis, 'sessionStorage'); });

test('recuerda la página de cada compra por separado, y la última manda', () => {
  recordarPaginaDeStripe('clase-1', 'cs_1');
  recordarPaginaDeStripe('plan-1', 'cs_2');
  recordarPaginaDeStripe('clase-1', 'cs_3');
  assert.deepEqual(['clase-1', 'plan-1', 'otra'].map(paginaDeStripeAnterior), ['cs_3', 'cs_2', undefined]);
  olvidarPaginaDeStripe('clase-1');
  assert.deepEqual(['clase-1', 'plan-1'].map(paginaDeStripeAnterior), [undefined, 'cs_2']);
});

test('sin id (un servidor sin actualizar) no guarda nada, ni pisa lo que había', () => {
  recordarPaginaDeStripe('clase-1', 'cs_1');
  for (const nada of [undefined, null, '', 7]) recordarPaginaDeStripe('clase-1', nada);
  assert.equal(paginaDeStripeAnterior('clase-1'), 'cs_1');
});

test('al cerrar sesión o cambiar de cuenta se olvidan todas', () => {
  recordarPaginaDeStripe('clase-1', 'cs_1');
  recordarPaginaDeStripe('plan-1', 'cs_2');
  olvidarRastroDeInvitada();
  assert.equal(guardado.has(CLAVE_PAGINA_DE_STRIPE), false);
});

test('sin almacén, bloqueado o con algo ilegible dentro: se paga igual, sin recordar', () => {
  guardado.set(CLAVE_PAGINA_DE_STRIPE, '{no es json');
  assert.equal(paginaDeStripeAnterior('clase-1'), undefined);
  guardado.set(CLAVE_PAGINA_DE_STRIPE, JSON.stringify({ 'clase-1': { raro: 1 } }));
  assert.equal(paginaDeStripeAnterior('clase-1'), undefined);
  const falla = () => { throw new Error('bloqueado'); };
  for (const s of [undefined, { getItem: falla, setItem: falla, removeItem: falla }]) {
    poner(s);
    recordarPaginaDeStripe('clase-1', 'cs_1');
    assert.equal(paginaDeStripeAnterior('clase-1'), undefined);
    olvidarPaginaDeStripe();
  }
});
