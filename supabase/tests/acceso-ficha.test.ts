// «Ya soy cliente» e invitación personal, por las rutas reales contra una base de datos real, con DOS estudios ficticios:
//  · no nace una ficha duplicada ni con la solicitud pendiente;
//  · el estudio vincula la cuenta a la ficha que ya tenía, que conserva id, cuota y recibos;
//  · aislamiento entre estudios, cuenta con ficha en otro estudio, homónimos, correo ya en la ficha;
//  · invitación: un uso, reenviada, caducada, revocada, de otro estudio;
//  · dos confirmaciones a la vez: solo pasa una;
//  · carreras entre pedir, canjear y darse de alta; repetir tras perder la respuesta;
//  · la aceptación de las condiciones queda en la ficha; correo cambiado o distinto al confirmar;
//  · por las rutas de cobro: la cuenta que espera no paga como nueva, y sin sesión no se distingue quién espera;
//  · solo se firma el texto vigente de las condiciones;
//  · tope de 300 en espera por estudio, con y sin enlace y con cuentas a la vez;
//  · una pendiente caduca a los 30 días;
//  · el navegador no toca la tabla ni las funciones.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
// Claves de ensayo para que las rutas de cobro arranquen. El estudio de prueba no tiene cuenta de Stripe: no se llega a llamarlo.
process.env.STRIPE_SECRET_KEY = 'sk_test_ensayo_no_es_real';
process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = 'pk_test_ensayo_no_es_real';
process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3001';

const admin = clienteAdminLocal();
const sql = sqlLocal();
const estudios: StudioFixture[] = [];
const cuentas: string[] = [];
let contador = 0;
const idUnico = (p: string) => `${p}-acc-${process.pid}-${Date.now()}-${contador++}`;

type Ruta = { GET: (req: NextRequest) => Promise<Response>; POST: (req: NextRequest) => Promise<Response> };
let publica: Ruta;
let panel: Ruta;
let alta: Pick<Ruta, 'POST'>;
let a: StudioFixture;
let b: StudioFixture;

// El texto que vería en pantalla: el vigente del estudio, compuesto como lo compone el servidor.
let textoVigente: (studioId: string) => Promise<string>;
const textos = new Map<string, string>();
async function estudio(): Promise<StudioFixture> {
  const s = await crearStudioConPropietaria(admin);
  estudios.push(s);
  textos.set(s.studioId, await textoVigente(s.studioId));
  return s;
}

before(async () => {
  const { componerTextoLegalVigente } = await import('../../lib/legal-sellado.ts');
  textoVigente = async (id) => (await componerTextoLegalVigente(admin, id))!;
  publica = await import('../../app/api/public/acceso-ficha/route.ts') as unknown as Ruta;
  panel = await import('../../app/api/clientas/acceso/route.ts') as unknown as Ruta;
  alta = await import('../../app/api/public/socio/route.ts') as unknown as Pick<Ruta, 'POST'>;
  a = await estudio();
  b = await estudio();
});
after(async () => {
  await limpiarFixtures(admin, estudios);
  for (const id of cuentas) await admin.auth.admin.deleteUser(id).catch(() => {});
  await sql.end();
});

async function ok<T extends { error: { message: string } | null }>(que: string, p: PromiseLike<T>): Promise<T> {
  const r = await p;
  assert.ok(!r.error, `${que}: ${r.error?.message}`);
  return r;
}

interface Persona { id: string; email: string; token: string }
async function persona(email = `${idUnico('clienta')}@rls-test.invalid`): Promise<Persona> {
  const password = 'rls-test-password-1234';
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(data.user && !error, error?.message);
  cuentas.push(data.user.id);
  const c = clienteAnonLocal();
  const { data: s, error: e2 } = await c.auth.signInWithPassword({ email, password });
  assert.ok(s.session && !e2, e2?.message);
  return { id: data.user.id, email, token: s.session.access_token };
}
const tokenDeEquipo = async (s: StudioFixture) => (await s.comoPropietaria.auth.getSession()).data.session!.access_token;

