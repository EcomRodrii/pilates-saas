// Usuarios y permisos (migración 20261222160000): quitar/devolver acceso, la ficha de la cuenta propietaria
// y la transferencia de la propiedad. Con DOS estudios: nada de uno alcanza al otro.
//
// Contra Postgres de verdad (job `calidad-rls`), como el resto de supabase/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

async function conDosEstudios(fn: (a: StudioFixture, b: StudioFixture, equipo: InstructoraFixture[]) => Promise<void>) {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const equipo: InstructoraFixture[] = [];
  try {
    await fn(a, b, equipo);
  } finally {
    for (const p of equipo) await limpiarInstructora(admin, p);
    await limpiarFixtures(admin, [a, b]);
  }
}

async function alta(equipo: InstructoraFixture[], studioId: string, rol: 'INSTRUCTOR' | 'RECEPCION' | 'MANAGER') {
  const p = await crearInstructora(admin, studioId, rol);
  equipo.push(p);
  return p;
}

async function ficha(id: string) {
  const { data, error } = await admin.from('instructores')
    .select('rol, activo, auth_user_id, acceso_bloqueado, cuenta_bloqueada, da_clases').eq('id', id).single();
  assert.ok(!error, error?.message);
  return data as { rol: string; activo: boolean; auth_user_id: string | null; acceso_bloqueado: boolean; cuenta_bloqueada: string | null; da_clases: boolean };
}

const acceso = (studioId: string, instructorId: string, actorUid: string, actorRol: string, quitar: boolean) =>
  admin.rpc('usuarios_cambiar_acceso', { p_studio_id: studioId, p_instructor_id: instructorId, p_actor_uid: actorUid, p_actor_rol: actorRol, p_quitar: quitar });

const transferir = (studioId: string, instructorId: string, actorUid: string) =>
  admin.rpc('usuarios_transferir_propiedad', { p_studio_id: studioId, p_instructor_id: instructorId, p_actor_uid: actorUid });

test('las fichas que ya existen siguen igual: dan clases y no están bloqueadas', () => conDosEstudios(async (a, _b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  const f = await ficha(p.instructorId);
  assert.equal(f.da_clases, true);
  assert.equal(f.acceso_bloqueado, false);
  assert.equal(f.auth_user_id, p.authUserId);
}));

test('las dos funciones solo las ejecuta el servidor', () => conDosEstudios(async (a, _b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  const r1 = await a.comoPropietaria.rpc('usuarios_cambiar_acceso', { p_studio_id: a.studioId, p_instructor_id: p.instructorId, p_actor_uid: a.authUserId, p_actor_rol: 'PROPIETARIO', p_quitar: true });
  assert.equal(r1.error?.code, '42501');
  const r2 = await a.comoPropietaria.rpc('usuarios_transferir_propiedad', { p_studio_id: a.studioId, p_instructor_id: p.instructorId, p_actor_uid: a.authUserId });
  assert.equal(r2.error?.code, '42501');
  assert.equal((await ficha(p.instructorId)).auth_user_id, p.authUserId);
}));

test('quitar el acceso: la cuenta se queda fuera y no vuelve ni por otra ficha', () => conDosEstudios(async (a, b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');

  const ajeno = await acceso(b.studioId, p.instructorId, b.authUserId, 'PROPIETARIO', true);
  assert.match(ajeno.error?.message ?? '', /FICHA_NO_ENCONTRADA/);

  const r = await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', true);
  assert.ok(!r.error, r.error?.message);
  const f = await ficha(p.instructorId);
  assert.equal(f.auth_user_id, null);
  assert.equal(f.acceso_bloqueado, true);
  assert.equal(f.cuenta_bloqueada, p.authUserId);
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);

  const relink = await admin.from('instructores').update({ auth_user_id: p.authUserId }).eq('id', p.instructorId);
  assert.equal(relink.error?.code, '23514', 'ni el servidor vincula una ficha bloqueada');
  const otra = await admin.from('instructores').insert({ id: `${p.instructorId}-2`, studio_id: a.studioId, nombre: 'Otra', rol: 'RECEPCION', auth_user_id: p.authUserId });
  assert.equal(otra.error?.code, '23514');

  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', true);
  const deshacer = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.match(deshacer.error?.message ?? '', /SIN_PERMISO/, 'lo que quita la propietaria lo devuelve ella');

  const vuelta = await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', false);
  assert.ok(!vuelta.error, vuelta.error?.message);
  assert.equal((await ficha(p.instructorId)).cuenta_bloqueada, null);
}));

