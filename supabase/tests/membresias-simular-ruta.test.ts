// `simular` (§4 del contrato motor ↔ panel) de cambio, baja y pausa, contra una base de datos real, con sesiones de
// equipo de verdad y en DOS estudios ficticios:
//  · permisos: sin sesión 401; instructora y gerencia 403 (simular pide el mismo permiso que ejecutar);
//  · aislamiento: lo de OTRO estudio contesta 404 sin datos; control positivo con la propietaria de ese estudio;
//  · solo lectura: simular no cambia ninguna fila del estudio (suscripciones, recibos, pausas, reservas, auditoría);
//  · simulación ↔ ejecución: lo que se confirma con los valores simulados hace exactamente lo simulado, y si ya no
//    coincide, 409 sin escribir nada.
//
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const sql = sqlLocal();
const fixtures: StudioFixture[] = [];
const equipo: InstructoraFixture[] = [];
type Ruta = { POST: (req: NextRequest, ctx?: unknown) => Promise<Response>; PATCH?: (req: NextRequest, ctx: unknown) => Promise<Response> };
let rutas: { diferencia: Ruta; alRenovar: Ruta; baja: Ruta; pausa: Ruta };
let a: StudioFixture;
let b: StudioFixture;
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-sim-${process.pid}-${Date.now()}-${contador++}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  rutas = {
    diferencia: await import('../../app/api/suscripciones/cambiar-con-diferencia/route.ts'),
    alRenovar: await import('../../app/api/suscripciones/cambiar-al-renovar/route.ts'),
    baja: await import('../../app/api/suscripciones/baja-preaviso/route.ts'),
    pausa: await import('../../app/api/socios/[id]/pausa/route.ts') as unknown as Ruta,
  };
  a = await crearStudioConPropietaria(admin); fixtures.push(a);
  b = await crearStudioConPropietaria(admin); fixtures.push(b);
  // El cobro de la diferencia es opcional por estudio: encendido en los dos.
  const { error } = await admin.from('studios').update({ cobro_proporcional_alta_activo: true }).in('id', [a.studioId, b.studioId]);
  assert.ok(!error, error?.message);
});
after(async () => {
  for (const e of equipo) await limpiarInstructora(admin, e);
  await limpiarFixtures(admin, fixtures);
  await sql.end();
});

const tokenDe = async (cliente: StudioFixture['comoPropietaria']) => (await cliente.auth.getSession()).data.session!.access_token;

