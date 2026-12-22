// Rendimiento · Llenar clases (migración 20261222101500), contra el Supabase LOCAL del job `calidad-rls` y con las
// MISMAS funciones que usan la ruta y el ejecutor. Datos ficticios. No se manda ningún correo: el envío es del
// ejecutor (Inngest), que aquí no se llama; se prueba lo que mira justo antes de mandarlo.
//
//  · una invitación por clase y clienta, también con peticiones a la vez y después de cerrada;
//  · el consentimiento, la plaza y la cancelación se vuelven a leer en el último instante;
//  · tope por clase y frecuencia por clienta, compartida con Autopilot;
//  · nada cruza de un estudio a otro, y solo PROPIETARIO entra en la ruta.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { invitarAClase } from '../../lib/crecimiento/llenar-clases.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();
const sql2 = sqlLocal();

const FIRMA = 'public.crear_invitacion_clase(text, text, text, text, text, text, jsonb, text, text, integer, integer)';
const DIAS = 7;

let srv: typeof import('../../lib/crecimiento/llenar-clases-servidor.ts');
let ruta: typeof import('../../app/api/rendimiento/llenar-clases/[sesionId]/route.ts');
let textoVigente: string;
let A: StudioFixture;
let B: StudioFixture;

before(async () => {
  srv = await import('../../lib/crecimiento/llenar-clases-servidor.ts');
  ruta = await import('../../app/api/rendimiento/llenar-clases/[sesionId]/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  const { textoConsentimientoVigente } = await import('../../lib/db/consentimiento-marketing-admin.ts');
  textoVigente = await textoConsentimientoVigente(admin, A.studioId);
});
after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  await sql.end();
  await sql2.end();
});

async function clase(studioId: string, aforo = 3, enDias = 2): Promise<string> {
  const id = `ses-${crypto.randomUUID()}`;
  await sql`insert into public.sesiones (id, studio_id, inicio, fin, aforo_maximo, cancelada)
    values (${id}, ${studioId}, now() + make_interval(days => ${enDias}), now() + make_interval(days => ${enDias}) + interval '50 minutes', ${aforo}, false)`;
  return id;
}

async function clienta(studioId: string, conPermiso = true): Promise<string> {
  const id = await crearSocia(admin, studioId);
  if (conPermiso) await sql`update public.socios set consentimiento_marketing_texto = ${textoVigente} where id = ${id}`;
  return id;
}

async function invitar(sesionId: string, socioIds: string[], studioId = A.studioId) {
  const ahora = new Date();
  const c = await srv.leerClase(studioId, sesionId, ahora);
  assert.ok(c, 'la clase existe');
  return invitarAClase(srv.puertoInvitar({ studioId, clase: c, userId: A.authUserId, diasEntreMensajes: DIAS, ahora }), { socioIds, diasEntreMensajes: DIAS });
}

/** Un estudio propio para lo que cambia sus reglas: las pruebas de arriba no se enteran. */
async function conEstudio(fn: (f: StudioFixture, permiso: string) => Promise<void>) {
  const f = await crearStudioConPropietaria(admin);
  try { await fn(f, textoVigente); } finally { await limpiarFixtures(admin, [f]); }
}

const alEnviar = (sesionId: string, socioId: string, recomendacionId: string) => srv.comprobarInvitacionAlEnviar({
  studioId: A.studioId, sesionId, socioId, nombreSocia: 'Lucía', recomendacionId, ahora: new Date(),
});

const filas = (sesionId: string) => sql<{ id: string; estado: string; socio_id: string; decision_session_id: string | null }[]>`
  select id, estado, socio_id, decision_session_id from public.recomendaciones where sesion_id = ${sesionId} and tipo = 'INVITAR_A_CLASE'`;

