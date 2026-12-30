// Hacer que varias actividades hereden del estudio «¿apruebas tú cada reserva?», y volver atrás: o todas o ninguna, y sin tocar nada
// más: ni reservas, ni pagos, ni tarifas. Y que, si el estudio confirma solo, heredar decide lo mismo que «se confirman solas».
// Y poner y quitar «aprobar cada reserva a mano» sin que nadie pueda entrar gratis: no se pone si alguna actividad no lo hereda, ni se quita sin nada encendido.
// Contra una base de datos real, con las migraciones aplicadas. Datos inventados y sin red.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

// El código del servidor lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

let servidor: typeof import('../../lib/db/supabase-data-admin.ts');
before(async () => { servidor = await import('../../lib/db/supabase-data-admin.ts'); });

const admin = clienteAdminLocal(), db = sqlLocal();
after(() => db.end());

type Fila = Record<string, unknown>;
type Sql = typeof db;
let n = 0;
const id = (p: string) => `${p}-hereda-${process.pid}-${Date.now()}-${n++}`;
const dentroDe = (minutos: number) => new Date(Date.now() + minutos * 60_000).toISOString();
const DIA = 1440;
async function meter(tabla: string, fila: Fila) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}
const POR_SU_CUENTA = ['Uno', 'Dos', 'Tres'], HEREDAN = ['Cuatro', 'Cinco'];

/** Una sola orden. Si no son exactamente esas, si alguna ya se aprueba a mano o si el estudio ya aprueba a mano, divide por cero y no cambia ninguna. */
const cambiar = (estudio: string, propio: boolean | null, nombres = POR_SU_CUENTA, sql: Sql = db) => sql`
  with cambio as (
    update public.tipos_clase t set requiere_aprobacion = ${propio}::boolean from public.studios s
     where s.id = ${estudio} and not s.requiere_aprobacion and t.studio_id = s.id and t.nombre = any(${nombres}::text[])
       and t.requiere_aprobacion is not true and t.archivado_en is null
    returning t.nombre)
  select string_agg(nombre, ', ' order by nombre) as cuales, 1 / (count(*) = ${nombres.length}::int and count(distinct nombre) = ${nombres.length}::int)::int as todas from cambio`;

/** Poner «aprobar cada reserva a mano» en todo el estudio. Una sola orden: si alguna actividad que se puede reservar no lo hereda, o no son las que se revisaron (su huella), falla diciendo por qué y no cambia nada. */
const poner = (estudio: string, huella: string, sql: Sql = db) => sql`
  with estudio as (
    select s.id, s.requiere_aprobacion as antes, to_jsonb(s) - 'requiere_aprobacion' as resto from public.studios s where s.id = ${estudio} for no key update),
  actividades as (
    select t.id, t.nombre, t.requiere_aprobacion as propio, t.archivado_en, (to_jsonb(t) - 'requiere_aprobacion')::text as resto
      from public.tipos_clase t join estudio e on t.studio_id = e.id for share of t),
  huella as (select md5(coalesce(string_agg(resto, '|' order by id), '')) as es from actividades),
  por_su_cuenta as (
    select string_agg(a.nombre, ', ' order by a.nombre) as cuales from actividades a
     where a.propio is not null and (a.archivado_en is null or exists (
       select 1 from public.sesiones c where c.tipo_clase_id = a.id and c.inicio > now() and not coalesce(c.cancelada, false)))),
  motivo as (
    select case when not exists (select 1 from estudio) then 'ese estudio no existe'
                when p.cuales is not null then 'no heredan del estudio: ' || p.cuales
                when h.es <> ${huella} then 'las actividades no son las que se revisaron, su huella ahora es ' || h.es end as no
      from por_su_cuenta p, huella h),
  cambio as (
    update public.studios s set requiere_aprobacion = true from estudio e, motivo m where s.id = e.id and m.no is null
    returning e.antes, s.requiere_aprobacion as ahora, to_jsonb(s) - 'requiere_aprobacion' = e.resto as solo_eso)
  select c.antes, c.ahora, h.es as huella,
         case when c.solo_eso then 1 else ('NO SE HA CAMBIADO NADA: ' || coalesce(m.no, 'cambiaba algo más del estudio'))::int end as hecho
    from motivo m cross join huella h left join cambio c on true`;

