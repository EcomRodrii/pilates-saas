// Ningún cambio de una tarifa suelta clases fijas sin confirmarlo (migración 20261227120000). Contra una base real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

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
      reparto_sesiones: [{ id: 'g1', sesiones: 3, tipos: [reformer, mat] }] });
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
    const reparto = [{ id: 'g1', sesiones: 3, tipos: [reformer] }];
    const sinMat = await guardar({ reparto_sesiones: reparto, precio: 70 }, [reformer]);
    assert.deepEqual([sinMat.guardado, sinMat.reservas], [false, 1]);
    assert.deepEqual([await tipos(), Number((await fila()).precio)], [2, 60]);
    assert.equal((await guardar({ reparto_sesiones: reparto, precio: 70 }, [reformer], sinMat.huella)).guardado, true);
    assert.deepEqual([await tipos(), Number((await fila()).precio)], [1, 70]);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

// La carrera de verdad, con dos conexiones: materializar y editar la tarifa a la vez. Política «Liberar»: una reserva
// nacida con la cobertura anterior la soltaría el barrido sin que nadie la hubiera visto en el recuento.
test('materializar y editar a la vez: se esperan, releen y no queda ninguna reserva fuera del recuento', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  const A = sqlLocal(), B = sqlLocal(), mira = sqlLocal();
  try {
    const [reformer, mat, sala, plan, pf] = ['tc', 'tc', 'sala', 'plan', 'pf'].map(id);
    const liberar = await admin.from('studios').update({ plaza_fija_sin_cuota: 'LIBERAR' }).eq('id', s);
    assert.ok(!liberar.error, liberar.error?.message);
    await meter('tipos_clase', { id: reformer, studio_id: s, nombre: 'Reformer' });
    await meter('tipos_clase', { id: mat, studio_id: s, nombre: 'Mat' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Cuota', tipo: 'MENSUAL', precio: 60 });
    for (const t of [reformer, mat]) await meter('plan_tipos_clase', { plan_id: plan, studio_id: s, tipo_clase_id: t });
    const socio = await crearSocia(admin, s);
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2027-12-01' });
    await meter('plazas_fijas', { id: pf, studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: mat, dia_semana: 1,
      hora_inicio: '13:00', vigencia_desde: '2027-12-01', estado: 'ACTIVA' });
    // Lunes 3 y 10 de enero de 2028, 13:00 en Madrid.
    for (const dia of [3, 10]) await meter('sesiones', { id: id('ses'), studio_id: s, tipo_clase_id: mat, sala_id: sala, aforo_maximo: 10,
      inicio: `2028-01-${String(dia).padStart(2, '0')}T12:00:00Z`, fin: `2028-01-${String(dia).padStart(2, '0')}T12:50:00Z` });

    const fijas = async () => (await admin.from('reservas').select('id').eq('studio_id', s).like('id', 'res-pf-%').eq('estado', 'CONFIRMADA')).data!.length;
    const materializar = async () => (await A`select public.materializar_plazas_fijas_interno(null, ${pf}, null) as n`)[0].n as number;
    const comoDuena = async () => {
      await B`begin`;
      await B`select set_config('request.jwt.claims', ${JSON.stringify({ sub: studio.authUserId, role: 'authenticated' })}, true)`;
      await B`set local role authenticated`;
    };
    const guardar = async (huella: string | null) => (await B`select public.guardar_tarifa(${plan}, '{}'::jsonb,
      ${B.json([{ tipo_clase_id: reformer, limite_semanal: null }])}, ${huella}) as j`)[0].j as
      { guardado: boolean; reservas: number; huella: string; cambiado?: boolean };
    const pid = async (c: typeof A) => (await c`select pg_backend_pid() as p`)[0].p as number;
    // Lanza la consulta y espera a que esté parada en un cerrojo: si termina antes, no hubo espera y falla.
    async function esperando<T>(conexion: number, consulta: () => Promise<T>) {
      let acabada = false;
      const resultado = consulta().then(v => ({ v }), (e: Error) => ({ e }));
      void resultado.then(() => { acabada = true; });
      for (let i = 0; i < 100; i++) {
        const [f] = await mira`select wait_event_type as w from pg_stat_activity where pid = ${conexion}`;
        if (acabada) break;
        // Envuelta: devolver la promesa suelta esperaría aquí a la consulta, antes del commit que la desbloquea.
        if (f?.w === 'Lock') return { resultado };
        await new Promise(r => setTimeout(r, 50));
      }
      assert.fail('no esperó al otro');
    }
    const [pidA, pidB] = [await pid(A), await pid(B)];
    for (const c of [A, B]) await c`set lock_timeout = '15s'`;

    // Materializa primero: la edición espera, cuenta la reserva nueva y no guarda.
    // Sin reservas afectadas la función guarda sin más y no devuelve recuento.
    await comoDuena(); const antes = await guardar(null); await B`rollback`;
    assert.equal(antes.guardado, true);
    await A`begin`; assert.equal(await materializar(), 2);
    await comoDuena();
    const b = await esperando(pidB, () => guardar(null));
    await A`commit`;
    const vista = (await b.resultado) as { v?: Awaited<ReturnType<typeof guardar>> };
    assert.deepEqual([vista.v?.guardado, vista.v?.reservas], [false, 2]);
    await B`rollback`;

    // Quitar la actividad a mano mientras se materializa: espera y se rechaza.
    await A`begin`; await materializar();
    await comoDuena();
    const borrado = await esperando(pidB, async () => B`delete from public.plan_tipos_clase where plan_id = ${plan} and tipo_clase_id = ${mat}`);
    await A`commit`;
    assert.match(String(((await borrado.resultado) as { e?: Error }).e?.message), /CONFIRMAR_FIJAS/);
    await B`rollback`;

    // Edita primero: el materializador espera, relee y no repone lo que la edición ya dejó sin cuota.
    await admin.from('reservas').delete().eq('studio_id', s).like('id', 'res-pf-%');
    await comoDuena(); assert.equal((await guardar(null)).guardado, true);
    await A`begin`;
    const a = await esperando(pidA, materializar);
    await B`commit`;
    assert.deepEqual(await a.resultado, { v: 0 });
    await A`commit`;
    assert.equal(await fijas(), 0);

    // Sin interbloqueo: quien ya referencia a la clienta (candado de clave) materializa mientras se edita.
    await meter('plan_tipos_clase', { plan_id: plan, studio_id: s, tipo_clase_id: mat });
    await A`begin`; await A`select 1 from public.socios where id = ${socio} for key share`;
    await comoDuena(); assert.equal((await guardar(null)).guardado, true);
    const c = await esperando(pidA, materializar);
    await B`commit`;
    assert.deepEqual(await c.resultado, { v: 0 });
    await A`commit`;

    // Sin interbloqueo con las altas, que bloquean a la clienta y después la tarifa.
    await meter('plan_tipos_clase', { plan_id: plan, studio_id: s, tipo_clase_id: mat });
    await B`begin`; await B`select 1 from public.socios where id = ${socio} for update`;
    await A`begin`;
    const d = await esperando(pidA, materializar);
    await B`select 1 from public.planes_tarifa where id = ${plan} for no key update`;
    await B`commit`;
    assert.deepEqual(await d.resultado, { v: 2 });
    await A`commit`;
  } finally {
    for (const c of [A, B]) await c`rollback`.catch(() => {});
    for (const c of [A, B, mira]) await c.end();
    await limpiarFixtures(admin, [studio]);
  }
});