test('invitar crea UNA fila aprobada por clase y clienta, y un reintento reutiliza la misma o no hace nada', async () => {
  const ses = await clase(A.studioId);
  const lucia = await clienta(A.studioId);
  const r1 = await invitar(ses, [lucia, lucia]);
  assert.equal(r1.enCola.length, 1);
  const [fila] = await filas(ses);
  assert.deepEqual({ estado: fila.estado, sesion: fila.decision_session_id, id: fila.id }, { estado: 'APROBADA', sesion: null, id: r1.enCola[0].recomendacionId });

  // Sin cerrar (el aviso al ejecutor pudo perderse): mismo id, ninguna fila más.
  assert.deepEqual((await invitar(ses, [lucia])).enCola, r1.enCola);
  // Cerrada, bien o mal: no hay otra para esta clase.
  for (const estado of ['EJECUTADA', 'FALLIDA']) {
    await sql`update public.recomendaciones set estado = ${estado}, resuelto_en = now() - interval '20 days' where id = ${fila.id}`;
    assert.deepEqual(await invitar(ses, [lucia]), { enCola: [], noEnviadas: [{ socioId: lucia, motivo: 'ya-invitada' }] }, estado);
  }
  assert.equal((await filas(ses)).length, 1);
});

test('dos peticiones a la vez para la misma clienta crean una sola invitación', async () => {
  const ses = await clase(A.studioId);
  const marta = await clienta(A.studioId);
  const crear = (s: typeof sql) => Promise.resolve().then(() => s<{ r: string }[]>`
    select public.crear_invitacion_clase(${`rec-${crypto.randomUUID()}`}, ${A.studioId}, ${ses}, ${marta}, 't', 'm', '{}'::jsonb, 'test', 'u', 7, 6) as r`);
  const [x, y] = await Promise.all([crear(sql), crear(sql2)]);
  assert.deepEqual([x[0].r, y[0].r].sort(), ['CREADA', 'YA_INVITADA']);
  assert.equal((await filas(ses)).length, 1);
  // Y la base de datos la rechaza aunque no se pase por la función.
  await assert.rejects(
    sql`insert into public.recomendaciones (id, studio_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, confianza, prioridad, accion, socio_id, sesion_id, estado, expira_en)
        values (${`rec-${crypto.randomUUID()}`}, ${A.studioId}, 'test', 'AGENDA', 'INVITAR_A_CLASE', ${`otra-${ses}`}, 't', 'm', '{}'::jsonb, 'MEDIA', '{}'::jsonb, ${marta}, ${ses}, 'EJECUTADA', now())`,
    /recomendaciones_invitacion_unica/,
  );
});

test('consentimiento: sin permiso no se crea; si lo retira antes del correo, no sale', async () => {
  const ses = await clase(A.studioId);
  const sin = await clienta(A.studioId, false);
  const con = await clienta(A.studioId);
  const r = await invitar(ses, [sin, con]);
  assert.deepEqual(r.noEnviadas, [{ socioId: sin, motivo: 'sin-consentimiento' }]);
  const rec = r.enCola[0].recomendacionId;
  const antes = await alEnviar(ses, con, rec);
  assert.equal(antes.motivo, null, 'con todo en orden, sale (y su propia fila no la frena)');
  assert.ok(antes.motivo === null && antes.datos.cuando && antes.datos.nombre === 'Lucía');
  await sql`update public.socios set consentimiento_marketing_texto = null where id = ${con}`;
  assert.deepEqual(await alEnviar(ses, con, rec), { motivo: 'sin-consentimiento' });
});

