import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cierreConConstancia } from './clientes-stripe-socia.ts';
import { avisoPendientes, MOTIVO_EN_OTRA_FICHA, quitarSinCobro } from './terceros-supresion.ts';

const p = (ref: string, motivo = 'x', tercero: 'stripe_customer' | 'cuenta_acceso' = 'stripe_customer') => ({ tercero, ref, motivo });
const fila = (...pendientes: unknown[]) => ({
  ejecutada_en: '2026-12-29', terceros_revisados_en: '2026-12-29', terceros_pendientes: pendientes,
});

test('un pago cancelado sin cobro deja de estar pendiente; lo dudoso o fallido se queda', async () => {
  const quedan = await quitarSinCobro(
    [p('compra:pi_cancelado'), p('sin-verificar:cs_caducado'), p('compra:pi_cobrado'), p('compra:pi_error'), p('sin-verificar:historico'), p('cus_1')],
    async (ref) => { if (ref === 'pi_error') throw new Error('red'); return ref === 'pi_cancelado' || ref === 'cs_caducado'; },
  );
  assert.deepEqual(quedan.map((x) => x.ref), ['compra:pi_cobrado', 'compra:pi_error', 'sin-verificar:historico', 'cus_1']);
});
test('cierre con constancia: solo si nada se puede terminar repitiendo', () => {
  assert.equal(cierreConConstancia(fila(p('sin-verificar:historico'), p('compra:pi_1'), p('', '2 de sus pagos no están en ninguna cuenta de Stripe del estudio'), p('cus_1', MOTIVO_EN_OTRA_FICHA))), true);
  assert.equal(cierreConConstancia(fila(p('', 'Stripe no ha dejado comprobar 2 de sus pagos'))), false);
  assert.equal(cierreConConstancia(fila(p('', 'No se pudo leer la cuenta de Stripe del estudio'))), false);
  assert.equal(cierreConConstancia(fila(p('', 'Sin terminar de comprobar sus pagos en Stripe'))), false);
  assert.equal(cierreConConstancia(fila(p('cus_1', 'Stripe: timeout'))), false);
  assert.equal(cierreConConstancia(fila(p('u1', 'x', 'cuenta_acceso'))), false);
  assert.equal(cierreConConstancia({ terceros_pendientes: [] }), false);
});
test('una compra por revisar no se anuncia como ficha sin borrar', () => {
  assert.match(avisoPendientes([p('compra:pi_1')])!, /compras suyas por revisar/);
});

test('una foto sin borrar bloquea el cierre y se anuncia como foto', () => {
  assert.equal(cierreConConstancia(fila(p('s1', 'x', 'foto_avatar' as never))), false);
  assert.match(avisoPendientes([p('s1', 'x', 'foto_avatar' as never)])!, /su foto/);
});

test('el cierre solo pasa por el servidor: se retira el UPDATE directo', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261229210000_anonimizar_socio_con_pendientes.sql', import.meta.url), 'utf8');
  assert.match(sql, /drop policy if exists solicitudes_derechos_resolver/);
  assert.match(sql, /revoke update \(estado, resuelta_en, resuelta_por, nota\) on table public\.solicitudes_derechos from authenticated/);
});

test('una supresión antigua o sin pasada completa no admite constancia: hay que repetirla', () => {
  assert.equal(cierreConConstancia(fila()), false);
  assert.equal(cierreConConstancia({ ejecutada_en: '2026-01-01', terceros_pendientes: [] }), false);
  assert.equal(cierreConConstancia({ ejecutada_en: '2026-01-01', terceros_pendientes: [p('sin-verificar:historico')] }), false);
});
