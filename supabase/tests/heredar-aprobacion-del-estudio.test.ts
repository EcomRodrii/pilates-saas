// Hacer que varias actividades hereden del estudio «¿apruebas tú cada reserva?», y volver atrás: o todas o ninguna, y sin tocar nada más.
// Contra una base de datos real, con las migraciones aplicadas. Datos inventados y sin red.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal(), db = sqlLocal();
after(() => db.end());

type Fila = Record<string, unknown>;
const POR_SU_CUENTA = ['Uno', 'Dos', 'Tres'], HEREDAN = ['Cuatro', 'Cinco'];

/** Una sola orden. Si no son exactamente esas, si alguna ya se aprueba a mano o si el estudio ya aprueba a mano, divide por cero y no cambia ninguna. */
const cambiar = (estudio: string, propio: boolean | null, nombres = POR_SU_CUENTA) => db`
  with cambio as (
    update public.tipos_clase t set requiere_aprobacion = ${propio}::boolean from public.studios s
     where s.id = ${estudio} and not s.requiere_aprobacion and t.studio_id = s.id and t.nombre = any(${nombres}::text[])
       and t.requiere_aprobacion is not true and t.archivado_en is null
    returning t.nombre)
  select 1 / (count(*) = ${nombres.length}::int and count(distinct nombre) = ${nombres.length}::int)::int as todas from cambio`;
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
    for (let vez = 0; vez < 2; vez++) assert.equal((await cambiar(e, null))[0].todas, 1);
    assert.deepEqual(await foto(e), heredando);

    await db`update public.studios set requiere_aprobacion = true where id = ${e}`;
    await assert.rejects(cambiar(e, false), /division by zero/, 'aprobando a mano, no se vuelve atrás');
    assert.deepEqual(await foto(e), heredando);
    await db`update public.studios set requiere_aprobacion = false where id = ${e}`;

    for (let vez = 0; vez < 2; vez++) assert.equal((await cambiar(e, false))[0].todas, 1);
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