test('oposición al perfilado y «no contactar»: no se le invita', async () => {
  const ses = await clase(A.studioId);
  const opuesta = await clienta(A.studioId);
  const vetada = await clienta(A.studioId);
  await sql`update public.socios set excluir_de_perfilado = true where id = ${opuesta}`;
  await sql`insert into public.memoria_socio (id, studio_id, socio_id, clave, valor, nivel, confianza, origen, evidencia, activa, expira_en)
    values (${`mem-${crypto.randomUUID()}`}, ${A.studioId}, ${vetada}, 'NO_CONTACTAR_HASTA', '{}'::jsonb, 'MEDIO', 'ALTA', 'FEEDBACK', 'x', true, now() + interval '10 days')`;
  const r = await invitar(ses, [opuesta, vetada]);
  assert.deepEqual(r, { enCola: [], noEnviadas: [{ socioId: opuesta, motivo: 'no-contactar' }, { socioId: vetada, motivo: 'no-contactar' }] });
});

test('sin plan que cubra la actividad no se le invita: lo dice evaluar_reserva, no el análisis de ayer', async () => {
  const ses = await clase(A.studioId);
  const tipo = `tc-${crypto.randomUUID()}`;
  await sql`insert into public.tipos_clase (id, studio_id, nombre) values (${tipo}, ${A.studioId}, 'Reformer')`;
  await sql`update public.sesiones set tipo_clase_id = ${tipo} where id = ${ses}`;
  // Como en la reserva de la alumna: solo se exige plan si el estudio vende alguno.
  assert.equal((await invitar(ses, [await clienta(A.studioId)])).enCola.length, 1);
  const { error } = await admin.from('planes_tarifa').insert({ id: `pl-${crypto.randomUUID()}`, studio_id: A.studioId, nombre: 'Cuota ficticia', tipo: 'MENSUAL', precio: 50, activo: true });
  assert.equal(error, null, error?.message);
  const sinPlan = await clienta(A.studioId);
  assert.deepEqual(await invitar(ses, [sinPlan]), { enCola: [], noEnviadas: [{ socioId: sinPlan, motivo: 'sin-plan' }] });
});

test('aforo en el último instante: se llena, se cancela o ella ya reservó, y el correo no sale', async () => {
  const ses = await clase(A.studioId, 1);
  const ana = await clienta(A.studioId);
  const otra = await clienta(A.studioId);
  const { enCola } = await invitar(ses, [ana]);
  const rec = enCola[0].recomendacionId;
  assert.equal((await alEnviar(ses, ana, rec)).motivo, null);

  const reserva = `res-${crypto.randomUUID()}`;
  await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${reserva}, ${A.studioId}, ${ses}, ${otra}, 'CONFIRMADA')`;
  assert.deepEqual(await alEnviar(ses, ana, rec), { motivo: 'clase-llena' });
  assert.deepEqual((await invitar(ses, [otra])).enCola, [], 'con la clase llena no se crea ninguna más');

  await sql`delete from public.reservas where id = ${reserva}`;
  await sql`update public.sesiones set aforo_maximo = 3 where id = ${ses}`;
  await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${reserva}, ${A.studioId}, ${ses}, ${ana}, 'CONFIRMADA')`;
  assert.deepEqual(await alEnviar(ses, ana, rec), { motivo: 'ya-reservada' });

  await sql`update public.sesiones set cancelada = true where id = ${ses}`;
  assert.deepEqual(await alEnviar(ses, ana, rec), { motivo: 'clase-no-disponible' });
});

test('tope por clase: con 1 plaza libre, 2 invitaciones en total', async () => {
  const ses = await clase(A.studioId, 1);
  const tres = [await clienta(A.studioId), await clienta(A.studioId), await clienta(A.studioId)];
  const r = await invitar(ses, tres);
  assert.equal(r.enCola.length, 2);
  assert.deepEqual(r.noEnviadas, [{ socioId: tres[2], motivo: 'tope' }]);
});

