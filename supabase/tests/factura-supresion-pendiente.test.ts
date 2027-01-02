// PostgREST real del Supabase desechable de calidad-rls. Solo fixtures sintéticos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { COLUMNAS_PENDIENTES_CON_RELACION, leerSupresionesPendientes } from '../../lib/billing/supresion-factura-pendiente.ts';

test('PostgREST resuelve la FK del barrido y el aviso queda acotado al estudio', async () => {
  const url = process.env.SUPABASE_LOCAL_URL;
  assert.ok(url && ['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'solo Supabase local');
  const admin = clienteAdminLocal();
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const socio = await crearSocia(admin, a.studioId);
    const borrado = await admin.from('socios').update({ borrado_en: new Date().toISOString() }).eq('id', socio).eq('studio_id', a.studioId);
    assert.ifError(borrado.error);
    const estudio = await admin.from('studios').update({ nif: '48273615L', modo_facturacion: 'facturas', facturar_automatico: true }).eq('id', a.studioId);
    assert.ifError(estudio.error);
    const id = `rec-prueba-supresion-${a.studioId}`;
    const recibo = await admin.from('recibos').insert({
      id, studio_id: a.studioId, socio_id: socio, concepto: 'Prueba ficticia', importe: 12,
      estado: 'COBRADO', fecha_vencimiento: '2027-01-01', fecha_cobro: '2027-01-01',
      metodo_cobro: 'TARJETA', factura_pendiente_sellar: true,
    });
    assert.ifError(recibo.error);
    const relacion = await admin.from('recibos').select(COLUMNAS_PENDIENTES_CON_RELACION).eq('studio_id', a.studioId).eq('id', id);
    assert.ifError(relacion.error);
    assert.equal(relacion.data?.length, 1);
    assert.ok((relacion.data as unknown as { socios: { borrado_en: string } }[])[0].socios.borrado_en);
    assert.equal(await leerSupresionesPendientes(admin, a.studioId), true);
    assert.equal(await leerSupresionesPendientes(admin, b.studioId), false);
  } finally { await limpiarFixtures(admin, [a, b]); }
});
