// Lo que un instructor puede tocar desde Manager, con las RUTAS reales contra el Supabase LOCAL del job
// `calidad-rls`: sustituciones, baja, calendario del estudio y salud. Datos ficticios; no sale ningún correo.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();

let ofertas: typeof import('../../app/api/portal/instructora/ofertas/route.ts');
let baja: typeof import('../../app/api/portal/instructora/baja/route.ts');
let alumnas: typeof import('../../app/api/portal/instructora/alumnas/route.ts');
let agenda: typeof import('../../app/api/gestion/agenda/route.ts');

let A: StudioFixture;
let B: StudioFixture;
let yo: InstructoraFixture;
let otra: InstructoraFixture;
let token: string;
const sueltos: InstructoraFixture[] = [];
const sedes: StudioFixture[] = [];
const slugA = `st-${randomUUID()}`;
const slugB = `st-${randomUUID()}`;

before(async () => {
  ofertas = await import('../../app/api/portal/instructora/ofertas/route.ts');
  baja = await import('../../app/api/portal/instructora/baja/route.ts');
  alumnas = await import('../../app/api/portal/instructora/alumnas/route.ts');
  agenda = await import('../../app/api/gestion/agenda/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  for (const [s, slug] of [[A, slugA], [B, slugB]] as const) {
    assert.ifError((await admin.from('studios').update({ slug }).eq('id', s.studioId)).error);
  }
  yo = await crearInstructora(admin, A.studioId);
  otra = await crearInstructora(admin, A.studioId);
  token = (await yo.comoInstructora.auth.getSession()).data.session!.access_token;
});
after(async () => {
  for (const i of [yo, otra, ...sueltos].filter(Boolean)) await limpiarInstructora(admin, i).catch(() => {});
  await limpiarFixtures(admin, [...sedes, A, B].filter(Boolean));
});

