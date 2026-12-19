// `compras_plan_abiertas` (migr 20261219163000): el ancla de la compra de un plan SIN clase, para no
// cobrar dos veces el mismo bono. Contra Postgres de verdad (job `calidad-rls`):
//   · nadie del cliente la lee ni la escribe (ni la propietaria de su estudio): solo el servidor;
//   · una sola compra ABIERTA por (estudio, pagador, plan); cerrada la anterior, cabe otra;
//   · un cobro de Stripe ancla una sola compra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

let n = 0;
async function crearCompra(studioId: string, o: Record<string, unknown> = {}): Promise<string> {
  const id = `cpa-rls-${Date.now()}-${++n}`;
  const { error } = await admin.from('compras_plan_abiertas').insert({
    id, studio_id: studioId, pagador: `socio:${studioId}`, plan_id: 'plan-bono', importe_centimos: 9000, ...o,
  });
  if (error) throw new Error(`no se pudo crear la compra de fixture: ${error.message}`);
  return id;
}

test('nadie del cliente lee ni escribe compras_plan_abiertas, ni la propietaria de su estudio', async () => {
  const a = await crearStudioConPropietaria(admin);
  try {
    const id = await crearCompra(a.studioId);
    const { data: lee } = await a.comoPropietaria.from('compras_plan_abiertas').select('id');
    assert.deepEqual(lee ?? [], [], 'la propietaria no la ve');
    const { error: errIns } = await a.comoPropietaria.from('compras_plan_abiertas').insert({
      id: 'cpa-desde-el-navegador', studio_id: a.studioId, pagador: 'x', plan_id: 'p', importe_centimos: 1,
    });
    assert.ok(errIns, 'no puede crear una compra desde el navegador');
    const { data: upd } = await a.comoPropietaria.from('compras_plan_abiertas').update({ estado: 'CERRADA' }).eq('id', id).select('id');
    assert.equal(upd?.length ?? 0, 0, 'ni cerrarla');
    const { data: del } = await a.comoPropietaria.from('compras_plan_abiertas').delete().eq('id', id).select('id');
    assert.equal(del?.length ?? 0, 0, 'ni borrarla');
    const { data: sigue } = await admin.from('compras_plan_abiertas').select('estado').eq('id', id).single();
    assert.equal(sigue?.estado, 'ABIERTA', 'el servidor la sigue viendo abierta (control)');
  } finally {
    await admin.from('compras_plan_abiertas').delete().eq('studio_id', a.studioId);
    await limpiarFixtures(admin, [a]);
  }
});

test('una sola compra ABIERTA por pagador y plan; cerrada la anterior, cabe otra; un cobro, una compra', async () => {
  const a = await crearStudioConPropietaria(admin);
  try {
    const id = await crearCompra(a.studioId, { payment_intent_id: `pi_rls_${Date.now()}_1` });
    const { error } = await admin.from('compras_plan_abiertas').insert({
      id: `cpa-rls-dup-${Date.now()}`, studio_id: a.studioId, pagador: `socio:${a.studioId}`, plan_id: 'plan-bono', importe_centimos: 9000,
    });
    assert.equal(error?.code, '23505', 'la segunda compra abierta del mismo plan y persona choca');
    // Otro plan de la misma persona sí cabe.
    await crearCompra(a.studioId, { plan_id: 'plan-mensual' });

    await admin.from('compras_plan_abiertas').update({ estado: 'CERRADA' }).eq('id', id);
    await crearCompra(a.studioId);

    const { data: fila } = await admin.from('compras_plan_abiertas').select('payment_intent_id').eq('id', id).single();
    const { error: errPi } = await admin.from('compras_plan_abiertas').insert({
      id: `cpa-rls-pi-${Date.now()}`, studio_id: a.studioId, pagador: 'otra', plan_id: 'plan-bono', importe_centimos: 9000,
      payment_intent_id: fila?.payment_intent_id,
    });
    assert.equal(errPi?.code, '23505', 'un mismo cobro no ancla dos compras');
  } finally {
    await admin.from('compras_plan_abiertas').delete().eq('studio_id', a.studioId);
    await limpiarFixtures(admin, [a]);
  }
});