function pedir(ruta: Ruta, url: string, token: string | null, cuerpo: unknown, metodo: 'POST' | 'PATCH' = 'POST', ctx?: unknown) {
  const req = new NextRequest(`http://localhost${url}`, {
    method: metodo,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  return metodo === 'PATCH' ? ruta.PATCH!(req, ctx) : ruta.POST(req, ctx);
}
const diferencia = (t: string | null, c: unknown) => pedir(rutas.diferencia, '/api/suscripciones/cambiar-con-diferencia', t, c);
const alRenovar = (t: string | null, c: unknown) => pedir(rutas.alRenovar, '/api/suscripciones/cambiar-al-renovar', t, c);
const baja = (t: string | null, c: unknown) => pedir(rutas.baja, '/api/suscripciones/baja-preaviso', t, c);
const pausa = (t: string | null, socioId: string, c: unknown) =>
  pedir(rutas.pausa, `/api/socios/${socioId}/pausa`, t, c, 'POST', { params: Promise.resolve({ id: socioId }) });

type Sim = {
  version_contrato: number; accion: string; modo: string; posible: boolean | null;
  importe_ahora: { total: number } | null; proximo_cargo: { fecha: string | null; importe: number | null } | null;
  ultimo_acceso: string | null; ancla: string | null;
  reservas: { compatibles: { id: string }[]; incompatibles: { id: string; motivo: string }[] } | null;
  motivos: { codigo: string; datos?: Record<string, unknown> }[]; no_predecible: { campo: string; codigo: string }[];
  confirmar: Record<string, unknown>;
};

/** Huella de TODO lo del estudio que una acción podría tocar: simular no puede cambiarla. */
async function huella(studioId: string): Promise<string> {
  const filas = await sql`
    select
      (select coalesce(md5(string_agg(t::text, '|' order by t.id)), '') from public.suscripciones t where t.studio_id = ${studioId}) as suscripciones,
      (select coalesce(md5(string_agg(t::text, '|' order by t.id)), '') from public.recibos t where t.studio_id = ${studioId}) as recibos,
      (select coalesce(md5(string_agg(t::text, '|' order by t.id)), '') from public.pausas_membresia t where t.studio_id = ${studioId}) as pausas,
      (select coalesce(md5(string_agg(t::text, '|' order by t.id)), '') from public.reservas t where t.studio_id = ${studioId}) as reservas,
      (select count(*) from public.auditoria_estudio t where t.studio_id = ${studioId}) as auditoria`;
  return JSON.stringify(filas[0]);
}

async function planes(studioId: string, extra: Record<string, unknown> = {}) {
  const ids = { esencial: idUnico('plan-esencial'), premium: idUnico('plan-premium'), basico: idUnico('plan-basico') };
  const { error } = await admin.from('planes_tarifa').insert([
    { id: ids.esencial, studio_id: studioId, nombre: 'Esencial', precio: 49, tipo: 'MENSUAL', activo: true, ...extra },
    { id: ids.premium, studio_id: studioId, nombre: 'Premium', precio: 69, tipo: 'MENSUAL', activo: true },
    { id: ids.basico, studio_id: studioId, nombre: 'Básico', precio: 39, tipo: 'MENSUAL', activo: true },
  ]);
  assert.ok(!error, `fixture de planes: ${error?.message}`);
  return ids;
}

async function cuota(studioId: string, socioId: string, planId: string, fin = dia(20)) {
  const id = idUnico('sus');
  const { error } = await admin.from('suscripciones').insert({
    id, studio_id: studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: dia(-10), fecha_fin: fin,
  });
  assert.ok(!error, `fixture de cuota: ${error?.message}`);
  return id;
}

async function reservarEl(studioId: string, socioId: string, enDias: number) {
  const sesionId = idUnico('ses');
  const inicio = new Date(`${dia(enDias)}T10:00:00Z`);
  const { error: es } = await admin.from('sesiones').insert({
    id: sesionId, studio_id: studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.ok(!es, `fixture de sesión: ${es?.message}`);
  const reservaId = idUnico('res');
  const { error } = await admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: reservaId,
    p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null,
    p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: null,
  });
  assert.ok(!error, `no pudo reservar: ${error?.message}`);
  return reservaId;
}

test('permisos: sin sesión 401; instructora y gerencia 403 en las cuatro simulaciones, sin cifras', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial);
  const cuerpos = {
    diferencia: { simular: true, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.premium },
    alRenovar: { simular: true, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico },
    baja: { accion: 'simular', suscripcionId: sus, cuando: 'ahora' },
    pausa: { simular: true, desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false },
  };
  const todas = (t: string | null) => [
    diferencia(t, cuerpos.diferencia), alRenovar(t, cuerpos.alRenovar), baja(t, cuerpos.baja), pausa(t, socio, cuerpos.pausa),
  ];
  for (const r of await Promise.all(todas(null))) assert.equal(r.status, 401);
  for (const rol of ['INSTRUCTOR', 'MANAGER'] as const) {
    const persona = await crearInstructora(admin, a.studioId, rol); equipo.push(persona);
    const respuestas = await Promise.all(todas(await tokenDe(persona.comoInstructora)));
    for (const r of respuestas) {
      assert.equal(r.status, 403, rol);
      const cuerpo = await r.json() as Record<string, unknown>;
      assert.ok(!('importe_ahora' in cuerpo) && !('reservas' in cuerpo), `${rol} no recibe simulación`);
    }
  }
});

