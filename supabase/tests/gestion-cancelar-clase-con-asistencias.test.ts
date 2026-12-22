// Tentare Manager: cancelar una clase FUTURA que ya tiene asistencias registradas (check-in anticipado, «Ha venido», «No vino»).
// Entrada real (`/api/gestion/clase`, acción `cancelar`) contra el Supabase LOCAL del job `calidad-rls`. Datos ficticios.
//
// Decisión de producto: no se bloquea. Sin confirmar, el servidor responde 409 `requiereConfirmacion` y NO toca nada; con
// `confirmarCorreccion` corrige: las asistencias pasan a CANCELADA, el bono vuelve según la política del estudio, las
// penalizaciones sin cobrar se anulan, lo que ya está cobrado o en cobro se señala (no se devuelve dinero solo) y el historial queda.
//
// Qué se demuestra:
//   · Sin confirmar no cambia NADA (clase, reservas, bono, penalización).
//   · Confirmando: ASISTIDA y «No vino» → CANCELADA, el bono vuelve EXACTAMENTE una vez, la penalización DETECTADA queda
//     OMITIDA_REVERTIDA, la fila y su check-in se conservan, el historial (`reservas_eventos`) y el libro de auditoría lo recogen.
//   · Penalización con recibo: un recibo PENDIENTE sin cobro en marcha se anula; uno ya cobrado o con cobro en marcha NO se toca
//     y se cuenta para revisar a mano.
//   · La política «no devolver el bono» manda también para las asistencias; una reserva de plaza fija (sin consumo rastreado) no falla.
//   · Repetir, cancelar desde dos móviles a la vez y llamar a la RPC dos veces no duplican ninguna devolución.
//   · Un check-in que entra tras marcar la clase (cancelación cortada) se corrige al reanudar; una clase ya empezada no se reescribe.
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
let tkRec = '';
let tkPropB = '';

const req = (token: string, json: unknown) => new NextRequest('http://localhost/api/gestion/clase', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(json),
});
const cancelar = (token: string, sesionId: string, confirmarCorreccion?: boolean) =>
  clase.POST(req(token, { accion: 'cancelar', sesionId, ...(confirmarCorreccion ? { confirmarCorreccion: true } : {}) }));

let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-gca-${randomUUID().slice(0, 8)}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);

