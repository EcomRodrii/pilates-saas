// Cuándo se pide plan para reservar según lo que haya encendido, con bonos combinados de por medio, y que cerrar, reabrir y apagar no cambia nada más.
// Contra una base de datos real, con las migraciones aplicadas. Datos inventados y sin red. La venta cerrada en sí, en bonos-combinados-venta-y-remesa.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const idUnico = (p: string) => `${p}-pp-${process.pid}-${Date.now()}-${n++}`;
type Fila = Record<string, unknown>;

/** Cuatro actividades y cuatro tarifas apagadas: A y B entran en el combinado, C y D no. D no pide plan nunca. Las sueltas cubren A, B y C. */
async function conEstudio(prueba: (c: Awaited<ReturnType<typeof montar>>) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(await montar(studio.studioId)); } finally {
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function montar(studioId: string) {
  const bien = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; assert.ok(!error, error?.message); };
  const ajustar = (cambios: Fila) => bien(admin.from('studios').update(cambios).eq('id', studioId));
  await ajustar({ reserva_exigir_plan: true });
  const tipos: Record<string, string> = {};
  for (const t of ['a', 'b', 'c', 'd']) {
    tipos[t] = idUnico(t);
    await bien(admin.from('tipos_clase').insert({ id: tipos[t], studio_id: studioId, nombre: t, reserva_exigir_plan: t === 'd' ? false : null }));
  }
  const plan = async (cubre: string[], o: Fila) => {
    const id = idUnico('plan');
    await bien(admin.from('planes_tarifa').insert({ id, studio_id: studioId, nombre: id, validez_dias: 30, activo: false, ...o }));
    for (const t of cubre) await bien(admin.from('plan_tipos_clase').insert({ studio_id: studioId, plan_id: id, tipo_clase_id: tipos[t] }));
    return id;
  };
  const sueltas = [await plan(['a', 'b'], { tipo: 'PUNTUAL', precio: 20, sesiones: 1 }), await plan(['c'], { tipo: 'PUNTUAL', precio: 15, sesiones: 1 })];
  const combinado = await plan(['a', 'b'], {
    tipo: 'BONO', precio: 60, sesiones: 4, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipos.a] }, { id: 'g2', sesiones: 2, tipos: [tipos.b] }],
  });
  return {
    combinado,
    ajustar,
    encender: (ids: string[], activo: boolean) => bien(admin.from('planes_tarifa').update({ activo }).in('id', ids)),
    sueltas,
    abrir: () => ajustar({ bonos_combinados_activo: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: true }),
    cerrar: () => ajustar({ bonos_combinados_venta_abierta: false }),
    /** Las actividades que piden plan. */
    piden: async () => {
      const si: string[] = [];
      for (const [t, id] of Object.entries(tipos)) {
        const { data, error } = await admin.rpc('reserva_exige_plan', { p_studio_id: studioId, p_tipo_clase_id: id });
        assert.ok(!error, error?.message);
        if (data === true) si.push(t);
      }
      return si.join('');
    },
    venta: async () => (await admin.rpc('estado_venta_tarifa', { p_studio_id: studioId, p_plan_id: combinado })).data as string | null,
    tarifas: async () => ((await admin.from('planes_tarifa').select('*').eq('studio_id', studioId).order('id')).data ?? []).map((t) => ({ ...t, activo: null })),
  };
}

test('pedir plan mira si hay algo encendido, no si se puede comprar: con el combinado solo, también lo pide lo que él no cubre', async () => {
  await conEstudio(async (c) => {
    assert.equal(await c.piden(), '', 'sin nada encendido se reserva sin plan');
    await c.abrir();
    assert.equal(await c.piden(), '', 'abrir la venta no enciende nada');
    await c.encender([c.combinado], true);
    assert.equal(await c.piden(), 'abc', 'C lo pide aunque no haya nada que comprar para ella; D nunca');
    await c.cerrar();
    assert.equal(await c.venta(), 'CERRADA_OCULTA');
    assert.equal(await c.piden(), 'abc', 'con la venta cerrada y el bono encendido se sigue pidiendo');
    await c.encender([c.combinado], false);
    assert.equal(await c.piden(), '');
  });
});

test('sueltas primero, bono después y vuelta atrás dos veces: se pide plan todo el rato y las tarifas no cambian', async () => {
  await conEstudio(async (c) => {
    const antes = await c.tarifas();
    await c.encender(c.sueltas, true);
    assert.equal(await c.piden(), 'abc');
    for (const vuelta of ['primera', 'segunda']) {
      await c.abrir();
      assert.equal(await c.venta(), 'ABIERTA', vuelta);
      await c.encender([c.combinado], true);
      assert.equal(await c.piden(), 'abc', vuelta);
      await c.cerrar();
      assert.equal(await c.venta(), 'CERRADA_OCULTA', vuelta);
      await c.encender([c.combinado], false);
      assert.equal(await c.piden(), 'abc', `${vuelta}: quedan las sueltas`);
    }
    assert.deepEqual(await c.tarifas(), antes, 'solo cambia si están encendidas');
    await c.encender(c.sueltas, false);
    assert.equal(await c.piden(), '', 'apagarlo todo vuelve a dejar reservar sin plan');
  });
});
