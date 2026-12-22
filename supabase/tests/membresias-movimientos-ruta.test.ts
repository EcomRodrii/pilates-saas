// `POST /api/membresias/movimientos` (Membresías → Contratadas → detalle), contra una base de datos real y con sesiones
// de equipo de verdad, en DOS estudios ficticios:
//  · sin sesión → 401; instructora y gerencia → 403 (ver el saldo es de finanzas, como la RLS del libro);
//  · una membresía de OTRO estudio contesta 404 y no deja ver nada (el estudio sale de la sesión, no del cuerpo);
//  · control positivo: propietaria y recepción leen el historial de su bono;
//  · una cancelación ya devuelta no es consumo neto: el libro trae el consumo y su devolución y el saldo vuelve;
//  · un bono con saldo y sin movimientos no se lee como cero: el historial viene vacío y `cuadra` es false.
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
let ruta: typeof import('../../app/api/membresias/movimientos/route.ts');
let a: StudioFixture;
let b: StudioFixture;
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-mm-${process.pid}-${Date.now()}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);

before(async () => {
  ruta = await import('../../app/api/membresias/movimientos/route.ts');
  a = await crearStudioConPropietaria(admin); fixtures.push(a);
  b = await crearStudioConPropietaria(admin); fixtures.push(b);
});
after(async () => {
  for (const e of equipo) await limpiarInstructora(admin, e);
  await limpiarFixtures(admin, fixtures);
  await sql.end();
});

const tokenDe = async (cliente: StudioFixture['comoPropietaria']) => (await cliente.auth.getSession()).data.session!.access_token;

function pedir(token: string | null, cuerpo: unknown) {
  return ruta.POST(new NextRequest('http://localhost/api/membresias/movimientos', {
    method: 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  }));
}

async function bono(studioId: string, socioId: string, sesiones: number, saldo: number) {
  const planId = idUnico('plan');
  const { error: ep } = await admin.from('planes_tarifa').insert({ id: planId, studio_id: studioId, nombre: 'Bono ficticio', precio: 10, tipo: 'BONO', sesiones });
  assert.ok(!ep, `fixture de plan: ${ep?.message}`);
  const id = idUnico('sus');
  const { error } = await admin.from('suscripciones').insert({
    id, studio_id: studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: saldo,
  });
  assert.ok(!error, `fixture de suscripción: ${error?.message}`);
  return id;
}

async function reservarConBono(studioId: string, socioId: string, suscripcionId: string) {
  const sesionId = idUnico('ses');
  const inicio = new Date(Date.now() + 3 * 86_400_000);
  const { error: es } = await admin.from('sesiones').insert({
    id: sesionId, studio_id: studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.ok(!es, `fixture de sesión: ${es?.message}`);
  const reservaId = idUnico('res');
  const { error } = await admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: reservaId,
    p_permite_lista_espera: true, p_requiere_aprobacion: false, p_spot_id: null,
    p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: suscripcionId,
  });
  assert.ok(!error, `no pudo reservar: ${error?.message}`);
  return reservaId;
}

type Pagina = { movimientos: Array<{ clase: string; delta: number }>; cuadra: boolean; historialCompleto: boolean; hayMas: boolean };

test('sin sesión 401; instructora y gerencia 403, sin leer nada', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const sus = await bono(a.studioId, socio, 4, 4);
  assert.equal((await pedir(null, { suscripcionId: sus })).status, 401);
  assert.equal((await pedir('no-es-un-token', { suscripcionId: sus })).status, 401);

  for (const rol of ['INSTRUCTOR', 'MANAGER'] as const) {
    const persona = await crearInstructora(admin, a.studioId, rol); equipo.push(persona);
    const r = await pedir(await tokenDe(persona.comoInstructora), { suscripcionId: sus });
    assert.equal(r.status, 403, rol);
    const cuerpo = await r.json() as Record<string, unknown>;
    assert.equal(cuerpo.codigo, 'SIN_PERMISO', rol);
    assert.ok(!('movimientos' in cuerpo), `${rol} no recibe movimientos`);
  }
});

test('la membresía de OTRO estudio contesta 404, aunque exista y tenga movimientos', async () => {
  const socioB = await crearSocia(admin, b.studioId);
  const susB = await bono(b.studioId, socioB, 4, 4);
  await reservarConBono(b.studioId, socioB, susB);

  const r = await pedir(await tokenDe(a.comoPropietaria), { suscripcionId: susB });
  assert.equal(r.status, 404);
  assert.ok(!('movimientos' in (await r.json() as Record<string, unknown>)));
  // Control: la propietaria de B sí la lee (el 404 es por el estudio, no porque no exista).
  const propia = await pedir(await tokenDe(b.comoPropietaria), { suscripcionId: susB });
  assert.equal(propia.status, 200);
  assert.ok(((await propia.json()) as Pagina).movimientos.length > 0);
});

