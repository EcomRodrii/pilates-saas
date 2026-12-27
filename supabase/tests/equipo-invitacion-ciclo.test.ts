// El ciclo de una invitación de equipo con las RUTAS reales, contra el Supabase LOCAL del job `calidad-rls`:
// vigente, caducada, reenviada, canjeada (reusada) y con el acceso quitado. Datos ficticios; sin
// RESEND_API_KEY no sale ningún correo.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { emitirInvitacion } from '../../lib/sustituciones/enlaces.ts';
import { firmarTokenInvitacion } from '../../lib/sustituciones/token.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
process.env.SUSTITUCION_TOKEN_SECRET = 'secreto-de-prueba';

const admin = clienteAdminLocal();
const DIA = 24 * 60 * 60 * 1000;

let publica: typeof import('../../app/api/public/invitacion/route.ts');
let preparar: typeof import('../../app/api/equipo/preparar-acceso/route.ts');
let accesos: typeof import('../../app/api/usuarios/acceso/route.ts');
let accion: typeof import('../../lib/actions/equipo/equipoReclamarAction.ts');
let A: StudioFixture;
const cuentas: string[] = [];

before(async () => {
  publica = await import('../../app/api/public/invitacion/route.ts');
  preparar = await import('../../app/api/equipo/preparar-acceso/route.ts');
  accesos = await import('../../app/api/usuarios/acceso/route.ts');
  accion = await import('../../lib/actions/equipo/equipoReclamarAction.ts');
  A = await crearStudioConPropietaria(admin);
});
after(async () => {
  await limpiarFixtures(admin, [A].filter(Boolean));
  for (const id of cuentas) await admin.auth.admin.deleteUser(id).catch(() => {});
});

let ip = 0;
/** Cada petición desde una IP distinta: el límite por IP no es lo que se prueba aquí. */
const cabeceras = (extra: Record<string, string> = {}) => ({ 'x-forwarded-for': `10.9.0.${++ip}`, ...extra });
const correo = () => `invitacion-${randomUUID()}@rls-test.invalid`;

/** Una ficha de instructor sin cuenta, como la que crea el panel. */
async function ficha() {
  const id = `instructor-inv-${randomUUID()}`;
  const email = correo();
  const { error } = await admin.from('instructores')
    .insert({ id, studio_id: A.studioId, nombre: 'Marta Ficticia', rol: 'INSTRUCTOR', email, activo: true });
  assert.ifError(error);
  return { id, email };
}
const invitar = (id: string) => emitirInvitacion(admin, A.studioId, id, 'PROPIETARIO', 'INSTRUCTOR');

/** Un enlace firmado en `cuando`, dejado como el vigente. */
async function invitacionDe(id: string, cuando: number) {
  const token = firmarTokenInvitacion(id, A.studioId, 'PROPIETARIO', 'INSTRUCTOR', cuando);
  const { error } = await admin.from('instructor_enlaces_vigentes')
    .upsert({ instructor_id: id, studio_id: A.studioId, scope: 'invitacion', token }, { onConflict: 'instructor_id,scope' });
  assert.ifError(error);
  return token;
}

async function ver(token: string) {
  const r = await publica.GET(new NextRequest(
    `http://localhost/api/public/invitacion?token=${encodeURIComponent(token)}`, { headers: cabeceras() },
  ));
  return { status: r.status, body: await r.json() as { yaVinculada?: boolean } };
}

async function pedirCodigo(token: string, correoEscrito?: string) {
  const r = await preparar.POST(new NextRequest('http://localhost/api/equipo/preparar-acceso', {
    method: 'POST', headers: cabeceras({ 'Content-Type': 'application/json' }), body: JSON.stringify({ token, correo: correoEscrito }),
  }));
  return r.status;
}

/** Lo que deja escribir el código: la cuenta de ese correo, confirmada y con sesión. */
async function sesionDe(email: string) {
  const password = 'rls-test-password-1234';
  const { data: previa } = await admin.rpc('plataforma_uid_por_email', { p_email: email });
  let id = typeof previa === 'string' && previa ? previa : null;
  if (id) assert.ifError((await admin.auth.admin.updateUserById(id, { email_confirm: true, password })).error);
  else {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(error);
    id = data.user!.id;
  }
  cuentas.push(id);
  const cliente = clienteAnonLocal();
  const { data, error } = await cliente.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  return { id, jwt: data.session!.access_token };
}