/** Quitarlo. Falla, diciendo por qué, si no hay ninguna tarifa encendida o si con eso algo se reservaría sin plan. La clase de prueba no cuenta: con ella sola la app no pide plan (`hayAlgoQueContratar`). */
const quitar = (estudio: string, huella: string, sql: Sql = db) => sql`
  with estudio as (
    select s.id, s.requiere_aprobacion as antes, to_jsonb(s) - 'requiere_aprobacion' as resto from public.studios s where s.id = ${estudio} for no key update),
  actividades as (
    select t.id, t.nombre, t.archivado_en, (to_jsonb(t) - 'requiere_aprobacion')::text as resto
      from public.tipos_clase t join estudio e on t.studio_id = e.id for share of t),
  huella as (select md5(coalesce(string_agg(resto, '|' order by id), '')) as es from actividades),
  encendidas as (select p.nombre from public.planes_tarifa p join estudio e on p.studio_id = e.id where p.activo is true and not p.es_prueba for share of p),
  sin_plan as (
    select string_agg(x.nombre, ', ' order by x.nombre) as cuales
      from (select id, nombre from actividades where archivado_en is null
            union select c.tipo_clase_id, coalesce(a.nombre, 'las clases sin actividad')
              from public.sesiones c join estudio e on c.studio_id = e.id left join actividades a on a.id = c.tipo_clase_id
             where c.inicio > now() and not coalesce(c.cancelada, false)) x, estudio e
     where not public.reserva_exige_plan(e.id, x.id)),
  motivo as (
    select case when not exists (select 1 from estudio) then 'ese estudio no existe'
                when not exists (select 1 from encendidas) then 'no hay ninguna tarifa encendida (la clase de prueba no cuenta)'
                when p.cuales is not null then 'se reservarían sin plan: ' || p.cuales
                when (select resto->>'reserva_exigir_plan' from estudio) = 'false' then 'el estudio no pide plan para reservar'
                when h.es <> ${huella} then 'las actividades no son las que se revisaron, su huella ahora es ' || h.es end as no
      from sin_plan p, huella h),
  cambio as (
    update public.studios s set requiere_aprobacion = false from estudio e, motivo m where s.id = e.id and m.no is null
    returning e.antes, s.requiere_aprobacion as ahora, to_jsonb(s) - 'requiere_aprobacion' = e.resto as solo_eso)
  select c.antes, c.ahora, h.es as huella, (select string_agg(nombre, ', ' order by nombre) from encendidas) as encendidas,
         case when c.solo_eso then 1 else ('NO SE HA CAMBIADO NADA: ' || coalesce(m.no, 'cambiaba algo más del estudio'))::int end as hecho
    from motivo m cross join huella h left join cambio c on true`;
/** La huella de las actividades: todas, enteras menos ese ajuste. */
const huellaDe = async (estudio: string, sql: Sql = db) => (await sql`
  select md5(coalesce(string_agg((to_jsonb(t) - 'requiere_aprobacion')::text, '|' order by t.id), '')) as es from public.tipos_clase t where studio_id = ${estudio}`)[0].es as string;

/** Todas las actividades del estudio, enteras. */
const foto = async (estudio: string) => (await db`select to_jsonb(t) as fila from public.tipos_clase t where studio_id = ${estudio} order by id`).map((f) => f.fila as Fila);

const conDosEstudios = async (prueba: (e: string, otro: string) => Promise<void>) => {
  const dos = [await crearStudioConPropietaria(admin), await crearStudioConPropietaria(admin)];
  try {
    for (const { studioId } of dos) {
      const { error } = await admin.from('tipos_clase').insert([...POR_SU_CUENTA, ...HEREDAN].map((nombre) => ({
        id: `${studioId}-${nombre}`, studio_id: studioId, nombre, requiere_aprobacion: POR_SU_CUENTA.includes(nombre) ? false : null,
      })));
      assert.ok(!error, error?.message);
    }
    await prueba(dos[0].studioId, dos[1].studioId);
  } finally { await limpiarFixtures(admin, dos); }
};

test('heredar y volver atrás, dos veces cada uno: solo cambia ese ajuste, en esas actividades y en ese estudio', async () => {
  await conDosEstudios(async (e, otro) => {
    const antes = await foto(e), ajeno = await foto(otro), heredando = antes.map((f) => ({ ...f, requiere_aprobacion: null }));
    const todas = [{ cuales: [...POR_SU_CUENTA].sort().join(', '), todas: 1 }];
    for (let vez = 0; vez < 2; vez++) assert.deepEqual([...(await cambiar(e, null))], todas);
    assert.deepEqual(await foto(e), heredando);

    await db`update public.studios set requiere_aprobacion = true where id = ${e}`;
    await assert.rejects(cambiar(e, false), /division by zero/, 'aprobando a mano, no se vuelve atrás');
    assert.deepEqual(await foto(e), heredando);
    await db`update public.studios set requiere_aprobacion = false where id = ${e}`;

    for (let vez = 0; vez < 2; vez++) assert.deepEqual([...(await cambiar(e, false))], todas);
    assert.deepEqual(await foto(e), antes, 'queda como estaba');
    assert.deepEqual(await foto(otro), ajeno, 'el otro estudio, con los mismos nombres, no cambia');
  });
});