test('control positivo: propietaria y recepción leen el historial de su bono; una cancelación devuelta no es consumo neto', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const sus = await bono(a.studioId, socio, 4, 4);
  const reserva = await reservarConBono(a.studioId, socio, sus);
  // Cancelada a tiempo y devuelta por el camino del servidor (`devolverBonoServidor` → `devolver_sesion_bono_por_reserva`).
  const { error: ec } = await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', reserva).eq('studio_id', a.studioId);
  assert.ok(!ec, ec?.message);
  const { data: saldo, error: ed } = await admin.rpc('devolver_sesion_bono_por_reserva', { p_studio_id: a.studioId, p_reserva_id: reserva });
  assert.ok(!ed, ed?.message);
  assert.equal(saldo, 4, 'el saldo vuelve a 4');

  const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcion);
  for (const token of [await tokenDe(a.comoPropietaria), await tokenDe(recepcion.comoInstructora)]) {
    const r = await pedir(token, { suscripcionId: sus });
    assert.equal(r.status, 200);
    const p = await r.json() as Pagina;
    assert.deepEqual(p.movimientos.map((m) => [m.clase, m.delta]), [['devolucion', 1], ['consumo', -1], ['compra', 4]]);
    assert.equal(p.movimientos.reduce((s, m) => s + (m.clase === 'compra' ? 0 : m.delta), 0), 0, 'consumo neto cero');
    assert.equal(p.cuadra, true);
    assert.equal(p.historialCompleto, true);
  }
  const { data: fila } = await admin.from('reservas').select('bono_devuelto_en').eq('id', reserva).single();
  assert.ok((fila as { bono_devuelto_en: string | null }).bono_devuelto_en, 'la reserva queda marcada como devuelta');
});

test('un bono con saldo y sin movimientos: historial vacío y `cuadra` false, nunca un cero', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const planId = idUnico('plan');
  const { error: ep } = await admin.from('planes_tarifa').insert({ id: planId, studio_id: a.studioId, nombre: 'Bono histórico', precio: 10, tipo: 'BONO', sesiones: 5 });
  assert.ok(!ep, ep?.message);
  const sus = idUnico('sus');
  // Un bono anterior al libro (como los que cuenta la auditoría del motor): se salta los triggers solo en esta conexión local.
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, sesiones_restantes)
             values (${sus}, ${a.studioId}, ${socio}, ${planId}, 'ACTIVA', ${hoy()}, 3)`;
  });
  const { count } = await admin.from('movimientos_derecho').select('id', { count: 'exact', head: true }).eq('derecho_id', sus);
  assert.equal(count, 0, 'fixture: sin ningún movimiento');

  const r = await pedir(await tokenDe(a.comoPropietaria), { suscripcionId: sus });
  assert.equal(r.status, 200);
  const p = await r.json() as Pagina;
  assert.deepEqual(p.movimientos, []);
  assert.equal(p.hayMas, false);
  assert.equal(p.cuadra, false, 'el saldo vigente (3) no sale del libro vacío');
  const { data: s } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', sus).single();
  assert.equal((s as { sesiones_restantes: number }).sesiones_restantes, 3, 'leer no toca el saldo');
});

test('personal de baja (activo=false) recibe 401 y no lee nada', async () => {
  const socio = await crearSocia(admin, a.studioId);
  const sus = await bono(a.studioId, socio, 4, 4);
  const baja = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(baja);
  // De baja ANTES de su primera petición (la ficha se cachea unos segundos por usuario).
  const { error } = await admin.from('instructores').update({ activo: false }).eq('id', baja.instructorId);
  assert.ok(!error, error?.message);
  const r = await pedir(await tokenDe(baja.comoInstructora), { suscripcionId: sus });
  assert.equal(r.status, 401);
  assert.ok(!('movimientos' in (await r.json() as Record<string, unknown>)));
});

test('una sede activa guardada que no es suya no cambia el estudio: la membresía de esa sede da 404', async () => {
  const socioB = await crearSocia(admin, b.studioId);
  const susB = await bono(b.studioId, socioB, 4, 4);
  const recepcionA = await crearInstructora(admin, a.studioId, 'RECEPCION'); equipo.push(recepcionA);
  // Apunta su sede activa al estudio B, donde no tiene ficha: el servidor cae a su sede real (A).
  const { error } = await admin.from('sesion_activa').upsert({ auth_user_id: recepcionA.authUserId, studio_id: b.studioId });
  assert.ok(!error, error?.message);
  const r = await pedir(await tokenDe(recepcionA.comoInstructora), { suscripcionId: susB });
  assert.equal(r.status, 404);
  assert.ok(!('movimientos' in (await r.json() as Record<string, unknown>)));
});
