// Códigos para cambiar el email o la contraseña (migr 20261219130000_codigos_cambio_cuenta): solo el
// servidor los ve; los intentos se cuentan en la base de datos y un código se gasta una sola vez.
// Contra Postgres de verdad (job `calidad-rls`).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
// Sin cerrar la conexión el proceso no termina y el job se agota a los 15 min (pasó dos veces en #3154).
after(async () => { await sql.end(); });
const hash = (texto: string) => createHmac('sha256', 'prueba').update(texto).digest('hex');

async function guardar(userId: string, proposito: 'contrasena' | 'email', h: string, minutos = 10) {
  const email = proposito === 'email' ? 'nueva@example.com' : null;
  const h2 = proposito === 'email' ? hash(`nuevo-${h}`) : null;
  await sql`insert into public.codigos_cambio_cuenta (auth_user_id, proposito, email_nuevo, codigo_hash, codigo_nuevo_hash, caduca_en)
            values (${userId}, ${proposito}, ${email}, ${h}, ${h2}, now() + make_interval(mins => ${minutos}::int))
            on conflict (auth_user_id, proposito) do update set codigo_hash = excluded.codigo_hash, codigo_nuevo_hash = excluded.codigo_nuevo_hash,
              email_nuevo = excluded.email_nuevo, caduca_en = excluded.caduca_en, intentos = 0, usado_en = null`;
}
async function intento(userId: string, proposito: string, max = 5) {
  const { data, error } = await admin.rpc('intento_codigo_cambio_cuenta', { p_usuario: userId, p_proposito: proposito, p_max_intentos: max });
  assert.ok(!error, error?.message);
  return (data as { estado: string; codigo_hash: string | null; codigo_nuevo_hash: string | null; email_nuevo: string | null }[])[0];
}
async function gastar(userId: string, proposito: string, h: string) {
  const { data, error } = await admin.rpc('gastar_codigo_cambio_cuenta', { p_usuario: userId, p_proposito: proposito, p_hash: h });
  assert.ok(!error, error?.message);
  return data === true;
}

test('la propia cuenta no ve sus códigos ni puede llamar a las funciones', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await guardar(studio.authUserId, 'contrasena', hash('1'));
    const lectura = await studio.comoPropietaria.from('codigos_cambio_cuenta').select('codigo_hash');
    assert.ok(lectura.error || (lectura.data ?? []).length === 0, 'el navegador no lee la tabla');
    const rpc = await studio.comoPropietaria.rpc('intento_codigo_cambio_cuenta', { p_usuario: studio.authUserId, p_proposito: 'contrasena', p_max_intentos: 99 });
    assert.ok(rpc.error, 'authenticated no ejecuta la función');
    const gasto = await studio.comoPropietaria.rpc('gastar_codigo_cambio_cuenta', { p_usuario: studio.authUserId, p_proposito: 'contrasena', p_hash: hash('1') });
    assert.ok(gasto.error, 'authenticated no gasta códigos');
  } finally {
    await sql`delete from public.codigos_cambio_cuenta where auth_user_id = ${studio.authUserId}`;
    await limpiarFixtures(admin, [studio]);
  }
});

test('solo service_role: sin políticas permisivas ni permisos para anon/authenticated, y con exige_doble_factor', async () => {
  const politicas = await sql`select polname, polpermissive from pg_policy where polrelid = 'public.codigos_cambio_cuenta'::regclass`;
  assert.deepEqual(politicas.map((p) => ({ ...p })), [{ polname: 'exige_doble_factor', polpermissive: false }]);
  const permisos = await sql`select grantee, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'codigos_cambio_cuenta' and grantee in ('anon', 'authenticated', 'public')`;
  assert.deepEqual(permisos.map((p) => ({ ...p })), [], 'anon/authenticated no tienen permisos sobre la tabla');
});

test('el código vivo se comprueba, se gasta una vez y no vale para el otro propósito', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const h = hash('123456');
    await guardar(studio.authUserId, 'contrasena', h);
    assert.equal(await gastar(studio.authUserId, 'contrasena', h), false, 'sin intento contado no se gasta');
    const i = await intento(studio.authUserId, 'contrasena');
    assert.deepEqual({ ...i }, { estado: 'vivo', codigo_hash: h, codigo_nuevo_hash: null, email_nuevo: null });
    assert.equal(await gastar(studio.authUserId, 'email', h), false, 'otro propósito');
    assert.equal(await gastar(studio.authUserId, 'contrasena', hash('000000')), false, 'otro hash');
    assert.equal(await gastar(studio.authUserId, 'contrasena', h), true);
    assert.equal(await gastar(studio.authUserId, 'contrasena', h), false, 'una sola vez');
    assert.equal((await intento(studio.authUserId, 'contrasena')).estado, 'sin_codigo');

    await guardar(studio.authUserId, 'email', hash('2'));
    const e = await intento(studio.authUserId, 'email');
    assert.equal(e.email_nuevo, 'nueva@example.com');
    assert.equal(e.codigo_nuevo_hash, hash(`nuevo-${hash('2')}`));
  } finally {
    await sql`delete from public.codigos_cambio_cuenta where auth_user_id = ${studio.authUserId}`;
    await limpiarFixtures(admin, [studio]);
  }
});

test('intentos con tope en la base de datos; caducado no vale; la forma de cada propósito se exige', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await guardar(studio.authUserId, 'contrasena', hash('1'));
    for (let n = 0; n < 3; n++) assert.equal((await intento(studio.authUserId, 'contrasena', 3)).estado, 'vivo');
    assert.equal((await intento(studio.authUserId, 'contrasena', 3)).estado, 'agotado');
    await guardar(studio.authUserId, 'contrasena', hash('2'), -1);
    assert.equal((await intento(studio.authUserId, 'contrasena')).estado, 'caducado');
    await assert.rejects(
      sql`insert into public.codigos_cambio_cuenta (auth_user_id, proposito, codigo_hash, caduca_en)
          values (${studio.authUserId}, 'email', ${hash('3')}, now() + interval '10 minutes')`,
      /codigos_cambio_cuenta_forma/, 'un cambio de email sin destino ni segundo código no entra');
  } finally {
    await sql`delete from public.codigos_cambio_cuenta where auth_user_id = ${studio.authUserId}`;
    await limpiarFixtures(admin, [studio]);
  }
});
