// Qué contraseña queda al confirmar un correo, contra el GoTrue LOCAL del job `calidad-rls` y con la migración
// 20261224230000 aplicada. Cuentas ficticias; `generateLink` no envía ningún correo.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, clienteAnonLocal, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();
const ANTERIOR = 'Anterior-12345!';
const NUEVA = 'Nueva-67890-abc!';
const creadas: string[] = [];
let ruta: typeof import('../../app/api/auth/otp/verificar/route.ts');

before(async () => { ruta = await import('../../app/api/auth/otp/verificar/route.ts'); });
after(async () => {
  for (const id of creadas) await admin.auth.admin.deleteUser(id).catch(() => {});
  await sql.end();
});

const correo = () => `confirmar-${randomUUID()}@example.test`;
/** Un alta a medias: cuenta sin confirmar, con contraseña y con su código pendiente. */
async function pendiente() {
  const email = correo();
  const { data, error } = await admin.auth.admin.generateLink({ type: 'signup', email, password: ANTERIOR });
  assert.ifError(error);
  creadas.push(data.user!.id);
  return { email, id: data.user!.id, codigo: data.properties!.email_otp };
}
async function creada(confirmada: boolean) {
  const email = correo();
  const { data, error } = await admin.auth.admin.createUser({ email, password: ANTERIOR, email_confirm: confirmada });
  assert.ifError(error);
  creadas.push(data.user!.id);
  return { email, id: data.user!.id };
}
/** Abre el enlace que manda el servidor (`magiclink` o `recovery`) y devuelve el cliente con su sesión. */
async function abrirEnlace(type: 'magiclink' | 'recovery', email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type, email });
  assert.ifError(error);
  const cliente = clienteAnonLocal();
  const r = await cliente.auth.verifyOtp({ token_hash: data.properties!.hashed_token, type: type === 'recovery' ? 'recovery' : 'email' });
  assert.ifError(r.error);
  return cliente;
}
const entraCon = async (email: string, password: string) =>
  !(await clienteAnonLocal().auth.signInWithPassword({ email, password })).error;

test('confirmar con el código, directamente contra GoTrue: la contraseña anterior no se conserva', async () => {
  const { email, codigo } = await pendiente();
  assert.ifError((await clienteAnonLocal().auth.verifyOtp({ email, token: codigo, type: 'email' })).error);
  assert.equal(await entraCon(email, ANTERIOR), false);
});

test('confirmar con un enlace de entrada: la contraseña anterior no se conserva', async () => {
  const { email } = await pendiente();
  await abrirEnlace('magiclink', email);
  assert.equal(await entraCon(email, ANTERIOR), false);
});

test('recuperar la contraseña no se bloquea: confirma, se pone una nueva y con ella se entra', async () => {
  const { email } = await pendiente();
  const cliente = await abrirEnlace('recovery', email);
  assert.equal(await entraCon(email, ANTERIOR), false);
  assert.ifError((await cliente.auth.updateUser({ password: NUEVA })).error);
  assert.equal(await entraCon(email, NUEVA), true);
});

test('el alta legítima por la ruta de la app conserva la contraseña que se escribe', async () => {
  const { email, codigo } = await pendiente();
  const r = await ruta.POST(new NextRequest('http://localhost/api/auth/otp/verificar', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.7.0.1' },
    body: JSON.stringify({ email, token: codigo, contrasena: ANTERIOR }),
  }));
  assert.equal(r.status, 200);
  assert.equal(await entraCon(email, ANTERIOR), true);
});

test('una cuenta ya confirmada no se toca, ni al entrar con enlace ni al recuperar', async () => {
  const { email } = await creada(true);
  await abrirEnlace('magiclink', email);
  await abrirEnlace('recovery', email);
  assert.equal(await entraCon(email, ANTERIOR), true);
});

test('la que confirma el servidor sin alta pendiente conserva la suya', async () => {
  const { email, id } = await creada(false);
  assert.ifError((await admin.auth.admin.updateUserById(id, { email_confirm: true })).error);
  assert.equal(await entraCon(email, ANTERIOR), true);
});

const fichero = (nombre: string) => readFileSync(new URL(`../${nombre}`, import.meta.url), 'utf8');

test('ensayo: la vuelta atrás quita el trigger, el preflight da limpio y la migración vuelve a entrar', async () => {
  const deshacer = new Error('solo es un ensayo');
  const triggers = `select count(*)::int as n from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'trg_contrasena_al_confirmar_correo'`;
  const ensayar = () => sql.begin(async (tx) => {
    // Otros ficheros usan `auth.users` a la vez: se cede antes de que salte el interbloqueo y se repite.
    await tx.unsafe(`set local lock_timeout = '250ms'`);
    await tx.unsafe(fichero('verificacion/contrasena-al-confirmar/revertir.sql'));
    assert.equal((await tx.unsafe<{ n: number }[]>(triggers))[0].n, 0);
    const comprobado = await tx.unsafe<{ comprobacion: string; ok: boolean }[]>(fichero('verificacion/contrasena-al-confirmar/preflight.sql'));
    // El registro de migraciones es de cada entorno: aquí ya consta como aplicada.
    assert.deepEqual(comprobado.filter((c) => !c.ok && c.comprobacion !== 'migración sin registrar').map((c) => c.comprobacion), []);
    await tx.unsafe(fichero('migrations/20261224230000_contrasena_al_confirmar_correo.sql'));
    assert.equal((await tx.unsafe<{ n: number }[]>(triggers))[0].n, 1);
    throw deshacer;
  });
  for (let intento = 0; ; intento++) {
    try {
      await ensayar();
    } catch (e) {
      if (e === deshacer) return;
      const code = (e as { code?: string }).code;
      if ((code !== '55P03' && code !== '40P01') || intento >= 60) throw e;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
    }
  }
});
