// ROOM 58 · Alta mínima y controles de menores / salud / IA desde sus ENTRADAS REALES (los manejadores de app/api/**
// llamados en proceso con una petición HTTP y una sesión de verdad), contra el Supabase local del job `calidad-rls`.
// ENSAYO TÉCNICO con datos ficticios: no hay red hacia Stripe ni IA ni correo (cada guardia corta ANTES de llegar a
// ellos y eso es justo lo que se comprueba). No sustituye la validación en el panel real ni ninguna aprobación externa.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();
const fixtures: StudioFixture[] = [];
let f: StudioFixture;
let token: string;
let politica: typeof import('../../app/api/estudio/politica-datos/route.ts');
let alta: typeof import('../../app/api/public/politica-alta/route.ts');
let salud: typeof import('../../app/api/socios/[id]/consentimiento-salud/route.ts');
let ia: typeof import('../../app/api/migracion/analizar/route.ts');
let importar: typeof import('../../app/api/socios/import/route.ts');

before(async () => {
  [politica, alta, salud, ia, importar] = await Promise.all([
    import('../../app/api/estudio/politica-datos/route.ts'),
    import('../../app/api/public/politica-alta/route.ts'),
    import('../../app/api/socios/[id]/consentimiento-salud/route.ts'),
    import('../../app/api/migracion/analizar/route.ts'),
    import('../../app/api/socios/import/route.ts'),
  ]);
  f = await crearStudioConPropietaria(admin); fixtures.push(f);
  token = (await f.comoPropietaria.auth.getSession()).data.session!.access_token;
});
after(async () => { await limpiarFixtures(admin, fixtures); await sql.end(); });

const req = (url: string, init: { method?: string; token?: string | null; json?: unknown; form?: FormData } = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: init.method ?? 'GET',
    headers: { ...(init.token === null ? {} : { Authorization: `Bearer ${init.token ?? token}` }), ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.form,
  });
const put = (json: unknown, t?: string | null) => politica.PUT(req('/api/estudio/politica-datos', { method: 'PUT', json, token: t }));
const leer = async () => (await sql<Record<string, boolean>[]>`select politica_bloquear_menores b, politica_salud_desactivada s, politica_ia_desactivada i, politica_alta_minima m from public.studios where id = ${f.studioId}`)[0]!;

test('por defecto todo apagado y la entrada de ajustes exige propietaria con sesión', async () => {
  assert.deepEqual(await leer(), { b: false, s: false, i: false, m: false });
  assert.equal((await politica.GET(req('/api/estudio/politica-datos', { token: null }))).status, 401);
  assert.equal((await put({ altaMinima: true }, 'no-es-un-token')).status, 401);
  assert.deepEqual(await leer(), { b: false, s: false, i: false, m: false }, 'una petición sin sesión no cambia nada');
});

test('activar menores exige confirmar que es una edad DECLARADA; salud, IA y alta mínima se guardan y se leen de vuelta', async () => {
  const sin = await put({ bloquearMenores: true });
  assert.equal(sin.status, 400); assert.equal(((await sin.json()) as { codigo: string }).codigo, 'CONFIRMACION_EDAD');
  assert.equal((await leer()).b, false);
  const r = await put({ bloquearMenores: true, confirmaComprobacionEdad: true, saludDesactivada: true, iaDesactivada: true, altaMinima: true });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { bloquearMenores: true, saludDesactivada: true, iaDesactivada: true, exigirEvidenciaMandato: false, altaMinima: true, exigirAutorizacionTutor: false });
  assert.deepEqual(await leer(), { b: true, s: true, i: true, m: true });
});

test('alta mínima: la entrada pública que leen las pantallas de alta publica SOLO dos booleanos', async () => {
  const id = `studio-${randomUUID().slice(0, 13)}`; // la forma real de `studios.id`, no un UUID
  const { error } = await admin.from('studios').insert({ id, nombre: 'Estudio mínimo', plan: 'ESTUDIO', owner_auth_user_id: f.authUserId, politica_alta_minima: true, politica_bloquear_menores: true, politica_ia_desactivada: true });
  assert.equal(error, null, error?.message);
  try {
    const r = await alta.GET(req(`/api/public/politica-alta?studioId=${id}`, { token: null }));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { exigeMayorDeEdad: true, altaMinima: true }, 'sin ningún otro ajuste (salud, IA, SEPA)');
    assert.equal((await alta.GET(req('/api/public/politica-alta?studioId=no%20valido', { token: null }))).status, 400);
  } finally { await admin.from('studios').delete().eq('id', id); }
});

