// Ningún cambio de una tarifa suelta clases fijas sin confirmarlo (migración 20261227120000). Contra una base real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-suelta-${process.pid}-${Date.now()}-${n++}`;

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

test('dos editores y una reserva nueva mientras se confirma', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  const como = studio.comoPropietaria;
  try {
    const [reformer, mat, sala, plan] = ['tc', 'tc', 'sala', 'plan'].map(id);
    await meter('tipos_clase', { id: reformer, studio_id: s, nombre: 'Reformer' });
    await meter('tipos_clase', { id: mat, studio_id: s, nombre: 'Mat' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: true,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [reformer, mat] }] });
    for (const t of [reformer, mat]) await meter('plan_tipos_clase', { plan_id: plan, studio_id: s, tipo_clase_id: t });
    const socio = await crearSocia(admin, s);
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    const reservar = async (dia: number, tipo: string) => {
      const ses = id('ses');
      const inicio = new Date(Date.UTC(2028, 0, dia, 12));
      await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: 10,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
      await meter('reservas', { id: id('res-pf'), studio_id: s, sesion_id: ses, socio_id: socio, estado: 'CONFIRMADA' });
    };
    await reservar(3, reformer);
    await reservar(4, mat);
    const fila = async () => (await admin.from('planes_tarifa').select('precio, plaza_fija_con_reparto').eq('id', plan).single()).data!;
    const tipos = async () => (await admin.from('plan_tipos_clase').select('tipo_clase_id').eq('plan_id', plan)).data!.length;
    const guardar = async (cambios: Record<string, unknown>, lista: string[] | null, huella: string | null = null) => {
      const { data, error } = await como.rpc('guardar_tarifa', {
        p_plan_id: plan, p_cambios: cambios, p_tipos: lista?.map(t => ({ tipo_clase_id: t, limite_semanal: null })) ?? null, p_huella: huella,
      });
      assert.ok(!error, error?.message);
      return data as { guardado: boolean; reservas: number; clientas: number; huella: string; cambiado?: boolean };
    };

    // El editor A ve cuántas afecta apagar la opción; no se guarda nada, tampoco el precio que iba en el mismo guardado.
    const vista = await guardar({ plaza_fija_con_reparto: false, precio: 70 }, null);
    assert.deepEqual([vista.guardado, vista.reservas, vista.clientas], [false, 2, 1]);
    assert.deepEqual([Number((await fila()).precio), (await fila()).plaza_fija_con_reparto], [60, true]);

    // El editor B, con la pantalla vieja, escribe directamente: la base lo rechaza.
    const directo = await como.from('planes_tarifa').update({ plaza_fija_con_reparto: false }).eq('id', plan).select('id');
    assert.match(directo.error?.message ?? '', /CONFIRMAR_FIJAS/);
    const borrado = await como.from('plan_tipos_clase').delete().eq('plan_id', plan).eq('tipo_clase_id', mat).select('plan_id');
    assert.match(borrado.error?.message ?? '', /CONFIRMAR_FIJAS/);
    assert.equal(await tipos(), 2);

    // Entra una reserva mientras A confirma: lo que confirmó ya no vale.
    await reservar(10, reformer);
    const tarde = await guardar({ plaza_fija_con_reparto: false, precio: 70 }, null, vista.huella);
    assert.deepEqual([tarde.guardado, tarde.cambiado, tarde.reservas], [false, true, 3]);
    assert.equal((await fila()).plaza_fija_con_reparto, true);

    // Quitar una actividad: cuenta solo las suyas, y sin confirmar no guarda ni la fila.
    const reparto = [{ id: 'g1', sesiones: 2, tipos: [reformer] }];
    const sinMat = await guardar({ reparto_sesiones: reparto, precio: 70 }, [reformer]);
    assert.deepEqual([sinMat.guardado, sinMat.reservas], [false, 1]);
    assert.deepEqual([await tipos(), Number((await fila()).precio)], [2, 60]);
    assert.equal((await guardar({ reparto_sesiones: reparto, precio: 70 }, [reformer], sinMat.huella)).guardado, true);
    assert.deepEqual([await tipos(), Number((await fila()).precio)], [1, 70]);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