test('aislamiento: la cuota o la clienta de OTRO estudio da 404 sin datos; su propietaria sí la simula', async () => {
  const idsB = await planes(b.studioId);
  const socioB = await crearSocia(admin, b.studioId);
  const susB = await cuota(b.studioId, socioB, idsB.esencial);
  await reservarEl(b.studioId, socioB, 3);
  const tA = await tokenDe(a.comoPropietaria);
  const tB = await tokenDe(b.comoPropietaria);
  const cambio = { simular: true, socioId: socioB, suscripcionActualId: susB, planNuevoId: idsB.premium };
  const pausaB = { simular: true, desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false };

  for (const r of [await diferencia(tA, cambio), await alRenovar(tA, { ...cambio, planNuevoId: idsB.basico }),
    await baja(tA, { accion: 'simular', suscripcionId: susB, cuando: 'al_vencer' }), await pausa(tA, socioB, pausaB)]) {
    assert.equal(r.status, 404);
    const cuerpo = await r.json() as Record<string, unknown>;
    assert.ok(!('importe_ahora' in cuerpo) && !('reservas' in cuerpo) && !('ancla' in cuerpo), 'nada de B sale en la respuesta');
  }
  // Control positivo: con la sesión de B, lo mismo se simula.
  const propia = await diferencia(tB, cambio);
  assert.equal(propia.status, 200);
  assert.equal((await propia.json() as Sim).posible, true);
  const pausaPropia = await pausa(tB, socioB, pausaB);
  assert.equal(pausaPropia.status, 200);
  assert.equal((await pausaPropia.json() as Sim).reservas?.incompatibles.length, 1);
});

test('cambio cobrando la diferencia: simular no escribe; se confirma con lo simulado y el recibo es ese importe', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial);
  const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcion);
  const t = await tokenDe(recepcion.comoInstructora);

  const antes = await huella(a.studioId);
  const r = await diferencia(t, { simular: true, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.premium });
  assert.equal(r.status, 200);
  const s = await r.json() as Sim;
  assert.equal(await huella(a.studioId), antes, 'simular no cambia ninguna fila');
  assert.equal(s.version_contrato, 1);
  assert.equal(s.posible, true);
  assert.ok((s.importe_ahora?.total ?? 0) > 0);
  assert.deepEqual(s.confirmar, { importeConfirmado: s.importe_ahora?.total });
  assert.equal(s.ancla, dia(20));
  assert.deepEqual(s.proximo_cargo, { fecha: dia(21), importe: 69 });

  // Otro importe: 409 con el bueno y nada escrito.
  const mal = await diferencia(t, { socioId: socio, suscripcionActualId: sus, planNuevoId: ids.premium, importeConfirmado: (s.importe_ahora!.total) + 1 });
  assert.equal(mal.status, 409);
  const cuerpoMal = await mal.json() as { codigo: string; importe: number };
  assert.equal(cuerpoMal.codigo, 'IMPORTE_CAMBIADO');
  assert.equal(cuerpoMal.importe, s.importe_ahora!.total);
  assert.equal(await huella(a.studioId), antes);

  const ok = await diferencia(t, { socioId: socio, suscripcionActualId: sus, planNuevoId: ids.premium, ...s.confirmar });
  assert.equal(ok.status, 200);
  const hecho = await ok.json() as { importe: number; reciboId: string; suscripcionId: string };
  assert.equal(hecho.importe, s.importe_ahora!.total);
  const { data: recibo } = await admin.from('recibos').select('importe, estado').eq('id', hecho.reciboId).eq('studio_id', a.studioId).single();
  assert.equal(Number((recibo as { importe: number }).importe), s.importe_ahora!.total, 'el recibo es el importe simulado');
  const { data: nueva } = await admin.from('suscripciones').select('fecha_fin, plan_id').eq('id', hecho.suscripcionId).single();
  assert.equal((nueva as { fecha_fin: string }).fecha_fin.slice(0, 10), s.ancla, 'hereda la fecha de renovación simulada');
});