test('si algo no está como se espera, no cambia ninguna', async () => {
  await conDosEstudios(async (e) => {
    const dos = `${e}-Dos`, cinco = `${e}-Cinco`;
    const casos: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ['el estudio ya aprueba a mano', async () => db`update public.studios set requiere_aprobacion = true where id = ${e}`, async () => db`update public.studios set requiere_aprobacion = false where id = ${e}`],
      ['una con otro nombre', async () => db`update public.tipos_clase set nombre = 'Otro' where id = ${dos}`, async () => db`update public.tipos_clase set nombre = 'Dos' where id = ${dos}`],
      ['una que ya se aprueba a mano', async () => db`update public.tipos_clase set requiere_aprobacion = true where id = ${dos}`, async () => db`update public.tipos_clase set requiere_aprobacion = false where id = ${dos}`],
      ['una archivada', async () => db`update public.tipos_clase set archivado_en = now() where id = ${dos}`, async () => db`update public.tipos_clase set archivado_en = null where id = ${dos}`],
      ['una de más con el mismo nombre', async () => db`update public.tipos_clase set nombre = 'Dos' where id = ${cinco}`, async () => db`update public.tipos_clase set nombre = 'Cinco' where id = ${cinco}`],
      ['tres, pero con un nombre repetido', async () => db`update public.tipos_clase set nombre = 'Uno' where id = ${dos}`, async () => db`update public.tipos_clase set nombre = 'Dos' where id = ${dos}`],
    ];
    const bien = await foto(e);
    for (const [que, poner, quitar] of casos) {
      await poner();
      const antes = await foto(e);
      for (const propio of [null, false]) await assert.rejects(cambiar(e, propio), /division by zero/, que);
      assert.deepEqual(await foto(e), antes, que);
      await quitar();
    }
    assert.deepEqual(await foto(e), bien);
    await assert.rejects(cambiar('no-existe', null), /division by zero/);
  });
});

/** Todo lo del estudio: cada tabla que lleva `studio_id`, entera, y su propia fila. */
async function todo(sql: Sql, estudio: string): Promise<Record<string, Fila[]>> {
  const tablas = await sql`select c.table_name as t from information_schema.columns c join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'studio_id' and b.table_type = 'BASE TABLE' order by 1`;
  const partes = tablas.map(({ t }) => `select '${t}' as tabla, coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]'::jsonb) as filas from public."${t}" x where x.studio_id::text = $1`);
  const filas = await sql.unsafe([...partes, `select 'studios', jsonb_agg(to_jsonb(x)) from public.studios x where x.id::text = $1`].join(' union all '), [estudio]);
  return Object.fromEntries(filas.map((f) => [f.tabla as string, f.filas as Fila[]]));
}

