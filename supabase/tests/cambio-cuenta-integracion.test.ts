// Cambio de contraseña y de email de la cuenta (#3154), de punta a punta contra Supabase LOCAL: base de datos y
// GoTrue de verdad, los de este job. Sin correos y sin ningún proveedor: `pedirCodigo` devuelve el código en claro
// (es la única vez que existe fuera del correo) y aquí hace de buzón; el envío por Resend no interviene.
//
// Lo que esto prueba: la librería `lib/cuenta/cambio-acceso.ts` (la que usan las rutas) con la base real, y que la
// cuenta de GoTrue no cambia hasta que los códigos se validan. Los pasos de GoTrue tras un «ok» (`cambiarContrasenaConSuSesion`, `updateUserById`)
// son los mismos que dan las rutas app/api/app/cuenta/{contrasena,email}, pero aquí los llama el test: las rutas
// importan con `@/` y `node --test` no resuelve ese alias, así que su cuerpo NO se ejecuta aquí.
// Todo es del test: ningún atajo ni credencial viaja al código de producción.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clienteAdminLocal, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { comprobarCodigo, pedirCodigo } from '../../lib/cuenta/cambio-acceso.ts';
import { cambiarContrasenaConSuSesion, cerrarOtrasSesiones, pedirReautenticacion } from '../../lib/cuenta/contrasena-gotrue.ts';
import { MAX_INTENTOS } from '../../lib/cuenta/cambio-acceso-reglas.ts';

const admin = clienteAdminLocal();
// El secreto del servidor con el que se firman los códigos; en el test, uno propio y desechable.
const secreto = `secreto-solo-de-test-${randomUUID()}`;
const cuentas: string[] = [];

after(async () => {
  for (const id of cuentas) await admin.auth.admin.deleteUser(id).catch(() => {});
});

