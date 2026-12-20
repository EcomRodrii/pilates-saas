// RGPD de las reservas de alta de la compra online (`tarifa_altas_plazas.socio_id`, migr. 20261220190000 y
// 20261220191000), contra una base real y con datos ficticios:
//  · acceso (art. 15): su reserva sale en su exportación con tarifa, estado, fechas y la cuota que dio, SIN las
//    referencias técnicas del cobro (clave de idempotencia, intento, referencia de Stripe);
//  · supresión: `anonimizar_socio` desvincula la ficha (socio_id → NULL) y conserva la fila para cuadrar el cupo y
//    conciliar con Stripe; ya no cuenta como «compra en curso» de nadie. Es idempotente.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { exportarDatosSocia, type LectorBd } from '../../lib/socios/exportar-datos-socia.ts';
import { asignarRefPlaza, reservarPlazaEtapa } from '../../lib/opening/cupo.ts';

const admin = clienteAdminLocal();

test('su reserva de alta sale en su exportación sin referencias técnicas y la supresión la desvincula sin borrarla', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const plan = `plan-rgpd-${process.pid}-${Date.now()}`;
  try {
    assert.ok(!(await admin.from('planes_tarifa').insert({
      id: plan, studio_id: studio.studioId, activo: true, nombre: 'Mensual ficticia', precio: 60, tipo: 'MENSUAL', periodicidad_meses: 1, matricula: 0,
    })).error);
    const socio = await crearSocia(admin, studio.studioId);
    const clave = `cs-rgpd-${Date.now()}`;
    const plaza = await reservarPlazaEtapa(admin, plan, studio.studioId, clave, new Date(), { socioId: socio });
    assert.ok(plaza);
    const ref = `cs_test_rgpd_${Date.now()}`;
    assert.equal(await asignarRefPlaza(admin, plaza.id, ref), true);

    const exportar = () => exportarDatosSocia(admin as unknown as LectorBd, {
      studioId: studio.studioId, socioId: socio, incluirSalud: false, saludSoloConConsentimiento: true,
      puerta: { estudio: 'PROPIETARIO' }, ahora: new Date(),
    });
    const datos = await exportar();
    const otros = (datos?.secciones as unknown as { otros: { reservasDeAltaOnline: Record<string, unknown>[] } }).otros;
    assert.equal(otros.reservasDeAltaOnline.length, 1);
    const fila = otros.reservasDeAltaOnline[0];
    assert.equal(fila.plan, 'Mensual ficticia');
    assert.equal(fila.estado, 'RESERVADA');
    assert.ok(fila.reservadaEn && fila.caducaEn);
    const texto = JSON.stringify(datos);
    for (const tecnico of [clave, ref, 'stripe_ref', 'intento']) assert.ok(!texto.includes(tecnico), `la exportación incluye ${tecnico}`);

    // Supresión: la fila queda (cupo y conciliación con Stripe), sin apuntar a nadie.
    const sup = await admin.rpc('anonimizar_socio', { p_studio_id: studio.studioId, p_socio_id: socio, p_ejecutada_por: null, p_origen: 'panel' });
    assert.ok(!sup.error, sup.error?.message);
    const { data: tras } = await admin.from('tarifa_altas_plazas').select('socio_id, stripe_ref, plan_id, estado').eq('id', plaza.id).single();
    assert.deepEqual(tras, { socio_id: null, stripe_ref: ref, plan_id: plan, estado: 'RESERVADA' });
    assert.equal((await admin.from('tarifa_altas_plazas').select('id').eq('socio_id', socio)).data?.length, 0);
    const { data: enCurso } = await admin.rpc('cuota_reserva_online', { p_studio_id: studio.studioId, p_socio_id: socio });
    assert.equal(enCurso, false, 'ya no cuenta como compra en curso de esa ficha');
    // Idempotente y su exportación ya no la lleva.
    assert.ok(!(await admin.rpc('anonimizar_socio', { p_studio_id: studio.studioId, p_socio_id: socio, p_ejecutada_por: null, p_origen: 'panel' })).error);
    const despues = await exportar();
    assert.equal((despues?.secciones as unknown as { otros: { reservasDeAltaOnline: unknown[] } }).otros.reservasDeAltaOnline.length, 0);
    console.log('[evidencia] RGPD reserva de alta: exportada sin clave/ref/intento; supresión → socio_id NULL, fila conservada con su ref, sin bloqueo; idempotente');
  } finally {
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
});