test('salud desactivada: el panel NO registra el consentimiento de salud (403 SALUD_DESACTIVADA) y no se guarda nada', async () => {
  const socio = `socio-${randomUUID()}`;
  await admin.from('socios').insert({ id: socio, studio_id: f.studioId, nombre: 'Ficticia', apellidos: 'Prueba', email: `${socio}@rls-test.invalid` });
  const r = await salud.POST(req(`/api/socios/${socio}/consentimiento-salud`, { method: 'POST', json: { firma: 'Ficticia Prueba', otorgado: true } }), { params: Promise.resolve({ id: socio }) });
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as { codigo: string }).codigo, 'SALUD_DESACTIVADA');
  const [s] = await sql<{ consentimiento_salud_fecha: string | null }[]>`select consentimiento_salud_fecha from public.socios where id = ${socio}`;
  assert.equal(s?.consentimiento_salud_fecha, null, "no se registró ningún consentimiento");
});

test('IA desactivada: el análisis de migración con IA se corta (403 IA_DESACTIVADA) antes de leer ningún archivo', async () => {
  const form = new FormData(); form.append('archivos', new Blob(['nombre,email\nA,a@b.es']), 'x.csv');
  const r = await ia.POST(req('/api/migracion/analizar', { method: 'POST', form }));
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as { codigo: string }).codigo, 'IA_DESACTIVADA');
});

test('menores: la importación rechaza la fila de una menor, no la inserta, y pide confirmación si falta la fecha (422) antes de insertar nada', async () => {
  const hoy = new Date(); const menor = `${hoy.getFullYear() - 10}-05-05`; const adulta = `${hoy.getFullYear() - 30}-05-05`;
  const cuenta = async () => (await sql<{ n: number }[]>`select count(*)::int n from public.socios where studio_id = ${f.studioId} and email like 'imp-%'`)[0]!.n;
  const sinFecha = await importar.POST(req('/api/socios/import', { method: 'POST', json: { rows: [{ nombre: 'Sin', apellidos: 'Fecha', email: 'imp-sinfecha@rls-test.invalid' }] } }));
  assert.equal(sinFecha.status, 422);
  assert.equal(((await sinFecha.json()) as { codigo: string }).codigo, 'CONFIRMA_MAYORES_DE_EDAD');
  assert.equal(await cuenta(), 0, 'nada insertado antes de confirmar');
  const r = await importar.POST(req('/api/socios/import', { method: 'POST', json: { confirmaMayoresDeEdad: true, rows: [
    { nombre: 'Menor', apellidos: 'Ficticia', email: 'imp-menor@rls-test.invalid', fechaNacimiento: menor },
    { nombre: 'Adulta', apellidos: 'Ficticia', email: 'imp-adulta@rls-test.invalid', fechaNacimiento: adulta },
  ] } }));
  const cuerpo = await r.json() as { errores?: { motivo: string }[] };
  assert.ok(r.status < 300, JSON.stringify(cuerpo));
  assert.ok(cuerpo.errores?.some(e => /Menor de 18/.test(e.motivo)));
  const filas = await sql<{ email: string }[]>`select email from public.socios where studio_id = ${f.studioId} and email like 'imp-%' order by email`;
  assert.deepEqual(filas.map(x => x.email), ['imp-adulta@rls-test.invalid']);
});

test('sin activar nada (estudio por defecto) las mismas entradas se comportan como siempre', async () => {
  const g = await crearStudioConPropietaria(admin); fixtures.push(g);
  const t = (await g.comoPropietaria.auth.getSession()).data.session!.access_token;
  const hoy = new Date();
  const imp = await importar.POST(req('/api/socios/import', { method: 'POST', token: t, json: { rows: [{ nombre: 'Menor', apellidos: 'Ficticia', email: 'base-menor@rls-test.invalid', fechaNacimiento: `${hoy.getFullYear() - 10}-05-05` }] } }));
  assert.ok(imp.status < 300);
  assert.equal((await sql`select 1 from public.socios where studio_id = ${g.studioId} and email = 'base-menor@rls-test.invalid'`).length, 1, 'sin el control, la fila entra (nada cambia)');
  const iaR = await ia.POST(req('/api/migracion/analizar', { method: 'POST', token: t, form: new FormData() }));
  assert.notEqual(((await iaR.json().catch(() => ({}))) as { codigo?: string }).codigo, 'IA_DESACTIVADA');
  const socio = `socio-${randomUUID()}`;
  await admin.from('socios').insert({ id: socio, studio_id: g.studioId, nombre: 'Ficticia', apellidos: 'Prueba', email: `${socio}@rls-test.invalid` });
  const sr = await salud.POST(req(`/api/socios/${socio}/consentimiento-salud`, { method: 'POST', token: t, json: {} }), { params: Promise.resolve({ id: socio }) });
  assert.notEqual(((await sr.json().catch(() => ({}))) as { codigo?: string }).codigo, 'SALUD_DESACTIVADA');
});

