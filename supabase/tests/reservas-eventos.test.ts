import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, crearSesion, limpiarFixtures, sqlLocal,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();

async function borrarEventosFixture(reservaIds: string[]) {
  // El historial deliberadamente no tiene FK/cascade y es inmutable en runtime.
  // La limpieza usa solo el Postgres efímero de CI, fuera de la transacción del test.
  await sql`set session_replication_role = 'replica'`;
  for (const reservaId of reservaIds) {
    await sql`delete from public.reservas_eventos where reserva_id = ${reservaId}`;
  }
  await sql`set session_replication_role = 'origin'`;
}

test('reserva y asistencia dejan actor y antes/después; el historial no se puede reescribir', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  const otroEstudio = await crearStudioConPropietaria(admin);
  const reservaId = `reserva-evento-${randomUUID()}`;
  try {
    const socioId = await crearSocia(admin, estudio.studioId);
    const sesionId = await crearSesion(admin, estudio.studioId);
    const { error: alta } = await admin.from('reservas').insert({
      id: reservaId, studio_id: estudio.studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA',
    });
    assert.ok(!alta, `no se pudo crear la reserva de fixture: ${alta?.message}`);

    const checkIn = new Date().toISOString();
    const { error: marca } = await estudio.comoPropietaria.from('reservas')
      .update({ estado: 'ASISTIDA', check_in_en: checkIn }).eq('id', reservaId);
    assert.ok(!marca, `la propietaria no pudo marcar asistencia: ${marca?.message}`);

    const { data: eventos, error: lectura } = await estudio.comoPropietaria.from('reservas_eventos')
      .select('id, reserva_id, socio_id, sesion_id, operacion, actor_uid, actor_tipo, actor_rol, origen, antes, despues')
      .eq('reserva_id', reservaId).order('id', { ascending: true });
    assert.ok(!lectura, `no se pudo leer el historial propio: ${lectura?.message}`);
    assert.equal(eventos?.length, 2, 'debe constar el alta inicial y el cambio de asistencia');
    assert.deepEqual(
      { operacion: eventos?.[0].operacion, actor: eventos?.[0].actor_tipo, estado: (eventos?.[0].despues as Record<string, unknown>).estado },
      { operacion: 'INSERT', actor: 'SISTEMA', estado: 'CONFIRMADA' },
    );
    assert.deepEqual(
      {
        actor: eventos?.[1].actor_tipo, actorUid: eventos?.[1].actor_uid, actorRol: eventos?.[1].actor_rol,
        origen: eventos?.[1].origen,
        antes: eventos?.[1].antes,
        despues: {
          ...(eventos?.[1].despues as Record<string, unknown>),
          check_in_en: new Date(String((eventos?.[1].despues as Record<string, unknown> | null)?.check_in_en)).toISOString(),
        },
      },
      {
        actor: 'STAFF', actorUid: estudio.authUserId, actorRol: 'PROPIETARIO', origen: 'PANEL',
        antes: { estado: 'CONFIRMADA', check_in_en: null, spot_id: null, posicion_espera: null },
        despues: { estado: 'ASISTIDA', check_in_en: checkIn, spot_id: null, posicion_espera: null },
      },
    );

    const lecturaCruzada = await otroEstudio.comoPropietaria.from('reservas_eventos')
      .select('id').eq('reserva_id', reservaId);
    assert.equal(lecturaCruzada.data?.length ?? 0, 0, 'otra sede no debe ver el historial');

    const intentoCliente = await estudio.comoPropietaria.from('reservas_eventos')
      .update({ actor_rol: 'MANAGER' }).eq('reserva_id', reservaId);
    assert.ok(intentoCliente.error, 'authenticated no debe poder editar el libro');
    await assert.rejects(
      sql`update public.reservas_eventos set actor_rol = 'MANAGER' where reserva_id = ${reservaId}`,
      /reservas_eventos es inmutable/,
    );
    await assert.rejects(
      sql`delete from public.reservas_eventos where reserva_id = ${reservaId}`,
      /reservas_eventos es inmutable/,
    );
  } finally {
    await borrarEventosFixture([reservaId]);
    await limpiarFixtures(admin, [estudio, otroEstudio]);
  }
});

