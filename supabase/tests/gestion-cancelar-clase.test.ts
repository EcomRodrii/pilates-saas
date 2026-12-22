// Tentare Manager, Fase 3a-2: cancelar UNA clase desde la entrada real (`/api/gestion/clase`, acción `cancelar`)
// contra el Supabase LOCAL del job `calidad-rls`. Datos ficticios.
//
// Qué se demuestra:
//   · Recepción cancela una clase en SU sede: queda cancelada «a mano» (sin motivo de sistema, como en el panel), todas sus
//     reservas activas pasan a CANCELADA y el bono consumido vuelve EXACTAMENTE una vez; lo que contesta el servidor es lo
//     que pasó (reservas canceladas y cada clienta apuntada contada una sola vez entre correo / sin correo / fallido).
//   · La política del estudio manda: con `cancelacion_clase_devuelve_bono = false` el bono NO vuelve y eso no se cuenta como fallo.
//   · Repetir la cancelación, o hacerla desde dos móviles a la vez, cancela y devuelve UNA vez: la segunda recibe 409.
//   · La instructora (403), sin sesión (401), otra sede (404, sin tocar nada), una clase ya empezada (409) y una petición
//     sin clase (400) no cancelan nada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let clase: typeof import('../../app/api/gestion/clase/route.ts');
let A: StudioFixture;
let B: StudioFixture;
let recepcionA: InstructoraFixture;
let instructoraA: InstructoraFixture;
let tkRec = '';
let tkInstr = '';
let tkPropB = '';

const req = (token: string | null, json: unknown) => new NextRequest('http://localhost/api/gestion/clase', {
  method: 'POST',
  headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
  body: JSON.stringify(json),
});
const cancelar = (token: string | null, sesionId: string | null) => clase.POST(req(token, { accion: 'cancelar', ...(sesionId ? { sesionId } : {}) }));

let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-gcc-${randomUUID().slice(0, 8)}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);

async function montarSesion(studioId: string, dias: number) {
  const id = idUnico('ses');
  const inicio = new Date(Date.now() + dias * 86_400_000);
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
    aforo_maximo: 8, cancelada: false,
  });
  assert.equal(error, null, error?.message);
  return id;
}

async function montarBono(studioId: string, socioId: string, saldo: number) {
  const plan = idUnico('plan');
  const { error: e1 } = await admin.from('planes_tarifa').insert({ id: plan, studio_id: studioId, nombre: 'Bono', precio: 10, tipo: 'BONO', sesiones: 10 });
  assert.equal(e1, null, e1?.message);
  const sus = idUnico('sus');
  const { error: e2 } = await admin.from('suscripciones').insert({
    id: sus, studio_id: studioId, socio_id: socioId, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoy(), sesiones_restantes: saldo,
  });
  assert.equal(e2, null, e2?.message);
  return sus;
}

async function saldoDe(id: string) {
  const { data } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', id).single();
  return (data as { sesiones_restantes: number | null }).sesiones_restantes;
}

async function reservar(studioId: string, sesionId: string, socioId: string, estado: string, rastreada = false) {
  const id = idUnico('res');
  const { error } = await admin.from('reservas').insert({
    id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado, bono_consumo_rastreado: rastreada,
  });
  assert.equal(error, null, `reserva: ${error?.message}`);
  return id;
}

/** Una reserva pagada con bono de verdad (consumida por el mismo camino que la reserva real). */
async function reservarConBono(studioId: string, sesionId: string, socioId: string, bonoId: string) {
  const id = await reservar(studioId, sesionId, socioId, 'CONFIRMADA', true);
  const consumo = await admin.rpc('consumir_bono_interno', { p_reserva_id: id, p_suscripcion_id: bonoId, p_studio_id: studioId });
  assert.equal((consumo.data as { resultado: string }[])[0].resultado, 'CONSUMIDA');
  return id;
}

async function estadoDe(id: string) {
  const { data } = await admin.from('reservas').select('estado').eq('id', id).single();
  return (data as { estado: string }).estado;
}