test('con reservas, pagos y tarifas en marcha: heredar, aprobar a mano y volver atrás no cambian nada más en todo el estudio', async () => {
  await conDosEstudios(async (e) => {
    const plan = id('plan'), sus = id('sus'), sesion = id('ses'), hoy = dentroDe(0).slice(0, 10), tipo_clase_id = `${e}-Uno`;
    const [dentro, espera, pendiente] = [await crearSocia(admin, e), await crearSocia(admin, e), await crearSocia(admin, e)];
    await meter('planes_tarifa', { id: plan, studio_id: e, nombre: 'Bono', precio: 40, tipo: 'BONO', sesiones: 4 });
    await meter('plan_tipos_clase', { studio_id: e, plan_id: plan, tipo_clase_id });
    await meter('suscripciones', { id: sus, studio_id: e, socio_id: dentro, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy, sesiones_restantes: 3 });
    await meter('recibos', { id: id('rec'), studio_id: e, socio_id: dentro, suscripcion_id: sus, concepto: 'Compra', importe: 40, estado: 'COBRADO', fecha_vencimiento: hoy, fecha_cobro: hoy });
    await meter('sesiones', { id: sesion, studio_id: e, tipo_clase_id, aforo_maximo: 1, inicio: dentroDe(3 * DIA), fin: dentroDe(3 * DIA + 50) });
    const reserva = (socio_id: string, mas: Fila) => meter('reservas', { id: id('res'), studio_id: e, sesion_id: sesion, socio_id, ...mas });
    await reserva(dentro, { estado: 'CONFIRMADA' });
    await reserva(espera, { estado: 'LISTA_ESPERA', posicion_espera: 1, oferta_expira_en: dentroDe(30) });
    await reserva(pendiente, { estado: 'PENDIENTE_APROBACION' });
    const pago = (socio_id: string, mas: Fila) => meter('pagos_clase', {
      id: id('pc'), studio_id: e, pagador: `socio:${socio_id}`, socio_id, sesion_id: sesion, plan_id: plan, importe_centimos: 1500, plaza_comprobada_en: dentroDe(-3), ...mas,
    });
    await pago(espera, { estado: 'ABIERTO' });
    await pago(pendiente, { estado: 'PAGADO', pagado_en: dentroDe(-2) });

    // Todo en una transacción que ve la base quieta: lo que cambie, lo ha cambiado esto y no otra prueba.
    await db.begin('isolation level repeatable read', async (transaccion) => {
      const sql = transaccion as unknown as Sql, foto = () => todo(sql, e);
      const cambian = (a: Record<string, Fila[]>, b: Record<string, Fila[]>) => Object.keys(a).filter((tabla) => !isDeepStrictEqual(a[tabla], b[tabla]));
      const sin = (filas: Fila[]) => filas.map((f) => ({ ...f, requiere_aprobacion: 'da igual' }));
      const antes = await foto();
      for (const tabla of ['reservas', 'pagos_clase', 'recibos', 'suscripciones', 'planes_tarifa', 'plan_tipos_clase', 'sesiones', 'studios']) assert.ok(antes[tabla]?.length, `la foto trae ${tabla}`);

      await cambiar(e, null, POR_SU_CUENTA, sql);
      const heredan = await foto();
      assert.deepEqual(cambian(antes, heredan), ['tipos_clase']);
      assert.deepEqual(sin(heredan.tipos_clase), sin(antes.tipos_clase));
      assert.ok(heredan.tipos_clase.every((f) => f.requiere_aprobacion === null));

      const huella = await huellaDe(e, sql);
      assert.deepEqual([...(await poner(e, huella, sql))], [{ antes: false, ahora: true, huella, hecho: 1 }]);
      const aMano = await foto();
      assert.deepEqual(cambian(heredan, aMano), ['studios'], 'aprobar a mano es para lo que llegue después: lo que ya hay se queda igual');
      assert.deepEqual(sin(aMano.studios), sin(heredan.studios));

      assert.deepEqual([...(await quitar(e, huella, sql))], [{ antes: true, ahora: false, huella, encendidas: 'Bono', hecho: 1 }]);
      assert.deepEqual(cambian(heredan, await foto()), []);
      await cambiar(e, false, POR_SU_CUENTA, sql);
      assert.deepEqual(cambian(antes, await foto()), [], 'queda todo como estaba');
    });
  });
});

const aprueba = async (estudio: string) => (await db`select requiere_aprobacion as si from public.studios where id = ${estudio}`)[0].si as boolean;
/** Se niega por eso, y todo sigue como estaba. */
async function seNiega(estudio: string, orden: () => Promise<unknown>, porque: RegExp) {
  const antes = [await aprueba(estudio), await foto(estudio)];
  await assert.rejects(orden(), porque);
  assert.deepEqual([await aprueba(estudio), await foto(estudio)], antes);
}