/** Una ficha importada: sin cuenta y, salvo que se diga, sin correo. */
async function ficha(studioId: string, nombre: string, extra: { email?: string; telefono?: string } = {}): Promise<string> {
  const id = idUnico('socio');
  await ok('ficha', admin.from('socios').insert({
    id, studio_id: studioId, nombre, apellidos: 'Prueba', email: extra.email ?? null, telefono: extra.telefono ?? null,
  }));
  return id;
}
const fichasDe = async (studioId: string, authUserId: string) =>
  (await ok('fichas', admin.from('socios').select('id').eq('studio_id', studioId).eq('auth_user_id', authUserId))).data!.map((f) => f.id as string);
const cuantasFichas = async (studioId: string) =>
  (await admin.from('socios').select('id', { count: 'exact', head: true }).eq('studio_id', studioId)).count!;

// Cada petición con su IP: el límite de peticiones es por IP.
function peticion(url: string, token: string, cuerpo?: unknown): NextRequest {
  contador++;
  return new NextRequest(`http://localhost${url}`, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json',
      'x-forwarded-for': `10.${process.pid % 250}.${(contador >> 8) % 250}.${contador % 250}`,
    },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  });
}
const leer = async (r: Response) => ({ status: r.status, cuerpo: await r.json() as Record<string, unknown> });

const estado = async (p: Persona, s: StudioFixture) =>
  leer(await publica.GET(peticion(`/api/public/acceso-ficha?studioId=${s.studioId}`, p.token)));
const aceptar = (s: StudioFixture) => ({ fecha: new Date().toISOString(), firma: 'Persona Prueba', versionTexto: textos.get(s.studioId)! });
const pedir = async (p: Persona, s: StudioFixture, cuerpo: Record<string, unknown>) =>
  leer(await publica.POST(peticion('/api/public/acceso-ficha', p.token, {
    studioId: s.studioId, nombre: 'Persona Prueba', aceptacion: aceptar(s), ...cuerpo,
  })));
const filas = async (s: StudioFixture, p: Persona) =>
  (await ok('solicitudes', admin.from('accesos_ficha').select('id, estado, socio_id, email, nombre').eq('studio_id', s.studioId).eq('auth_user_id', p.id))).data!;
const invitar = async (s: StudioFixture, socioId: string) => {
  const r = await delEstudio(s, { accion: 'invitar', socioId });
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo.token as string;
};
const registrar = async (p: Persona, s: StudioFixture, extra: Record<string, unknown> = {}) =>
  leer(await alta.POST(peticion('/api/public/socio', p.token, {
    accion: 'registrar', studioId: s.studioId, id: idUnico('soc'), nombre: 'Persona Prueba', aceptacion: aceptar(s), ...extra,
  })));
const delEstudio = async (s: StudioFixture, cuerpo: Record<string, unknown>) =>
  leer(await panel.POST(peticion('/api/clientas/acceso', await tokenDeEquipo(s), cuerpo)));
type Lista = { solicitudes: { id: string; email: string; sugerida: string | null; coincide: string | null }[]; candidatas: { id: string }[] };
const lista = async (s: StudioFixture) =>
  (await leer(await panel.GET(peticion('/api/clientas/acceso', await tokenDeEquipo(s))))).cuerpo as unknown as Lista;
const solicitudDe = async (s: StudioFixture, p: Persona) => {
  const x = (await lista(s)).solicitudes.find((v) => v.email === p.email);
  assert.ok(x, 'no sale su solicitud');
  return x;
};

