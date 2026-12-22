// Rendimiento · Clientas en riesgo (lib/crecimiento/clientas-riesgo-servidor.ts), contra el Supabase LOCAL del job
// `calidad-rls` y con las MISMAS funciones que usa la ruta. Datos ficticios. La lista solo lee: no escribe a nadie.
//
//  · cuenta por el día de la CLASE, no por el día en que se reservó;
//  · «sin comprobar» y los cierres del estudio no son faltas;
//  · quien se opuso al perfilado no se analiza, y a quien no hay que escribir se le marca;
//  · nada cruza de un estudio a otro, y solo PROPIETARIO entra en la ruta.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();

let srv: typeof import('../../lib/crecimiento/clientas-riesgo-servidor.ts');
let ruta: typeof import('../../app/api/rendimiento/clientas-riesgo/route.ts');
let A: StudioFixture;
let planA: string;

before(async () => {
  srv = await import('../../lib/crecimiento/clientas-riesgo-servidor.ts');
  ruta = await import('../../app/api/rendimiento/clientas-riesgo/route.ts');
  A = await crearStudioConPropietaria(admin);
  planA = await conListaPasada(A.studioId);
});
after(async () => {
  await limpiarFixtures(admin, [A].filter(Boolean));
  await sql.end();
});

/** Una clase hace `dias` días (negativo = futura), con la reserva de la clienta. */
async function clase(studioId: string, socioId: string, dias: number, estado = 'ASISTIDA', origen: string | null = null): Promise<void> {
  const ses = `ses-${crypto.randomUUID()}`;
  // A mediodía de Madrid: restando 24 h exactas, tras un cambio de hora la clase cambia de día.
  await sql`insert into public.sesiones (id, studio_id, inicio, fin, aforo_maximo, cancelada)
    select ${ses}, ${studioId}, i, i + interval '50 minutes', 10, false
      from (select ((now() at time zone 'Europe/Madrid')::date - ${dias}::int + time '12:00') at time zone 'Europe/Madrid' as i) x`;
  // `creado_en` = ahora a propósito: la fecha de la reserva no puede contar como visita.
  await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado, asistencia_origen, creado_en)
    values (${`res-${crypto.randomUUID()}`}, ${studioId}, ${ses}, ${socioId}, ${estado}, ${origen}, now())`;
}

async function clienta(studioId: string, plan: string): Promise<string> {
  const id = await crearSocia(admin, studioId);
  await sql`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin)
    values (${`sus-${crypto.randomUUID()}`}, ${studioId}, ${id}, ${plan}, 'ACTIVA', (now() - interval '150 days')::date, (now() + interval '25 days')::date)`;
  return id;
}

/** Un estudio que pasa lista: una cuota y una clienta que vino hace 80 días y también ayer. */
async function conListaPasada(studioId: string): Promise<string> {
  const plan = `pl-${crypto.randomUUID()}`;
  const { error } = await admin.from('planes_tarifa').insert({ id: plan, studio_id: studioId, nombre: 'Cuota ficticia', tipo: 'MENSUAL', precio: 50, activo: true });
  assert.ifError(error);
  const fiel = await clienta(studioId, plan);
  for (const d of [80, 60, 40, 20, 10, 1]) await clase(studioId, fiel, d);
  return plan;
}

const lista = (studioId = A.studioId) => srv.clientasEnRiesgo(studioId, new Date());
const buscar = async (socioId: string, studioId = A.studioId) => (await lista(studioId)).clientas.find(c => c.socioId === socioId);

test('cuenta por el día de la clase, no por el de la reserva, y dice por qué', async () => {
  const ana = await clienta(A.studioId, planA);
  await clase(A.studioId, ana, 30);
  const r = await buscar(ana);
  assert.equal(r?.riesgo.nivel, 'ALTO');
  assert.equal(r?.riesgo.diasSinVenir, 30);
  assert.match(r!.riesgo.porQue[0], /^Lleva 30 días sin venir\. Su última clase fue el /);
  assert.equal(r?.nombre, 'RLS Test');
});

test('nadie pasó lista: no es una falta; si una persona marcó que no vino, sí', async () => {
  const [dudosa, sinMarcar, falto] = [await clienta(A.studioId, planA), await clienta(A.studioId, planA), await clienta(A.studioId, planA)];
  for (const s of [dudosa, sinMarcar, falto]) await clase(A.studioId, s, 30);
  await clase(A.studioId, dudosa, 3, 'NO_ASISTIO', 'SISTEMA');
  await clase(A.studioId, sinMarcar, 3, 'CONFIRMADA');
  await clase(A.studioId, falto, 3, 'NO_ASISTIO', 'PERSONA');
  assert.equal(await buscar(dudosa), undefined);
  assert.equal(await buscar(sinMarcar), undefined);
  assert.equal((await buscar(falto))?.riesgo.nivel, 'ALTO');
});

test('cae a menos de la mitad: MEDIO; con la cuota a punto de vencer, ALTO', async () => {
  const eva = await clienta(A.studioId, planA);
  for (const d of [31, 35, 38, 42, 45, 49, 52, 56, 59, 63, 66, 70, 5]) await clase(A.studioId, eva, d);
  assert.equal((await buscar(eva))?.riesgo.nivel, 'MEDIO');
  await sql`update public.suscripciones set fecha_fin = (now() + interval '4 days')::date, baja_al_vencer = true where socio_id = ${eva}`;
  const r = await buscar(eva);
  assert.equal(r?.riesgo.nivel, 'ALTO');
  assert.match(r!.riesgo.porQue.join(' '), /Su cuota vence el .+ y ya no se renueva\./);
});

test('los días de cierre no cuentan, y sin pasar lista no hay lista', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const plan = await conListaPasada(f.studioId);
    const iris = await clienta(f.studioId, plan);
    await clase(f.studioId, iris, 25);
    assert.equal((await buscar(iris, f.studioId))?.riesgo.diasSinVenir, 25);
    await sql`insert into public.cierres_estudio (id, studio_id, desde, hasta)
      values (${`cie-${crypto.randomUUID()}`}, ${f.studioId}, (now() - interval '9 days')::date, (now() - interval '3 days')::date)`;
    assert.equal(await buscar(iris, f.studioId), undefined, '25 días con 7 cerrados son 18');
  } finally { await limpiarFixtures(admin, [f]); }

  const g = await crearStudioConPropietaria(admin);
  try {
    const plan = `pl-${crypto.randomUUID()}`;
    await admin.from('planes_tarifa').insert({ id: plan, studio_id: g.studioId, nombre: 'Cuota ficticia', tipo: 'MENSUAL', precio: 50, activo: true });
    await clase(g.studioId, await clienta(g.studioId, plan), 40);
    assert.deepEqual(await lista(g.studioId), { hayRegistro: false, clientas: [], sinAnalizar: 0 });
  } finally { await limpiarFixtures(admin, [g]); }
});

test('los días en pausa o con la cuota congelada no cuentan', async () => {
  const [pausada, congelada] = [await clienta(A.studioId, planA), await clienta(A.studioId, planA)];
  for (const s of [pausada, congelada]) await clase(A.studioId, s, 36);
  assert.equal((await buscar(pausada))?.riesgo.diasSinVenir, 36);
  await sql`insert into public.pausas_membresia (id, studio_id, socio_id, desde, vuelve_el, estado, finalizada_el)
    values (${`pau-${crypto.randomUUID()}`}, ${A.studioId}, ${pausada}, public.hoy_estudio() - 35, public.hoy_estudio() + 20, 'FINALIZADA', public.hoy_estudio() - 1)`;
  await sql`insert into public.congelaciones (id, studio_id, suscripcion_id, desde, hasta)
    select ${`con-${crypto.randomUUID()}`}, ${A.studioId}, id, public.hoy_estudio() - 35, public.hoy_estudio() - 1 from public.suscripciones where socio_id = ${congelada}`;
  assert.equal(await buscar(pausada), undefined);
  assert.equal(await buscar(congelada), undefined);
});

test('volver tras meses sin plan no cuenta esos meses; seguir sin plan, sí', async () => {
  const [vuelve, sigue] = [await clienta(A.studioId, planA), await clienta(A.studioId, planA)];
  for (const s of [vuelve, sigue]) {
    await clase(A.studioId, s, 45);
    await sql`update public.suscripciones set estado = 'EXPIRADA', fecha_fin = public.hoy_estudio() - 40 where socio_id = ${s}`;
  }
  await sql`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin)
    values (${`sus-${crypto.randomUUID()}`}, ${A.studioId}, ${vuelve}, ${planA}, 'ACTIVA', public.hoy_estudio() - 1, public.hoy_estudio() + 29)`;
  assert.equal(await buscar(vuelve), undefined);
  assert.equal((await buscar(sigue))?.riesgo.diasSinVenir, 45);
});

test('a quien se opuso no se le analiza; a quien no hay que escribir se le marca; la propuesta pendiente se enlaza', async () => {
  const [opuesta, vetada, seVa, propuesta] = [await clienta(A.studioId, planA), await clienta(A.studioId, planA), await clienta(A.studioId, planA), await clienta(A.studioId, planA)];
  for (const s of [opuesta, vetada, seVa, propuesta]) await clase(A.studioId, s, 30);
  await sql`update public.socios set excluir_de_perfilado = true where id = ${opuesta}`;
  await sql`insert into public.memoria_socio (id, studio_id, socio_id, clave, valor, nivel, confianza, origen, evidencia, activa, expira_en)
    values (${`mem-${crypto.randomUUID()}`}, ${A.studioId}, ${vetada}, 'NO_CONTACTAR_HASTA', '{}'::jsonb, 'MEDIO', 'ALTA', 'FEEDBACK', 'prueba', true, now() + interval '10 days')`;
  // Manda el último contacto: antes dijo que se lo pensaba.
  for (const [dias, resultado] of [[20, 'SE_LO_PIENSA'], [5, 'NO_QUIERE_SEGUIR']] as const) {
    await sql`insert into public.comunicaciones_socio (id, studio_id, socio_id, tipo, asunto, estado, canal, resultado, creado_por, creado_en)
      values (${`com-${crypto.randomUUID()}`}, ${A.studioId}, ${seVa}, 'contacto', 'Contacto', 'ENVIADO', 'LLAMADA', ${resultado}, ${A.authUserId}, now() - make_interval(days => ${dias}))`;
  }
  const dses = `ds-${crypto.randomUUID()}`;
  await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version) values (${dses}, ${A.studioId}, 'MANUAL', 'test')`;
  const rec = `rec-${crypto.randomUUID()}`;
  await sql`insert into public.recomendaciones (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, confianza, prioridad, accion, socio_id, expira_en)
    values (${rec}, ${A.studioId}, ${dses}, 'test', 'RETENCION', 'RECUPERAR_SOCIA', ${rec}, 't', 'm', '{}'::jsonb, 'MEDIA', '{}'::jsonb, ${propuesta}, now() + interval '5 days')`;

  const l = await lista();
  const de = (id: string) => l.clientas.find(c => c.socioId === id);
  assert.equal(de(opuesta), undefined);
  assert.equal(l.sinAnalizar, 1);
  assert.equal(de(vetada)?.noEscribir, 'no-contactar');
  assert.equal(de(seVa)?.noEscribir, 'no-quiere-seguir');
  assert.equal(de(propuesta)?.noEscribir, null);
  assert.equal(de(propuesta)?.propuestaId, rec);
});