async function sesion(id: string) {
  const { data } = await admin.from('sesiones').select('cancelada, cancelada_motivo').eq('id', id).single();
  return data as { cancelada: boolean; cancelada_motivo: string | null };
}

before(async () => {
  clase = await import('../../app/api/gestion/clase/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  instructoraA = await crearInstructora(admin, A.studioId);
  tkRec = (await recepcionA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkInstr = (await instructoraA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkPropB = (await B.comoPropietaria.auth.getSession()).data.session!.access_token;
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  for (const i of [recepcionA, instructoraA]) if (i) await admin.auth.admin.deleteUser(i.authUserId).catch(() => {});
});

test('recepción cancela la clase: queda cancelada a mano, sus reservas se cancelan y el bono vuelve una sola vez', async () => {
  const ses = await montarSesion(A.studioId, 5);
  const conBono = await crearSocia(admin, A.studioId);
  const sinRastro = await crearSocia(admin, A.studioId);
  const enEspera = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, conBono, 4);
  const rBono = await reservarConBono(A.studioId, ses, conBono, bono);
  const rSin = await reservar(A.studioId, ses, sinRastro, 'CONFIRMADA');
  const rEspera = await reservar(A.studioId, ses, enEspera, 'LISTA_ESPERA');
  assert.equal(await saldoDe(bono), 3, 'la reserva gastó una sesión');

  const r = await cancelar(tkRec, ses);
  const cuerpo = await r.json() as Record<string, number | boolean | string>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));

  assert.deepEqual(await sesion(ses), { cancelada: true, cancelada_motivo: null }, 'cancelada a mano, igual que desde el panel');
  for (const id of [rBono, rSin, rEspera]) assert.equal(await estadoDe(id), 'CANCELADA', id);
  assert.equal(await saldoDe(bono), 4, 'el bono recupera exactamente una sesión');

  // Lo que se cuenta es lo que pasó: tres reservas canceladas y cada clienta CONFIRMADA (la lista de espera no recibe
  // correo de pago) contada una sola vez entre «con correo», «sin correo» y «fallido».
  assert.equal(cuerpo.reservasCanceladas, 3);
  assert.equal(cuerpo.bonosSinDevolver, 0);
  assert.equal(Number(cuerpo.porCorreo) + Number(cuerpo.sinCorreo) + Number(cuerpo.correoFallido), 2);
  assert.equal(cuerpo.rezagadas, 0);
});

test('con la política «no devolver el bono» el bono no vuelve, y eso no se cuenta como un fallo', async () => {
  const socia = await crearSocia(admin, B.studioId);
  const ses = await montarSesion(B.studioId, 6);
  const bono = await montarBono(B.studioId, socia, 4);
  await reservarConBono(B.studioId, ses, socia, bono);
  assert.equal(await saldoDe(bono), 3);
  const { error } = await admin.from('studios').update({ cancelacion_clase_devuelve_bono: false }).eq('id', B.studioId);
  assert.equal(error, null, error?.message);
  try {
    const r = await cancelar(tkPropB, ses);
    const cuerpo = await r.json() as Record<string, number>;
    assert.equal(r.status, 200, JSON.stringify(cuerpo));
    assert.equal(await saldoDe(bono), 3, 'el estudio decidió no devolver');
    assert.equal(cuerpo.bonosSinDevolver, 0, 'no devolver por política no es un fallo');
    assert.equal(cuerpo.reservasCanceladas, 1);
  } finally {
    await admin.from('studios').update({ cancelacion_clase_devuelve_bono: true }).eq('id', B.studioId);
  }
});

test('una clase sin reservas se cancela igual y dice que nadie tenía reserva', async () => {
  const ses = await montarSesion(A.studioId, 7);
  const r = await cancelar(tkRec, ses);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.reservasCanceladas, 0);
  assert.equal((await sesion(ses)).cancelada, true);
});

test('repetir la cancelación responde 409 y no devuelve el bono dos veces', async () => {
  const ses = await montarSesion(A.studioId, 8);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  await reservarConBono(A.studioId, ses, socia, bono);
  assert.equal((await cancelar(tkRec, ses)).status, 200);
  assert.equal(await saldoDe(bono), 4);
  const otra = await cancelar(tkRec, ses);
  assert.equal(otra.status, 409);
  assert.match(((await otra.json()) as { error: string }).error, /ya está cancelada/);
  assert.equal(await saldoDe(bono), 4, 'sigue en 4: nada se devolvió dos veces');
});