test('ya soy cliente: sin ficha duplicada, y al confirmar conserva la ficha de siempre con su cuota y sus recibos', async () => {
  const suya = await ficha(a.studioId, 'Lucía Importada', { telefono: '+34 600 11 22 33' });
  await ficha(a.studioId, 'Lucía Importada'); // homónima
  const planId = idUnico('plan');
  const susId = idUnico('sus');
  await ok('tarifa', admin.from('planes_tarifa').insert({ id: planId, studio_id: a.studioId, nombre: 'Mensual', precio: 60, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 }));
  await ok('cuota', admin.from('suscripciones').insert({ id: susId, studio_id: a.studioId, socio_id: suya, plan_id: planId, estado: 'ACTIVA', fecha_inicio: '2026-12-01' }));
  const p = await persona();

  assert.deepEqual((await estado(p, a)).cuerpo, { activo: true, conFicha: false, solicitud: null, preguntar: true });
  const antes = await cuantasFichas(a.studioId);
  const sinContestar = await registrar(p, a);
  assert.equal(sinContestar.status, 409);
  assert.equal(sinContestar.cuerpo.codigo, 'ELIGE_SI_ERES_CLIENTE');

  const pedida = await pedir(p, a, { accion: 'solicitar', nombre: 'Lucía Importada', telefono: '600112233' });
  assert.deepEqual(pedida.cuerpo, { ok: true, resultado: 'pendiente' }, 'la respuesta no cuenta nada de ninguna ficha');
  // Con la solicitud pendiente no se crea ficha ni diciendo que es la primera vez.
  const pendiente = await registrar(p, a, { primeraVez: true });
  assert.equal(pendiente.cuerpo.codigo, 'SOLICITUD_PENDIENTE');
  assert.equal(await cuantasFichas(a.studioId), antes);

  const sol = await solicitudDe(a, p);
  assert.deepEqual([sol.sugerida, sol.coincide], [suya, 'telefono']);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: suya })).status, 200);

  assert.deepEqual(await fichasDe(a.studioId, p.id), [suya]);
  assert.equal(await cuantasFichas(a.studioId), antes);
  const { data: f } = await admin.from('socios').select('email, telefono, aceptacion_firma, aceptacion_origen, aceptacion_fecha').eq('id', suya).single();
  assert.deepEqual([f!.email, f!.telefono], [p.email, '+34 600 11 22 33']);
  // Las condiciones que aceptó al pedir, con su traza.
  assert.deepEqual([f!.aceptacion_firma, f!.aceptacion_origen, !!f!.aceptacion_fecha], ['Persona Prueba', 'PORTAL', true]);
  const { data: eventos } = await admin.from('aceptaciones_contrato_eventos').select('actor_uid, origen, texto_hash').eq('socio_id', suya);
  assert.equal(eventos!.length, 1);
  assert.deepEqual([eventos![0].actor_uid, eventos![0].origen, String(eventos![0].texto_hash).length], [p.id, 'PORTAL', 64]);
  const { data: cuota } = await admin.from('suscripciones').select('socio_id, estado').eq('id', susId).single();
  assert.deepEqual([cuota!.socio_id, cuota!.estado], [suya, 'ACTIVA']);
  assert.equal((await estado(p, a)).cuerpo.conFicha, true);
  const repetida = await registrar(p, a);
  assert.equal(repetida.status, 200, JSON.stringify(repetida.cuerpo));
  assert.equal(await cuantasFichas(a.studioId), antes);
  // Resuelta, la fila no conserva ningún dato de la persona.
  const { data: fila } = await admin.from('accesos_ficha')
    .select('estado, nombre, telefono, email, condiciones_firma, ip_hmac, user_agent').eq('id', sol.id).single();
  assert.deepEqual(Object.values(fila!), ['APROBADA', null, null, null, null, null, null]);
});

test('aislamiento: el otro estudio ni la ve ni la confirma, y no se vincula a una ficha ajena', async () => {
  const enB = await ficha(b.studioId, 'Marta Otra');
  const enA = await ficha(a.studioId, 'Marta Otra');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Marta Otra' });
  const sol = await solicitudDe(a, p);
  assert.equal((await lista(b)).solicitudes.some((x) => x.id === sol.id), false);
  assert.equal((await delEstudio(b, { accion: 'aprobar', id: sol.id, socioId: enB })).status, 409);
  assert.equal((await delEstudio(b, { accion: 'rechazar', id: sol.id })).status, 409);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: enB })).status, 409);
  assert.deepEqual(await fichasDe(b.studioId, p.id), []);

  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: enA })).status, 200);
  // Con ficha en A, en B sigue siendo alguien sin ficha: pide aparte y no arrastra nada.
  assert.deepEqual((await estado(p, b)).cuerpo, { activo: true, conFicha: false, solicitud: null, preguntar: true });
  await pedir(p, b, { accion: 'solicitar', nombre: 'Marta Otra' });
  assert.equal((await delEstudio(b, { accion: 'aprobar', id: (await solicitudDe(b, p)).id, socioId: enB })).status, 200);
  assert.deepEqual(await fichasDe(a.studioId, p.id), [enA]);
  assert.deepEqual(await fichasDe(b.studioId, p.id), [enB]);
});

