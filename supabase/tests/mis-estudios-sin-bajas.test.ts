// `mis_estudios()` alimenta los selectores de sede del panel y de Manager. La baja de equipo solo pone
// `instructores.activo = false` y conserva la cuenta enlazada, y `current_studio_id()` ya la descarta: si la
// lista la ofrece, la pantalla dice «Ahora estás en X» y lo que se guarda cae en otro estudio.
//
// Contra Postgres de verdad (job `calidad-rls`), como el resto de supabase/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

/** Dos estudios ajenos entre sí y una persona con ficha en los dos: recepción en `a`, instructora en `b`. */
async function conFichaEnDosEstudios(
  fn: (ctx: { a: StudioFixture; b: StudioFixture; persona: InstructoraFixture }) => Promise<void>,
) {
  const estudios: StudioFixture[] = [];
  let persona: InstructoraFixture | null = null;
  try {
    const a = await crearStudioConPropietaria(admin);
    estudios.push(a);
    const b = await crearStudioConPropietaria(admin);
    estudios.push(b);
    persona = await crearInstructora(admin, a.studioId, 'RECEPCION');
    const { error } = await admin.from('instructores').insert({
      id: `${b.studioId}-doble`, studio_id: b.studioId, nombre: 'RLS Equipo', rol: 'INSTRUCTOR',
      auth_user_id: persona.authUserId, activo: true,
    });
    assert.ok(!error, error?.message);
    await fn({ a, b, persona });
  } finally {
    if (persona) await limpiarInstructora(admin, persona);
    await limpiarFixtures(admin, estudios);
  }
}

async function misEstudios(cliente: SupabaseClient): Promise<Record<string, string | null>> {
  const { data, error } = await cliente.rpc('mis_estudios');
  assert.ok(!error, error?.message);
  return Object.fromEntries((data as { id: string; rol: string | null }[]).map(e => [e.id, e.rol]));
}

/** Lo que hace el selector al pulsar una sede, y el estudio que resuelve después la base de datos. */
async function elegirSede(cliente: SupabaseClient, authUserId: string, studioId: string): Promise<string | null> {
  const { error } = await cliente.from('sesion_activa').upsert({ auth_user_id: authUserId, studio_id: studioId });
  assert.ok(!error, error?.message);
  const { data, error: errEstudio } = await cliente.rpc('current_studio_id');
  assert.ok(!errEstudio, errEstudio?.message);
  return data as string | null;
}

async function cambiarActivo(instructorId: string, activo: boolean | null) {
  const { data, error } = await admin.from('instructores')
    .update({ activo }).eq('id', instructorId).select('activo, auth_user_id').single();
  assert.ok(!error, error?.message);
  assert.equal(data!.activo, activo);
  assert.ok(data!.auth_user_id, 'la baja conserva la cuenta enlazada: sin eso el caso no prueba nada');
}

test('un estudio donde está de baja no se ofrece, y al reactivarla vuelve', () => conFichaEnDosEstudios(async ({ a, b, persona }) => {
  const yo = persona.comoInstructora;
  assert.deepEqual(await misEstudios(yo), { [a.studioId]: 'RECEPCION', [b.studioId]: 'INSTRUCTOR' });

  await cambiarActivo(persona.instructorId, false);
  assert.equal(await elegirSede(yo, persona.authUserId, a.studioId), b.studioId, 'la base de datos no la deja entrar en el de baja');
  assert.deepEqual(await misEstudios(yo), { [b.studioId]: 'INSTRUCTOR' });

  await cambiarActivo(persona.instructorId, true);
  assert.deepEqual(await misEstudios(yo), { [a.studioId]: 'RECEPCION', [b.studioId]: 'INSTRUCTOR' });
}));

test('`activo` nulo cuenta como activa: se ofrece y se puede elegir', () => conFichaEnDosEstudios(async ({ a, b, persona }) => {
  await cambiarActivo(persona.instructorId, null);
  assert.deepEqual(await misEstudios(persona.comoInstructora), { [a.studioId]: 'RECEPCION', [b.studioId]: 'INSTRUCTOR' });
  assert.equal(await elegirSede(persona.comoInstructora, persona.authUserId, a.studioId), a.studioId);
}));

test('la propietaria con ficha de baja en su propio estudio lo conserva', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.from('instructores').insert({
      id: `${estudio.studioId}-titular`, studio_id: estudio.studioId, nombre: 'Titular', rol: 'INSTRUCTOR',
      auth_user_id: estudio.authUserId, activo: false,
    });
    assert.ok(!error, error?.message);
    assert.deepEqual(await misEstudios(estudio.comoPropietaria), { [estudio.studioId]: 'PROPIETARIO' });
    assert.equal(await elegirSede(estudio.comoPropietaria, estudio.authUserId, estudio.studioId), estudio.studioId);
  } finally {
    await limpiarFixtures(admin, [estudio]);
  }
});

test('quien solo tiene fichas de baja no recibe ningún estudio', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  let persona: InstructoraFixture | null = null;
  try {
    persona = await crearInstructora(admin, estudio.studioId, 'MANAGER');
    await cambiarActivo(persona.instructorId, false);
    assert.deepEqual(await misEstudios(persona.comoInstructora), {});
  } finally {
    if (persona) await limpiarInstructora(admin, persona);
    await limpiarFixtures(admin, [estudio]);
  }
});
