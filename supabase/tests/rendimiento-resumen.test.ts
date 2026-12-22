// Rendimiento · Resumen (lib/crecimiento/resumen-servidor.ts), contra el Supabase LOCAL del job `calidad-rls` y con las
// MISMAS funciones que usan las rutas. Datos ficticios. Solo lee: no escribe a nadie.
//
//  · cada cifra cuenta lo suyo y en su periodo, con lo que NO debe contar puesto al lado;
//  · a gerencia no le llega dinero ni lo que va con el plan: `null`, nunca cero;
//  · el id de quien recomienda no sale, y nada cruza de un estudio a otro.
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

let srv: typeof import('../../lib/crecimiento/resumen-servidor.ts');
let ruta: typeof import('../../app/api/rendimiento/resumen/route.ts');
let rutaOportunidades: typeof import('../../app/api/rendimiento/resumen/oportunidades/route.ts');
const estudios: StudioFixture[] = [];

before(async () => {
  srv = await import('../../lib/crecimiento/resumen-servidor.ts');
  ruta = await import('../../app/api/rendimiento/resumen/route.ts');
  rutaOportunidades = await import('../../app/api/rendimiento/resumen/oportunidades/route.ts');
});
after(async () => {
  await limpiarFixtures(admin, estudios);
  await sql.end();
});

const id = (p: string) => `${p}-${crypto.randomUUID()}`;
async function estudio(): Promise<string> {
  const f = await crearStudioConPropietaria(admin);
  estudios.push(f);
  return f.studioId;
}

const cifras = (studioId: string, extra: Partial<Parameters<typeof srv.cifrasDelResumen>[0]> = {}) =>
  srv.cifrasDelResumen({ studioId, dias: 30, verDinero: true, verOportunidades: true, ahora: new Date(), ...extra });

/** Una reserva hecha desde la página pública hace `dias` días. */
async function evento(studioId: string, origen: string | null, dias: number, tipo = 'booking_completed') {
  await sql`insert into public.widget_eventos (id, studio_id, session_id, tipo, origen, creado_en)
    values (${id('evt')}, ${studioId}, ${crypto.randomUUID()}, ${tipo}, ${origen}, now() - make_interval(days => ${dias}))`;
}

async function clienta(studioId: string, p: { origen?: string; altaHace?: number; etapa?: string } = {}): Promise<string> {
  const socia = await crearSocia(admin, studioId);
  await sql`update public.socios set origen_lead = ${p.origen ?? null}, lead_stage = coalesce(${p.etapa ?? null}, lead_stage),
    fecha_alta = (public.hoy_estudio() - ${p.altaHace ?? 0}::int + time '12:00') at time zone 'Europe/Madrid' where id = ${socia}`;
  return socia;
}

async function cobro(studioId: string, socia: string, hace: number, importe: number, estado = 'COBRADO', devuelto = 0) {
  await sql`insert into public.recibos (id, studio_id, socio_id, concepto, importe, importe_devuelto, estado, fecha_vencimiento, fecha_cobro)
    values (${id('rec')}, ${studioId}, ${socia}, 'Cobro ficticio', ${importe}, ${devuelto}, ${estado}, public.hoy_estudio() - ${hace}::int, public.hoy_estudio() - ${hace}::int)`;
}

async function plan(studioId: string, prueba = false): Promise<string> {
  const p = id('pl');
  const { error } = await admin.from('planes_tarifa').insert({ id: p, studio_id: studioId, nombre: 'Tarifa ficticia', precio: 50, activo: true,
    ...(prueba ? { tipo: 'PUNTUAL', sesiones: 1, validez_dias: 30, es_prueba: true } : { tipo: 'MENSUAL' }) });
  assert.ifError(error);
  return p;
}
async function compra(studioId: string, socia: string, planId: string, hace: number) {
  await sql`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin)
    values (${id('sus')}, ${studioId}, ${socia}, ${planId}, 'ACTIVA', public.hoy_estudio() - ${hace}::int, public.hoy_estudio() + 30)`;
}