test('dos confirmaciones a la vez: una ficha solo queda para una cuenta', async () => {
  const una = await ficha(a.studioId, 'Nora Disputada');
  const [p, q] = [await persona(), await persona()];
  await pedir(p, a, { accion: 'solicitar', nombre: 'Nora Disputada' });
  await pedir(q, a, { accion: 'solicitar', nombre: 'Nora Disputada' });
  const [sp, sq] = [await solicitudDe(a, p), await solicitudDe(a, q)];
  const r = await Promise.all([
    delEstudio(a, { accion: 'aprobar', id: sp.id, socioId: una }),
    delEstudio(a, { accion: 'aprobar', id: sq.id, socioId: una }),
  ]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await fichasDe(a.studioId, p.id)).length + (await fichasDe(a.studioId, q.id)).length, 1);
});

test('si entra en una ficha por otro camino, la solicitud se anula y no se le da una segunda', async () => {
  const destino = await ficha(a.studioId, 'Olga Doble');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Olga Doble' });
  const sol = await solicitudDe(a, p);
  const otra = await ficha(a.studioId, 'Olga Doble');
  await ok('ya con ficha', admin.from('socios').update({ auth_user_id: p.id }).eq('id', otra));
  assert.deepEqual((await filas(a, p)).map((x) => [x.estado, x.nombre, x.email]), [['ANULADA', null, null]]);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: destino })).status, 409);
  assert.deepEqual(await fichasDe(a.studioId, p.id), [otra]);
});

test('con su correo ya en la ficha entra directa, y sin fichas por reclamar el alta es la de siempre', async () => {
  const p = await persona();
  const suya = await ficha(a.studioId, 'Paula Con Correo', { email: p.email });
  assert.equal((await estado(p, a)).cuerpo.conFicha, true);
  assert.equal((await registrar(p, a)).status, 200);
  assert.deepEqual(await fichasDe(a.studioId, p.id), [suya]);

  const c = await estudio();
  const nueva = await persona();
  assert.equal((await estado(nueva, c)).cuerpo.preguntar, false);
  assert.equal((await registrar(nueva, c)).status, 200);
  assert.equal((await fichasDe(c.studioId, nueva.id)).length, 1);
});

test('«es mi primera vez» y anular la solicitud dejan darse de alta', async () => {
  await ficha(a.studioId, 'Quien Sea');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Rosa Nueva' });
  assert.equal((await pedir(p, a, { accion: 'anular' })).status, 200);
  assert.equal((await registrar(p, a, { primeraVez: true })).status, 200);
  assert.equal((await fichasDe(a.studioId, p.id)).length, 1);
});

test('invitación: vale una vez, reenviada no sirve y canjearla no vincula nada', async () => {
  const suya = await ficha(a.studioId, 'Sara Invitada');
  const r = await delEstudio(a, { accion: 'invitar', socioId: suya });
  assert.equal(r.status, 200);
  const token = r.cuerpo.token as string;
  const { data: guardada } = await admin.from('accesos_ficha').select('token_hash').eq('socio_id', suya).eq('estado', 'INVITADA').single();
  assert.notEqual(guardada!.token_hash, token, 'el enlace no se guarda en claro');

  const p = await persona();
  const canje = await pedir(p, a, { accion: 'canjear', token });
  assert.deepEqual(canje.cuerpo, { ok: true, resultado: 'pendiente' });
  assert.deepEqual(await fichasDe(a.studioId, p.id), [], 'canjear no vincula');
  assert.equal((await pedir(p, a, { accion: 'canjear', token })).status, 200, 'repetir con la misma cuenta');
  const otra = await persona();
  assert.equal((await pedir(otra, a, { accion: 'canjear', token })).status, 410, 'enlace reenviado o ya usado');

  const sol = await solicitudDe(a, p);
  assert.deepEqual([sol.sugerida, sol.coincide], [suya, 'invitacion']);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: suya })).status, 200);
  assert.deepEqual(await fichasDe(a.studioId, p.id), [suya]);
  assert.equal((await delEstudio(a, { accion: 'invitar', socioId: suya })).status, 409, 'ya tiene cuenta');
});

