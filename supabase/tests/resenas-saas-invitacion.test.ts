// Invitación a reseñar Tentare (migración 20261222260000), contra Postgres de verdad y con la ruta de verdad:
//  · se invita por USO: con una opinión de 1★ y con una de 5★, lo mismo; una por titular aunque tenga dos estudios;
//  · fuera quien no llega a los mínimos, las demos, el equipo de Tentare y los estudios cerrados;
//  · el navegador no lee ni escribe las tablas, y cada titular solo responde por sí;
//  · un segundo clic no cuenta, la baja es para siempre y borrar la cuenta deja la cifra sin la persona.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { RESENA_MINIMOS } from '../../lib/growth/invitacion-resena.ts';
import { destinosActivos } from '../../lib/growth/resenas-plataformas.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();
const fixtures: StudioFixture[] = [];
let instructora: InstructoraFixture;
let ruta: typeof import('../../app/api/growth/resena/route.ts');
let interna: typeof import('../../app/api/interno/crecimiento/review-boost/route.ts');

async function estudio(): Promise<StudioFixture> {
  const f = await crearStudioConPropietaria(admin);
  fixtures.push(f);
  return f;
}

/** Uso real: alta hace 60 días y `reservas` reservas repartidas en `dias` días distintos. */
async function conUso(studioId: string, reservas = 12, dias = 6, prefijo = 'res-'): Promise<void> {
  await sql`update public.studios set creado_en = now() - interval '60 days' where id = ${studioId}`;
  await admin.from('planes_tarifa').insert({ id: `pl-${crypto.randomUUID()}`, studio_id: studioId, nombre: 'Cuota ficticia', tipo: 'MENSUAL', precio: 50, activo: true });
  const socia = await crearSocia(admin, studioId);
  for (let i = 0; i < reservas; i++) {
    const ses = `ses-${crypto.randomUUID()}`;
    const hace = 30 - (i % dias);
    await sql`insert into public.sesiones (id, studio_id, inicio, fin, aforo_maximo, cancelada)
      values (${ses}, ${studioId}, now() - make_interval(days => ${hace}, hours => ${i}), now() - make_interval(days => ${hace}, hours => ${i}) + interval '50 minutes', 10, false)`;
    await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado, creado_en)
      values (${`${prefijo}${crypto.randomUUID()}`}, ${studioId}, ${ses}, ${socia}, 'CONFIRMADA', now() - make_interval(days => ${hace}))`;
  }
}
async function invitar(): Promise<string[]> {
  const { data, error } = await admin.rpc('resenas_saas_invitar_elegibles', {
    p_dias_de_uso: RESENA_MINIMOS.diasDeUso, p_reservas: RESENA_MINIMOS.reservas, p_dias_con_reservas: RESENA_MINIMOS.diasConReservas,
  });
  assert.ifError(error);
  return (data as { studio_id: string }[]).map(d => d.studio_id);
}
const filas = async (f: StudioFixture) => (await admin.from('resenas_saas_invitaciones').select('*').eq('titular_id', f.authUserId)).data!;
const token = async (c: StudioFixture['comoPropietaria']) => (await c.auth.getSession()).data.session!.access_token;
const peticion = (t: string | null, cuerpo?: unknown, url = '/api/growth/resena') => new NextRequest(`http://localhost${url}`, {
  method: cuerpo ? 'POST' : 'GET',
  headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), 'Content-Type': 'application/json' },
  ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
});
const ver = async (f: StudioFixture) => (await ruta.GET(peticion(await token(f.comoPropietaria)))).json();
const responder = async (f: StudioFixture, cuerpo: unknown) => ruta.POST(peticion(await token(f.comoPropietaria), cuerpo));

let mala: StudioFixture;
let buena: StudioFixture;

before(async () => {
  ruta = await import('../../app/api/growth/resena/route.ts');
  interna = await import('../../app/api/interno/crecimiento/review-boost/route.ts');
  mala = await estudio();
  buena = await estudio();
  for (const [f, rating] of [[mala, 1], [buena, 5]] as const) {
    await conUso(f.studioId);
    assert.ifError((await admin.from('review_boost_feedback').insert({ id: crypto.randomUUID(), studio_id: f.studioId, rating })).error);
  }
  instructora = await crearInstructora(admin, buena.studioId);
});
after(async () => {
  const titulares = fixtures.map(f => f.authUserId);
  await admin.from('resenas_saas_invitaciones').delete().in('titular_id', titulares);
  await sql`delete from public.plataforma_admin where auth_user_id = any(${titulares})`;
  await admin.from('review_boost_feedback').delete().in('studio_id', fixtures.map(f => f.studioId));
  if (instructora) await limpiarInstructora(admin, instructora);
  await limpiarFixtures(admin, fixtures);
  await sql.end();
});