const reclamar = (token: string, jwt: string) => accion.equipoReclamarAction({ token, jwt });
const rechazado = (p: Promise<unknown>) => assert.rejects(p, (e: { status?: number }) => e.status === 400);
const cuentaDeLaFicha = async (id: string) =>
  (await admin.from('instructores').select('auth_user_id').eq('id', id).single()).data!.auth_user_id as string | null;

test('vigente: se enseña y deja pedir el código', async () => {
  const f = await ficha();
  const token = await invitar(f.id);
  const vista = await ver(token);
  assert.equal(vista.status, 200);
  assert.equal(vista.body.yaVinculada, false);
  assert.equal(await pedirCodigo(token), 200);
});

test('con una errata en el correo no se manda código ni se abre ninguna cuenta', async () => {
  const f = await ficha();
  const token = await invitar(f.id);
  // Las dos primeras letras y el dominio coinciden: es lo único que la pantalla puede comparar.
  const errata = f.email.replace('@', 'x@');
  assert.equal(await pedirCodigo(token, errata), 400);
  for (const email of [errata, f.email]) assert.equal((await admin.rpc('plataforma_uid_por_email', { p_email: email })).data ?? null, null);
  assert.equal(await pedirCodigo(token, ` ${f.email.toUpperCase()} `), 200);
});

test('caducada: no se enseña, no deja pedir código y no une', async () => {
  const f = await ficha();
  const token = await invitacionDe(f.id, Date.now() - 8 * DIA);
  assert.equal((await ver(token)).status, 401);
  assert.equal(await pedirCodigo(token), 400);
  const s = await sesionDe(f.email);
  await rechazado(reclamar(token, s.jwt));
  assert.equal(await cuentaDeLaFicha(f.id), null);
});

test('reenviada: la anterior deja de valer y la nueva une', async () => {
  const f = await ficha();
  const anterior = await invitacionDe(f.id, Date.now() - 1000);
  const nueva = await invitar(f.id);
  assert.equal((await ver(anterior)).status, 404);
  assert.equal(await pedirCodigo(anterior), 400);
  const s = await sesionDe(f.email);
  await rechazado(reclamar(anterior, s.jwt));
  assert.equal((await reclamar(nueva, s.jwt)).vinculadas, 1);
});

test('canjeada: quien ya está unido puede pedir código otra vez, y el enlace no une a nadie más', async () => {
  const f = await ficha();
  const token = await invitar(f.id);
  assert.equal(await pedirCodigo(token), 200);
  const s = await sesionDe(f.email);
  assert.equal((await reclamar(token, s.jwt)).vinculadas, 1);

  const vista = await ver(token);
  assert.equal(vista.body.yaVinculada, true);
  assert.equal(await pedirCodigo(token), 200);
  // Un enlace ya usado no confirma ni desmiente ningún correo.
  assert.equal(await pedirCodigo(token, correo()), 200);
  assert.equal((await reclamar(token, s.jwt)).yaEra, true);
  const otra = await sesionDe(correo());
  await rechazado(reclamar(token, otra.jwt));

  // Aunque la ficha vuelva a quedarse sin cuenta, el enlace ya está gastado.
  assert.ifError((await admin.from('instructores').update({ auth_user_id: null }).eq('id', f.id)).error);
  await rechazado(reclamar(token, s.jwt));
});

test('acceso quitado: la invitación pendiente muere, y devolver el acceso no la resucita', async () => {
  const f = await ficha();
  const token = await invitar(f.id);
  const jwt = (await A.comoPropietaria.auth.getSession()).data.session!.access_token;
  const cambiar = (accionAcceso: 'quitar' | 'devolver') => accesos.POST(new NextRequest('http://localhost/api/usuarios/acceso', {
    method: 'POST',
    headers: cabeceras({ 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` }),
    body: JSON.stringify({ instructorId: f.id, accion: accionAcceso }),
  }));

  assert.equal((await cambiar('quitar')).status, 200);
  assert.equal((await ver(token)).status, 404);
  assert.equal(await pedirCodigo(token), 400);
  const s = await sesionDe(f.email);
  await rechazado(reclamar(token, s.jwt));

  assert.equal((await cambiar('devolver')).status, 200);
  assert.equal((await ver(token)).status, 404);
  assert.equal(await pedirCodigo(token), 400);
  assert.equal((await ver(await invitar(f.id))).status, 200);
});