async function montarSesion(studioId: string, dias: number, inicioMs?: number) {
  const id = idUnico('ses');
  const inicio = new Date(inicioMs ?? Date.now() + dias * 86_400_000);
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

/** Reserva pagada con bono por el mismo camino que la real; después, la asistencia que se pida. */
async function reservaConBono(studioId: string, sesionId: string, socioId: string, bonoId: string, estado: 'CONFIRMADA' | 'ASISTIDA' | 'NO_ASISTIO') {
  const id = idUnico('res');
  const { error } = await admin.from('reservas').insert({
    id, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: 'CONFIRMADA', bono_consumo_rastreado: true,
  });
  assert.equal(error, null, `reserva: ${error?.message}`);
  const consumo = await admin.rpc('consumir_bono_interno', { p_reserva_id: id, p_suscripcion_id: bonoId, p_studio_id: studioId });
  assert.equal((consumo.data as { resultado: string }[])[0].resultado, 'CONSUMIDA');
  if (estado !== 'CONFIRMADA') await marcar(id, estado);
  return id;
}

async function marcar(reservaId: string, estado: 'ASISTIDA' | 'NO_ASISTIO') {
  const cambios = estado === 'ASISTIDA' ? { estado, check_in_en: new Date().toISOString() } : { estado };
  const { error } = await admin.from('reservas').update(cambios).eq('id', reservaId);
  assert.equal(error, null, `marcar ${estado}: ${error?.message}`);
}

const reserva = async (id: string) =>
  (await admin.from('reservas').select('estado, check_in_en').eq('id', id).single()).data as { estado: string; check_in_en: string | null };
const sesion = async (id: string) =>
  (await admin.from('sesiones').select('cancelada, cancelada_motivo').eq('id', id).single()).data as { cancelada: boolean; cancelada_motivo: string | null };
const penalizacion = async (reservaId: string) =>
  (await admin.from('penalizaciones').select('id, estado, recibo_id').eq('reserva_id', reservaId).eq('tipo', 'NO_SHOW').maybeSingle()).data as
    { id: string; estado: string; recibo_id: string | null } | null;
const recibo = async (id: string) =>
  (await admin.from('recibos').select('estado, anulado_en').eq('id', id).single()).data as { estado: string; anulado_en: string | null };

/** Una falta que penaliza, ya con el recibo enlazado en el estado que se pida (como lo deja el cron de cobro). */
async function penalizarConRecibo(studioId: string, socioId: string, reservaId: string, reciboEstado: 'PENDIENTE' | 'COBRADO', extra: Record<string, unknown> = {}) {
  const pen = await penalizacion(reservaId);
  assert.equal(pen?.estado, 'DETECTADA', 'punto de partida: la falta penaliza');
  const reciboId = idUnico('rec');
  const { error } = await admin.from('recibos').insert({
    id: reciboId, studio_id: studioId, socio_id: socioId, suscripcion_id: null, concepto: 'Penalización — no-show',
    importe: 12, estado: reciboEstado, fecha_vencimiento: hoy(), proximo_reintento: null, ...(reciboEstado === 'COBRADO' ? { fecha_cobro: hoy() } : {}), ...extra,
  });
  assert.equal(error, null, `recibo: ${error?.message}`);
  const { error: eP } = await admin.from('penalizaciones')
    .update({ recibo_id: reciboId, estado: reciboEstado === 'COBRADO' ? 'COBRADA' : 'RECIBO_CREADO' }).eq('id', pen!.id);
  assert.equal(eP, null, eP?.message);
  return reciboId;
}

before(async () => {
  clase = await import('../../app/api/gestion/clase/route.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  tkRec = (await recepcionA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkPropB = (await B.comoPropietaria.auth.getSession()).data.session!.access_token;
  for (const s of [A, B]) {
    const { error } = await admin.from('studios').update({ penalizacion_aplica_no_show: true, penalizacion_importe_eur: 12 }).eq('id', s.studioId);
    assert.equal(error, null, error?.message);
  }
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  if (recepcionA) await admin.auth.admin.deleteUser(recepcionA.authUserId).catch(() => {});
});

test('sin confirmar no se toca NADA: responde 409 con lo que se corregiría', async () => {
  const ses = await montarSesion(A.studioId, 5);
  const vino = await crearSocia(admin, A.studioId);
  const falto = await crearSocia(admin, A.studioId);
  const bono1 = await montarBono(A.studioId, vino, 4);
  const bono2 = await montarBono(A.studioId, falto, 4);
  const rVino = await reservaConBono(A.studioId, ses, vino, bono1, 'ASISTIDA');
  const rFalto = await reservaConBono(A.studioId, ses, falto, bono2, 'NO_ASISTIO');

  const r = await cancelar(tkRec, ses);
  const cuerpo = await r.json() as { requiereConfirmacion?: { asistidas: number; noVino: number }; error?: string };
  assert.equal(r.status, 409);
  assert.deepEqual(cuerpo.requiereConfirmacion, { asistidas: 1, noVino: 1 });

  assert.deepEqual(await sesion(ses), { cancelada: false, cancelada_motivo: null }, 'la clase sigue viva');
  assert.equal((await reserva(rVino)).estado, 'ASISTIDA');
  assert.equal((await reserva(rFalto)).estado, 'NO_ASISTIO');
  assert.equal(await saldoDe(bono1), 3);
  assert.equal(await saldoDe(bono2), 3);
  assert.equal((await penalizacion(rFalto))?.estado, 'DETECTADA', 'la penalización sigue como estaba');
});

test('confirmando: asistencias y «No vino» pasan a canceladas, el bono vuelve una vez, la penalización sin cobrar se anula y el historial queda', async () => {
  const ses = await montarSesion(A.studioId, 6);
  const vino = await crearSocia(admin, A.studioId);
  const falto = await crearSocia(admin, A.studioId);
  const activa = await crearSocia(admin, A.studioId);
  const bono1 = await montarBono(A.studioId, vino, 4);
  const bono2 = await montarBono(A.studioId, falto, 4);
  const bono3 = await montarBono(A.studioId, activa, 4);
  const rVino = await reservaConBono(A.studioId, ses, vino, bono1, 'ASISTIDA');
  const rFalto = await reservaConBono(A.studioId, ses, falto, bono2, 'NO_ASISTIO');
  const rActiva = await reservaConBono(A.studioId, ses, activa, bono3, 'CONFIRMADA');
  const checkIn = (await reserva(rVino)).check_in_en;
  assert.ok(checkIn, 'punto de partida: tiene check-in');

  const r = await cancelar(tkRec, ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.reservasCanceladas, 3);
  assert.equal(cuerpo.asistenciasCorregidas, 1);
  assert.equal(cuerpo.noVinoCorregidas, 1);
  assert.equal(cuerpo.penalizacionesARevisar, 0);
  assert.equal(cuerpo.bonosSinDevolver, 0);

  assert.deepEqual(await sesion(ses), { cancelada: true, cancelada_motivo: null });
  for (const id of [rVino, rFalto, rActiva]) assert.equal((await reserva(id)).estado, 'CANCELADA', id);
  for (const b of [bono1, bono2, bono3]) assert.equal(await saldoDe(b), 4, 'cada bono recupera exactamente una sesión');
  assert.equal((await reserva(rVino)).check_in_en, checkIn, 'el check-in se conserva: nada se borra');
  assert.equal((await penalizacion(rFalto))?.estado, 'OMITIDA_REVERTIDA', 'la penalización sin cobrar se anula');

  // Historial: la fila de la reserva tiene su paso a CANCELADA registrado, y la persona que canceló queda en el libro.
  const { data: ev } = await admin.from('reservas_eventos').select('despues').eq('reserva_id', rVino).order('id');
  assert.ok((ev ?? []).some(e => (e.despues as { estado?: string } | null)?.estado === 'CANCELADA'), 'el historial recoge el cambio');
  const { data: libro } = await admin.from('auditoria_estudio').select('actor_rol, contexto, despues')
    .eq('studio_id', A.studioId).eq('fila_id', rVino).eq('tabla', 'reservas');
  const anotada = (libro ?? []).find(l => (l.contexto as { accion?: string }).accion === 'ASISTENCIA_CORREGIDA_POR_CANCELACION');
  assert.ok(anotada, 'el libro de auditoría anota quién corrigió la asistencia');
  assert.equal(anotada!.actor_rol, 'RECEPCION');
});

test('una penalización con recibo PENDIENTE se anula; la ya cobrada y la que tiene un cobro en marcha NO se tocan y se cuentan para revisar', async () => {
  const ses = await montarSesion(A.studioId, 7);
  const s1 = await crearSocia(admin, A.studioId);
  const s2 = await crearSocia(admin, A.studioId);
  const s3 = await crearSocia(admin, A.studioId);
  const b1 = await montarBono(A.studioId, s1, 4);
  const b2 = await montarBono(A.studioId, s2, 4);
  const b3 = await montarBono(A.studioId, s3, 4);
  const rPendiente = await reservaConBono(A.studioId, ses, s1, b1, 'NO_ASISTIO');
  const rCobrada = await reservaConBono(A.studioId, ses, s2, b2, 'NO_ASISTIO');
  const rEnVuelo = await reservaConBono(A.studioId, ses, s3, b3, 'NO_ASISTIO');
  const recPendiente = await penalizarConRecibo(A.studioId, s1, rPendiente, 'PENDIENTE');
  const recCobrado = await penalizarConRecibo(A.studioId, s2, rCobrada, 'COBRADO');
  // Con un cobro en marcha (sesión de pago abierta): anularlo podría cruzarse con el cargo.
  const recEnVuelo = await penalizarConRecibo(A.studioId, s3, rEnVuelo, 'PENDIENTE', { checkout_session_id: `cs_${randomUUID().slice(0, 8)}` });

  const r = await cancelar(tkRec, ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.noVinoCorregidas, 3);
  assert.equal(cuerpo.penalizacionesAnuladas, 1);
  assert.equal(cuerpo.penalizacionesARevisar, 2, 'la cobrada y la que está en cobro quedan para una persona');

  const pend = await recibo(recPendiente);
  assert.equal(pend.estado, 'ANULADO');
  assert.ok(pend.anulado_en);
  assert.equal((await penalizacion(rPendiente))?.estado, 'OMITIDA_REVERTIDA');

  assert.equal((await recibo(recCobrado)).estado, 'COBRADO', 'el dinero cobrado no se devuelve solo');
  assert.equal((await penalizacion(rCobrada))?.estado, 'COBRADA');
  assert.equal((await recibo(recEnVuelo)).estado, 'PENDIENTE', 'un cobro en marcha no se anula por debajo');
  assert.equal((await penalizacion(rEnVuelo))?.estado, 'RECIBO_CREADO');
  // La asistencia sí se corrigió en los tres, y los tres bonos volvieron.
  for (const [rv, b] of [[rPendiente, b1], [rCobrada, b2], [rEnVuelo, b3]] as const) {
    assert.equal((await reserva(rv)).estado, 'CANCELADA');
    assert.equal(await saldoDe(b), 4);
  }
});

test('un recibo con rastro de cobro (PI armado, o FALLIDO con fecha de cobro) no se anula: se desarma y se señala', async () => {
  const ses = await montarSesion(A.studioId, 7);
  const s1 = await crearSocia(admin, A.studioId);
  const s2 = await crearSocia(admin, A.studioId);
  const b1 = await montarBono(A.studioId, s1, 4);
  const b2 = await montarBono(A.studioId, s2, 4);
  const rPi = await reservaConBono(A.studioId, ses, s1, b1, 'NO_ASISTIO');
  const rHist = await reservaConBono(A.studioId, ses, s2, b2, 'NO_ASISTIO');
  const recPi = await penalizarConRecibo(A.studioId, s1, rPi, 'PENDIENTE', { stripe_payment_intent_id: `pi_${randomUUID().slice(0, 8)}`, proximo_reintento: new Date().toISOString() });
  const recHist = await penalizarConRecibo(A.studioId, s2, rHist, 'PENDIENTE', { estado: 'FALLIDO', fecha_cobro: hoy() });

  const r = await cancelar(tkRec, ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.penalizacionesAnuladas, 0);
  assert.equal(cuerpo.penalizacionesARevisar, 2);
  const pi = await admin.from('recibos').select('estado, proximo_reintento').eq('id', recPi).single();
  assert.equal(pi.data?.estado, 'PENDIENTE', 'no se anula');
  assert.equal(pi.data?.proximo_reintento, null, 'se desarma: el dunning ya no lo cobra');
  assert.equal((await recibo(recHist)).estado, 'FALLIDO', 'con historial de cobro no se toca');
  assert.equal((await penalizacion(rHist))?.estado, 'RECIBO_CREADO');
});

test('con la política «no devolver el bono» tampoco vuelve el de una asistencia, y no es un fallo', async () => {
  const ses = await montarSesion(B.studioId, 8);
  const socia = await crearSocia(admin, B.studioId);
  const bono = await montarBono(B.studioId, socia, 4);
  const rv = await reservaConBono(B.studioId, ses, socia, bono, 'ASISTIDA');
  const { error } = await admin.from('studios').update({ cancelacion_clase_devuelve_bono: false }).eq('id', B.studioId);
  assert.equal(error, null, error?.message);
  try {
    const r = await cancelar(tkPropB, ses, true);
    const cuerpo = await r.json() as Record<string, number>;
    assert.equal(r.status, 200, JSON.stringify(cuerpo));
    assert.equal(await saldoDe(bono), 3, 'el estudio decidió no devolver');
    assert.equal(cuerpo.bonosSinDevolver, 0);
    assert.equal((await reserva(rv)).estado, 'CANCELADA');
  } finally {
    await admin.from('studios').update({ cancelacion_clase_devuelve_bono: true }).eq('id', B.studioId);
  }
});

test('una reserva de plaza fija con asistencia (sin consumo rastreado) se corrige sin tocar ningún bono ni fallar', async () => {
  const ses = await montarSesion(A.studioId, 9);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const id = `res-pf-${randomUUID().slice(0, 8)}`;
  const { error } = await admin.from('reservas').insert({
    id, studio_id: A.studioId, sesion_id: ses, socio_id: socia, estado: 'CONFIRMADA', bono_consumo_rastreado: false,
  });
  assert.equal(error, null, error?.message);
  await marcar(id, 'ASISTIDA');
  const r = await cancelar(tkRec, ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.bonosSinDevolver, 0);
  assert.equal((await reserva(id)).estado, 'CANCELADA');
  assert.equal(await saldoDe(bono), 4, 'el bono de la socia no se mueve: la plaza fija no consumió ninguno');
});

test('repetir y dos móviles a la vez: una sola corrección, un solo +1', async () => {
  const ses = await montarSesion(A.studioId, 10);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  await reservaConBono(A.studioId, ses, socia, bono, 'ASISTIDA');
  assert.equal(await saldoDe(bono), 3);

  const [uno, dos] = await Promise.all([cancelar(tkRec, ses, true), cancelar(tkRec, ses, true)]);
  // El segundo toque puede llegar antes o después del reclamo (si llega después reanuda y también contesta 200): lo que no
  // puede pasar es un error de servidor ni una segunda devolución.
  for (const x of [uno, dos]) assert.ok([200, 409].includes(x.status), `estado inesperado ${x.status}`);
  assert.ok([uno.status, dos.status].includes(200), 'al menos uno cancela');
  assert.equal(await saldoDe(bono), 4, 'una sola devolución');
  const otra = await cancelar(tkRec, ses, true);
  assert.equal(otra.status, 409);
  assert.match(((await otra.json()) as { error: string }).error, /ya está cancelada/);
  assert.equal(await saldoDe(bono), 4);

  // La RPC directa, dos veces seguidas: la segunda no encuentra nada que corregir.
  const segunda = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses });
  assert.equal(segunda.error, null, segunda.error?.message);
  assert.deepEqual(segunda.data, []);
});

