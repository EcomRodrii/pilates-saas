// Entrar con el código del correo, con la RUTA real contra el GoTrue LOCAL del job `calidad-rls`: qué
// contraseña queda en la cuenta al confirmarla y cómo se cuentan los intentos. Datos ficticios; no sale
// ningún correo (el código se pide con `generateLink`, que no envía nada).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, clienteAnonLocal } from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const ANTERIOR = 'Anterior-12345!';
const creadas: string[] = [];
let ruta: typeof import('../../app/api/auth/otp/verificar/route.ts');
let anularContrasenaSinConfirmar: typeof import('../../lib/auth/primera-confirmacion.ts')['anularContrasenaSinConfirmar'];

before(async () => {
  ruta = await import('../../app/api/auth/otp/verificar/route.ts');
  ({ anularContrasenaSinConfirmar } = await import('../../lib/auth/primera-confirmacion.ts'));
});
after(async () => { for (const id of creadas) await admin.auth.admin.deleteUser(id).catch(() => {}); });

async function cuenta(confirmada: boolean) {
  const email = `codigo-${randomUUID()}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: ANTERIOR, email_confirm: confirmada });
  assert.ifError(error);
  creadas.push(data.user!.id);
  return email;
}
async function codigoDe(email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  assert.ifError(error);
  return data.properties!.email_otp;
}
let ip = 0;
const otraIp = () => `10.9.${Math.floor(++ip / 250)}.${ip % 250}`;
async function verificar(cuerpo: Record<string, unknown>, desde = otraIp()) {
  const r = await ruta.POST(new NextRequest('http://localhost/api/auth/otp/verificar', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': desde }, body: JSON.stringify(cuerpo),
  }));
  return { status: r.status, body: await r.json() as { ok?: true; session?: { access_token: string }; intentosRestantes?: number } };
}
const entraCon = async (email: string, password: string) =>
  !(await clienteAnonLocal().auth.signInWithPassword({ email, password })).error;

test('al confirmar la cuenta, la contraseña es la que se escribe al confirmarla', async () => {
  const email = await cuenta(false);
  const r = await verificar({ email, token: await codigoDe(email), contrasena: 'Escrita-ahora-456!' });
  assert.equal(r.status, 200);
  // La sesión que se entrega sigue viva después del cambio.
  assert.ifError((await clienteAnonLocal().auth.getUser(r.body.session!.access_token)).error);
  assert.equal(await entraCon(email, 'Escrita-ahora-456!'), true);
  assert.equal(await entraCon(email, ANTERIOR), false);
});

test('el alta normal: la contraseña elegida al registrarse sigue valiendo al confirmar', async () => {
  const email = `codigo-${randomUUID()}@example.test`;
  const contrasena = 'Elegida-al-alta-123!';
  // El alta de verdad: la cuenta nace con esta contraseña y al confirmar llega la misma (GoTrue: `same_password`).
  const { data, error } = await admin.auth.admin.generateLink({ type: 'signup', email, password: contrasena });
  assert.ifError(error);
  creadas.push(data.user!.id);
  const r = await verificar({ email, token: data.properties!.email_otp, contrasena });
  assert.equal(r.status, 200);
  assert.ifError((await clienteAnonLocal().auth.getUser(r.body.session!.access_token)).error);
  assert.equal(await entraCon(email, contrasena), true);
});

test('al confirmar sin escribir contraseña, la anterior deja de valer', async () => {
  const email = await cuenta(false);
  const r = await verificar({ email, token: await codigoDe(email) });
  assert.equal(r.status, 200);
  assert.ifError((await clienteAnonLocal().auth.getUser(r.body.session!.access_token)).error);
  assert.equal(await entraCon(email, ANTERIOR), false);
});

test('a una cuenta ya confirmada no se le toca la contraseña', async () => {
  const email = await cuenta(true);
  const r = await verificar({ email, token: await codigoDe(email), contrasena: 'Otra-cualquiera-789!' });
  assert.equal(r.status, 200);
  assert.equal(await entraCon(email, ANTERIOR), true);
  assert.equal(await entraCon(email, 'Otra-cualquiera-789!'), false);
});

test('antes de un enlace del servidor, una cuenta sin confirmar se queda sin la contraseña anterior', async () => {
  const email = await cuenta(false);
  await anularContrasenaSinConfirmar(admin, email);
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  assert.ifError(error);
  // El enlace sigue sirviendo y confirma la cuenta; la contraseña de antes ya no.
  assert.ifError((await clienteAnonLocal().auth.verifyOtp({ token_hash: data.properties!.hashed_token, type: 'email' })).error);
  assert.equal(await entraCon(email, ANTERIOR), false);

  const confirmada = await cuenta(true);
  await anularContrasenaSinConfirmar(admin, confirmada);
  assert.equal(await entraCon(confirmada, ANTERIOR), true);
});

test('seis fallos desde un sitio no frenan a otro; el total del correo sí tiene techo', async () => {
  const email = await cuenta(true);
  const mal = (desde?: string) => verificar({ email, token: '000000' }, desde);
  const unSitio = otraIp();
  for (let i = 0; i < 6; i++) assert.equal((await mal(unSitio)).status, 400);
  assert.equal((await mal(unSitio)).status, 429);

  const otro = await mal();
  assert.equal(otro.status, 400);
  assert.equal(otro.body.intentosRestantes, 5);

  // Van 7 de los 12 del correo: 5 más, cada uno desde un sitio nuevo, y ahí se cierra para todos.
  for (let i = 0; i < 5; i++) assert.equal((await mal()).status, 400);
  assert.equal((await mal()).status, 429);
});
