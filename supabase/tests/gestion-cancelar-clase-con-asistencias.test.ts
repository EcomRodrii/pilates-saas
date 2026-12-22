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
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, ddlSinBloquear, limpiarFixtures, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let clase: typeof import('../../app/api/gestion/clase/route.ts');
let marca: typeof import('../../lib/billing/cobro-off-session-marca.ts');
let guardia: typeof import('../../lib/billing/penalizacion-recibo-server.ts');
let A: StudioFixture;
let B: StudioFixture;
let recepcionA: InstructoraFixture;
let gerenciaA: InstructoraFixture;
let tkRec = '';
let tkGer = '';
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
  (await admin.from('recibos').select('estado, anulado_en, proximo_reintento').eq('id', id).single()).data as
    { estado: string; anulado_en: string | null; proximo_reintento: string | null };

/** Una falta que penaliza, ya con el recibo enlazado en el estado que se pida (como lo deja el cron de cobro). */
async function penalizarConRecibo(studioId: string, socioId: string, reservaId: string, reciboEstado: 'PENDIENTE' | 'COBRADO', extra: Record<string, unknown> = {}) {
  const pen = await penalizacion(reservaId);
  assert.equal(pen?.estado, 'DETECTADA', 'punto de partida: la falta penaliza');
  // Con `idComoProduccion` el recibo lleva el id real de una penalización (`rec-penaliz-<id>`), el que reconocen los guardias de cobro.
  const { idComoProduccion, ...extraRecibo } = extra as { idComoProduccion?: boolean } & Record<string, unknown>;
  const reciboId = idComoProduccion ? `rec-penaliz-${pen!.id}` : idUnico('rec');
  const { error } = await admin.from('recibos').insert({
    id: reciboId, studio_id: studioId, socio_id: socioId, suscripcion_id: null, concepto: 'Penalización — no-show',
    importe: 12, estado: reciboEstado, fecha_vencimiento: hoy(), proximo_reintento: null, ...(reciboEstado === 'COBRADO' ? { fecha_cobro: hoy() } : {}), ...extraRecibo,
  });
  assert.equal(error, null, `recibo: ${error?.message}`);
  const { error: eP } = await admin.from('penalizaciones')
    .update({ recibo_id: reciboId, estado: reciboEstado === 'COBRADO' ? 'COBRADA' : 'RECIBO_CREADO' }).eq('id', pen!.id);
  assert.equal(eP, null, eP?.message);
  return reciboId;
}

before(async () => {
  clase = await import('../../app/api/gestion/clase/route.ts');
  marca = await import('../../lib/billing/cobro-off-session-marca.ts');
  guardia = await import('../../lib/billing/penalizacion-recibo-server.ts');
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  gerenciaA = await crearInstructora(admin, A.studioId, 'MANAGER');
  tkRec = (await recepcionA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkGer = (await gerenciaA.comoInstructora.auth.getSession()).data.session!.access_token;
  tkPropB = (await B.comoPropietaria.auth.getSession()).data.session!.access_token;
  for (const s of [A, B]) {
    const { error } = await admin.from('studios').update({ penalizacion_aplica_no_show: true, penalizacion_importe_eur: 12 }).eq('id', s.studioId);
    assert.equal(error, null, error?.message);
  }
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  if (recepcionA) await admin.auth.admin.deleteUser(recepcionA.authUserId).catch(() => {});
  if (gerenciaA) await admin.auth.admin.deleteUser(gerenciaA.authUserId).catch(() => {});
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
  // Toda la cancelación va bajo el cerrojo por clase: uno cancela (200) y el otro recibe SIEMPRE un 409, llegue antes o
  // después de que el primero termine («se está cancelando» o «ya está cancelada»). Nunca dos 200 ni un error de servidor.
  assert.deepEqual([uno.status, dos.status].sort(), [200, 409], `un 200 y un 409 exactos: ${uno.status}/${dos.status}`);
  assert.equal(await saldoDe(bono), 4, 'una sola devolución');
  const otra = await cancelar(tkRec, ses, true);
  assert.equal(otra.status, 409);
  assert.match(((await otra.json()) as { error: string }).error, /ya está cancelada/);
  assert.equal(await saldoDe(bono), 4);

  // La RPC directa, dos veces seguidas: la segunda no encuentra nada que corregir.
  const segunda = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses, p_puede_mover_dinero: true });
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

test('mientras otra petición cancela (clase ya marcada, asistencia aún viva) no se reanuda a la vez: 409 sin tocar nada; liberado el cerrojo, reanuda y corrige una sola vez', async () => {
  // Recepción propia: la ruta limita a 30 peticiones por minuto y usuario, y `tkRec` las gasta en el resto del fichero.
  const recepcionPropia = await crearInstructora(admin, A.studioId, 'RECEPCION');
  const tkPropia = (await recepcionPropia.comoInstructora.auth.getSession()).data.session!.access_token;
  const ses = await montarSesion(A.studioId, 11);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'ASISTIDA');
  assert.equal(await saldoDe(bono), 3);
  const clave = `gestion-cancelar:${A.studioId}:${ses}`;
  const { data: tomado, error: eLock } = await admin.rpc('reclamar_checkout_lock', { p_clave: clave, p_expira_segundos: 300 });
  assert.equal(eLock, null, eLock?.message);
  assert.equal(tomado, true);
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: null }).eq('id', ses);
  assert.equal(error, null, error?.message);

  // Con el cerrojo tomado, ni la vista previa ni la confirmación tocan nada.
  for (const confirmar of [false, true]) {
    const r = await cancelar(tkPropia, ses, confirmar);
    assert.equal(r.status, 409);
    assert.match(((await r.json()) as { error: string }).error, /se está cancelando/);
  }
  assert.equal((await reserva(rv)).estado, 'ASISTIDA');
  assert.equal(await saldoDe(bono), 3);

  // El proceso que lo tenía muere: el cerrojo se libera (o caduca) y se reanuda pidiendo confirmar, una sola devolución.
  await admin.rpc('liberar_checkout_lock', { p_clave: clave });
  const con = await cancelar(tkPropia, ses, true);
  assert.equal(con.status, 200, JSON.stringify(await con.clone().json()));
  assert.equal((await reserva(rv)).estado, 'CANCELADA');
  assert.equal(await saldoDe(bono), 4);
  assert.equal((await cancelar(tkPropia, ses, true)).status, 409);
  assert.equal(await saldoDe(bono), 4, 'una sola devolución');
  await admin.auth.admin.deleteUser(recepcionPropia.authUserId).catch(() => {});
});