test('aprobar a mano no se pone si alguna actividad que se puede reservar no lo hereda, o si no son las que se revisaron', async () => {
  await conDosEstudios(async (e, otro) => {
    const huella = await huellaDe(e), cuatro = `${e}-Cuatro`;
    await seNiega(e, () => poner(e, huella), /NO SE HA CAMBIADO NADA: no heredan del estudio: Dos, Tres, Uno"/);
    await cambiar(e, null);
    await db`update public.tipos_clase set requiere_aprobacion = true where id = ${cuatro}`;
    await seNiega(e, () => poner(e, huella), /no heredan del estudio: Cuatro"/);

    // Archivada ya no se reserva y no estorba, salvo que le queden clases.
    await meter('sesiones', { id: id('ses'), studio_id: e, tipo_clase_id: cuatro, aforo_maximo: 1, inicio: dentroDe(DIA), fin: dentroDe(DIA + 50) });
    await db`update public.tipos_clase set requiere_aprobacion = false, archivado_en = now() where id = ${cuatro}`;
    await seNiega(e, () => poner(e, huella), /no heredan del estudio: Cuatro"/);
    await db`update public.sesiones set cancelada = true where studio_id = ${e}`;
    const nueva = await huellaDe(e);
    assert.notEqual(nueva, huella);
    await seNiega(e, () => poner(e, huella), new RegExp(`no son las que se revisaron, su huella ahora es ${nueva}"`));

    for (const antes of [false, true]) assert.deepEqual([...(await poner(e, nueva))], [{ antes, ahora: true, huella: nueva, hecho: 1 }]);
    assert.deepEqual([await aprueba(e), await aprueba(otro)], [true, false]);
    await seNiega(otro, () => poner(id('no'), nueva), /ese estudio no existe"/);
  });
});

test('aprobar a mano no se quita sin ninguna tarifa encendida, ni si algo se reservaría sin plan', async () => {
  await conDosEstudios(async (e, otro) => {
    const huella = await huellaDe(e), plan = id('plan'), cinco = `${e}-Cinco`, suelta = { precio: 20, tipo: 'PUNTUAL', sesiones: 1 };
    await cambiar(e, null);
    await poner(e, huella);
    await seNiega(e, () => quitar(e, huella), /NO SE HA CAMBIADO NADA: no hay ninguna tarifa encendida /);
    await meter('planes_tarifa', { id: plan, studio_id: e, nombre: 'Suelta', activo: false, ...suelta });
    await meter('planes_tarifa', { id: id('plan'), studio_id: otro, nombre: 'De otro', activo: true, ...suelta });
    await meter('planes_tarifa', { id: id('plan'), studio_id: e, nombre: 'De prueba', activo: true, es_prueba: true, validez_dias: 30, ...suelta });
    await seNiega(e, () => quitar(e, huella), /no hay ninguna tarifa encendida /);
    await db`update public.planes_tarifa set activo = true where id = ${plan}`;

    await db`update public.tipos_clase set reserva_exigir_plan = false where id = ${cinco}`;
    await seNiega(e, () => quitar(e, huella), /se reservarían sin plan: Cinco"/);
    await db`update public.tipos_clase set reserva_exigir_plan = null where id = ${cinco}`;
    // Una clase sin actividad hace lo que diga el estudio, y una actividad que se cree después, también.
    await db`update public.tipos_clase set reserva_exigir_plan = true where studio_id = ${e}`;
    await db`update public.studios set reserva_exigir_plan = false where id = ${e}`;
    await seNiega(e, () => quitar(e, huella), /el estudio no pide plan para reservar"/);
    await meter('sesiones', { id: id('ses'), studio_id: e, aforo_maximo: 1, inicio: dentroDe(DIA), fin: dentroDe(DIA + 50) });
    await seNiega(e, () => quitar(e, huella), /se reservarían sin plan: las clases sin actividad"/);
    await db`update public.studios set reserva_exigir_plan = true where id = ${e}`;
    await db`update public.tipos_clase set reserva_exigir_plan = null where studio_id = ${e}`;
    await seNiega(e, () => quitar(e, 'otra'), new RegExp(`no son las que se revisaron, su huella ahora es ${huella}"`));

    for (const antes of [true, false]) assert.deepEqual([...(await quitar(e, huella))], [{ antes, ahora: false, huella, encendidas: 'Suelta', hecho: 1 }]);
    await seNiega(e, () => quitar(id('no'), huella), /ese estudio no existe"/);
  });
});

for (const [que, orden, aLaVez, porque] of [
  ['quitarlo mientras se apaga la última tarifa', quitar, (t: Sql, e: string) => t`update public.planes_tarifa set activo = false where studio_id = ${e}`, /no hay ninguna tarifa encendida /],
  ['quitarlo mientras el estudio deja de pedir plan', quitar, (t: Sql, e: string) => t`update public.studios set reserva_exigir_plan = false where id = ${e}`, /el estudio no pide plan para reservar"/],
  ['ponerlo mientras una actividad deja de heredarlo', poner, (t: Sql, e: string) => t`update public.tipos_clase set requiere_aprobacion = false where id = ${`${e}-Uno`}`, /no heredan del estudio: Uno"/],
] as const) test(`aprobar a mano, a la vez que otro cambio: ${que} espera a que acabe y se niega`, async () => {
  const otra = sqlLocal();
  try {
    await conDosEstudios(async (e) => {
      const huella = await huellaDe(e);
      await meter('planes_tarifa', { id: id('plan'), studio_id: e, nombre: 'Suelta', precio: 20, tipo: 'PUNTUAL', sesiones: 1, activo: true });
      await cambiar(e, null);
      if (orden === quitar) await poner(e, huella);
      let intento: Promise<string> = Promise.resolve('sin lanzar');
      await otra.begin(async (transaccion) => {
        const t = transaccion as unknown as Sql;
        await aLaVez(t, e);
        intento = orden(e, huella).then(() => 'lo ha cambiado', (error: Error) => error.message);
        for (let vez = 0; ; vez++) {
          if ((await t`select 1 from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))`).length) break;
          assert.ok(vez < 100, 'tenía que esperar al otro cambio');
          await new Promise((seguir) => setTimeout(seguir, 50));
        }
      });
      assert.match(await intento, porque);
      assert.equal(await aprueba(e), orden === quitar, 'sigue como estaba');
    });
  } finally { await otra.end(); }
});

/** Una clase de una plaza y dos personas con bono: reserva una, reserva otra y la primera cancela. En qué acaba cada una y qué le queda. */
async function recorrido(propio: boolean | null) {
  const studio = await crearStudioConPropietaria(admin), studio_id = studio.studioId;
  try {
    const { error } = await admin.from('studios').update({ requiere_aprobacion: false, reserva_exigir_plan: true, permite_lista_espera: true, lista_espera_plazo_aceptacion_minutos: 0 }).eq('id', studio_id);
    assert.ok(!error, error?.message);
    const tipo = id('tc'), sesion = id('ses'), plan = id('plan');
    await meter('tipos_clase', { id: tipo, studio_id, nombre: 'Actividad', requiere_aprobacion: propio });
    await meter('sesiones', { id: sesion, studio_id, tipo_clase_id: tipo, aforo_maximo: 1, inicio: dentroDe(3 * DIA), fin: dentroDe(3 * DIA + 50) });
    await meter('planes_tarifa', { id: plan, studio_id, nombre: 'Bono', precio: 20, tipo: 'BONO', sesiones: 2 });
    const socias = [await crearSocia(admin, studio_id), await crearSocia(admin, studio_id)];
    for (const socio_id of socias) await meter('suscripciones', { id: id('sus'), studio_id, socio_id, plan_id: plan, estado: 'ACTIVA', fecha_inicio: dentroDe(-DIA).slice(0, 10), sesiones_restantes: 2 });
    const como = async () => {
      const [r, s] = [await admin.from('reservas').select('socio_id, estado, posicion_espera').eq('studio_id', studio_id), await admin.from('suscripciones').select('socio_id, sesiones_restantes').eq('studio_id', studio_id)];
      assert.ok(!r.error && !s.error, r.error?.message ?? s.error?.message);
      return socias.map((socia) => {
        const suya = r.data!.find((x) => x.socio_id === socia);
        return [suya?.estado ?? null, suya?.posicion_espera ?? null, s.data!.find((x) => x.socio_id === socia)!.sesiones_restantes];
      });
    };
    const pasos: unknown[] = [];
    let primera = '';
    for (const socioId of socias) {
      const r = await servidor.crearReservaPublica({ studioId: studio_id, sesionId: sesion, socioId, authUserId: null, avisar: false });
      assert.ok('ok' in r, JSON.stringify(r));
      primera ||= r.reservaId;
      pasos.push(r.estado, await como());
    }
    const { error: alCancelar } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: studio_id, p_reserva_id: primera, p_socio_id: null, p_omitir_penalizacion: true });
    assert.ok(!alCancelar, alCancelar?.message);
    pasos.push(await como());
    return pasos;
  } finally { await limpiarFixtures(admin, [studio]); }
}

test('si el estudio confirma solo, heredar decide lo mismo que «se confirman solas»: quién entra, quién espera, quién sube y qué gasta', async () => {
  const porSuCuenta = await recorrido(false), hereda = await recorrido(null);
  assert.deepEqual([porSuCuenta[0], porSuCuenta[2]], ['CONFIRMADA', 'LISTA_ESPERA']);
  assert.deepEqual((porSuCuenta[4] as unknown[][]).map((x) => x[0]), ['CANCELADA', 'CONFIRMADA'], 'sube sola');
  assert.deepEqual(hereda, porSuCuenta);
});