test('dos móviles cancelando a la vez: uno cancela y el otro recibe 409; el bono vuelve una vez', async () => {
  const ses = await montarSesion(A.studioId, 9);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  await reservarConBono(A.studioId, ses, socia, bono);
  const [uno, dos] = await Promise.all([cancelar(tkRec, ses), cancelar(tkRec, ses)]);
  assert.deepEqual([uno.status, dos.status].sort(), [200, 409]);
  assert.equal(await saldoDe(bono), 4);
  assert.equal((await sesion(ses)).cancelada, true);
});

test('mientras otra petición cancela (clase ya marcada, reservas aún vivas) no se «reanuda» a la vez: 409 sin tocar nada', async () => {
  const ses = await montarSesion(A.studioId, 12);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const reserva = await reservarConBono(A.studioId, ses, socia, bono);
  const clave = `gestion-cancelar:${A.studioId}:${ses}`;
  // El instante exacto de la carrera, sin depender de quién llegue antes.
  const { data: tomado, error: eLock } = await admin.rpc('reclamar_checkout_lock', { p_clave: clave, p_expira_segundos: 300 });
  assert.equal(eLock, null, eLock?.message);
  assert.equal(tomado, true);
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: null }).eq('id', ses);
  assert.equal(error, null, error?.message);

  assert.equal((await cancelar(tkRec, ses)).status, 409);
  assert.equal(await estadoDe(reserva), 'CONFIRMADA');
  assert.equal(await saldoDe(bono), 3);

  await admin.rpc('liberar_checkout_lock', { p_clave: clave });
  assert.equal((await cancelar(tkRec, ses)).status, 200);
  assert.equal(await saldoDe(bono), 4);
});

test('la instructora, sin sesión, otra sede, una clase empezada o sin clase indicada: no se cancela nada', async () => {
  const futura = await montarSesion(A.studioId, 10);
  const socia = await crearSocia(admin, A.studioId);
  const reserva = await reservar(A.studioId, futura, socia, 'CONFIRMADA');

  assert.equal((await cancelar(tkInstr, futura)).status, 403, 'la instructora no cancela desde aquí');
  assert.equal((await cancelar(null, futura)).status, 401);
  assert.equal((await cancelar(tkPropB, futura)).status, 404, 'una clase de otra sede responde como si no existiera');
  assert.equal((await cancelar(tkRec, null)).status, 400);
  assert.equal((await sesion(futura)).cancelada, false);
  assert.equal(await estadoDe(reserva), 'CONFIRMADA');

  const empezada = idUnico('ses');
  const inicio = new Date(Date.now() - 10 * 60_000);
  const { error } = await admin.from('sesiones').insert({
    id: empezada, studio_id: A.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), cancelada: false,
  });
  assert.equal(error, null, error?.message);
  const r = await cancelar(tkRec, empezada);
  assert.equal(r.status, 409);
  assert.match(((await r.json()) as { error: string }).error, /ya ha empezado/);
  assert.equal((await sesion(empezada)).cancelada, false);
});

test('una cancelación cortada a medias (clase cancelada a mano con reservas vivas) se reanuda y devuelve el bono una vez', async () => {
  const ses = await montarSesion(A.studioId, 11);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const reserva = await reservarConBono(A.studioId, ses, socia, bono);
  // Estado que deja un proceso que murió tras marcar la clase y antes de cancelar sus reservas.
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: null }).eq('id', ses);
  assert.equal(error, null, error?.message);
  assert.equal(await estadoDe(reserva), 'CONFIRMADA');

  const r = await cancelar(tkRec, ses);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal(await estadoDe(reserva), 'CANCELADA');
  assert.equal(await saldoDe(bono), 4);

  // Ya sin nada pendiente, repetir sí es un 409.
  assert.equal((await cancelar(tkRec, ses)).status, 409);
  assert.equal(await saldoDe(bono), 4);
});
