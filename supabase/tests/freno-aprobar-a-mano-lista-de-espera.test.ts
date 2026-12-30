// «Aprobar cada reserva a mano» frena las reservas NUEVAS. Quien ya estaba en lista de espera no pasa por ahí: con nada a
// la venta (no se pide plan) sube confirmada al liberarse la plaza. Contra una base de datos real y con datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-espera-${process.pid}-${Date.now()}-${n++}`;

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

test('⚠️ alcance: con el freno puesto, quien ya estaba en lista de espera sube confirmada y sin plan', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { studioId } = studio;
    const { error: e1 } = await admin.from('studios')
      .update({ reserva_exigir_plan: true, requiere_aprobacion: true, permite_lista_espera: true }).eq('id', studioId);
    assert.ok(!e1, e1?.message);
    const tipo = unico('tc');
    await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Actividad' });
    // La única tarifa del estudio está apagada: no hay nada a la venta.
    await meter('planes_tarifa', { id: unico('plan'), studio_id: studioId, nombre: 'Suelta', precio: 20, tipo: 'PUNTUAL', sesiones: 1, activo: false });
    const sesion = unico('ses');
    const inicio = new Date(Date.now() + 2 * 86_400_000);
    await meter('sesiones', {
      id: sesion, studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 1,
      inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
    });
    const [dentro, espera] = [await crearSocia(admin, studioId), await crearSocia(admin, studioId)];
    const reserva = unico('res');
    await meter('reservas', { id: reserva, studio_id: studioId, sesion_id: sesion, socio_id: dentro, estado: 'CONFIRMADA' });
    await meter('reservas', { id: unico('res'), studio_id: studioId, sesion_id: sesion, socio_id: espera, estado: 'LISTA_ESPERA', posicion_espera: 1 });

    const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: studioId, p_reserva_id: reserva, p_socio_id: dentro });
    assert.ok(!error, error?.message);
    const { data, error: e2 } = await admin.from('reservas').select('estado').eq('studio_id', studioId).eq('socio_id', espera).single();
    assert.ok(!e2, e2?.message);
    assert.equal(data!.estado, 'CONFIRMADA');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