test('cambio al renovar: hoy 0 €; con otra fecha esperada 409 sin escribir; con la simulada, la fecha es esa', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial);
  const t = await tokenDe(a.comoPropietaria);

  const antes = await huella(a.studioId);
  const r = await alRenovar(t, { simular: true, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico });
  assert.equal(r.status, 200);
  const s = await r.json() as Sim;
  assert.equal(await huella(a.studioId), antes);
  assert.equal(s.posible, true);
  assert.equal(s.importe_ahora?.total, 0);
  assert.deepEqual(s.proximo_cargo, { fecha: dia(21), importe: 39 });

  assert.deepEqual(s.confirmar, { fechaRenovacionEsperada: dia(20), precioNuevoEsperado: 39 });

  const mal = await alRenovar(t, { socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico, fechaRenovacionEsperada: dia(19) });
  assert.equal(mal.status, 409);
  assert.equal((await mal.json() as { codigo: string }).codigo, 'SIMULACION_CAMBIADA');
  assert.equal(await huella(a.studioId), antes, 'el 409 no escribe nada');

  // El precio del plan nuevo cambia entre simular y confirmar: lo que se cobrará al renovar ya no es lo visto → 409.
  await admin.from('planes_tarifa').update({ precio: 45 }).eq('id', ids.basico);
  const caro = await alRenovar(t, { socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico, ...s.confirmar });
  assert.equal(caro.status, 409);
  const cuerpoCaro = await caro.json() as { codigo: string; precioNuevo: number };
  assert.equal(cuerpoCaro.codigo, 'SIMULACION_CAMBIADA');
  assert.equal(cuerpoCaro.precioNuevo, 45);
  assert.equal(await huella(a.studioId), antes, 'el 409 por precio no escribe nada');
  await admin.from('planes_tarifa').update({ precio: 39 }).eq('id', ids.basico);

  const ok = await alRenovar(t, { socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico, ...s.confirmar });
  assert.equal(ok.status, 200);
  const hecho = await ok.json() as { fechaRenovacion: string; suscripcionId: string };
  assert.equal(hecho.fechaRenovacion, s.ancla);
  const { data: nueva } = await admin.from('suscripciones').select('fecha_fin').eq('id', hecho.suscripcionId).single();
  assert.equal((nueva as { fecha_fin: string }).fecha_fin.slice(0, 10), s.ancla);

  // Subir al renovar: la misma regla que la ejecución dice que no, con el mismo código.
  // (Otra clienta: la base no deja dos cuotas activas a la misma.)
  const otraSocia = await crearSocia(admin, a.studioId);
  const otra = await cuota(a.studioId, otraSocia, ids.esencial);
  const subida = await alRenovar(t, { simular: true, socioId: otraSocia, suscripcionActualId: otra, planNuevoId: ids.premium });
  const ss = await subida.json() as Sim;
  assert.equal(ss.posible, false);
  const ejec = await alRenovar(t, { socioId: otraSocia, suscripcionActualId: otra, planNuevoId: ids.premium });
  assert.equal(ss.motivos[0].codigo, (await ejec.json() as { codigo: string }).codigo);
});

test('baja con preaviso: la fecha efectiva simulada es la que se fija; otra fecha esperada da 409 sin escribir', async () => {
  const ids = await planes(a.studioId, { baja_preaviso_dias: 7 });
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial, dia(40));
  const t = await tokenDe(a.comoPropietaria);

  const antes = await huella(a.studioId);
  const r = await baja(t, { accion: 'simular', suscripcionId: sus, cuando: 'al_vencer' });
  assert.equal(r.status, 200);
  const s = await r.json() as Sim;
  assert.equal(await huella(a.studioId), antes);
  assert.equal(s.posible, true);
  assert.equal(s.ultimo_acceso, dia(40), 'en plazo: hasta el fin del periodo');
  assert.equal(s.proximo_cargo, null, 'en plazo: no hay más cobros');
  assert.equal(s.motivos[0].codigo, 'BAJA_EN_PLAZO');

  const mal = await baja(t, { accion: 'confirmar', suscripcionId: sus, fechaEfectivaEsperada: dia(41) });
  assert.equal(mal.status, 409);
  assert.equal((await mal.json() as { codigo: string }).codigo, 'SIMULACION_CAMBIADA');
  assert.equal(await huella(a.studioId), antes);

  const ok = await baja(t, { accion: 'confirmar', suscripcionId: sus, ...s.confirmar });
  assert.equal(ok.status, 200);
  const hecho = await ok.json() as { fechaEfectiva: string; confirmada: boolean };
  assert.equal(hecho.confirmada, true);
  assert.equal(hecho.fechaEfectiva, s.ultimo_acceso, 'la ejecución fija lo simulado');
});