/** Una clase dentro de `dias` días (negativo = pasada). */
async function clase(studioId: string, dias: number, tipoClase: string | null = null, aforo = 10): Promise<string> {
  const ses = id('ses');
  await sql`insert into public.sesiones (id, studio_id, inicio, fin, aforo_maximo, cancelada, tipo_clase_id)
    values (${ses}, ${studioId}, now() + make_interval(days => ${dias}), now() + make_interval(days => ${dias}, mins => 50), ${aforo}, false, ${tipoClase})`;
  return ses;
}
/** `segundos` atrás respecto a ahora. */
async function reserva(studioId: string, ses: string, socia: string, segundos: number, estado = 'CONFIRMADA') {
  await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado, creado_en)
    values (${id('res')}, ${studioId}, ${ses}, ${socia}, ${estado}, now() - make_interval(secs => ${segundos}))`;
}

async function recomendacion(studioId: string, p: {
  tipo: string; socia?: string; ses?: string; estado: string; por?: string; hace?: number; accion?: string; datos?: Record<string, unknown>;
}): Promise<string> {
  const rec = id('rec');
  let analisis: string | null = null;
  if (p.tipo !== 'INVITAR_A_CLASE') {
    analisis = id('ds');
    await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version) values (${analisis}, ${studioId}, 'MANUAL', 'test')`;
  }
  await sql`insert into public.recomendaciones (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, confianza, prioridad,
      accion, datos_usados, socio_id, sesion_id, estado, expira_en, resuelto_por, resuelto_en)
    values (${rec}, ${studioId}, ${analisis}, 'test', 'AGENDA', ${p.tipo}, ${rec}, 't', 'm', '{}'::jsonb, 'MEDIA',
      ${sql.json({ tipo: p.accion ?? 'ENVIAR_EMAIL' })}, ${sql.json((p.datos ?? {}) as never)}, ${p.socia ?? null}, ${p.ses ?? null}, ${p.estado}, now() + interval '10 days',
      ${p.por ?? null}, ${p.estado === 'PENDIENTE' ? null : new Date(Date.now() - (p.hace ?? 0) * 1000).toISOString()})`;
  return rec;
}

test('reservas de campañas y por origen: solo las terminadas, cada periodo en su sitio, y el id de quien recomienda no sale', async () => {
  const A = await estudio();
  await sql`insert into public.campanas_enlace (studio_id, nombre, canal, etiqueta) values (${A}, 'Verano', 'instagram', 'camp-verano')`;
  const amiga = await clienta(A);
  for (const [origen, dias] of [['camp-verano', 0], ['camp-verano', 10], ['camp-borrada', 5], ['camp-verano', 40], ['camp-verano', 75], [amiga, 2], [null, 3], ['web-inventado', 40]] as const) {
    await evento(A, origen, dias);
  }
  await evento(A, 'camp-verano', 1, 'widget_loaded');
  const r = await cifras(A);
  assert.deepEqual([r.reservasCampanas.total, r.reservasCampanas.anterior, r.reservasCampanas.variacion], [3, 1, 200]);
  assert.equal(r.reservasCampanas.serie.length, 30);
  assert.equal(r.reservasCampanas.serie.at(-1), 1, 'hoy es el último día');
  assert.deepEqual(r.reservasPorOrigen, [
    { tipo: 'campana', nombre: 'Verano', reservas: 2 },
    { tipo: 'campana', nombre: 'Campaña eliminada', reservas: 1 },
    { tipo: 'recomendacion', nombre: 'Recomendación de un cliente', reservas: 1 },
    { tipo: 'sin-etiqueta', nombre: 'Sin etiqueta', reservas: 1 },
  ]);
  assert.ok(!JSON.stringify(r).includes(amiga));
});

test('ingresos de campañas: netos, por día de cobro y solo en sus primeros 30 días', async () => {
  const A = await estudio();
  const ana = await clienta(A, { origen: 'camp-verano', altaHace: 35 });
  await cobro(A, ana, 35, 40); // el día del alta: periodo anterior
  await cobro(A, ana, 10, 60, 'COBRADO', 15); // 25 días después, con una devolución parcial
  await cobro(A, ana, 2, 100); // 33 días después: ya no es de la campaña
  await cobro(A, ana, 9, 100, 'FALLIDO');
  const otra = await clienta(A, { origen: 'web-horario', altaHace: 5 });
  await cobro(A, otra, 1, 100);
  const c = (await cifras(A)).ingresosCampanas!;
  assert.deepEqual([c.total, c.anterior], [45, 40]);
});

test('clientas nuevas: la regla de Informes, sin importadas, pruebas ni veteranas', async () => {
  const A = await estudio();
  const [cuota, prueba] = [await plan(A), await plan(A, true)];
  await compra(A, await clienta(A), cuota, 3);
  await compra(A, await clienta(A), cuota, 40);
  await compra(A, await clienta(A, { etapa: 'ACTIVA' }), cuota, 3); // importada con historial
  await compra(A, await clienta(A), prueba, 3);
  const veterana = await clienta(A);
  await compra(A, veterana, cuota, 3);
  await reserva(A, await clase(A, -200), veterana, 0, 'ASISTIDA');
  const renueva = await clienta(A);
  await compra(A, renueva, cuota, 100);
  await sql`update public.suscripciones set estado = 'EXPIRADA', fecha_fin = public.hoy_estudio() - 70 where socio_id = ${renueva}`;
  await compra(A, renueva, cuota, 3);
  const c = (await cifras(A)).clientasNuevas;
  assert.deepEqual([c.total, c.anterior], [1, 1]);
});