test('una cancelación cortada con una asistencia dentro se reanuda (pidiendo confirmar) y la corrige', async () => {
  const ses = await montarSesion(A.studioId, 11);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'CONFIRMADA');
  // Un proceso murió tras marcar la clase; entretanto entró un check-in (el check-in no mira si la clase está cancelada).
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: null }).eq('id', ses);
  assert.equal(error, null, error?.message);
  await marcar(rv, 'ASISTIDA');

  const sin = await cancelar(tkRec, ses);
  assert.equal(sin.status, 409, 'no es «ya está cancelada»: queda una asistencia por corregir');
  assert.deepEqual(((await sin.json()) as { requiereConfirmacion?: unknown }).requiereConfirmacion, { asistidas: 1, noVino: 0 });
  assert.equal((await reserva(rv)).estado, 'ASISTIDA', 'sin confirmar no se toca');

  const con = await cancelar(tkRec, ses, true);
  assert.equal(con.status, 200, JSON.stringify(await con.clone().json()));
  assert.equal((await reserva(rv)).estado, 'CANCELADA');
  assert.equal(await saldoDe(bono), 4);
});

test('la RPC no reescribe una clase que ya ha empezado: sus asistencias son historia', async () => {
  const ses = await montarSesion(A.studioId, 0, Date.now() - 20 * 60_000);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'ASISTIDA');
  const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', ses);
  assert.equal(error, null, error?.message);

  const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses });
  assert.equal(r.error, null, r.error?.message);
  assert.deepEqual(r.data, []);
  assert.equal((await reserva(rv)).estado, 'ASISTIDA');
  assert.equal(await saldoDe(bono), 3);
  // Y por la ruta: una clase empezada sigue siendo un 409 «ya ha empezado», con o sin confirmación.
  const viva = await montarSesion(A.studioId, 0, Date.now() - 10 * 60_000);
  const c = await cancelar(tkRec, viva, true);
  assert.equal(c.status, 409);
  assert.match(((await c.json()) as { error: string }).error, /ya ha empezado/);
});

test('la RPC rechaza una clase no cancelada y una clase de otra sede no se corrige', async () => {
  const ses = await montarSesion(A.studioId, 12);
  const noCancelada = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses });
  assert.match(noCancelada.error?.message ?? '', /SESION_NO_CANCELADA/);
  const ajena = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: B.studioId, p_sesion_id: ses });
  assert.match(ajena.error?.message ?? '', /SESION_NO_ENCONTRADA/);
});