test('invitación: anulada, sustituida, caducada o de otro estudio contestan lo mismo', async () => {
  const suya = await ficha(a.studioId, 'Tina Caduca');
  const p = await persona();
  const crear = async () => (await delEstudio(a, { accion: 'invitar', socioId: suya })).cuerpo.token as string;
  const sustituida = await crear();
  const anulada = await crear();
  await delEstudio(a, { accion: 'revocar', socioId: suya });
  const caducada = await crear();
  await ok('caducar', admin.from('accesos_ficha').update({ expira_en: new Date(Date.now() - 1000).toISOString() }).eq('socio_id', suya).eq('estado', 'INVITADA'));
  const respuestas = [];
  for (const token of [sustituida, anulada, caducada, 'x'.repeat(43), 'corto']) respuestas.push(await pedir(p, a, { accion: 'canjear', token }));
  const vigente = await crear();
  respuestas.push(await pedir(p, b, { accion: 'canjear', token: vigente }));
  assert.deepEqual(respuestas.map((x) => x.status), [410, 410, 410, 410, 410, 410]);
  assert.equal(new Set(respuestas.map((x) => JSON.stringify(x.cuerpo))).size, 1);
  assert.equal((await delEstudio(b, { accion: 'invitar', socioId: suya })).status, 404, 'ficha de otro estudio');
});

test('con una solicitud pendiente la base no deja nacer otra ficha, y pedir y darse de alta a la vez no dejan las dos', async () => {
  await ficha(a.studioId, 'Por Reclamar');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Vera Carrera' });
  const directa = await admin.from('socios').insert({ id: idUnico('socio'), studio_id: a.studioId, nombre: 'Vera', apellidos: '', auth_user_id: p.id });
  assert.match(directa.error?.message ?? '', /solicitud_pendiente/);

  for (let i = 0; i < 4; i++) {
    const q = await persona();
    await Promise.all([pedir(q, a, { accion: 'solicitar', nombre: 'Vera Carrera' }), registrar(q, a, { primeraVez: true })]);
    const pendientes = (await filas(a, q)).filter((x) => x.estado === 'PENDIENTE').length;
    const creadas = (await fichasDe(a.studioId, q.id)).length;
    assert.equal(pendientes + creadas, 1, `intento ${i}: ${pendientes} pendientes y ${creadas} fichas`);
  }
});

test('enlace con solicitud ya hecha: un solo paso, y repetirlo tras perder la respuesta no cambia nada', async () => {
  const suya = await ficha(a.studioId, 'Wanda Enlace');
  const token = await invitar(a, suya);
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Wanda Enlace' });
  // Dos toques a la vez y otro después: la misma solicitud, apuntada a la ficha.
  const dos = await Promise.all([pedir(p, a, { accion: 'canjear', token }), pedir(p, a, { accion: 'canjear', token })]);
  dos.push(await pedir(p, a, { accion: 'canjear', token }));
  assert.deepEqual(dos.map((x) => x.status), [200, 200, 200]);
  assert.deepEqual((await filas(a, p)).map((x) => [x.estado, x.socio_id]), [['PENDIENTE', suya]]);
  assert.equal((await pedir(await persona(), a, { accion: 'canjear', token })).status, 410);

  // El estudio retira el enlace: lo pedido con él tampoco vale.
  const sol = await solicitudDe(a, p);
  await delEstudio(a, { accion: 'revocar', socioId: suya });
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: suya })).status, 409);
  assert.deepEqual(await fichasDe(a.studioId, p.id), []);
});

test('un rechazo anterior no esconde la solicitud hecha después con un enlace', async () => {
  const suya = await ficha(a.studioId, 'Xenia Rechazada');
  const token = await invitar(a, suya);
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Xenia Rechazada' });
  assert.equal((await delEstudio(a, { accion: 'rechazar', id: (await solicitudDe(a, p)).id })).status, 200);
  assert.equal((await pedir(p, a, { accion: 'canjear', token })).status, 200);
  assert.equal((await estado(p, a)).cuerpo.solicitud, 'pendiente');
  assert.equal((await registrar(p, a, { primeraVez: true })).cuerpo.codigo, 'SOLICITUD_PENDIENTE');
});

