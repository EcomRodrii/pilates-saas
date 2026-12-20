// Reglas mínimas de clases y salas (migración 20261220120000), contra Postgres
// de verdad (job `calidad-rls`):
//
//  · una clase no termina a la vez ni antes de empezar, y tiene al menos 1 plaza;
//  · en una sala cabe al menos 1 persona;
//  · una clase CANCELADA queda fuera: cancelar una clase con datos malos funciona;
//  · las tres son NOT VALID: no revisan las filas que ya existían.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

/** Rechazo por CHECK (23514) de la restricción con ese nombre. */
function porRestriccion(nombre: string) {
  return (e: unknown) => {
    const err = e as { code?: string; constraint_name?: string; message?: string };
    assert.equal(err.code, '23514', `se esperaba 23514 y llegó ${err.code}: ${err.message}`);
    assert.equal(err.constraint_name, nombre);
    return true;
  };
}

async function sesion(studioId: string, p: { minutos?: number; aforo?: number; cancelada?: boolean } = {}) {
  const id = `ses-${crypto.randomUUID()}`;
  // Sin sala ni instructora: el anti-solape no entra y solo hablan estas reglas.
  await sql`insert into public.sesiones (id, studio_id, inicio, fin, aforo_maximo, cancelada)
    values (${id}, ${studioId}, now() + interval '1 day', now() + interval '1 day' + make_interval(mins => ${p.minutos ?? 50}),
            ${p.aforo ?? 8}, ${p.cancelada ?? false})`;
  return id;
}

test('una clase termina después de empezar y tiene al menos 1 plaza', async () => {
  const f: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    await sesion(f.studioId, { minutos: 50, aforo: 1 });
    await assert.rejects(sesion(f.studioId, { minutos: 0 }), porRestriccion('sesiones_fin_despues_de_inicio'));
    await assert.rejects(sesion(f.studioId, { minutos: -30 }), porRestriccion('sesiones_fin_despues_de_inicio'));
    await assert.rejects(sesion(f.studioId, { aforo: 0 }), porRestriccion('sesiones_aforo_minimo_uno'));

    // También al cambiar una clase que ya estaba bien.
    const id = await sesion(f.studioId);
    await assert.rejects(
      sql`update public.sesiones set aforo_maximo = 0 where id = ${id}`,
      porRestriccion('sesiones_aforo_minimo_uno'),
    );
    await assert.rejects(
      sql`update public.sesiones set fin = inicio where id = ${id}`,
      porRestriccion('sesiones_fin_despues_de_inicio'),
    );
  } finally {
    await limpiarFixtures(admin, [f]);
  }
});

test('una clase cancelada con datos malos se puede guardar, pero no reactivar así', async () => {
  const f: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    const id = await sesion(f.studioId, { aforo: 0, minutos: 0, cancelada: true });
    await sql`update public.sesiones set notas = 'cancelada por el estudio' where id = ${id}`;
    await assert.rejects(
      sql`update public.sesiones set cancelada = false where id = ${id}`,
      (e: unknown) => (e as { code?: string }).code === '23514',
    );
  } finally {
    await limpiarFixtures(admin, [f]);
  }
});

test('en una sala cabe al menos 1 persona', async () => {
  const f: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    const id = `sala-${crypto.randomUUID()}`;
    await sql`insert into public.salas (id, studio_id, nombre, capacidad) values (${id}, ${f.studioId}, 'Sala test', 1)`;
    await assert.rejects(
      sql`insert into public.salas (id, studio_id, nombre, capacidad) values (${`${id}-0`}, ${f.studioId}, 'Sala cero', 0)`,
      porRestriccion('salas_capacidad_minima_uno'),
    );
    await assert.rejects(
      sql`update public.salas set capacidad = 0 where id = ${id}`,
      porRestriccion('salas_capacidad_minima_uno'),
    );
  } finally {
    await limpiarFixtures(admin, [f]);
  }
});

test('las tres reglas son NOT VALID: no revisan las filas que ya existían', async () => {
  const filas = await sql<{ conname: string; convalidated: boolean }[]>`
    select conname, convalidated from pg_constraint
     where conname in ('sesiones_fin_despues_de_inicio', 'sesiones_aforo_minimo_uno', 'salas_capacidad_minima_uno')
     order by conname`;
  assert.deepEqual(filas.map(f => [f.conname, f.convalidated]), [
    ['salas_capacidad_minima_uno', false],
    ['sesiones_aforo_minimo_uno', false],
    ['sesiones_fin_despues_de_inicio', false],
  ]);
});