test('con 1★ y con 5★ reciben la misma invitación, con los mismos sitios, y una sola vez', async () => {
  const nuevos = await invitar();
  assert.ok(nuevos.includes(mala.studioId) && nuevos.includes(buena.studioId));
  assert.deepEqual((await invitar()).filter(id => id === mala.studioId || id === buena.studioId), [], 'repetir la evaluación no invita otra vez');
  assert.equal((await filas(mala)).length, 1);

  const [conUna, conCinco] = [await ver(mala), await ver(buena)];
  assert.deepEqual(conUna, conCinco);
  assert.deepEqual(conUna, { invitacion: { fase: 'INVITACION', destinos: destinosActivos() } });
});

test('dos titulares de prueba, una cuenta sin uso y los estudios sin acceso no entran', async () => {
  const [demo, equipo, pocas, unDia, reciente, suspendido, terminado, caducado, fijas] = await Promise.all(Array.from({ length: 9 }, estudio));
  for (const f of [demo, equipo, reciente, suspendido, terminado, caducado]) await conUso(f.studioId);
  // Reservas que crea sola una clase fija: no son uso mientras nadie pase lista.
  await conUso(fijas.studioId, 12, 6, 'res-pf-');
  await conUso(pocas.studioId, RESENA_MINIMOS.reservas - 1);
  await conUso(unDia.studioId, 12, 1);
  await sql`update public.studios set es_demo = true where id = ${demo.studioId}`;
  await sql`insert into public.plataforma_admin (auth_user_id, nombre) values (${equipo.authUserId}, 'Equipo de prueba')`;
  await sql`update public.studios set creado_en = now() - interval '5 days' where id = ${reciente.studioId}`;
  await sql`update public.studios set suspendido_en = now() where id = ${suspendido.studioId}`;
  // `contrato_terminado_en` lo fija un trigger al cancelar: escrito a mano, lo borra.
  await sql`update public.studios set subscription_status = 'canceled' where id = ${terminado.studioId}`;
  await sql`update public.studios set subscription_status = 'trial_expirado' where id = ${caducado.studioId}`;

  await invitar();
  for (const [nombre, f] of Object.entries({ demo, equipo, pocas, unDia, reciente, suspendido, terminado, caducado, fijas })) {
    assert.equal((await filas(f)).length, 0, nombre);
  }
  for (const f of [demo, equipo, pocas]) assert.deepEqual(await ver(f), { invitacion: null });
  // En cuanto se pasa lista en esas clases fijas, sí lo son.
  await sql`update public.reservas r set estado = 'ASISTIDA', asistencia_origen = 'PERSONA', check_in_en = x.inicio
    from public.sesiones x where x.id = r.sesion_id and r.studio_id = ${fijas.studioId}`;
  await invitar();
  assert.equal((await filas(fijas)).length, 1);
  // Y a quien se marca como demo después de invitarle, ya no se le enseña.
  assert.ok((await ver(fijas)).invitacion);
  await sql`update public.studios set es_demo = true where id = ${fijas.studioId}`;
  assert.deepEqual(await ver(fijas), { invitacion: null });
  // Las reservas canceladas no son uso.
  await sql`update public.reservas set estado = 'CANCELADA' where studio_id = ${pocas.studioId}`;
  await conUso(pocas.studioId, 5, 5);
  await invitar();
  assert.equal((await filas(pocas)).length, 0);
});

test('quien tiene dos estudios recibe una sola, la del que más usa', async () => {
  const f = await estudio();
  const segundo = await estudio();
  await sql`update public.studios set owner_auth_user_id = ${f.authUserId} where id = ${segundo.studioId}`;
  await conUso(f.studioId, 12);
  await conUso(segundo.studioId, 16);
  await invitar();
  const r = await filas(f);
  assert.equal(r.length, 1);
  assert.equal(r[0].studio_id, segundo.studioId);
});