test('la RPC no reescribe una clase que ya ha empezado: sus asistencias son historia', async () => {
  const ses = await montarSesion(A.studioId, 0, Date.now() - 20 * 60_000);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'ASISTIDA');
  const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', ses);
  assert.equal(error, null, error?.message);

  const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses, p_puede_mover_dinero: true });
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
  const noCancelada = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses, p_puede_mover_dinero: true });
  assert.match(noCancelada.error?.message ?? '', /SESION_NO_CANCELADA/);
  const ajena = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: B.studioId, p_sesion_id: ses, p_puede_mover_dinero: true });
  assert.match(ajena.error?.message ?? '', /SESION_NO_ENCONTRADA/);
});

/** Una «No vino» con su penalización ya enlazada a un recibo con las columnas que se pidan; devuelve lo que hace falta mirar. */
async function faltaConRecibo(studioId: string, dias: number, extra: Record<string, unknown>, estado: 'PENDIENTE' | 'COBRADO' = 'PENDIENTE') {
  const ses = await montarSesion(studioId, dias);
  const socia = await crearSocia(admin, studioId);
  const bono = await montarBono(studioId, socia, 4);
  const rv = await reservaConBono(studioId, ses, socia, bono, 'NO_ASISTIO');
  const rec = await penalizarConRecibo(studioId, socia, rv, estado, extra);
  return { ses, bono, rv, rec };
}

const ahoraIso = () => new Date().toISOString();

test('cobros en marcha (tarjeta guardada, datáfono, remesa SEPA enviada): no se anulan y se señalan; el bono sí vuelve', async () => {
  const casos: Record<string, unknown>[] = [
    { cobro_off_session_clave: `k_${randomUUID().slice(0, 8)}`, cobro_off_session_desde: ahoraIso(), proximo_reintento: ahoraIso() },
    { cobro_mostrador_pi: `pi_${randomUUID().slice(0, 8)}` },
    { enviado_al_banco_en: ahoraIso() },
  ];
  for (const extra of casos) {
    const f = await faltaConRecibo(A.studioId, 13, extra);
    const r = await cancelar(tkRec, f.ses, true);
    const cuerpo = await r.json() as Record<string, number>;
    assert.equal(r.status, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.penalizacionesAnuladas, 0, JSON.stringify(extra));
    assert.equal(cuerpo.penalizacionesARevisar, 1, JSON.stringify(extra));
    assert.equal((await recibo(f.rec)).estado, 'PENDIENTE', 'no se anula un cobro en marcha');
    assert.equal((await penalizacion(f.rv))?.estado, 'RECIBO_CREADO');
    assert.equal((await reserva(f.rv)).estado, 'CANCELADA');
    assert.equal(await saldoDe(f.bono), 4);
  }
});