test('gerencia no quita a gerencia, y nadie toca el bloqueo desde el navegador', () => conDosEstudios(async (a, _b, equipo) => {
  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  const otra = await alta(equipo, a.studioId, 'MANAGER');
  const r = await acceso(a.studioId, otra.instructorId, gerencia.authUserId, 'MANAGER', true);
  assert.match(r.error?.message ?? '', /SIN_PERMISO/);
  await a.comoPropietaria.from('instructores').update({ acceso_bloqueado: false, cuenta_bloqueada: otra.authUserId }).eq('id', gerencia.instructorId);
  assert.equal((await ficha(gerencia.instructorId)).cuenta_bloqueada, null);
}));

test('otra ficha con rol de propietario no puede tocar la de la cuenta propietaria', () => conDosEstudios(async (a, _b, equipo) => {
  const suplente = await alta(equipo, a.studioId, 'MANAGER');
  const { error } = await admin.from('instructores').update({ rol: 'PROPIETARIO' }).eq('id', suplente.instructorId);
  assert.ok(!error, error?.message);
  const idDuena = `${suplente.instructorId}-duena`;
  const nueva = await admin.from('instructores').insert({ id: idDuena, studio_id: a.studioId, nombre: 'Titular', rol: 'PROPIETARIO', auth_user_id: a.authUserId });
  assert.ok(!nueva.error, nueva.error?.message);

  await suplente.comoInstructora.from('instructores').update({ rol: 'INSTRUCTOR' }).eq('id', idDuena);
  await suplente.comoInstructora.from('instructores').update({ activo: false }).eq('id', idDuena);
  const f = await ficha(idDuena);
  assert.equal(f.rol, 'PROPIETARIO');
  assert.equal(f.activo, true);

  const quitar = await acceso(a.studioId, idDuena, suplente.authUserId, 'PROPIETARIO', true);
  assert.match(quitar.error?.message ?? '', /ES_LA_PROPIETARIA/);
}));

test('transferir la propiedad: solo la dueña, solo a alguien de su estudio', () => conDosEstudios(async (a, b, equipo) => {
  const destino = await alta(equipo, a.studioId, 'MANAGER');
  const deB = await alta(equipo, b.studioId, 'MANAGER');

  const noEs = await transferir(a.studioId, destino.instructorId, destino.authUserId);
  assert.match(noEs.error?.message ?? '', /NO_ES_LA_PROPIETARIA/);
  const ajena = await transferir(a.studioId, deB.instructorId, a.authUserId);
  assert.match(ajena.error?.message ?? '', /FICHA_NO_ENCONTRADA/);

  const ok = await transferir(a.studioId, destino.instructorId, a.authUserId);
  assert.ok(!ok.error, ok.error?.message);
  const { data: estudios } = await admin.from('studios').select('id, owner_auth_user_id').in('id', [a.studioId, b.studioId]);
  const duena = new Map((estudios ?? []).map(s => [s.id, s.owner_auth_user_id]));
  assert.equal(duena.get(a.studioId), destino.authUserId);
  assert.equal(duena.get(b.studioId), b.authUserId, 'el otro estudio no se toca');
  assert.equal((await ficha(destino.instructorId)).rol, 'PROPIETARIO');
  assert.equal((await a.comoPropietaria.rpc('current_rol')).data, 'MANAGER', 'la anterior se queda como responsable');

  const repetir = await transferir(a.studioId, destino.instructorId, a.authUserId);
  assert.match(repetir.error?.message ?? '', /NO_ES_LA_PROPIETARIA/);
}));