test('clases por llenar: plazas de ahora, solo las que tienen sitio, y quién reservó tras la invitación', async () => {
  const A = await estudio();
  const tipo = id('tipo');
  await sql`insert into public.tipos_clase (id, studio_id, nombre) values (${tipo}, ${A}, 'Mat ficticio')`;
  const floja = await clase(A, 3, tipo);
  // El análisis vio 0 reservas; ahora hay dos.
  await recomendacion(A, { tipo: 'LLENAR_PLAZAS', ses: floja, estado: 'PENDIENTE', accion: 'AVISO', datos: { reservasAhora: 0, aforo: 10, candidatasCompatibles: 6 } });
  const [ana, bea, eva] = [await clienta(A), await clienta(A), await clienta(A)];
  await reserva(A, floja, eva, 500); // antes de la invitación, y nadie la invitó
  for (const s of [ana, bea]) await recomendacion(A, { tipo: 'INVITAR_A_CLASE', socia: s, ses: floja, estado: 'EJECUTADA', por: 'propietaria', hace: 100 });
  await reserva(A, floja, ana, 50);
  await reserva(A, floja, bea, 50, 'CANCELADA');
  // Ya se ha llenado, otra se ha dado, y otra la descartó la propietaria.
  const llena = await clase(A, 2, tipo, 1);
  await reserva(A, llena, eva, 10);
  await recomendacion(A, { tipo: 'LLENAR_PLAZAS', ses: llena, estado: 'PENDIENTE' });
  await recomendacion(A, { tipo: 'LLENAR_PLAZAS', ses: await clase(A, -1, tipo), estado: 'PENDIENTE' });
  await recomendacion(A, { tipo: 'LLENAR_PLAZAS', ses: await clase(A, 4, tipo), estado: 'RECHAZADA' });

  const { clasesPorLlenar } = await srv.oportunidadesDelResumen(A, new Date());
  assert.equal(clasesPorLlenar.total, 1);
  const [c] = clasesPorLlenar.clases;
  assert.deepEqual(
    { id: c.sesionId, nombre: c.nombre, reservadas: c.reservadas, aforo: c.aforo, libres: c.libres, encajan: c.encajan, invitadas: c.invitadas, reservaron: c.reservaron },
    { id: floja, nombre: 'Mat ficticio', reservadas: 2, aforo: 10, libres: 8, encajan: 6, invitadas: 2, reservaron: 1 },
  );
  assert.equal((await cifras(A)).plazasLlenadas?.total, 1);
});

test('Autopilot este mes: lo que hizo solo y salió; no lo que aprobó la propietaria', async () => {
  const A = await estudio();
  const datos = { nombre: 'Lucía' };
  const [ana, bea] = [await clienta(A), await clienta(A)];
  const suyo = await recomendacion(A, { tipo: 'RECUPERAR_SOCIA', socia: ana, estado: 'EJECUTADA', por: 'AUTONOMIA', datos });
  await recomendacion(A, { tipo: 'RECUPERAR_SOCIA', socia: bea, estado: 'FALLIDA', por: 'AUTONOMIA', datos });
  const deElla = await recomendacion(A, { tipo: 'RECUPERAR_SOCIA', socia: bea, estado: 'EJECUTADA', por: 'propietaria', datos });
  // Un aviso interno sobre una clienta: hecho, pero no es un mensaje.
  await recomendacion(A, { tipo: 'RIESGO_RESERVA_FALLIDA', socia: bea, estado: 'EJECUTADA', por: 'AUTONOMIA', accion: 'CONTACTO_MANUAL', datos });
  for (const rec of [suyo, deElla]) {
    await sql`insert into public.recomendacion_outcomes (id, studio_id, recomendacion_id, evento, outcome, senal_observada, medido_en)
      values (${id('out')}, ${A}, ${rec}, 'EJECUTADA', 'POSITIVO', 'RESERVO', now())`;
  }
  const ses = await clase(A, 3);
  await recomendacion(A, { tipo: 'INVITAR_A_CLASE', socia: bea, ses, estado: 'EJECUTADA', por: 'propietaria', hace: 5, datos: { ...datos, clase: 'Mat', cuando: 'mañana' } });
  await reserva(A, ses, bea, 0);
  const { mensajes, clientasRecuperadas, plazasLlenadas } = (await srv.oportunidadesDelResumen(A, new Date())).autopilotEsteMes;
  assert.deepEqual({ mensajes, clientasRecuperadas, plazasLlenadas }, { mensajes: 1, clientasRecuperadas: 1, plazasLlenadas: 0 });
});