test('un adeudo SEPA devuelto por el banco (conserva su fecha de cobro) no se anuncia como cobrado: es «por revisar» y se desarma', async () => {
  const f = await faltaConRecibo(A.studioId, 14, { fecha_cobro: hoy(), proximo_reintento: ahoraIso() });
  const r = await cancelar(tkRec, f.ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.penalizacionesAnuladas, 0);
  assert.equal(cuerpo.penalizacionesARevisar, 1);
  const rec = await recibo(f.rec);
  assert.equal(rec.estado, 'PENDIENTE');
  assert.equal(rec.proximo_reintento, null, 'el reintento automático queda desarmado');
  // Marcado «sin reintentos» y con el rastro intacto; y nada lo vuelve a armar (un fallo de cobro, un Checkout que caduca, el banco).
  const marca = await admin.from('recibos').select('tras_cancelar_cuota, fecha_cobro').eq('id', f.rec).single();
  assert.equal(marca.data?.tras_cancelar_cuota, 'SIN_REINTENTOS');
  assert.ok(marca.data?.fecha_cobro, 'el rastro de cobro se conserva');
  const rearmar = await admin.from('recibos').update({ proximo_reintento: ahoraIso(), intentos_reintento: 1 }).eq('id', f.rec);
  assert.equal(rearmar.error, null, rearmar.error?.message);
  assert.equal((await recibo(f.rec)).proximo_reintento, null, 'un recibo marcado no se puede rearmar');
  assert.equal((await penalizacion(f.rv))?.recibo_id, f.rec, 'la penalización sigue enlazada a su recibo');
  const { data: libro } = await admin.from('auditoria_estudio').select('contexto').eq('studio_id', A.studioId).eq('fila_id', f.rv);
  const ctx = (libro ?? []).map(l => l.contexto as { penalizacion?: string }).find(c => c.penalizacion);
  assert.equal(ctx?.penalizacion, 'EN_CURSO_REVISAR', 'el libro dice «por revisar», no «cobrada»');
});

test('con reembolso o devolución ya registrados, y con el recibo ya cobrado, es dinero: se deja como está y se señala', async () => {
  const casos: Record<string, unknown>[] = [
    { fecha_devolucion: hoy() },
    { importe_devuelto: 5 },
    { reembolso_stripe_id: `re_${randomUUID().slice(0, 8)}` },
  ];
  for (const extra of casos) {
    const f = await faltaConRecibo(A.studioId, 15, extra);
    const r = await cancelar(tkRec, f.ses, true);
    const cuerpo = await r.json() as Record<string, number>;
    assert.equal(r.status, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.penalizacionesAnuladas, 0, JSON.stringify(extra));
    assert.equal(cuerpo.penalizacionesARevisar, 1, JSON.stringify(extra));
    const rec = await recibo(f.rec);
    assert.equal(rec.estado, 'PENDIENTE');
    // Marcado «sin reintentos»: un fallo o una devolución posteriores no pueden volver a armar el cobro de una clase cancelada.
    const { data: m } = await admin.from('recibos').select('tras_cancelar_cuota').eq('id', f.rec).single();
    assert.equal((m as { tras_cancelar_cuota: string | null }).tras_cancelar_cuota, 'SIN_REINTENTOS', JSON.stringify(extra));
    const { error: eRearma } = await admin.from('recibos').update({ proximo_reintento: ahoraIso() }).eq('id', f.rec);
    assert.equal(eRearma, null);
    assert.equal((await recibo(f.rec)).proximo_reintento, null, 'no se vuelve a armar');
  }
});

test('un adeudo aprobado a mano (penalización COBRADA, recibo EN_CURSO) queda marcado: si el banco lo devuelve no vuelve al dunning', async () => {
  const f = await faltaConRecibo(A.studioId, 16, { stripe_payment_intent_id: `pi_${randomUUID().slice(0, 8)}` });
  await admin.from('recibos').update({ estado: 'EN_CURSO', proximo_reintento: null }).eq('id', f.rec);
  await admin.from('penalizaciones').update({ estado: 'COBRADA' }).eq('reserva_id', f.rv);
  const r = await cancelar(tkRec, f.ses, true);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  // El banco lo devuelve: el reintento no puede quedar armado.
  const { error } = await admin.from('recibos').update({ estado: 'PENDIENTE', proximo_reintento: ahoraIso() }).eq('id', f.rec);
  assert.equal(error, null);
  assert.equal((await recibo(f.rec)).proximo_reintento, null);
});

test('un recibo ya anulado a mano no se reabre ni cuenta como «en curso»: la penalización se cierra y el recibo queda como estaba', async () => {
  const f = await faltaConRecibo(A.studioId, 16, { estado: 'ANULADO', anulado_en: ahoraIso() });
  const r = await cancelar(tkRec, f.ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.penalizacionesARevisar, 0);
  assert.equal(cuerpo.penalizacionesAnuladas, 1);
  assert.equal((await recibo(f.rec)).estado, 'ANULADO');
  assert.equal((await penalizacion(f.rv))?.estado, 'OMITIDA_REVERTIDA');
});