test('baja ahora: cuenta sus recibos pendientes con la política del estudio y no toca nada', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial);
  const reciboId = idUnico('rec');
  const { error } = await admin.from('recibos').insert({
    id: reciboId, studio_id: a.studioId, socio_id: socio, suscripcion_id: sus, importe: 49, estado: 'PENDIENTE',
    fecha_vencimiento: dia(0), concepto: 'Cuota ficticia',
  });
  assert.ok(!error, `fixture de recibo: ${error?.message}`);
  const t = await tokenDe(a.comoPropietaria);
  const antes = await huella(a.studioId);
  const r = await baja(t, { accion: 'simular', suscripcionId: sus, cuando: 'ahora' });
  assert.equal(r.status, 200);
  const s = await r.json() as Sim;
  assert.equal(await huella(a.studioId), antes);
  assert.equal(s.posible, true);
  assert.equal(s.ultimo_acceso, s.ancla);
  const pendientes = s.motivos.find(m => m.codigo === 'RECIBOS_PENDIENTES');
  assert.deepEqual((pendientes?.datos?.recibos as { id: string }[]).map(x => x.id), [reciboId]);
  assert.ok(s.no_predecible.some(n => n.campo === 'reservas'), 'lo que la baja no revisa no se promete');
});

test('pausa: simula exactamente las reservas que la ejecución cancela; otras esperadas dan 409 y no se pausa', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  await cuota(a.studioId, socio, ids.esencial);
  const dentro = await reservarEl(a.studioId, socio, 4);
  const fuera = await reservarEl(a.studioId, socio, 25);
  const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcion);
  const t = await tokenDe(recepcion.comoInstructora);
  const datos = { desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false };

  const antes = await huella(a.studioId);
  const r = await pausa(t, socio, { ...datos, simular: true });
  assert.equal(r.status, 200);
  const s = await r.json() as Sim;
  assert.equal(await huella(a.studioId), antes, 'simular una pausa no la crea ni cancela nada');
  assert.equal(s.posible, null, 'si se puede pausar lo decide la base al confirmar');
  assert.ok(s.no_predecible.some(n => n.campo === 'posible'));
  assert.deepEqual(s.reservas?.incompatibles.map(x => x.id), [dentro]);
  assert.ok(s.reservas?.compatibles.some(x => x.id === fuera));
  assert.deepEqual(s.confirmar, { reservasEsperadas: [dentro] });

  const mal = await pausa(t, socio, { ...datos, id: `pau-${idUnico('x')}`, reservasEsperadas: [] });
  assert.equal(mal.status, 409);
  const cuerpoMal = await mal.json() as { codigo: string; reservas: string[] };
  assert.equal(cuerpoMal.codigo, 'SIMULACION_CAMBIADA');
  assert.deepEqual(cuerpoMal.reservas, [dentro]);
  assert.equal(await huella(a.studioId), antes, 'el 409 no pausa');

  const ok = await pausa(t, socio, { ...datos, id: `pau-${idUnico('y')}`, ...s.confirmar });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json() as { reservas: { canceladas: number } }).reservas.canceladas, 1);
  const { data: filas } = await admin.from('reservas').select('id, estado').in('id', [dentro, fuera]);
  const estado = Object.fromEntries((filas ?? []).map(f => [f.id, f.estado]));
  assert.equal(estado[dentro], 'CANCELADA', 'la simulada se cancela');
  assert.notEqual(estado[fuera], 'CANCELADA', 'la de fuera sigue');
});