test('aislamiento: la lista de un estudio no trae a nadie de otro', async () => {
  const B = await crearStudioConPropietaria(admin);
  try {
    const ajena = await clienta(B.studioId, await conListaPasada(B.studioId));
    await clase(B.studioId, ajena, 30);
    assert.ok(await buscar(ajena, B.studioId));
    assert.equal(await buscar(ajena), undefined);
  } finally { await limpiarFixtures(admin, [B]); }
});

test('la ruta: sin sesión 401; gerencia, recepción e instructora 403; propietaria con plan, su lista', async () => {
  const llamar = (token: string | null) => ruta.GET(new NextRequest('http://localhost/api/rendimiento/clientas-riesgo', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  }));
  assert.equal((await llamar(null)).status, 401);
  for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) {
    const persona = await crearInstructora(admin, A.studioId, rol);
    const { data } = await persona.comoInstructora.auth.getSession();
    assert.equal((await llamar(data.session?.access_token ?? '')).status, 403, rol);
  }
  const token = (await A.comoPropietaria.auth.getSession()).data.session!.access_token;
  await sql`update public.studios set subscription_status = 'active', plan = 'BASE', regimen_addons = true where id = ${A.studioId}`;
  assert.equal((await llamar(token)).status, 403, 'sin el plan que lo incluye');
  await sql`update public.studios set plan = 'ESTUDIO' where id = ${A.studioId}`;
  const ok = await llamar(token);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal((await ok.json() as { hayRegistro: boolean }).hayRegistro, true);
});
