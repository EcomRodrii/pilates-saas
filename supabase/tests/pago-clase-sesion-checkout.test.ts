// El pago de clase por sesión de Checkout (Bizum y enlace) contra Postgres de verdad (job `calidad-rls`):
//   · abrir la fila dos veces a la vez da UNA; con la ficha borrada se anota sin ella; si la base la rechaza,
//     `ok: false` (no se entrega);
//   · cerrada sin reserva queda COMPENSADA con lo entregado, y un cobro devuelto la lleva a REEMBOLSADA con el
//     bono retirado, con los dueños reales (reembolso y `revertir_compra_de_clase`). Stripe es de mentira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { abrirPagoDeClaseDeSesion, cerrarPagoDeClaseSinReserva, recuperarCobroDevuelto } from '../../lib/billing/pago-de-clase-sesion.ts';
import { idsDe } from '../../lib/billing/ids-compra.ts';

const admin = clienteAdminLocal();
const clave = () => randomUUID().replace(/-/g, '').slice(0, 20);

function sesion(socioId: string | null, planId: string) {
  const k = clave();
  return {
    id: `cs_test_${k}`, payment_status: 'paid', payment_intent: `pi_test_${k}`, amount_total: 1500,
    created: Math.floor(Date.now() / 1000) - 600,
    metadata: { sesionId: `ses-${k}`, planId, ...(socioId ? { socioId } : {}) },
  } as never as Parameters<typeof abrirPagoDeClaseDeSesion>[2];
}
const filas = async (studioId: string) => {
  const { data, error } = await admin.from('pagos_clase').select('*').eq('studio_id', studioId);
  assert.ok(!error, error?.message);
  return data ?? [];
};

test('abrir la fila: una sola aunque lleguen dos a la vez, sin ficha si ya no existe, y `ok: false` si la base la rechaza', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const s = sesion(await crearSocia(admin, studio.studioId), 'plan-x');
    const [a, b] = await Promise.all([abrirPagoDeClaseDeSesion(admin, studio.studioId, s), abrirPagoDeClaseDeSesion(admin, studio.studioId, s)]);
    assert.deepEqual([a, b], [{ ok: true, id: `pc-${s.id}` }, { ok: true, id: `pc-${s.id}` }]);
    assert.equal((await filas(studio.studioId)).length, 1);

    const sinFicha = sesion('socio-que-no-existe', 'plan-x');
    assert.equal((await abrirPagoDeClaseDeSesion(admin, studio.studioId, sinFicha, 1)).ok, true);
    const fila = (await filas(studio.studioId)).find((f) => f.id === `pc-${sinFicha.id}`);
    assert.deepEqual([fila?.socio_id, fila?.estado], [null, 'ABIERTO']);

    const rechazada = await abrirPagoDeClaseDeSesion(admin, 'estudio-que-no-existe', sesion(null, 'plan-x'), 1);
    assert.equal(rechazada.ok, false);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('cobro devuelto antes de reservar: COMPENSADA con lo entregado, y la reversión real retira el bono', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { studioId } = studio;
    const socio = await crearSocia(admin, studioId);
    const plan = `plan-${clave()}`;
    const s = sesion(socio, plan);
    const ids = idsDe(s.id);
    const hoy = new Date().toISOString().slice(0, 10);
    for (const [tabla, fila] of [
      ['planes_tarifa', { id: plan, studio_id: studioId, nombre: 'Clase suelta', precio: 15, tipo: 'BONO', sesiones: 1 }],
      ['suscripciones', { id: ids.suscripcionId, studio_id: studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy, sesiones_restantes: 1 }],
      ['recibos', { id: ids.reciboId, studio_id: studioId, socio_id: socio, suscripcion_id: ids.suscripcionId, concepto: 'Alta web — Clase suelta', importe: 15, estado: 'COBRADO', fecha_vencimiento: hoy, fecha_cobro: hoy, stripe_payment_intent_id: s.payment_intent }],
    ] as const) {
      const { error } = await admin.from(tabla).insert(fila);
      assert.ok(!error, `${tabla}: ${error?.message}`);
    }
    const registro = await abrirPagoDeClaseDeSesion(admin, studioId, s);
    assert.ok(registro.ok && registro.id);

    assert.equal(await cerrarPagoDeClaseSinReserva(admin, studioId, registro.id, 'devuelto', ids.suscripcionId), true);
    const [cerrada] = await filas(studioId);
    assert.deepEqual([cerrada.estado, cerrada.motivo, cerrada.suscripcion_id], ['COMPENSADA', 'PAGADO_SIN_USAR', ids.suscripcionId]);

    const cargo = { id: `ch_test_${clave()}`, refunded: true, amount: 1500, amount_refunded: 1500 };
    const stripe = { refunds: { list: () => (async function* () { yield { status: 'succeeded' }; })() } };
    const devuelto = {
      tipo: 'devuelto', cargo, pi: { id: s.payment_intent, metadata: { origen: 'plan_web' } },
    } as never as Parameters<typeof recuperarCobroDevuelto>[5];
    const recuperar = () => recuperarCobroDevuelto(admin, stripe as never, 'acct_test', studioId, ids.reciboId, devuelto);
    assert.equal((await recuperar()).ok, true);
    assert.equal((await recuperar()).ok, true, 'la segunda vez no rompe nada');

    assert.equal((await filas(studioId))[0].estado, 'REEMBOLSADA');
    const { data: sus } = await admin.from('suscripciones').select('sesiones_restantes, estado').eq('id', ids.suscripcionId).single();
    assert.deepEqual([sus?.sesiones_restantes, sus?.estado], [0, 'CANCELADA']);
    const { data: rec } = await admin.from('recibos').select('estado').eq('id', ids.reciboId).single();
    assert.equal(rec?.estado, 'DEVUELTO');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
