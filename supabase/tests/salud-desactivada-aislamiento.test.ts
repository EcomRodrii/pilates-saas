// ROOM 58 · `estudio_salud_desactivada(p_studio)`: quien llama como `authenticated` solo puede preguntar por SU estudio.
// Datos ficticios, Supabase local del job `calidad-rls`. Cubre la vía real (PostgREST con sesión) y la que NO trae
// claims de JWT (conexión directa con el rol `authenticated`), donde el guardián antiguo dejaba ver el ajuste ajeno.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
const fixtures: StudioFixture[] = [];
let a: StudioFixture; let b: StudioFixture;

before(async () => {
  a = await crearStudioConPropietaria(admin); fixtures.push(a);
  b = await crearStudioConPropietaria(admin); fixtures.push(b);
  await sql`update public.studios set politica_salud_desactivada = true where id = ${b.studioId}`;
});
after(async () => { await limpiarFixtures(admin, fixtures); await sql.end(); });

// Como `authenticated` con un JWT (o sin claims) y la función por SQL directo, dentro de una transacción.
async function comoAuthenticated(claims: Record<string, unknown> | null, studio: string) {
  return sql.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claims', ${claims === null ? '' : JSON.stringify(claims)}, true)`;
    const r = await tx<{ v: boolean }[]>`select public.estudio_salud_desactivada(${studio}) v`;
    return r[0].v;
  });
}

test('por PostgREST con sesión de A: pregunta por B → false (no se ve el ajuste ajeno); por A → su valor', async () => {
  const ajeno = await a.comoPropietaria.rpc('estudio_salud_desactivada', { p_studio: b.studioId });
  assert.equal(ajeno.error, null, ajeno.error?.message);
  assert.equal(ajeno.data, false, 'el ajuste de otro estudio no debe verse');
  const propio = await a.comoPropietaria.rpc('estudio_salud_desactivada', { p_studio: a.studioId });
  assert.equal(propio.data, false);
  await sql`update public.studios set politica_salud_desactivada = true where id = ${a.studioId}`;
  const propioOn = await a.comoPropietaria.rpc('estudio_salud_desactivada', { p_studio: a.studioId });
  assert.equal(propioOn.data, true, 'el estudio propio sí ve su valor');
  await sql`update public.studios set politica_salud_desactivada = false where id = ${a.studioId}`;
});

test('como `authenticated` SIN claims de JWT o con un `role` que no es authenticated: tampoco se ve el ajuste ajeno', async () => {
  assert.equal(await comoAuthenticated(null, b.studioId), false, 'sin claims');
  assert.equal(await comoAuthenticated({}, b.studioId), false, 'claims vacíos');
  assert.equal(await comoAuthenticated({ role: 'anon' }, b.studioId), false, 'role anon');
  assert.equal(await comoAuthenticated({ role: 'authenticated', sub: a.authUserId }, b.studioId), false, 'con sesión de A');
});

test('flujo legítimo: el bloqueo de escrituras de salud sigue igual (propio estudio y servidor)', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const cond = (studio: string, id: string) => ({ id, studio_id: studio, socio_id: socio, categoria: 'OTRO', etiqueta: 'prueba', inicio: '2026-01-01' });
  // Estudio con salud ACTIVADA: el servidor escribe.
  const ok = await admin.from('condiciones_salud').insert(cond(a.studioId, `c1-${socio}`));
  assert.equal(ok.error, null, ok.error?.message);
  // Salud DESACTIVADA: el servidor y la propietaria por el navegador son rechazados con SALUD_DESACTIVADA.
  await sql`update public.studios set politica_salud_desactivada = true where id = ${a.studioId}`;
  const srv = await admin.from('condiciones_salud').insert(cond(a.studioId, `c2-${socio}`));
  assert.match(srv.error?.message ?? '', /SALUD_DESACTIVADA/);
  const nav = await a.comoPropietaria.from('condiciones_salud').insert(cond(a.studioId, `c3-${socio}`));
  assert.match(nav.error?.message ?? '', /SALUD_DESACTIVADA|row-level security|violates/);
  const [n] = await sql<{ n: number }[]>`select count(*)::int n from public.condiciones_salud where socio_id = ${socio}`;
  assert.equal(n.n, 1, 'solo consta la escritura permitida');
  await sql`update public.studios set politica_salud_desactivada = false where id = ${a.studioId}`;
});

test('anon no puede ejecutarla; el servidor (service_role) sí la lee para cualquier estudio', async () => {
  const [p] = await sql<{ anon: boolean; auth: boolean; srv: boolean }[]>`
    select has_function_privilege('anon', 'public.estudio_salud_desactivada(text)', 'EXECUTE') anon,
           has_function_privilege('authenticated', 'public.estudio_salud_desactivada(text)', 'EXECUTE') auth,
           has_function_privilege('service_role', 'public.estudio_salud_desactivada(text)', 'EXECUTE') srv`;
  assert.equal(p.anon, false);
  assert.equal(p.srv, true);
  const srv = await admin.rpc('estudio_salud_desactivada', { p_studio: b.studioId });
  assert.equal(srv.data, true, 'el servidor lee el ajuste de cualquier estudio');
});