test('gerencia (sin permiso de dinero) NO puede cancelar una clase con una penalización con recibo: aviso neutro y no se toca nada', async () => {
  const f = await faltaConRecibo(A.studioId, 17, { proximo_reintento: ahoraIso() });
  const r = await cancelar(tkGer, f.ses, true);
  const cuerpo = await r.json() as Record<string, unknown>;
  assert.equal(r.status, 403, JSON.stringify(cuerpo));
  assert.equal(cuerpo.error, 'Solicita a una persona autorizada que cancele esta clase.');
  assert.deepEqual(Object.keys(cuerpo).sort(), ['error', 'requiereRolConPermiso'], 'ni importe ni detalle financiero');
  assert.deepEqual(await sesion(f.ses), { cancelada: false, cancelada_motivo: null }, 'la clase sigue viva');
  assert.equal((await reserva(f.rv)).estado, 'NO_ASISTIO');
  assert.equal(await saldoDe(f.bono), 3);
  const rec = await recibo(f.rec);
  assert.equal(rec.estado, 'PENDIENTE');
  assert.ok(rec.proximo_reintento, 'ni siquiera se desarma: no se ha tocado');
  // Y quien sí mueve dinero la cancela esa misma clase (prueba positiva).
  const ok = await cancelar(tkRec, f.ses, true);
  assert.equal(ok.status, 200, JSON.stringify(await ok.clone().json()));
  assert.equal((await reserva(f.rv)).estado, 'CANCELADA');
});

test('gerencia no esquiva la regla quitando antes el «No vino»: la reserva viva con su penalización con recibo sigue bloqueando', async () => {
  const f = await faltaConRecibo(A.studioId, 18, { proximo_reintento: ahoraIso() });
  await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', f.rv);
  const r = await cancelar(tkGer, f.ses, true);
  assert.equal(r.status, 403, JSON.stringify(await r.clone().json()));
  assert.deepEqual(await sesion(f.ses), { cancelada: false, cancelada_motivo: null });
});

test('gerencia sí cancela y corrige cuando no hay penalización con recibo, y no recibe cifras de dinero', async () => {
  const ses = await montarSesion(A.studioId, 17);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'NO_ASISTIO');
  assert.equal((await penalizacion(rv))?.estado, 'DETECTADA');
  const r = await cancelar(tkGer, ses, true);
  const cuerpo = await r.json() as Record<string, unknown>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.noVinoCorregidas, 1);
  assert.equal('penalizacionesARevisar' in cuerpo, false);
  assert.equal('penalizacionesAnuladas' in cuerpo, false);
  assert.equal((await reserva(rv)).estado, 'CANCELADA');
  assert.equal(await saldoDe(bono), 4);
});

test('carrera: el recibo aparece mientras gerencia cancela: o se niega sin tocar nada, o se cancela dejando el recibo conservado, sin armar y sin anular', async () => {
  for (let i = 0; i < 4; i++) {
    const ses = await montarSesion(A.studioId, 23);
    const socia = await crearSocia(admin, A.studioId);
    const bono = await montarBono(A.studioId, socia, 4);
    const rv = await reservaConBono(A.studioId, ses, socia, bono, 'NO_ASISTIO');
    // El cobro crea el recibo y lo enlaza a la penalización mientras se cancela (si la clase ya ganó, la penalización estará revertida).
    const crearRecibo = async () => {
      const id = idUnico('rec');
      const { error } = await admin.from('recibos').insert({
        id, studio_id: A.studioId, socio_id: socia, suscripcion_id: null, concepto: 'Penalización — no-show',
        importe: 12, estado: 'PENDIENTE', fecha_vencimiento: hoy(), proximo_reintento: ahoraIso(),
      });
      assert.equal(error, null, error?.message);
      await admin.from('penalizaciones').update({ recibo_id: id }).eq('reserva_id', rv).eq('tipo', 'NO_SHOW');
      return id;
    };
    const [cancel, recibo_] = await Promise.all([cancelar(tkGer, ses, true), crearRecibo()]);
    assert.ok([200, 403].includes(cancel.status), `estado inesperado ${cancel.status}`);
    const rec = await recibo(recibo_);
    assert.equal(rec.estado, 'PENDIENTE', 'sin permiso de dinero nunca se anula');
    if (cancel.status === 403) {
      assert.equal((await reserva(rv)).estado, 'NO_ASISTIO');
      assert.equal((await sesion(ses)).cancelada, false);
    } else {
      assert.equal((await reserva(rv)).estado, 'CANCELADA');
      const pen = await penalizacion(rv);
      // O el recibo llegó antes de la corrección (marcado y sin armar) o después (la penalización ya estaba revertida y no se cobra).
      if (pen?.recibo_id) assert.ok(rec.proximo_reintento === null || pen.estado === 'OMITIDA_REVERTIDA');
    }
  }
});

test('la RPC sin permiso de dinero (o con NULL) nunca anula un recibo', async () => {
  for (const permiso of [false, null]) {
    const f = await faltaConRecibo(A.studioId, 18, {});
    const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
    assert.equal(error, null, error?.message);
    const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: permiso });
    assert.equal(r.error, null, r.error?.message);
    assert.equal((r.data as { penalizacion: string }[])[0].penalizacion, 'EN_CURSO_REVISAR');
    assert.equal((await recibo(f.rec)).estado, 'PENDIENTE');
  }
});

test('una reserva CONFIRMADA con una penalización previa y su recibo: quien mueve dinero la cancela y el recibo no queda cobrable', async () => {
  const f = await faltaConRecibo(A.studioId, 19, { proximo_reintento: ahoraIso() });
  await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', f.rv);
  const r = await cancelar(tkRec, f.ses, true);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal((await reserva(f.rv)).estado, 'CANCELADA');
  const rec = await recibo(f.rec);
  assert.equal(rec.estado, 'ANULADO', 'limpio y con permiso: se anula sin mover dinero');
  assert.equal(rec.proximo_reintento, null);
  assert.equal((await penalizacion(f.rv))?.estado, 'OMITIDA_REVERTIDA');
});