test('sin aceptar las condiciones no se pide ni se gasta el enlace', async () => {
  const suya = await ficha(a.studioId, 'Yaiza Sin Firma');
  const token = await invitar(a, suya);
  const p = await persona();
  assert.equal((await pedir(p, a, { accion: 'solicitar', aceptacion: undefined })).status, 400);
  assert.equal((await pedir(p, a, { accion: 'canjear', token, aceptacion: { fecha: 'x', firma: '', versionTexto: 'x' } })).status, 400);
  assert.deepEqual(await filas(a, p), []);
  assert.equal((await pedir(p, a, { accion: 'canjear', token })).status, 200);
});

test('un texto que no es el vigente no se da por firmado: ni solicitud ni enlace gastado', async () => {
  const c = await estudio();
  const suya = await ficha(c.studioId, 'Nuria Condiciones');
  const token = await invitar(c, suya);
  const p = await persona();
  const viejo = { ...aceptar(c), versionTexto: `${textos.get(c.studioId)}\n\nCláusula que ya no está.` };
  for (const cuerpo of [{ accion: 'solicitar' }, { accion: 'canjear', token }]) {
    const r = await pedir(p, c, { ...cuerpo, aceptacion: viejo });
    assert.deepEqual([r.status, r.cuerpo.codigo], [409, 'CONDICIONES_CAMBIADAS']);
  }
  assert.deepEqual(await filas(c, p), []);
  // El estudio cambia sus términos: lo que se leyó antes deja de valer, y lo de ahora sí.
  const antes = aceptar(c);
  await ok('términos', admin.from('studios').update({ terminos_servicio: 'Términos nuevos del estudio de prueba.' }).eq('id', c.studioId));
  assert.equal((await pedir(p, c, { accion: 'canjear', token, aceptacion: antes })).status, 409);
  textos.set(c.studioId, await textoVigente(c.studioId));
  assert.equal((await pedir(p, c, { accion: 'canjear', token })).status, 200);
});

test('tope de espera: 300 por estudio, con enlace o sin él y con cuentas a la vez, y ninguna se esconde', async (t) => {
  const c = await estudio();
  const invitaciones: string[] = [];
  for (const nombre of ['Una', 'Dos', 'Tres']) invitaciones.push(await invitar(c, await ficha(c.studioId, `Tope ${nombre}`)));
  const ids = Array.from({ length: 299 }, () => randomUUID());
  t.after(async () => { await sql`delete from auth.users where id = any(${ids}::uuid[])`; });
  await sql`insert into auth.users (id, email) select x, 'tope-' || x::text || '@rls-test.invalid' from unnest(${ids}::uuid[]) as x`;
  await sql`
    insert into public.accesos_ficha (studio_id, estado, auth_user_id, email, nombre)
    select ${c.studioId}, 'PENDIENTE', id, email, 'En cola' from auth.users where id = any(${ids}::uuid[])`;
  const enEspera = async () => (await admin.from('accesos_ficha').select('id', { count: 'exact', head: true })
    .eq('studio_id', c.studioId).eq('estado', 'PENDIENTE')).count!;

  // Queda un hueco y llegan cuatro cuentas a la vez, dos pidiendo y dos canjeando.
  const gente = [await persona(), await persona(), await persona(), await persona()];
  const cuerpos = [
    { accion: 'solicitar' }, { accion: 'solicitar' },
    { accion: 'canjear', token: invitaciones[0] }, { accion: 'canjear', token: invitaciones[1] },
  ];
  const r = await Promise.all(gente.map((p, i) => pedir(p, c, cuerpos[i])));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 429, 429, 429]);
  assert.equal(await enEspera(), 300);
  assert.equal((await lista(c)).solicitudes.length, 300, 'el panel las enseña todas');

  // La 301 no entra ni con enlace, y el enlace no se gasta. Repetir la que ya está sí se puede.
  const tarde = await persona();
  assert.equal((await pedir(tarde, c, { accion: 'solicitar' })).status, 429);
  assert.equal((await pedir(tarde, c, { accion: 'canjear', token: invitaciones[2] })).status, 429);
  const dentro = r.findIndex((x) => x.status === 200);
  assert.equal((await pedir(gente[dentro], c, cuerpos[dentro])).status, 200);
  assert.equal(await enEspera(), 300);

  // Al resolver una hay hueco otra vez, y el mismo enlace vale.
  await ok('una menos', admin.from('accesos_ficha').update({ estado: 'RECHAZADA' }).eq('studio_id', c.studioId).eq('auth_user_id', ids[0]));
  assert.equal((await pedir(tarde, c, { accion: 'canjear', token: invitaciones[2] })).status, 200);
  assert.equal(await enEspera(), 300);
});