let ip = 0;
/** Cada petición desde una IP distinta: el límite por IP no es lo que se prueba aquí. */
const peticion = (ruta: string, cuerpo: Record<string, unknown>) => new NextRequest(`http://localhost${ruta}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-forwarded-for': `10.8.0.${++ip}` },
  body: JSON.stringify(cuerpo),
});
async function llamar(ruta: { POST: (r: NextRequest) => Promise<Response> }, path: string, cuerpo: Record<string, unknown>) {
  const r = await ruta.POST(peticion(path, cuerpo));
  return { status: r.status, body: await r.json() as Record<string, unknown> };
}
const pedirBaja = (sesionId: string, slug = slugA) => llamar(baja, '/api/portal/instructora/baja', { slug, sesionId });
const oferta = (cuerpo: Record<string, unknown>, slug = slugA) => llamar(ofertas, '/api/portal/instructora/ofertas', { slug, ...cuerpo });
const cliente = (cuerpo: Record<string, unknown>) => llamar(alumnas, '/api/portal/instructora/alumnas', { slug: slugA, ...cuerpo });

const DIA = 24 * 60 * 60 * 1000;
/** Una clase dentro de tres días. Cada una en su hueco: un instructor no puede tener dos solapadas. */
let hueco = 0;
async function clase(studioId: string, instructorId: string | null) {
  const id = `ses-${randomUUID()}`;
  const inicio = new Date(Date.now() + 3 * DIA + hueco++ * 2 * 60 * 60_000);
  assert.ifError((await admin.from('sesiones').insert({
    id, studio_id: studioId, instructor_id: instructorId, aforo_maximo: 8, cancelada: false,
    inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  })).error);
  return id;
}
async function sustitucion(studioId: string, sesionId: string, campos: Record<string, unknown>) {
  const id = `sus-${randomUUID()}`;
  assert.ifError((await admin.from('sustituciones').insert({
    id, studio_id: studioId, sesion_id: sesionId, ranking: [], candidata_actual: 0, ...campos,
  })).error);
  return id;
}

test('no puede darse de baja de la clase de un compañero ni en otro estudio', async () => {
  const ajena = await clase(A.studioId, otra.instructorId);
  assert.equal((await pedirBaja(ajena)).status, 404);
  const deB = await clase(B.studioId, null);
  assert.equal((await pedirBaja(deB)).status, 404);
  assert.equal((await pedirBaja(deB, slugB)).status, 401);
});

test('no contesta una oferta que no es suya, ni de otro estudio', async () => {
  const ajena = await sustitucion(A.studioId, await clase(A.studioId, otra.instructorId), {
    instructor_original_id: otra.instructorId, estado: 'contactando',
    ranking: [{ instructor_id: otra.instructorId, nombre: 'Ficticia' }],
  });
  assert.equal((await oferta({ accion: 'aceptar', sustitucionId: ajena })).status, 409);
  const deB = await sustitucion(B.studioId, await clase(B.studioId, null), { estado: 'contactando' });
  assert.equal((await oferta({ accion: 'aceptar', sustitucionId: deB })).status, 404);
  assert.equal((await oferta({ accion: 'listar' }, slugB)).status, 401);
  const lista = await oferta({ accion: 'listar' });
  assert.deepEqual(lista.body.ofertas, []);
});

test('quien aceptó cubrir una clase no lee «ya avisado» al querer dejarla', async () => {
  const sesionId = await clase(A.studioId, yo.instructorId);
  await sustitucion(A.studioId, sesionId, {
    instructor_original_id: otra.instructorId, estado: 'confirmada', sustituta_final_id: yo.instructorId,
  });
  const r = await pedirBaja(sesionId);
  assert.equal(r.status, 409);
  assert.match(String(r.body.error), /avisa directamente al estudio/);
});

test('el calendario es el de su estudio, con recuentos y sin ningún cliente', async () => {
  const deMiCompanero = await clase(A.studioId, otra.instructorId);
  const deOtroEstudio = await clase(B.studioId, null);
  const socio = await crearSocia(admin, A.studioId);
  assert.ifError((await admin.from('reservas').insert({
    id: `res-${randomUUID()}`, studio_id: A.studioId, sesion_id: deMiCompanero, socio_id: socio, estado: 'CONFIRMADA',
  })).error);
  const dia = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(Date.now() + ms);

  const r = await llamar(agenda, '/api/gestion/agenda', { desde: dia(0), hasta: dia(6 * DIA) });
  assert.equal(r.status, 200);
  const texto = JSON.stringify(r.body);
  assert.ok(texto.includes(deMiCompanero));
  assert.ok(!texto.includes(deOtroEstudio));
  assert.ok(!texto.includes(socio));
});

test('salud: solo de sus clientes, solo con consentimiento y, si el estudio la exige, con dos pasos', async () => {
  const mia = await clase(A.studioId, yo.instructorId);
  const suyo = await crearSocia(admin, A.studioId);
  const ajeno = await crearSocia(admin, A.studioId);
  assert.ifError((await admin.from('reservas').insert({
    id: `res-${randomUUID()}`, studio_id: A.studioId, sesion_id: mia, socio_id: suyo, estado: 'CONFIRMADA',
  })).error);
  const nota = { textoLibre: 'Bien', progreso: '', alertas: '', planProximaSesion: '', sesionId: null };
  // El ajeno es cliente de la clase de un compañero y ha dado su consentimiento: lo que
  // lo deja fuera es que la clase no es suya, no que le falte nada.
  assert.ifError((await admin.from('reservas').insert({
    id: `res-${randomUUID()}`, studio_id: A.studioId, sesion_id: await clase(A.studioId, otra.instructorId), socio_id: ajeno, estado: 'CONFIRMADA',
  })).error);
  assert.ifError((await admin.from('socios').update({ consentimiento_salud_fecha: new Date().toISOString() }).eq('id', ajeno)).error);

  for (const accion of ['salud', 'ficha', 'nota']) {
    assert.equal((await cliente({ accion, socioId: ajeno, nota })).status, 404, accion);
  }
  const mios = ((await cliente({ accion: 'listar' })).body.alumnas as { socioId: string }[]).map((a) => a.socioId);
  assert.ok(mios.includes(suyo));
  assert.ok(!mios.includes(ajeno));
  const sinConsentimiento = await cliente({ accion: 'salud', socioId: suyo });
  assert.equal(sinConsentimiento.status, 200);
  assert.notEqual(sinConsentimiento.body.consentimiento, 'VIGENTE');
  assert.equal(sinConsentimiento.body.notas, undefined);
  assert.equal((await cliente({ accion: 'nota', socioId: suyo, nota })).status, 409);

  assert.ifError((await admin.from('socios').update({ consentimiento_salud_fecha: new Date().toISOString() }).eq('id', suyo)).error);
  assert.equal((await cliente({ accion: 'salud', socioId: suyo })).body.consentimiento, 'VIGENTE');

  assert.ifError((await admin.from('studios').update({ exigir_doble_factor: true }).eq('id', A.studioId)).error);
  try {
    for (const accion of ['salud', 'nota']) {
      const r = await cliente({ accion, socioId: suyo, nota });
      assert.equal(r.status, 403, accion);
      assert.equal(r.body.codigo, 'doble_factor_requerido', accion);
    }
    // Lo que no es salud sigue como estaba.
    assert.equal((await cliente({ accion: 'listar' })).status, 200);
  } finally {
    assert.ifError((await admin.from('studios').update({ exigir_doble_factor: false }).eq('id', A.studioId)).error);
  }
});

/** El calendario con la sesión de `quien`, con lo que un cliente manipulado podría añadir. */
async function calendario(quien: string, extra: Record<string, unknown> = {}, cabeceras: Record<string, string> = {}) {
  const dia = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(Date.now() + ms);
  const r = await agenda.POST(new NextRequest('http://localhost/api/gestion/agenda', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quien}`, 'x-forwarded-for': `10.8.1.${++ip}`, ...cabeceras },
    body: JSON.stringify({ desde: dia(0), hasta: dia(6 * DIA), ...extra }),
  }));
  return { status: r.status, texto: await r.text() };
}
/** Un instructor nuevo del estudio A, con su sesión. Nuevo en cada caso: el servidor cachea las fichas unos segundos. */
async function otroInstructor() {
  const quien = await crearInstructora(admin, A.studioId);
  sueltos.push(quien);
  return { ...quien, token: (await quien.comoInstructora.auth.getSession()).data.session!.access_token };
}