test('sin sesión, con otro rol o con un sitio no ofrecido, no se guarda nada', async () => {
  assert.equal((await ruta.GET(peticion(null))).status, 401);
  assert.equal((await ruta.POST(peticion(null, { accion: 'no-volver' }))).status, 401);
  const suya = await token(instructora.comoInstructora);
  assert.deepEqual(await (await ruta.GET(peticion(suya))).json(), { invitacion: null });
  assert.equal((await ruta.POST(peticion(suya, { accion: 'no-volver' }))).status, 403);
  assert.deepEqual(await (await ruta.POST(peticion(suya, { accion: 'abrir', plataforma: 'g2', origen: 'ayuda' }))).json(), { ok: true, apuntado: false });
  for (const cuerpo of [{ accion: 'otra' }, { accion: 'abrir', plataforma: 'trustpilot', origen: 'invitacion' }, { accion: 'abrir', plataforma: 'google', origen: 'ayuda' }, { accion: 'abrir', plataforma: 'g2' }]) {
    assert.equal((await responder(buena, cuerpo)).status, 400, JSON.stringify(cuerpo));
  }
  // Mandar el titular de otra persona no sirve: sale de la sesión.
  await responder(mala, { accion: 'mostrada', titular_id: buena.authUserId, titularId: buena.authUserId });
  assert.equal((await filas(buena))[0].mostrada_en, null);
  assert.ok((await filas(mala))[0].mostrada_en);
  // Y el panel de Tentare no lo abre la dueña de un estudio.
  const url = '/api/interno/crecimiento/review-boost';
  assert.ok((await interna.GET(peticion(await token(buena.comoPropietaria), undefined, url))).status >= 401);
  assert.ok((await interna.POST(peticion(await token(buena.comoPropietaria), { plataforma: 'g2', total: 99, evidenciaUrl: 'https://www.g2.com/x' }, url))).status >= 401);
});

test('la baja dura y un segundo sitio no cambia el primero', async () => {
  await responder(mala, { accion: 'no-volver' });
  assert.deepEqual(await ver(mala), { invitacion: null });
  await sql`update public.resenas_saas_invitaciones set mostrada_en = now() - interval '400 days', baja_en = now() - interval '399 days' where titular_id = ${mala.authUserId}`;
  await invitar();
  assert.deepEqual(await ver(mala), { invitacion: null });

  // Dos pestañas a la vez: se queda uno.
  const r = await Promise.all(['g2', 'capterra'].map(async plataforma => (await responder(buena, { accion: 'abrir', plataforma, origen: 'invitacion' })).json()));
  assert.equal(r.filter(x => x.apuntado).length, 1);
  assert.deepEqual(await ver(buena), { invitacion: null });
});

test('el navegador no toca las tablas ni la función', async () => {
  for (const cliente of [mala.comoPropietaria, instructora.comoInstructora]) {
    for (const tabla of ['resenas_saas_invitaciones', 'resenas_saas_recuentos']) {
      assert.equal((await cliente.from(tabla).select('id')).error?.code, '42501', tabla);
    }
    assert.ok((await cliente.from('resenas_saas_invitaciones').update({ baja_en: null }).eq('titular_id', mala.authUserId)).error);
    assert.ok((await cliente.from('resenas_saas_recuentos').insert({ plataforma: 'g2', total: 1, evidencia_url: 'https://www.g2.com/x' })).error);
    assert.ok((await cliente.rpc('resenas_saas_invitar_elegibles', { p_dias_de_uso: 0, p_reservas: 0, p_dias_con_reservas: 0 })).error);
  }
});

test('al borrar la cuenta y el estudio queda la cifra, sin saber de quién era', async () => {
  const f = await estudio();
  await conUso(f.studioId);
  await invitar();
  const [{ id }] = await filas(f);
  await admin.from('studios').delete().eq('id', f.studioId);
  assert.ifError((await admin.auth.admin.deleteUser(f.authUserId)).error);
  const { data } = await admin.from('resenas_saas_invitaciones').select('titular_id, studio_id, elegible_en').eq('id', id).single();
  assert.deepEqual([data!.titular_id, data!.studio_id], [null, null]);
  assert.ok(data!.elegible_en);
  await admin.from('resenas_saas_invitaciones').delete().eq('id', id);
});
