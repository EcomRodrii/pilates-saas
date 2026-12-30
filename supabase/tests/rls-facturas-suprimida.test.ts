// Factura conservada tras suprimir a una clienta (contra Postgres de verdad, job `calidad-rls`):
//   · la leen solo los roles de contabilidad de SU estudio (PROPIETARIO y RECEPCION, `puede_ver_finanzas`);
//   · nadie del navegador la cambia ni la borra;
//   · conservarla no devuelve la ficha: nombre y correo siguen anonimizados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

test('la factura de una clienta suprimida: solo contabilidad de su estudio, y la ficha no vuelve', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const equipo: InstructoraFixture[] = [];
  const recibo = `rec-conserv-${Date.now()}`;
  const factura = `fac-conserv-${Date.now()}`;
  try {
    const socio = await crearSocia(admin, a.studioId);
    const r = await admin.from('recibos').insert({
      id: recibo, studio_id: a.studioId, socio_id: socio, concepto: 'Clase suelta', importe: 15, estado: 'COBRADO',
      fecha_vencimiento: '2026-01-10', fecha_cobro: '2026-01-10',
    });
    assert.ok(!r.error, r.error?.message);
    const f = await admin.from('facturas').insert({
      tipo: 'F2', id: factura, studio_id: a.studioId, recibo_id: recibo, numero_completo: 'A-CONSERV-1', fecha_emision: '2026-01-10',
      receptor_nombre: 'RLS Test', base_imponible: 12.4, cuota_iva: 2.6, total: 15,
    });
    assert.ok(!f.error, f.error?.message);
    const sup = await admin.rpc('anonimizar_socio', { p_studio_id: a.studioId, p_socio_id: socio, p_ejecutada_por: null, p_origen: 'panel' });
    assert.ok(!sup.error, sup.error?.message);

    const lee = async (quien: typeof a.comoPropietaria) => (await quien.from('facturas').select('id').eq('id', factura)).data?.length ?? 0;
    assert.equal(await lee(a.comoPropietaria), 1, 'la propietaria la conserva');
    assert.equal(await lee(b.comoPropietaria), 0, 'otro estudio no la ve');
    const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcion);
    const manager = await crearInstructora(admin, a.studioId, 'MANAGER'); equipo.push(manager);
    const instructora = await crearInstructora(admin, a.studioId, 'INSTRUCTOR'); equipo.push(instructora);
    assert.equal(await lee(recepcion.comoInstructora), 1, 'recepción lleva la contabilidad');
    assert.equal(await lee(manager.comoInstructora), 0, 'el manager no ve la caja');
    assert.equal(await lee(instructora.comoInstructora), 0, 'la instructora no ve dinero');

    const { data: upd } = await a.comoPropietaria.from('facturas').update({ receptor_nombre: 'otro' }).eq('id', factura).select('id');
    assert.equal(upd?.length ?? 0, 0, 'no se cambia desde el navegador');
    const { data: del } = await a.comoPropietaria.from('facturas').delete().eq('id', factura).select('id');
    assert.equal(del?.length ?? 0, 0, 'ni se borra');

    const { data: ficha } = await admin.from('socios').select('nombre, email').eq('id', socio).single();
    assert.equal(ficha?.email, `borrado+${socio}@anon.invalid`);
    assert.notEqual(ficha?.nombre, 'RLS');
  } finally {
    for (const e of equipo) await limpiarInstructora(admin, e);
    await limpiarFixtures(admin, [a, b]);
  }
});