function anonimo() {
  const url = process.env.SUPABASE_LOCAL_URL;
  const clave = process.env.SUPABASE_LOCAL_ANON_KEY;
  assert.ok(url && clave, 'faltan SUPABASE_LOCAL_URL / SUPABASE_LOCAL_ANON_KEY (job calidad-rls)');
  return createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function entrar(email: string, contrasena: string) {
  return anonimo().auth.signInWithPassword({ email, password: contrasena });
}

async function crearCuenta(contrasena: string): Promise<{ id: string; email: string }> {
  const email = `cambio-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@rls-test.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: contrasena, email_confirm: true });
  assert.ifError(error);
  const id = data.user!.id;
  cuentas.push(id);
  return { id, email };
}

const emailEnGoTrue = async (id: string) => (await admin.auth.admin.getUserById(id)).data.user?.email;
const distinto = (codigo: string) => (codigo === '000000' ? '111111' : '000000');

test('contraseña: el código malo no cambia nada; con el bueno se cambia, la nueva entra y la vieja ya no', async () => {
  const vieja = 'Clave-Inicial-1234';
  const nueva = 'Clave-Nueva-5678';
  const { id, email } = await crearCuenta(vieja);
  assert.ifError((await entrar(email, vieja)).error, 'la contraseña inicial entra');

  const pedido = await pedirCodigo(admin, { userId: id, emailCuenta: email, proposito: 'contrasena', secreto });
  assert.ok('codigo' in pedido, 'se crea el código');

  const malo = await comprobarCodigo(admin, { userId: id, emailCuenta: email, proposito: 'contrasena', codigo: distinto(pedido.codigo), secreto });
  assert.equal(malo.resultado, 'incorrecto');
  assert.ifError((await entrar(email, vieja)).error, 'con el código malo la contraseña sigue siendo la vieja');

  const bueno = await comprobarCodigo(admin, { userId: id, emailCuenta: email, proposito: 'contrasena', codigo: pedido.codigo, secreto });
  assert.equal(bueno.resultado, 'ok');
  // Con el «ok», lo mismo que hace la ruta /api/app/cuenta/contrasena: desde SU sesión, con otra abierta aparte.
  const mia = (await entrar(email, vieja)).data.session!;
  const otra = (await entrar(email, vieja)).data.session!;
  const cambio = await cambiarContrasenaConSuSesion({
    url: process.env.SUPABASE_LOCAL_URL!, anonKey: process.env.SUPABASE_LOCAL_ANON_KEY!, token: mia.access_token, contrasena: nueva,
  });
  assert.deepEqual(cambio, { resultado: 'ok' });
  assert.ifError((await anonimo().auth.getUser(mia.access_token)).error, 'quien cambia la contraseña sigue dentro');
  assert.ok((await anonimo().auth.getUser(otra.access_token)).error, 'las demás sesiones se cierran');

  assert.ifError((await entrar(email, nueva)).error, 'volver a entrar con la contraseña nueva');
  const conLaVieja = await entrar(email, vieja);
  assert.ok(conLaVieja.error, 'la contraseña vieja ya no entra');
  assert.equal(conLaVieja.error?.code, 'invalid_credentials');

  const otraVez = await comprobarCodigo(admin, { userId: id, emailCuenta: email, proposito: 'contrasena', codigo: pedido.codigo, secreto });
  assert.notEqual(otraVez.resultado, 'ok', 'el código se gasta: no vale una segunda vez');
});

test('email: no cambia con un solo código bueno ni con uno malo; solo con los dos', async () => {
  const contrasena = 'Clave-Inicial-1234';
  const { id, email } = await crearCuenta(contrasena);
  const emailNuevo = `nuevo-${email}`;
  assert.ok(MAX_INTENTOS >= 4, 'el tope de intentos deja las pruebas de abajo');

  const pedido = await pedirCodigo(admin, { userId: id, emailCuenta: email, proposito: 'email', emailNuevo, secreto });
  assert.ok('codigo' in pedido && pedido.codigoNuevo, 'un código al buzón actual y otro al nuevo');
  const { codigo, codigoNuevo } = pedido as { codigo: string; codigoNuevo: string };
  const comprobar = (c: string, n: string) => comprobarCodigo(admin, { userId: id, emailCuenta: email, proposito: 'email', codigo: c, codigoNuevo: n, secreto });

  // Solo el del buzón actual es bueno.
  assert.equal((await comprobar(codigo, distinto(codigoNuevo))).resultado, 'incorrecto');
  assert.equal(await emailEnGoTrue(id), email, 'sin el código del buzón nuevo, el email sigue igual');
  // Solo el del buzón nuevo es bueno.
  assert.equal((await comprobar(distinto(codigo), codigoNuevo)).resultado, 'incorrecto');
  assert.equal(await emailEnGoTrue(id), email, 'sin el código del buzón actual, el email sigue igual');
  assert.ifError((await entrar(email, contrasena)).error, 'sigue entrando con el email de siempre');

  // Los dos buenos: la librería lo da por válido y devuelve el email de la fila, pero no cambia nada por sí sola.
  const ok = await comprobar(codigo, codigoNuevo);
  assert.equal(ok.resultado, 'ok');
  assert.equal(ok.resultado === 'ok' ? ok.emailNuevo : null, emailNuevo, 'el email nuevo sale de la fila, no del cuerpo');
  assert.equal(await emailEnGoTrue(id), email, 'validar los códigos no toca la cuenta: lo cambia la ruta después');

  // Con el «ok», lo mismo que hace la ruta /api/app/cuenta/email: desde SU sesión, con otra abierta aparte.
  const mia = (await entrar(email, contrasena)).data.session!;
  const otra = (await entrar(email, contrasena)).data.session!;
  assert.ifError((await admin.auth.admin.updateUserById(id, { email: emailNuevo, email_confirm: true })).error);
  assert.equal(await cerrarOtrasSesiones(admin, mia.access_token), true);
  assert.ifError((await anonimo().auth.getUser(mia.access_token)).error, 'quien cambia el email sigue dentro');
  assert.ok((await anonimo().auth.getUser(otra.access_token)).error, 'las demás sesiones se cierran');
  assert.ok((await anonimo().auth.refreshSession({ refresh_token: otra.refresh_token })).error, 'la otra ya no se renueva');
  assert.ifError((await anonimo().auth.refreshSession({ refresh_token: mia.refresh_token })).error, 'la propia sí');
  assert.equal(await emailEnGoTrue(id), emailNuevo);
  assert.ifError((await entrar(emailNuevo, contrasena)).error, 'entra con el email nuevo');
  assert.ok((await entrar(email, contrasena)).error, 'el email antiguo ya no entra');
});

// GoTrue guarda el código de reautenticación como sha224(email + código): con la base local delante se
// recupera probando los 10^6, sin leer correos.
function codigoDe(hash: string, email: string): string {
  for (let n = 0; n < 1_000_000; n++) {
    const c = String(n).padStart(6, '0');
    if (createHash('sha224').update(email + c).digest('hex') === hash) return c;
  }
  throw new Error('no se ha podido recuperar el código de reautenticación');
}

test('con «secure password change» y una sesión de más de 24 h: pide el código de GoTrue y no expulsa', async () => {
  const vieja = 'Clave-Inicial-1234';
  const nueva = 'Clave-Nueva-5678';
  const { id, email } = await crearCuenta(vieja);
  const mia = (await entrar(email, vieja)).data.session!;
  const otra = (await entrar(email, vieja)).data.session!;
  const sql = sqlLocal();
  try {
    await sql`update auth.sessions set created_at = now() - interval '2 days' where user_id = ${id}`;
    await sql`update auth.users set last_sign_in_at = now() - interval '2 days' where id = ${id}`;
    const conSuSesion = { url: process.env.SUPABASE_LOCAL_URL!, anonKey: process.env.SUPABASE_LOCAL_ANON_KEY!, token: mia.access_token };

    assert.deepEqual(await cambiarContrasenaConSuSesion({ ...conSuSesion, contrasena: nueva }), { resultado: 'reautenticar' });
    assert.ifError((await anonimo().auth.getUser(mia.access_token)).error, 'sigue dentro');
    assert.equal(await pedirReautenticacion(conSuSesion), true);
    const [fila] = await sql<{ reauthentication_token: string }[]>`select reauthentication_token from auth.users where id = ${id}`;
    const nonce = codigoDe(fila.reauthentication_token, email);

    const malo = await cambiarContrasenaConSuSesion({ ...conSuSesion, contrasena: nueva, nonce: distinto(nonce) });
    assert.deepEqual(malo, { resultado: 'codigo_no_valido' });
    assert.ifError((await entrar(email, vieja)).error, 'con un código malo no cambia nada');

    assert.deepEqual(await cambiarContrasenaConSuSesion({ ...conSuSesion, contrasena: nueva, nonce }), { resultado: 'ok' });
    assert.equal(await cerrarOtrasSesiones(admin, mia.access_token), true);
    assert.ifError((await anonimo().auth.getUser(mia.access_token)).error, 'quien la cambia sigue dentro');
    assert.ok((await anonimo().auth.getUser(otra.access_token)).error, 'las demás sesiones se cierran');
    assert.ifError((await entrar(email, nueva)).error);
  } finally {
    await sql.end();
  }
});
