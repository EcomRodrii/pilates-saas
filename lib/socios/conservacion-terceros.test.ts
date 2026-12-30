// El cierre no se fía de lo anotado: vuelve a preguntar a Stripe (#3438).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripeSigueBorrado, stripeTentareConfirma, type DepsStripeTentare, type DepsVerificacion } from './conservacion-terceros.ts';

const noExiste = { code: 'resource_missing' };
const deps = (c: Partial<DepsVerificacion> = {}): DepsVerificacion => ({
  cuentas: async () => ['acct_1', 'acct_2'],
  pagos: async () => ['pi_1'],
  clienteDelPago: async () => 'cus_1',
  clienteBorrado: async () => true,
  ...c,
});

test('solo verificado si Stripe confirma el borrado, o no hay pagos que mirar', async () => {
  assert.equal(await stripeSigueBorrado(deps()), true);
  assert.equal(await stripeSigueBorrado(deps({ pagos: async () => [] })), true);
  assert.equal(await stripeSigueBorrado(deps({ clienteBorrado: async () => { throw noExiste; } })), true);
});

test('cliente vivo, fallo de Stripe, pago desconocido o sin cuenta: no verificado', async () => {
  for (const c of [
    { clienteBorrado: async () => false },
    { clienteBorrado: async () => { throw new Error('red'); } },
    { clienteDelPago: async () => { throw new Error('red'); } },
    { clienteDelPago: async () => { throw noExiste; } },
    { cuentas: async () => [] },
    { pagos: async () => { throw new Error('lectura'); } },
  ] as Partial<DepsVerificacion>[]) assert.equal(await stripeSigueBorrado(deps(c)), false);
});

const IDS = { customer: 'cus_1', subscription: 'sub_1' };
const NADA = { customer: null, subscription: null };
const tentare = (c: Partial<DepsStripeTentare> = {}): DepsStripeTentare => ({
  clienteBorrado: async () => true, tieneFacturas: async () => true, estadoSuscripcion: async () => 'canceled', ...c,
});
const conservado = tentare({ clienteBorrado: async () => false });

test('circuito Tentare: eliminado, retenido con facturas, o sin referencia justificada', async () => {
  assert.equal(await stripeTentareConfirma('eliminado', IDS, tentare()), true);
  assert.equal(await stripeTentareConfirma('retenido_fiscal', IDS, conservado), true);
  assert.equal(await stripeTentareConfirma('sin_referencia_justificada', NADA, null), true);
});

test('circuito Tentare: cerrado ante cualquier duda', async () => {
  const falla = async () => { throw noExiste; };
  for (const [resultado, ids, deps] of [
    [null, NADA, tentare()],
    ['eliminado', NADA, tentare()],
    ['eliminado', { customer: null, subscription: 'sub_1' }, tentare()],
    ['sin_referencia_justificada', IDS, tentare()],
    ['eliminado', IDS, null],
    ['eliminado', IDS, conservado],
    ['eliminado', IDS, tentare({ estadoSuscripcion: async () => 'active' })],
    ['eliminado', IDS, tentare({ clienteBorrado: falla })],
    ['retenido_fiscal', IDS, tentare()],
    ['retenido_fiscal', IDS, tentare({ clienteBorrado: async () => false, tieneFacturas: async () => false })],
    ['retenido_fiscal', IDS, tentare({ clienteBorrado: async () => false, tieneFacturas: falla })],
  ] as const) assert.equal(await stripeTentareConfirma(resultado, ids, deps), false, `${resultado}`);
});