test('reservas_eventos: propietario, manager y recepción ven su estudio; instructor solo sus sesiones; socia y otro tenant no ven', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  const otroEstudio = await crearStudioConPropietaria(admin);
  const manager = await crearInstructora(admin, estudio.studioId, 'MANAGER');
  const recepcion = await crearInstructora(admin, estudio.studioId, 'RECEPCION');
  const instructoraA = await crearInstructora(admin, estudio.studioId, 'INSTRUCTOR');
  const instructoraB = await crearInstructora(admin, estudio.studioId, 'INSTRUCTOR');
  const sociaAuth = await admin.auth.admin.createUser({
    email: `socia-eventos-${randomUUID()}@rls-test.invalid`, password: 'rls-test-password-1234', email_confirm: true,
  });
  assert.ok(sociaAuth.data.user, sociaAuth.error?.message);
  const sociaId = await crearSocia(admin, estudio.studioId);
  const { error: vincularSocia } = await admin.from('socios').update({ auth_user_id: sociaAuth.data.user.id }).eq('id', sociaId);
  assert.ok(!vincularSocia, vincularSocia?.message);
  const comoSocia = createClient(process.env.SUPABASE_LOCAL_URL!, process.env.SUPABASE_LOCAL_ANON_KEY!, { auth: { persistSession: false } });
  const loginSocia = await comoSocia.auth.signInWithPassword({ email: sociaAuth.data.user.email!, password: 'rls-test-password-1234' });
  assert.ok(!loginSocia.error, loginSocia.error?.message);

  const sesionA = await crearSesion(admin, estudio.studioId, { instructorId: instructoraA.instructorId });
  const sesionB = await crearSesion(admin, estudio.studioId, { instructorId: instructoraB.instructorId });
  const reservaA = `reserva-evento-a-${randomUUID()}`;
  const reservaB = `reserva-evento-b-${randomUUID()}`;
  try {
    for (const [reservaId, sesionId] of [[reservaA, sesionA], [reservaB, sesionB]]) {
      const { error } = await admin.from('reservas').insert({
        id: reservaId, studio_id: estudio.studioId, sesion_id: sesionId, socio_id: sociaId, estado: 'CONFIRMADA',
      });
      assert.ok(!error, error?.message);
    }

    for (const cliente of [estudio.comoPropietaria, manager.comoInstructora, recepcion.comoInstructora]) {
      const { data, error } = await cliente.from('reservas_eventos').select('reserva_id').in('reserva_id', [reservaA, reservaB]);
      assert.ok(!error, error?.message);
      assert.deepEqual(new Set(data?.map(f => f.reserva_id)), new Set([reservaA, reservaB]));
    }

    const soloA = await instructoraA.comoInstructora.from('reservas_eventos').select('reserva_id').in('reserva_id', [reservaA, reservaB]);
    assert.ok(!soloA.error, soloA.error?.message);
    assert.deepEqual(soloA.data?.map(f => f.reserva_id), [reservaA], 'instructora solo ve clases que imparte');
    const soloB = await instructoraB.comoInstructora.from('reservas_eventos').select('reserva_id').in('reserva_id', [reservaA, reservaB]);
    assert.ok(!soloB.error, soloB.error?.message);
    assert.deepEqual(soloB.data?.map(f => f.reserva_id), [reservaB]);

    const comoOtroTenant = await otroEstudio.comoPropietaria.from('reservas_eventos').select('reserva_id').in('reserva_id', [reservaA, reservaB]);
    assert.ok(!comoOtroTenant.error, comoOtroTenant.error?.message);
    assert.deepEqual(comoOtroTenant.data, [], 'otro estudio no puede leer ni eventos conocidos por id');
    const comoSociaRes = await comoSocia.from('reservas_eventos').select('reserva_id').in('reserva_id', [reservaA, reservaB]);
    assert.ok(!comoSociaRes.error, comoSociaRes.error?.message);
    assert.deepEqual(comoSociaRes.data, [], 'el rol SOCIA no tiene lectura del libro interno');
  } finally {
    await borrarEventosFixture([reservaA, reservaB]);
    await limpiarFixtures(admin, [estudio, otroEstudio]);
    for (const equipo of [manager, recepcion, instructoraA, instructoraB]) {
      await admin.auth.admin.deleteUser(equipo.authUserId).catch(() => {});
    }
    await admin.auth.admin.deleteUser(sociaAuth.data.user.id).catch(() => {});
  }
});

test('reservas_eventos: doble factor insuficiente bloquea lectura directa y sesión confiada vuelve a permitirla', async () => {
  const estudio = await crearStudioConPropietaria(admin);
  const sesionId = await crearSesion(admin, estudio.studioId);
  const sociaId = await crearSocia(admin, estudio.studioId);
  const reservaId = `reserva-evento-mfa-${randomUUID()}`;
  const factorId = randomUUID();
  let dispositivoId: string | null = null;
  try {
    const { error } = await admin.from('reservas').insert({
      id: reservaId, studio_id: estudio.studioId, sesion_id: sesionId, socio_id: sociaId, estado: 'CONFIRMADA',
    });
    assert.ok(!error, error?.message);
    const { data: { session }, error: errorSesion } = await estudio.comoPropietaria.auth.getSession();
    assert.ok(session, errorSesion?.message ?? 'el fixture debe tener una sesión');
    const jwt = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString()) as { session_id?: string; aal?: string };
    assert.equal(jwt.aal, 'aal1');
    assert.ok(jwt.session_id);

    await sql`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
              values (${factorId}, ${estudio.authUserId}, 'Tentare', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP')`;
    const bloqueada = await estudio.comoPropietaria.from('reservas_eventos').select('reserva_id').eq('reserva_id', reservaId);
    assert.ok(!bloqueada.error, bloqueada.error?.message);
    assert.deepEqual(bloqueada.data, [], 'AAL1 con factor activado debe fallar cerrado en la política restrictiva');

    const [dispositivo] = await sql<{ id: string }[]>`
      insert into public.dispositivos_confianza (auth_user_id, token_hash, nombre, caduca_en)
      values (${estudio.authUserId}, ${randomUUID()}, 'fixture RLS', now() + interval '1 day') returning id`;
    dispositivoId = dispositivo.id;
    await sql`insert into public.sesiones_confiadas (session_id, auth_user_id, dispositivo_id)
              values (${jwt.session_id}, ${estudio.authUserId}, ${dispositivoId})`;
    const permitida = await estudio.comoPropietaria.from('reservas_eventos').select('reserva_id').eq('reserva_id', reservaId);
    assert.ok(!permitida.error, permitida.error?.message);
    assert.deepEqual(permitida.data?.map(f => f.reserva_id), [reservaId], 'la sesión confiada con factor vigente satisface el segundo factor');
  } finally {
    await sql`delete from auth.mfa_factors where id = ${factorId}`;
    if (dispositivoId) await sql`delete from public.dispositivos_confianza where id = ${dispositivoId}`;
    await borrarEventosFixture([reservaId]);
    await limpiarFixtures(admin, [estudio]);
  }
});

test.after(async () => { await sql.end(); });