test('aislamiento: nada de un estudio aparece en otro', async () => {
  const [A, B] = [await estudio(), await estudio()];
  await sql`insert into public.campanas_enlace (studio_id, nombre, canal, etiqueta) values (${B}, 'Ajena', 'instagram', 'camp-verano')`;
  const ajena = await clienta(B, { origen: 'camp-verano', altaHace: 5 });
  await cobro(B, ajena, 1, 70);
  await compra(B, ajena, await plan(B), 2);
  await evento(B, 'camp-verano', 1);
  const ses = await clase(B, 3);
  await recomendacion(B, { tipo: 'LLENAR_PLAZAS', ses, estado: 'PENDIENTE' });
  await recomendacion(B, { tipo: 'INVITAR_A_CLASE', socia: ajena, ses, estado: 'EJECUTADA', por: 'AUTONOMIA', hace: 5, datos: { nombre: 'Lucía' } });
  await reserva(B, ses, ajena, 0);
  const totales = async (s: string) => {
    const r = await cifras(s);
    const o = await srv.oportunidadesDelResumen(s, new Date());
    return [r.ingresosCampanas?.total, r.reservasCampanas.total, r.clientasNuevas.total, r.plazasLlenadas?.total, r.reservasPorOrigen.length, o.clasesPorLlenar.total, o.autopilotEsteMes.plazasLlenadas];
  };
  assert.deepEqual(await totales(B), [70, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(await totales(A), [0, 0, 0, 0, 0, 0, 0]);
  // La misma etiqueta y el id de una clienta de B, en A: ni el nombre de la campaña ajena ni «recomendación».
  await evento(A, 'camp-verano', 1);
  await evento(A, ajena, 1);
  assert.deepEqual((await cifras(A)).reservasPorOrigen.map(o => o.tipo).sort(), ['campana', 'etiqueta']);
  // Un origen antiguo, de cuando se guardaba el texto de la URL sin limpiar, no tumba la lectura.
  await evento(A, 'raro",x)(', 1);
  assert.doesNotMatch(JSON.stringify((await cifras(A)).reservasPorOrigen), new RegExp(`Ajena|${ajena}`));
});

test('las rutas: 401 y 403 por rol; gerencia, sin dinero ni «Llenar clases»; sin el plan, solo se cierra lo del plan', async () => {
  const f = await crearStudioConPropietaria(admin);
  estudios.push(f);
  const peticion = (camino: string, token: string | null) => new NextRequest(`http://localhost/api/rendimiento/${camino}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const resumen = (token: string | null, q = '') => ruta.GET(peticion(`resumen${q}`, token));
  const oportunidades = (token: string | null) => rutaOportunidades.GET(peticion('resumen/oportunidades', token));
  assert.equal((await resumen(null)).status, 401);
  assert.equal((await oportunidades(null)).status, 401);

  // Con el plan puesto: lo que se le niega a gerencia es por su rol.
  await sql`update public.studios set subscription_status = 'active', plan = 'ESTUDIO', regimen_addons = true where id = ${f.studioId}`;
  for (const [rol, esperado] of [['MANAGER', 200], ['RECEPCION', 403], ['INSTRUCTOR', 403]] as const) {
    const persona = await crearInstructora(admin, f.studioId, rol);
    const token = (await persona.comoInstructora.auth.getSession()).data.session?.access_token ?? '';
    const r = await resumen(token);
    assert.equal(r.status, esperado, rol);
    assert.equal((await oportunidades(token)).status, 403, rol);
    if (rol !== 'MANAGER') continue;
    const cuerpo = await r.json();
    assert.equal(cuerpo.ingresosCampanas, null);
    assert.equal(cuerpo.plazasLlenadas, null);
    assert.equal(cuerpo.reservasCampanas.total, 0);
  }

  const token = (await f.comoPropietaria.auth.getSession()).data.session!.access_token;
  const ok = await resumen(token, '?dias=7');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const conPlan = await ok.json();
  assert.equal(conPlan.ingresosCampanas.total, 0);
  assert.equal(conPlan.plazasLlenadas.serie.length, 7);
  assert.equal((await oportunidades(token)).status, 200);
  assert.equal((await resumen(token, '?dias=31')).status, 400);

  await sql`update public.studios set plan = 'BASE' where id = ${f.studioId}`;
  const sinPlan = await resumen(token);
  assert.equal(sinPlan.status, 200);
  const cuerpo = await sinPlan.json();
  assert.equal(cuerpo.plazasLlenadas, null);
  assert.equal(cuerpo.ingresosCampanas.total, 0);
  assert.equal((await oportunidades(token)).status, 403);
});