test('si la ficha ya tenía condiciones firmadas no se pisan, y lo que acepta la cuenta queda igualmente en el historial', async () => {
  const suya = await ficha(a.studioId, 'Dora Firmada');
  const antes = '2025-03-01T10:00:00+00:00';
  await ok('firma anterior', admin.from('socios').update({ aceptacion_fecha: antes, aceptacion_firma: 'Dora Anterior', aceptacion_origen: 'MOSTRADOR' }).eq('id', suya));
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Dora Firmada' });
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: (await solicitudDe(a, p)).id, socioId: suya })).status, 200);
  const { data: f } = await admin.from('socios').select('aceptacion_fecha, aceptacion_firma, aceptacion_origen').eq('id', suya).single();
  assert.deepEqual([new Date(f!.aceptacion_fecha as string).getTime(), f!.aceptacion_firma, f!.aceptacion_origen], [new Date(antes).getTime(), 'Dora Anterior', 'MOSTRADOR']);
  const { data: eventos } = await admin.from('aceptaciones_contrato_eventos').select('actor_uid, firma').eq('socio_id', suya);
  assert.deepEqual(eventos, [{ actor_uid: p.id, firma: 'Persona Prueba' }]);
});

test('al confirmar: un correo distinto en la ficha se confirma aparte y uno cambiado obliga a mirar otra vez', async () => {
  const conOtro = await ficha(a.studioId, 'Zaira Correo', { email: `${idUnico('viejo')}@rls-test.invalid` });
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Zaira Correo' });
  const sol = await solicitudDe(a, p);
  const sinConfirmar = await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: conOtro });
  assert.deepEqual([sinConfirmar.status, sinConfirmar.cuerpo.codigo], [409, 'correo_distinto']);
  assert.deepEqual(await fichasDe(a.studioId, p.id), []);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: conOtro, confirmaCorreo: true })).status, 200);
  const { data: f } = await admin.from('socios').select('email').eq('id', conOtro).single();
  assert.equal(f!.email, p.email);

  const otraFicha = await ficha(a.studioId, 'Zoe Cambia');
  const q = await persona();
  await pedir(q, a, { accion: 'solicitar', nombre: 'Zoe Cambia' });
  const solQ = await solicitudDe(a, q);
  const nuevo = `${idUnico('nuevo')}@rls-test.invalid`;
  const cambio = await admin.auth.admin.updateUserById(q.id, { email: nuevo, email_confirm: true });
  assert.ok(!cambio.error, cambio.error?.message);
  const primera = await delEstudio(a, { accion: 'aprobar', id: solQ.id, socioId: otraFicha });
  assert.deepEqual([primera.status, primera.cuerpo.codigo], [409, 'correo_cambiado']);
  assert.equal((await lista(a)).solicitudes.find((x) => x.id === solQ.id)!.email, nuevo);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: solQ.id, socioId: otraFicha })).status, 200);
  const { data: g } = await admin.from('socios').select('email').eq('id', otraFicha).single();
  assert.equal(g!.email, nuevo);
});

test('si entretanto ha nacido otra ficha con su correo, no se mezcla sola', async () => {
  const destino = await ficha(a.studioId, 'Alba Compra');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Alba Compra' });
  const sol = await solicitudDe(a, p);
  await ficha(a.studioId, 'Cliente', { email: p.email }); // p. ej. un pago sin cuenta
  const r = await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: destino });
  assert.deepEqual([r.status, r.cuerpo.codigo], [409, 'correo_en_otra_ficha']);
  assert.deepEqual(await fichasDe(a.studioId, p.id), []);
});

