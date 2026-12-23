import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deudaDeLaCuota, porPagarEnLaApp, textoCobro, hayDeudaQueNoSePagaAqui } from './mi-plan-vista.ts';
import { renovacionQuePagaElla } from '../billing/renovar-plan-reglas.ts';
import { reintentoAutomatico } from '../cobros/reintento-automatico.ts';

const pago = { id: 'r1', concepto: 'Cuota', importe: 50, estado: 'pending', bonoId: 's1', vence: '2026-03-01', cobro: { como: 'CONFIRMAR' } } as never;

test('pendiente de confirmar en la app: botón «Confirmar», sin ofrecer un pago nuevo', () => {
  assert.equal(textoCobro({ como: 'CONFIRMAR' }, '2026-03-02'), null);
  assert.equal(porPagarEnLaApp([pago], null)[0].confirmar, true);
  assert.equal(hayDeudaQueNoSePagaAqui([pago], [pago]), true);
  assert.equal(renovacionQuePagaElla({ como: 'CONFIRMAR' }).ok, false);
});

test('pendiente de confirmar en gestión: se dice que no se reintenta, aunque no tenga fecha de reintento', () => {
  const r = reintentoAutomatico({
    recibo: { estado: 'PENDIENTE', proximoReintento: null, trasCancelarCuota: null, confirmacionPendienteDesde: '2026-03-02T08:00:00Z' },
    cuota: null, estudioConStripe: true, clienta: null, ahora: new Date('2026-03-02'),
  });
  assert.equal(r?.tipo, 'NO_SE_COBRA_SOLO');
});
