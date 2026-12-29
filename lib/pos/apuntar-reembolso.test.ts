import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { comprobarApunte, type ReembolsoStripe } from './apuntar-reembolso.ts';
import { puedeMoverDinero } from '../permisos-reglas.ts';

const r = (id: string, amount: number, extra: Partial<ReembolsoStripe> = {}): ReembolsoStripe =>
  ({ id, amount, currency: 'eur', status: 'succeeded', metadata: {}, ...extra });
const comprobar = (reembolsos: ReembolsoStripe[], enLineas = 0, refundId = 're_1') =>
  comprobarApunte({ reembolsos, refundId, studioId: 's', ventaId: 'v', enLineas });

test('externo o con el aviso ya llegado: se apunta por el importe de Stripe, también uno de varios', () => {
  assert.deepEqual(comprobar([r('re_1', 500)]), { ok: true, importe: 500 });
  assert.deepEqual(comprobar([r('re_0', 300), r('re_1', 500)], 300), { ok: true, importe: 500 });
  assert.deepEqual(comprobar([r('re_1', 500, { metadata: { studioId: 's', ventaId: 'v' } })]), { ok: true, importe: 500 });
});

test('no se apunta lo ya apuntado ni lo que no es de esta venta o estudio', () => {
  for (const caso of [
    comprobar([r('re_1', 500)], 500),
    comprobar([r('re_2', 500)]),
    comprobar([r('re_1', 500, { metadata: { ventaId: 'otra' } })]),
    comprobar([r('re_1', 500, { metadata: { studioId: 'otro' } })]),
  ]) assert.equal(caso.ok, false);
});

test('uno pendiente no presta su importe a otro ya apuntado', () => {
  for (const status of ['pending', 'requires_action']) {
    assert.equal(comprobar([r('re_1', 500), r('re_2', 500, { status })], 500).ok, false);
  }
});

test('sin confirmar, en otra moneda o con un fallido en el cobro: a revisión manual', () => {
  assert.equal(comprobar([r('re_1', 500, { status: 'pending' })]).ok, false);
  assert.equal(comprobar([r('re_1', 500, { currency: 'usd' })]).ok, false);
  assert.equal(comprobar([r('re_1', 500), r('re_0', 500, { status: 'failed' })]).ok, false);
});

test('contrato: quién apunta, y cuándo es revisión manual', () => {
  assert.deepEqual(['PROPIETARIO', 'RECEPCION', 'INSTRUCTOR'].map((r) => puedeMoverDinero(r as 'PROPIETARIO')), [true, true, false]);
  const manual = (c: ReturnType<typeof comprobar>) => (c.ok ? null : c.revisionManual);
  assert.equal(manual(comprobar([r('re_1', 500), r('re_0', 500, { status: 'failed' })])), true);
  assert.equal(manual(comprobar([r('re_1', 500, { metadata: { ventaId: 'otra' } })])), true);
  assert.equal(manual(comprobar([r('re_1', 500, { status: 'pending' })])), false, 'esperar, no revisar');
  assert.equal(manual(comprobar([r('re_1', 500)], 500)), false, 'ya está apuntado');
});

test('los créditos se retiran dentro de la transacción del apunte, no después desde la ruta', () => {
  const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
  const sql = leer('../../supabase/migrations/20261229130000_apuntar_reembolso_pos.sql');
  const registro = sql.indexOf('insert into public.pos_reembolsos_apuntados');
  for (const funcion of ['retirar_creditos_compra(', 'sincronizar_creditos_renovacion(']) {
    const i = sql.indexOf(`perform public.${funcion}`);
    assert.ok(i > 0 && i < registro, funcion);
  }
  assert.doesNotMatch(leer('../../app/api/pos/devolucion/apuntar/route.ts'), /revertirCreditosVentaPOS|seguirCreditosAlRecibo|refunds\.create/);
});