test('reanudar: clase cancelada a mano, sin reservas pendientes pero con el recibo de una penalización previa sin resolver: se resuelve y no sale «ya cancelada»', async () => {
  const f = await faltaConRecibo(A.studioId, 19, { proximo_reintento: ahoraIso() });
  await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', f.rv);
  await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
  const r = await cancelar(tkRec, f.ses, true);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal((await recibo(f.rec)).estado, 'ANULADO');
  assert.equal((await penalizacion(f.rv))?.estado, 'OMITIDA_REVERTIDA');
  const otra = await cancelar(tkRec, f.ses, true);
  assert.equal(otra.status, 409, 'a la segunda ya no queda nada');
});

test('CONFIRMADA con penalización y recibo cuando la corrección va SIN permiso de dinero (el recibo nace después del check): se conserva, desarmado y marcado, sin anular', async () => {
  for (const permiso of [false, null]) {
    const f = await faltaConRecibo(A.studioId, 19, { proximo_reintento: ahoraIso() });
    await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', f.rv);
    await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
    const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: permiso });
    assert.equal(r.error, null, r.error?.message);
    const filas = r.data as { estado_previo: string; penalizacion: string }[];
    assert.equal(filas.length, 1);
    assert.equal(filas[0].estado_previo, 'SOLO_PENALIZACION');
    assert.equal(filas[0].penalizacion, 'EN_CURSO_REVISAR');
    const rec = await recibo(f.rec);
    assert.equal(rec.estado, 'PENDIENTE', 'sin permiso nunca se anula');
    assert.equal(rec.proximo_reintento, null, 'desarmado: el dunning no lo cobra');
    const { data: m } = await admin.from('recibos').select('tras_cancelar_cuota').eq('id', f.rec).single();
    assert.equal((m as { tras_cancelar_cuota: string | null }).tras_cancelar_cuota, 'SIN_REINTENTOS');
    // Repetir no duplica nada.
    const otra = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: permiso });
    assert.deepEqual(otra.data, []);
  }
});

test('el dunning ya no puede cobrar tras cancelar: el reintento queda desarmado y la reserva automática del cobro no encuentra el recibo', async () => {
  const f = await faltaConRecibo(A.studioId, 19, { proximo_reintento: ahoraIso() });
  const r = await cancelar(tkRec, f.ses, true);
  assert.equal(r.status, 200);
  assert.equal((await recibo(f.rec)).estado, 'ANULADO');
  // Lo que exige `reservarCobroOffSession` para un cobro AUTOMÁTICO: PENDIENTE y con reintento programado.
  const { data } = await admin.from('recibos').select('id').eq('id', f.rec).eq('estado', 'PENDIENTE').not('proximo_reintento', 'is', null);
  assert.deepEqual(data, [], 'ningún cobro automático puede reservar este recibo');
});

test('una reserva que falla no bloquea al resto: las demás se corrigen, esa queda como estaba y se completa al reintentar', async () => {
  const ses = await montarSesion(A.studioId, 20);
  const activa = await crearSocia(admin, A.studioId);
  const vino = await crearSocia(admin, A.studioId);
  const vino2 = await crearSocia(admin, A.studioId);
  const bonoActiva = await montarBono(A.studioId, activa, 4);
  const bonoVino = await montarBono(A.studioId, vino, 4);
  const bonoVino2 = await montarBono(A.studioId, vino2, 4);
  const rActiva = await reservaConBono(A.studioId, ses, activa, bonoActiva, 'CONFIRMADA');
  const rVino = await reservaConBono(A.studioId, ses, vino, bonoVino, 'ASISTIDA');
  const rVino2 = await reservaConBono(A.studioId, ses, vino2, bonoVino2, 'ASISTIDA');

  // Fallo provocado SOLO en una reserva: un disparador de prueba rechaza su paso ASISTIDA → CANCELADA.
  const nombre = `trg_prueba_corregir_${randomUUID().slice(0, 8).replace(/-/g, '')}`;
  const sql = sqlLocal();
  try {
    await ddlSinBloquear(sql, `create function public.${nombre}() returns trigger language plpgsql as $f$ begin
      if new.id = '${rVino}' and old.estado = 'ASISTIDA' and new.estado = 'CANCELADA' then raise exception 'fallo de prueba'; end if;
      return new; end $f$`);
    await ddlSinBloquear(sql, `create trigger ${nombre} before update on public.reservas for each row execute function public.${nombre}()`);

    const r = await cancelar(tkRec, ses, true);
    const cuerpo = await r.json() as Record<string, number>;
    assert.equal(r.status, 200, JSON.stringify(cuerpo));
    assert.equal(cuerpo.asistenciasSinCorregir, 1);
    assert.equal(cuerpo.asistenciasCorregidas, 1);
    assert.equal((await reserva(rActiva)).estado, 'CANCELADA');
    assert.equal((await reserva(rVino2)).estado, 'CANCELADA', 'la sana se corrige');
    assert.equal(await saldoDe(bonoVino2), 4);
    assert.equal((await reserva(rVino)).estado, 'ASISTIDA', 'la que falló queda como estaba');
    assert.equal(await saldoDe(bonoVino), 3);
  } finally {
    await ddlSinBloquear(sql, `drop trigger if exists ${nombre} on public.reservas`);
    await ddlSinBloquear(sql, `drop function if exists public.${nombre}()`);
    await sql.end();
  }

  const reanuda = await cancelar(tkRec, ses, true);
  assert.equal(reanuda.status, 200, JSON.stringify(await reanuda.clone().json()));
  assert.equal((await reserva(rVino)).estado, 'CANCELADA');
  assert.equal(await saldoDe(bonoVino), 4);
  assert.equal(await saldoDe(bonoVino2), 4, 'ninguna devolución duplicada');
  assert.equal(await saldoDe(bonoActiva), 4);
});