test('cobro: la cuenta que espera no paga como nueva, y sin sesión no se distingue quién tiene una solicitud', async () => {
  const cobros = [
    (await import('../../app/api/public/checkout-embebido/route.ts') as unknown as Pick<Ruta, 'POST'>).POST,
    (await import('../../app/api/stripe/checkout/route.ts') as unknown as Pick<Ruta, 'POST'>).POST,
  ];
  const planId = idUnico('plan-suelta');
  await ok('suelta', admin.from('planes_tarifa').insert({ id: planId, studio_id: a.studioId, nombre: 'Suelta', precio: 15, tipo: 'PUNTUAL', activo: true }));
  await ficha(a.studioId, 'Berta Paga');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Berta Paga' });
  for (const cobrar of cobros) {
    const pagar = async (socioEmail: string, token?: string) => leer(await cobrar(peticion('/api/cobro', token ?? '', {
      studioId: a.studioId, planId, sesionId: 'clase-que-no-existe', socioEmail, socioNombre: 'Persona Prueba',
    })));
    // El intento de saltárselo escribiendo otro correo: manda la cuenta de la sesión.
    const conSesion = await pagar(`${idUnico('otro')}@rls-test.invalid`, p.token);
    assert.deepEqual([conSesion.status, conSesion.cuerpo.codigo], [409, 'SOLICITUD_PENDIENTE']);
    // Sin sesión, el correo que espera y uno que nadie tiene reciben exactamente lo mismo.
    const conPendiente = await pagar(p.email);
    const desconocido = await pagar(`${idUnico('nadie')}@rls-test.invalid`);
    assert.deepEqual(conPendiente, desconocido);
    assert.notEqual(conPendiente.cuerpo.codigo, 'SOLICITUD_PENDIENTE');
  }
});

test('una solicitud sin contestar deja de valer a los 30 días', async () => {
  const suya = await ficha(a.studioId, 'Celia Vieja');
  const p = await persona();
  await pedir(p, a, { accion: 'solicitar', nombre: 'Celia Vieja' });
  const sol = await solicitudDe(a, p);
  await ok('envejecer', admin.from('accesos_ficha').update({ creada_en: new Date(Date.now() - 31 * 86_400_000).toISOString() }).eq('id', sol.id));
  assert.equal((await lista(a)).solicitudes.some((x) => x.id === sol.id), false);
  assert.equal((await delEstudio(a, { accion: 'aprobar', id: sol.id, socioId: suya })).status, 409);
  assert.equal((await estado(p, a)).cuerpo.solicitud, null);
  assert.equal((await registrar(p, a, { primeraVez: true })).status, 200);
});

test('suprimir la ficha se lleva sus invitaciones', async () => {
  const suya = await ficha(a.studioId, 'Uma Borrada');
  await delEstudio(a, { accion: 'invitar', socioId: suya });
  // Por la función real de supresión, no tocando la columna a mano.
  await ok('suprimir', admin.rpc('anonimizar_socio', { p_studio_id: a.studioId, p_socio_id: suya }));
  const { data } = await admin.from('accesos_ficha').select('id').eq('socio_id', suya);
  assert.deepEqual(data, []);
});

test('el navegador no toca la tabla ni las funciones', async () => {
  const pedirSql = 'public.pedir_ficha_clienta(text, uuid, text, text, text, text, text, text, boolean, text, text)';
  const vincularSql = 'public.vincular_ficha_clienta(text, uuid, text, uuid, boolean)';
  const [t] = await sql`
    select has_table_privilege('authenticated', 'public.accesos_ficha', 'select') as leer,
           has_table_privilege('anon', 'public.accesos_ficha', 'insert') as escribir,
           has_function_privilege('authenticated', ${pedirSql}::text, 'execute') as pide,
           has_function_privilege('anon', ${pedirSql}::text, 'execute') as pide_anonimo,
           has_function_privilege('authenticated', ${vincularSql}::text, 'execute') as equipo,
           has_function_privilege('anon', ${vincularSql}::text, 'execute') as anonimo`;
  assert.deepEqual({ ...t }, { leer: false, escribir: false, pide: false, pide_anonimo: false, equipo: false, anonimo: false });
  const { error } = await a.comoPropietaria.from('accesos_ficha').select('id');
  assert.ok(error, 'ni la propietaria la lee desde el navegador');
});