test('«simular» que no es booleano: 400 y nada escrito (un cliente que quiso simular nunca ejecuta)', async () => {
  const ids = await planes(a.studioId);
  const socio = await crearSocia(admin, a.studioId);
  const sus = await cuota(a.studioId, socio, ids.esencial);
  await reservarEl(a.studioId, socio, 4);
  const t = await tokenDe(a.comoPropietaria);
  const antes = await huella(a.studioId);
  for (const raro of ['true', 1]) {
    const respuestas = [
      await diferencia(t, { simular: raro, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.premium, importeConfirmado: 1 }),
      await alRenovar(t, { simular: raro, socioId: socio, suscripcionActualId: sus, planNuevoId: ids.basico }),
      await pausa(t, socio, { simular: raro, desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false }),
    ];
    for (const r of respuestas) assert.equal(r.status, 400, `simular: ${JSON.stringify(raro)}`);
  }
  assert.equal(await huella(a.studioId), antes, 'ni cuota cambiada, ni pausa creada, ni reservas canceladas');
});

test('aislamiento fino: plan de OTRO estudio no da su precio; el 404 de otro estudio es idéntico al de un id inexistente', async () => {
  const idsA = await planes(a.studioId);
  const idsB = await planes(b.studioId);
  const socioA = await crearSocia(admin, a.studioId);
  const susA = await cuota(a.studioId, socioA, idsA.esencial);
  const socioB = await crearSocia(admin, b.studioId);
  const susB = await cuota(b.studioId, socioB, idsB.esencial);
  const tA = await tokenDe(a.comoPropietaria);

  // Cuota propia + plan de B: se rechaza como plan inexistente y no sale el precio de B (69).
  for (const r of [await diferencia(tA, { simular: true, socioId: socioA, suscripcionActualId: susA, planNuevoId: idsB.premium }),
    await alRenovar(tA, { simular: true, socioId: socioA, suscripcionActualId: susA, planNuevoId: idsB.basico })]) {
    assert.equal(r.status, 200);
    const s = await r.json() as Sim;
    assert.equal(s.posible, false);
    assert.equal(s.motivos[0]?.codigo, 'PLAN_NO_VALIDO');
    assert.equal(s.importe_ahora, null);
    assert.equal(s.proximo_cargo, null);
    assert.ok(!JSON.stringify(s).includes('69') && !JSON.stringify(s).includes('39'), 'ningún precio del otro estudio');
  }

  // Mismo cuerpo de 404 para «existe en B» y «no existe»: no hay oráculo de existencia.
  const inexistente = idUnico('sus-nada');
  const socioInexistente = idUnico('soc-nada');
  const pares: [Response, Response][] = [
    [await diferencia(tA, { simular: true, socioId: socioB, suscripcionActualId: susB, planNuevoId: idsB.premium }),
      await diferencia(tA, { simular: true, socioId: socioInexistente, suscripcionActualId: inexistente, planNuevoId: idsB.premium })],
    [await alRenovar(tA, { simular: true, socioId: socioB, suscripcionActualId: susB, planNuevoId: idsB.basico }),
      await alRenovar(tA, { simular: true, socioId: socioInexistente, suscripcionActualId: inexistente, planNuevoId: idsB.basico })],
    [await baja(tA, { accion: 'simular', suscripcionId: susB, cuando: 'ahora' }),
      await baja(tA, { accion: 'simular', suscripcionId: inexistente, cuando: 'ahora' })],
    [await pausa(tA, socioB, { simular: true, desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false }),
      await pausa(tA, socioInexistente, { simular: true, desde: dia(2), vuelveEl: dia(10), cuotaMensual: null, cobroAutomatico: false })],
  ];
  for (const [deB, deNadie] of pares) {
    assert.equal(deB.status, 404);
    assert.equal(deNadie.status, 404);
    assert.deepEqual(await deB.json(), await deNadie.json());
  }
});

test('permisos del PATCH de pausa al simular: sin sesión 401; instructora y gerencia 403', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const cuerpo = { simular: true, vuelveEl: dia(12), cuotaMensual: null, cobroAutomatico: false };
  const ctx = { params: Promise.resolve({ id: socio }) };
  const patch = (t: string | null) => pedir(rutas.pausa, `/api/socios/${socio}/pausa`, t, cuerpo, 'PATCH', ctx);
  assert.equal((await patch(null)).status, 401);
  for (const rol of ['INSTRUCTOR', 'MANAGER'] as const) {
    const persona = await crearInstructora(admin, a.studioId, rol); equipo.push(persona);
    assert.equal((await patch(await tokenDe(persona.comoInstructora))).status, 403, rol);
  }
});
