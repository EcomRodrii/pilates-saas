// Clase fija con cuota repartida por actividad (migración 20261224100000). Contra una base de datos real.
// Enero de 2028 tiene cinco lunes: 3, 10, 17, 24 y 31. A las 12:00 UTC son las 13:00 en Madrid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-pfreparto-${process.pid}-${Date.now()}-${n++}`;
const LUNES = [3, 10, 17, 24, 31].map(d => new Date(Date.UTC(2028, 0, d, 12)));

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

async function escenario(encendido: boolean, aforo: number, prueba: (c: { reservadas: () => Promise<number[]>; bono: () => Promise<number>; cancelar: (i: number) => Promise<void>; materializar: () => Promise<void>; bajaASoltar: (ultimoDia: string) => Promise<number> }) => Promise<void>,
  llena: number[] = []) {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  try {
    const [tipo, sala, plan, planBono, bonoId, pf] = ['tc', 'sala', 'plan', 'planb', 'bono', 'pf'].map(id);
    await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    const socio = await crearSocia(admin, s);
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: encendido,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipo] }] });
    await meter('planes_tarifa', { id: planBono, studio_id: s, nombre: 'Bono', tipo: 'BONO', sesiones: 10, precio: 90 });
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    await meter('suscripciones', { id: bonoId, studio_id: s, socio_id: socio, plan_id: planBono, estado: 'ACTIVA', fecha_inicio: '2028-01-01', sesiones_restantes: 10 });
    const sesiones: string[] = [];
    for (const inicio of LUNES) {
      const ses = id('ses');
      sesiones.push(ses);
      await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: aforo,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    }
    for (const i of llena) {
      const otra = await crearSocia(admin, s);
      await meter('reservas', { id: id('res'), studio_id: s, sesion_id: sesiones[i], socio_id: otra, estado: 'CONFIRMADA' });
    }
    await meter('plazas_fijas', { id: pf, studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: tipo, dia_semana: 1, hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
    const materializar = async () => {
      const { error } = await admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: pf });
      assert.ok(!error, error?.message);
    };
    await materializar();
    await materializar(); // la segunda pasada no duplica ni falla
    await prueba({
      materializar,
      // Baja pedida después de crear las fechas: cuántas quedan por soltar según la política del estudio.
      bajaASoltar: async ultimoDia => {
        const politica = await admin.from('studios').update({ plaza_fija_sin_cuota: 'LIBERAR' }).eq('id', s);
        assert.ok(!politica.error, politica.error?.message);
        const baja = await admin.from('suscripciones').update({ baja_al_vencer: true, fecha_fin: ultimoDia }).eq('studio_id', s).eq('plan_id', plan);
        assert.ok(!baja.error, baja.error?.message);
        const { data, error } = await admin.rpc('reservas_plaza_fija_sin_cuota', { p_studio_id: s, p_socio_id: socio });
        assert.ok(!error, error?.message);
        return (data ?? []).length;
      },
      cancelar: async i => {
        const { data } = await admin.from('reservas').select('id').eq('studio_id', s).eq('socio_id', socio).eq('sesion_id', sesiones[i]).single();
        const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: s, p_reserva_id: data!.id, p_socio_id: socio, p_omitir_penalizacion: false });
        assert.ok(!error, error?.message);
      },
      reservadas: async () => {
        const { data } = await admin.from('reservas').select('sesion_id').eq('studio_id', s).eq('socio_id', socio).eq('estado', 'CONFIRMADA');
        return (data ?? []).map(r => sesiones.indexOf(r.sesion_id as string)).sort();
      },
      bono: async () => (await admin.from('suscripciones').select('sesiones_restantes').eq('id', bonoId).single()).data!.sesiones_restantes as number,
    });
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

test('apagado: no reserva ninguna fecha', async () => {
  await escenario(false, 10, async c => assert.deepEqual(await c.reservadas(), []));
});

test('encendido: las dos primeras fechas gastan la bolsa, el resto queda sin reservar y el bono no se toca', async () => {
  await escenario(true, 10, async c => {
    assert.deepEqual(await c.reservadas(), [0, 1]);
    assert.equal(await c.bono(), 10);
  });
});

test('cancelar a tiempo devuelve la clase a la bolsa y la gasta la siguiente fecha, sin reservar otra vez la cancelada', async () => {
  await escenario(true, 10, async c => {
    await c.cancelar(0);
    await c.materializar();
    assert.deepEqual(await c.reservadas(), [1, 2]);
    assert.equal(await c.bono(), 10);
  });
});

test('con la primera clase llena, la bolsa va a las dos siguientes', async () => {
  await escenario(true, 1, async c => assert.deepEqual(await c.reservadas(), [1, 2]), [0]);
});

test('baja pedida después: la fecha posterior al último día queda para soltar y la anterior no', async () => {
  await escenario(true, 10, async c => assert.equal(await c.bajaASoltar('2028-01-07'), 1));
});
