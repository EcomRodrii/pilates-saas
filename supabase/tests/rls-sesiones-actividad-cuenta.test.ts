// Mi perfil · sesiones abiertas y actividad de la cuenta (migr 20261222170000).
// Contra Postgres de verdad (job `calidad-rls`), como el resto de supabase/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(() => sql.end());

test('el navegador no llega ni a la tabla ni a las funciones', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const tabla = await studio.comoPropietaria.from('actividad_cuenta').select('id');
    assert.equal(tabla.error?.code, '42501');
    const lista = await studio.comoPropietaria.rpc('sesiones_de_cuenta', { p_usuario: studio.authUserId });
    assert.equal(lista.error?.code, '42501');
    const cierre = await studio.comoPropietaria.rpc('cerrar_sesion_de_cuenta', { p_usuario: studio.authUserId, p_sesion: randomUUID() });
    assert.equal(cierre.error?.code, '42501');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('nadie cierra la sesión de otra cuenta, y la propia sí', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const de = await admin.rpc('sesiones_de_cuenta', { p_usuario: a.authUserId });
    assert.ok(!de.error, de.error?.message);
    const sesion = (de.data as { id: string }[])[0]?.id;
    assert.ok(sesion, 'el fixture no tiene sesión abierta');
    const ajena = await admin.rpc('cerrar_sesion_de_cuenta', { p_usuario: b.authUserId, p_sesion: sesion });
    assert.equal(ajena.data, false);
    const propia = await admin.rpc('cerrar_sesion_de_cuenta', { p_usuario: a.authUserId, p_sesion: sesion });
    assert.equal(propia.data, true);
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('los cambios de acceso se apuntan solos y borrar la cuenta no falla', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.auth.admin.updateUserById(studio.authUserId, { password: `Nueva-${randomUUID()}` });
    assert.ok(!error, error?.message);
    const factor = randomUUID();
    await sql`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
              values (${factor}, ${studio.authUserId}, 'Tentare', 'totp', 'unverified', now(), now(), 'JBSWY3DPEHPK3PXP')`;
    await sql`update auth.mfa_factors set status = 'verified' where id = ${factor}`;
    await sql`delete from auth.mfa_factors where id = ${factor}`;
    const { data } = await admin.from('actividad_cuenta').select('tipo').eq('auth_user_id', studio.authUserId).order('id');
    assert.deepEqual((data ?? []).map(f => f.tipo), ['contrasena_cambiada', 'doble_factor_activado', 'doble_factor_desactivado']);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('cerrar otra sesión deja viva la que pregunta, y cada cuenta solo lista las suyas', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const ids = async (usuario: string) => {
    const { data, error } = await admin.rpc('sesiones_de_cuenta', { p_usuario: usuario });
    assert.ok(!error, error?.message);
    return (data as { id: string }[]).map(s => s.id);
  };
  try {
    const [primera] = await ids(a.authUserId);
    const email = (await a.comoPropietaria.auth.getUser()).data.user!.email!;
    // La misma contraseña de fixture que pone `crearStudioConPropietaria`.
    const otroDispositivo = await clienteAnonLocal().auth.signInWithPassword({ email, password: 'rls-test-password-1234' });
    assert.ok(!otroDispositivo.error, otroDispositivo.error?.message);
    const deA = await ids(a.authUserId);
    assert.equal(deA.length, 2);
    const deB = await ids(b.authUserId);
    assert.equal(deB.some(id => deA.includes(id)), false);

    const cierre = await admin.rpc('cerrar_sesion_de_cuenta', { p_usuario: a.authUserId, p_sesion: deA.find(id => id !== primera)! });
    assert.equal(cierre.data, true);
    assert.deepEqual(await ids(a.authUserId), [primera]);
    assert.deepEqual(await ids(b.authUserId), deB);
    assert.ok(!(await a.comoPropietaria.auth.refreshSession()).error, 'la sesión propia tiene que seguir viva');
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('cerrar una sesión quita sus avisos y deja los demás', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { data } = await admin.rpc('sesiones_de_cuenta', { p_usuario: studio.authUserId });
    const sesion = (data as { id: string }[])[0].id;
    const fila = (nombre: string, sesionId: string | null) => ({
      id: `push-${randomUUID()}`, studio_id: studio.studioId, user_id: studio.authUserId,
      endpoint: `https://push.ficticio.invalid/${nombre}-${randomUUID()}`, p256dh: 'x', auth: 'x', sesion_id: sesionId,
    });
    const alta = await admin.from('push_subscription').insert([fila('cerrada', sesion), fila('otra', randomUUID()), fila('antigua', null)]);
    assert.ok(!alta.error, alta.error?.message);
    await admin.rpc('cerrar_sesion_de_cuenta', { p_usuario: studio.authUserId, p_sesion: sesion });
    const quedan = await admin.from('push_subscription').select('sesion_id').eq('user_id', studio.authUserId);
    assert.equal(quedan.data?.length, 2);
    assert.equal(quedan.data?.some(f => f.sesion_id === sesion), false);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('la purga de la actividad queda programada', async () => {
  const [tarea] = await sql`select command from cron.job where jobname = 'actividad-cuenta-purgar'`;
  assert.match(String(tarea?.command), /12 months/);
});