test('modo manual: una penalización pendiente de aprobar con su recibo ya cobrado no se da por anulada: se señala', async () => {
  const f = await faltaConRecibo(A.studioId, 21, {}, 'COBRADO');
  // La penalización espera aprobación pero su recibo ya existe (el mostrador lo cobró): el disparador la revierte sin tocar el recibo.
  await admin.from('penalizaciones').update({ estado: 'PENDIENTE_APROBACION' }).eq('reserva_id', f.rv);
  const r = await cancelar(tkRec, f.ses, true);
  const cuerpo = await r.json() as Record<string, number>;
  assert.equal(r.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.penalizacionesAnuladas, 0);
  assert.equal(cuerpo.penalizacionesARevisar, 1);
  assert.equal((await recibo(f.rec)).estado, 'COBRADO');
});

test('respuesta perdida tras corregir: al reanudar se recupera lo corregido sin anotar, se anota una sola vez y no se repite nada', async () => {
  const ses = await montarSesion(A.studioId, 22);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rv = await reservaConBono(A.studioId, ses, socia, bono, 'ASISTIDA');
  // La cancelación llegó a marcar la clase y a corregir en la base, pero la respuesta (y la anotación) se perdieron.
  const { error } = await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: null }).eq('id', ses);
  assert.equal(error, null, error?.message);
  const rpc = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: ses, p_puede_mover_dinero: true });
  assert.equal(rpc.error, null, rpc.error?.message);
  assert.equal(await saldoDe(bono), 4);

  const reanuda = await cancelar(tkRec, ses);
  const cuerpo = await reanuda.json() as Record<string, number>;
  assert.equal(reanuda.status, 200, JSON.stringify(cuerpo));
  assert.equal(cuerpo.asistenciasCorregidas, 1);
  const anotadas = async () => ((await admin.from('auditoria_estudio').select('id, contexto').eq('studio_id', A.studioId).eq('fila_id', rv).eq('tabla', 'reservas')).data ?? [])
    .filter(l => (l.contexto as { accion?: string }).accion === 'ASISTENCIA_CORREGIDA_POR_CANCELACION');
  assert.equal((await anotadas()).length, 1);

  const otra = await cancelar(tkRec, ses);
  assert.equal(otra.status, 409, 'ya recuperado: no hay nada más que hacer');
  assert.equal((await anotadas()).length, 1, 'no se anota dos veces');
  assert.equal(await saldoDe(bono), 4, 'ninguna devolución duplicada');
});

// ── Cobro a mano de una penalización de una clase cancelada ─────────────────────────────────────────────────────
// `reservarCobroOffSession` es la puerta atómica a Stripe: con `rechazarSinReintentos` (aprobación manual) un recibo marcado no se reserva.
const intentosDe = async (id: string) =>
  ((await admin.from('recibos').select('intentos_reintento').eq('id', id).single()).data as { intentos_reintento: number | null }).intentos_reintento ?? null;
const reservar = (reciboId: string, via: 'STAFF' | 'AUTOMATICO', rechazarSinReintentos: boolean, intentos: number | null) =>
  marca.reservarCobroOffSession(admin as never, {
    studioId: A.studioId, reciboId, clave: `k_${randomUUID().slice(0, 8)}`, via, intentos,
    ahoraISO: ahoraIso(), ...(rechazarSinReintentos ? { rechazarSinReintentos: true } : {}),
  });