test('menores con autorización del tutor: la importación exige nombre y vínculo, lo guarda como declaración y el estudio por defecto no cambia', async () => {
  const g = await crearStudioConPropietaria(admin); fixtures.push(g);
  const t = (await g.comoPropietaria.auth.getSession()).data.session!.access_token;
  const r0 = await politica.PUT(req('/api/estudio/politica-datos', { method: 'PUT', token: t, json: { exigirAutorizacionTutor: true } }));
  assert.equal(r0.status, 200); assert.equal(((await r0.json()) as { exigirAutorizacionTutor: boolean }).exigirAutorizacionTutor, true);
  const año = new Date().getFullYear();
  const filas = [
    { nombre: 'Sin', apellidos: 'Tutor', email: 'tut-sin@rls-test.invalid', fechaNacimiento: `${año - 10}-05-05` },
    { nombre: 'Vinculo', apellidos: 'Malo', email: 'tut-vinculo@rls-test.invalid', fechaNacimiento: `${año - 10}-05-05`, tutorNombre: 'Madre Ficticia', tutorVinculo: 'VECINA' },
    { nombre: 'Con', apellidos: 'Tutor', email: 'tut-con@rls-test.invalid', fechaNacimiento: `${año - 16}-05-05`, tutorNombre: 'Padre  Ficticio', tutorVinculo: 'PADRE' },
    { nombre: 'Adulta', apellidos: 'Normal', email: 'tut-adulta@rls-test.invalid', fechaNacimiento: `${año - 30}-05-05` },
  ];
  const r = await importar.POST(req('/api/socios/import', { method: 'POST', token: t, json: { rows: filas } }));
  const cuerpo = await r.json() as { errores?: { motivo: string }[] };
  assert.ok(r.status < 300, JSON.stringify(cuerpo));
  assert.equal(cuerpo.errores?.filter(e => /autorización de su madre/.test(e.motivo)).length, 2, 'sin tutor y con vínculo no válido: rechazadas');
  const dentro = await sql<{ email: string; campos_extra: Record<string, { tutor: string; vinculo: string; tramo: string; origen: string }> }[]>`
    select email, campos_extra from public.socios where studio_id = ${g.studioId} and email like 'tut-%' order by email`;
  assert.deepEqual(dentro.map(x => x.email), ['tut-adulta@rls-test.invalid', 'tut-con@rls-test.invalid']);
  const a = dentro[1]!.campos_extra.__autorizacion_tutor!;
  assert.deepEqual([a.tutor, a.vinculo, a.tramo, a.origen], ['Padre Ficticio', 'PADRE', 'DE_14_A_17', 'IMPORTACION']);
  assert.equal(dentro[0]!.campos_extra.__autorizacion_tutor, undefined, 'la adulta no lleva ninguna declaración');
  // Con el bloqueo de menores TAMBIÉN activo, manda el bloqueo: ni siquiera con autorización.
  await politica.PUT(req('/api/estudio/politica-datos', { method: 'PUT', token: t, json: { bloquearMenores: true, confirmaComprobacionEdad: true } }));
  const b = await importar.POST(req('/api/socios/import', { method: 'POST', token: t, json: { confirmaMayoresDeEdad: true, rows: [{ nombre: 'Otro', apellidos: 'Menor', email: 'tut-bloq@rls-test.invalid', fechaNacimiento: `${año - 9}-01-01`, tutorNombre: 'Madre Ficticia', tutorVinculo: 'MADRE' }] } }));
  assert.ok(((await b.json()) as { errores?: { motivo: string }[] }).errores?.some(e => /Menor de 18 años: no se puede dar de alta/.test(e.motivo)));
});