test('el calendario no cambia de estudio ni de sede aunque se pida', async () => {
  // Otra sede de la misma propietaria, donde este instructor no tiene ficha.
  const sede = await crearStudioConPropietaria(admin);
  sedes.push(sede);
  assert.ifError((await admin.from('studios').update({ owner_auth_user_id: A.authUserId }).eq('id', sede.studioId)).error);
  const deA = await clase(A.studioId, null);
  const deOtroEstudio = await clase(B.studioId, null);
  const deOtraSede = await clase(sede.studioId, null);
  const quien = await otroInstructor();

  for (const destino of [B.studioId, sede.studioId]) {
    assert.ifError((await admin.from('sesion_activa').upsert({ auth_user_id: quien.authUserId, studio_id: destino })).error);
    const r = await calendario(quien.token, { studioId: destino }, { 'x-studio-id': destino });
    assert.equal(r.status, 200);
    assert.ok(r.texto.includes(deA));
    assert.ok(!r.texto.includes(deOtroEstudio));
    assert.ok(!r.texto.includes(deOtraSede));
  }
});

test('un instructor de baja o con el acceso quitado no ve el calendario', async () => {
  const deBaja = await otroInstructor();
  assert.ifError((await admin.from('instructores').update({ activo: false }).eq('id', deBaja.instructorId)).error);
  assert.equal((await calendario(deBaja.token)).status, 401);

  const sinAcceso = await otroInstructor();
  assert.ifError((await admin.rpc('usuarios_cambiar_acceso', {
    p_studio_id: A.studioId, p_instructor_id: sinAcceso.instructorId, p_actor_uid: A.authUserId,
    p_actor_rol: 'PROPIETARIO', p_quitar: true,
  })).error);
  assert.equal((await calendario(sinAcceso.token)).status, 401);
});

test('de baja en el estudio, no entra a nada', async () => {
  assert.ifError((await admin.from('instructores').update({ activo: false }).eq('id', yo.instructorId)).error);
  const sesionId = await clase(A.studioId, yo.instructorId);
  assert.equal((await pedirBaja(sesionId)).status, 401);
  assert.equal((await oferta({ accion: 'listar' })).status, 401);
  assert.equal((await cliente({ accion: 'listar' })).status, 401);
});