test('aprobar a mano una penalización de clase cancelada: marcado → no se reserva el cobro; sin marcar → sí (positivo y negativo)', async () => {
  const sinMarcar = await faltaConRecibo(A.studioId, 21, {});
  assert.equal((await reservar(sinMarcar.rec, 'STAFF', true, await intentosDe(sinMarcar.rec))).tipo, 'RESERVADA');

  const f = await faltaConRecibo(A.studioId, 21, { proximo_reintento: ahoraIso() });
  await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
  const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: false });
  assert.equal(r.error, null, r.error?.message);
  assert.equal((await recibo(f.rec)).estado, 'PENDIENTE');
  const intentos = await intentosDe(f.rec);
  // Con la opción de la aprobación manual: no reserva. Sin ella (cobro a mano de otro recibo del estudio): el comportamiento de siempre.
  assert.equal((await reservar(f.rec, 'STAFF', true, intentos)).tipo, 'PERDIDA');
  assert.equal((await reservar(f.rec, 'AUTOMATICO', false, intentos)).tipo, 'PERDIDA');
  const { data } = await admin.from('recibos').select('cobro_off_session_clave').eq('id', f.rec).single();
  assert.equal((data as { cobro_off_session_clave: string | null }).cobro_off_session_clave, null, 'ninguna marca de cobro en vuelo');
});

test('⚠️ concurrencia: cobro a mano frente a la cancelación que marca el recibo — nunca queda un cobro reservado sobre un recibo ya marcado', async () => {
  for (let i = 0; i < 4; i++) {
    const f = await faltaConRecibo(A.studioId, 22, { proximo_reintento: ahoraIso() });
    await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
    const intentos = await intentosDe(f.rec);
    const [res] = await Promise.all([
      reservar(f.rec, 'STAFF', true, intentos),
      admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: false }),
    ]);
    const { data } = await admin.from('recibos').select('cobro_off_session_clave, tras_cancelar_cuota, estado').eq('id', f.rec).single();
    const fila = data as { cobro_off_session_clave: string | null; tras_cancelar_cuota: string | null; estado: string };
    assert.equal(fila.estado, 'PENDIENTE', 'sin permiso nunca se anula');
    if (res.tipo === 'RESERVADA') {
      // Ganó el cobro (ya iba en vuelo cuando se canceló): el recibo se conserva y el cobro en marcha queda a la vista.
      assert.ok(fila.cobro_off_session_clave, 'la reserva ganadora deja su marca');
    } else {
      assert.equal(res.tipo, 'PERDIDA');
      assert.equal(fila.cobro_off_session_clave, null);
      assert.equal(fila.tras_cancelar_cuota, 'SIN_REINTENTOS');
    }
    // A partir de aquí, nunca se reserva otro cobro a mano sobre este recibo.
    assert.equal((await reservar(f.rec, 'STAFF', true, intentos)).tipo, 'PERDIDA');
  }
});

test('⚠️ Cobros («Cobrar online»), cargo manual y checkout de la alumna no cobran el recibo marcado de una clase cancelada; sin marca, el guardia no estorba', async () => {
  const f = await faltaConRecibo(A.studioId, 23, { proximo_reintento: ahoraIso(), idComoProduccion: true });
  await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
  // Penalización con el cobro decidido (lo único que dejaba cobrar a mano): el guardia de estado la deja pasar...
  await admin.from('penalizaciones').update({ estado: 'RECIBO_CREADO' }).eq('recibo_id', f.rec);
  for (const contexto of ['panel', 'checkout_alumna'] as const) {
    assert.equal(await guardia.bloqueoCobroManualDePenalizacion(admin as never, { studioId: A.studioId, reciboId: f.rec, contexto }), null, `${contexto}: sin marca no estorba`);
  }
  // ...y tras cancelar con la corrección (sin permiso de dinero → recibo marcado) ya no.
  const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: false });
  assert.equal(r.error, null, r.error?.message);
  for (const contexto of ['panel', 'checkout_alumna'] as const) {
    const v = await guardia.bloqueoCobroManualDePenalizacion(admin as never, { studioId: A.studioId, reciboId: f.rec, contexto });
    assert.equal(v?.http, 409, contexto);
    assert.doesNotMatch(String(v?.mensaje), /\d/, 'sin importes');
  }
});

test('⚠️ el mostrador no INICIA un cobro nuevo sobre el recibo marcado; registrar dinero ya recibido (marcar cobrado) no pasa por esa puerta', async () => {
  const f = await faltaConRecibo(A.studioId, 24, { proximo_reintento: ahoraIso(), idComoProduccion: true });
  await admin.from('sesiones').update({ cancelada: true }).eq('id', f.ses);
  const libre = await guardia.bloqueoCobroEnMostradorDePenalizacion(admin as never, { studioId: A.studioId, reciboId: f.rec, origen: 'test' });
  assert.equal(libre, null, 'sin marca el mostrador cobra como siempre');
  const r = await admin.rpc('corregir_asistencias_de_sesion_cancelada', { p_studio_id: A.studioId, p_sesion_id: f.ses, p_puede_mover_dinero: false });
  assert.equal(r.error, null, r.error?.message);
  const v = await guardia.bloqueoCobroEnMostradorDePenalizacion(admin as never, { studioId: A.studioId, reciboId: f.rec, origen: 'test' });
  assert.equal(v?.http, 409);
  assert.doesNotMatch(String(v?.mensaje), /\d/);
});