test('tope: una invitación que no llegó a mandarse no lo gasta; una que quizá salió, sí', async () => {
  const ses = await clase(A.studioId, 1);
  const [a1, a2, a3, a4] = [await clienta(A.studioId), await clienta(A.studioId), await clienta(A.studioId), await clienta(A.studioId)];
  assert.equal((await invitar(ses, [a1, a2])).enCola.length, 2);
  await sql`update public.recomendaciones set estado = 'FALLIDA', resultado = ${sql.json({ detalle: 'x' })} where sesion_id = ${ses} and socio_id = ${a1}`;
  assert.equal((await invitar(ses, [a3])).enCola.length, 1);
  await sql`update public.recomendaciones set estado = 'FALLIDA', resultado = ${sql.json({ detalle: 'x', incierto: true })} where sesion_id = ${ses} and socio_id = ${a2}`;
  assert.deepEqual((await invitar(ses, [a4])).noEnviadas, [{ socioId: a4, motivo: 'tope' }]);
});

test('las reglas de la reserva de la alumna: antelación, reservas a la vez y apertura suave', async () => {
  await conEstudio(async (f, permiso) => {
    const ses = await clase(f.studioId, 3, 12);
    const lola = await crearSocia(admin, f.studioId);
    await sql`update public.socios set consentimiento_marketing_texto = ${permiso} where id = ${lola}`;
    const motivo = async () => {
      const c = await srv.leerClase(f.studioId, ses, new Date());
      assert.ok(c);
      if (c.plazasLibres === null) return 'clase-no-disponible';
      const ctx = await srv.contextoClientas({ studioId: f.studioId, clase: c, socioIds: [lola], diasEntreMensajes: DIAS, ahora: new Date() });
      return ctx.get(lola)?.codigoReserva ?? null;
    };
    assert.equal(await motivo(), null);
    await sql`update public.studios set reserva_antelacion_maxima_dias = 7 where id = ${f.studioId}`;
    assert.equal(await motivo(), 'clase-no-disponible');
    await sql`update public.studios set reserva_antelacion_maxima_dias = null, reserva_max_simultaneas = 1 where id = ${f.studioId}`;
    const otra = await clase(f.studioId, 3, 3);
    await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado) values (${`res-${crypto.randomUUID()}`}, ${f.studioId}, ${otra}, ${lola}, 'CONFIRMADA')`;
    assert.equal(await motivo(), 'max-simultaneas');
    await sql`update public.studios set reserva_max_simultaneas = null, apertura_suave = true, fecha_apertura = (now() + interval '30 days')::date where id = ${f.studioId}`;
    assert.equal(await motivo(), 'apertura-suave');
  });
});

test('una clienta de baja no se puede invitar ni llamando a la función', async () => {
  const ses = await clase(A.studioId);
  const baja = await clienta(A.studioId);
  await sql`update public.socios set activo = false where id = ${baja}`;
  const [f] = await sql<{ r: string }[]>`
    select public.crear_invitacion_clase(${`rec-${crypto.randomUUID()}`}, ${A.studioId}, ${ses}, ${baja}, 't', 'm', '{}'::jsonb, 'test', 'u', 7, 6) as r`;
  assert.equal(f.r, 'CLIENTA_NO_ENCONTRADA');
});

test('frecuencia: una invitación cuenta como mensaje para otra clase y para Autopilot', async () => {
  const s1 = await clase(A.studioId);
  const s2 = await clase(A.studioId, 3, 3);
  const eva = await clienta(A.studioId);
  assert.equal((await invitar(s1, [eva])).enCola.length, 1);
  assert.deepEqual((await invitar(s2, [eva])).noEnviadas, [{ socioId: eva, motivo: 'contactada-hace-poco' }]);
  // La base de datos lo dice también por su cuenta, sin la comprobación previa.
  const [f] = await sql<{ r: string }[]>`
    select public.crear_invitacion_clase(${`rec-${crypto.randomUUID()}`}, ${A.studioId}, ${s2}, ${eva}, 't', 'm', '{}'::jsonb, 'test', 'u', 7, 6) as r`;
  assert.equal(f.r, 'FRECUENCIA');
  // Autopilot tampoco le escribe después.
  const ds = `ds-${crypto.randomUUID()}`;
  const rec = `rec-${crypto.randomUUID()}`;
  await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version) values (${ds}, ${A.studioId}, 'CRON', 'test')`;
  await sql`insert into public.recomendaciones (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, confianza, prioridad, accion, socio_id, expira_en)
    values (${rec}, ${A.studioId}, ${ds}, 'test', 'RETENCION', 'RECUPERAR_SOCIA', ${rec}, 't', 'm', '{}'::jsonb, 'ALTA', ${sql.json({ tipo: 'ENVIAR_EMAIL' })}, ${eva}, now() + interval '7 days')`;
  const [ap] = await sql<{ r: string }[]>`select public.aprobar_recomendacion_autonoma(${rec}, ${A.studioId}, 50, 7) as r`;
  assert.equal(ap.r, 'FRECUENCIA');
});

test('aislamiento: ni la clase ni la clienta de otro estudio', async () => {
  const deB = await clase(B.studioId);
  const ses = await clase(A.studioId);
  const clientaB = await clienta(B.studioId);
  const mia = await clienta(A.studioId);
  assert.equal(await srv.leerClase(A.studioId, deB, new Date()), null);
  assert.deepEqual((await invitar(ses, [clientaB])).enCola, []);
  const crear = async (sesionId: string, socioId: string) => (await sql<{ r: string }[]>`
    select public.crear_invitacion_clase(${`rec-${crypto.randomUUID()}`}, ${A.studioId}, ${sesionId}, ${socioId}, 't', 'm', '{}'::jsonb, 'test', 'u', 7, 6) as r`)[0].r;
  assert.equal(await crear(deB, mia), 'CLASE_NO_DISPONIBLE');
  assert.equal(await crear(ses, clientaB), 'CLIENTA_NO_ENCONTRADA');
});

test('permisos: la función, solo service_role; una recomendación del motor sigue necesitando su análisis', async () => {
  const roles = await sql<{ rol: string; puede: boolean }[]>`
    select r as rol, has_function_privilege(r, ${FIRMA}, 'EXECUTE') as puede from unnest(array['anon', 'authenticated', 'service_role']) as r`;
  assert.deepEqual(Object.fromEntries(roles.map(f => [f.rol, f.puede])), { anon: false, authenticated: false, service_role: true });
  await assert.rejects(
    sql`insert into public.recomendaciones (id, studio_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, confianza, prioridad, accion, expira_en)
        values (${`rec-${crypto.randomUUID()}`}, ${A.studioId}, 'test', 'AGENDA', 'LLENAR_PLAZAS', 'x', 't', 'm', '{}'::jsonb, 'MEDIA', '{}'::jsonb, now())`,
    /recomendaciones_sesion_analisis_check/,
  );
});

test('la ruta: sin sesión 401, y gerencia, recepción e instructora 403 sin crear nada', async () => {
  const ses = await clase(A.studioId);
  const lucia = await clienta(A.studioId);
  const llamar = async (metodo: 'GET' | 'POST', token: string | null) => {
    const req = new NextRequest(`http://localhost/api/rendimiento/llenar-clases/${ses}`, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(metodo === 'POST' ? { body: JSON.stringify({ socioIds: [lucia] }) } : {}),
    });
    return (await ruta[metodo](req, { params: Promise.resolve({ sesionId: ses }) })).status;
  };
  for (const metodo of ['GET', 'POST'] as const) assert.equal(await llamar(metodo, null), 401, metodo);
  for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) {
    const persona = await crearInstructora(admin, A.studioId, rol);
    const { data } = await persona.comoInstructora.auth.getSession();
    for (const metodo of ['GET', 'POST'] as const) {
      assert.equal(await llamar(metodo, data.session?.access_token ?? ''), 403, `${rol} ${metodo}`);
    }
    await admin.auth.admin.deleteUser(persona.authUserId).catch(() => {});
  }
  assert.equal((await filas(ses)).length, 0);
});