test('antes de confirmar, quien mueve dinero ve si hay un cobro en curso (sin importes) y no se toca nada; la gerencia nunca recibe cifras de dinero', async () => {
  const enCurso = await faltaConRecibo(A.studioId, 25, { cobro_mostrador_pi: `pi_${randomUUID().slice(0, 8)}` });
  const limpio = await faltaConRecibo(A.studioId, 26, {});
  const sinRecibo = await montarSesion(A.studioId, 27);
  const socia = await crearSocia(admin, A.studioId);
  const bono = await montarBono(A.studioId, socia, 4);
  const rvSin = await reservaConBono(A.studioId, sinRecibo, socia, bono, 'NO_ASISTIO');

  // Una recepción propia: la ruta limita a 30 peticiones por minuto y usuario, y `tkRec` ya las gasta en el resto del fichero.
  const recepcionPropia = await crearInstructora(admin, A.studioId, 'RECEPCION');
  const tkPropia = (await recepcionPropia.comoInstructora.auth.getSession()).data.session!.access_token;
  const r1 = await cancelar(tkPropia, enCurso.ses);
  const c1 = await r1.json() as { requiereConfirmacion?: Record<string, number> };
  assert.equal(r1.status, 409);
  assert.equal(c1.requiereConfirmacion?.cobroEnCurso, 1);
  assert.equal(c1.requiereConfirmacion?.penalizacionesConRecibo, 1);
  assert.doesNotMatch(JSON.stringify(c1), /importe|\d+\.\d{2}/, 'sin importes');

  const r2 = await cancelar(tkPropia, limpio.ses);
  const c2 = await r2.json() as { requiereConfirmacion?: Record<string, number> };
  assert.equal(r2.status, 409);
  assert.equal(c2.requiereConfirmacion?.penalizacionesConRecibo, 1);
  assert.equal(c2.requiereConfirmacion?.cobroEnCurso, 0, 'recibo sin rastro de cobro: ninguno en curso');

  // Sin recibo de por medio la gerencia sí llega a la confirmación, y no recibe ningún dato de cobros.
  const r3 = await cancelar(tkGer, sinRecibo);
  const c3 = await r3.json() as { requiereConfirmacion?: Record<string, number> };
  assert.equal(r3.status, 409);
  assert.deepEqual(c3.requiereConfirmacion, { asistidas: 0, noVino: 1 });

  // Informar no cambia nada.
  for (const [rv, rec] of [[enCurso.rv, enCurso.rec], [limpio.rv, limpio.rec]] as const) {
    assert.equal((await reserva(rv)).estado, 'NO_ASISTIO');
    assert.equal((await recibo(rec)).estado, 'PENDIENTE');
    assert.equal((await penalizacion(rv))?.estado, 'RECIBO_CREADO');
  }
  assert.equal((await reserva(rvSin)).estado, 'NO_ASISTIO');
  await admin.auth.admin.deleteUser(recepcionPropia.authUserId).catch(() => {});
});

test('⚠️ PostgREST real: el filtro del UPDATE que inicia un cobro deja fuera SOLO la penalización marcada «sin reintentos»', async () => {
  const { FILTRO_PENALIZACION_NO_MARCADA } = await import('../../lib/billing/penalizacion-aprobar-reglas.ts');
  const sufijo = randomUUID().slice(0, 8);
  const casos = [
    { id: `rec-penaliz-${sufijo}-m`, marca: 'SIN_REINTENTOS', pasa: false },
    { id: `rec-penaliz-${sufijo}-l`, marca: null, pasa: true },
    { id: `rec-norm-${sufijo}-m`, marca: 'SIN_REINTENTOS', pasa: true },
    { id: `rec-norm-${sufijo}-l`, marca: null, pasa: true },
    { id: `rec-norm-${sufijo}-r`, marca: 'REINTENTAR', pasa: true },
  ];
  for (const c of casos) {
    const { error } = await admin.from('recibos').insert({
      id: c.id, studio_id: A.studioId, concepto: 'filtro', importe: 10, estado: 'PENDIENTE', fecha_vencimiento: hoy(), tras_cancelar_cuota: c.marca,
    });
    assert.equal(error, null, error?.message);
  }
  for (const c of casos) {
    // La misma forma de consulta que los UPDATE de producción: columnas «en marcha» a null, estado, y el filtro.
    const { data, error } = await admin.from('recibos').update({ cobro_mostrador_pi: `pi_${sufijo}` })
      .eq('id', c.id).eq('studio_id', A.studioId).is('cobro_off_session_clave', null).eq('estado', 'PENDIENTE')
      .or(FILTRO_PENALIZACION_NO_MARCADA).select('id');
    assert.equal(error, null, error?.message);
    assert.equal(data?.length ?? 0, c.pasa ? 1 : 0, `${c.id} (${c.marca ?? 'sin marca'})`);
  }
  assert.equal((await recibo(casos[0].id)).estado, 'PENDIENTE');
  const { data: marcada } = await admin.from('recibos').select('cobro_mostrador_pi').eq('id', casos[0].id).maybeSingle();
  assert.equal((marcada as { cobro_mostrador_pi: string | null } | null)?.cobro_mostrador_pi ?? null, null, 'el recibo marcado no se tocó');
});
