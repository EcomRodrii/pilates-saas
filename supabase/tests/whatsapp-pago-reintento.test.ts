// Pago por WhatsApp con EVENTOS FICTICIOS contra Postgres real (sin Stripe, sin WhatsApp, sin dinero).
//
// Lo que fija:
//  1. El webhook de Stripe reentregado (en serie o a la vez) deja UNA sola reserva `res-web-<pi>` y UN solo aviso al chat
//     (la clave `pago:<enlace>:resultado` de la bandeja de salidas solo se reserva una vez).
//  2. Si el aforo se agota ENTRE el enlace y el pago: el pago no pisa a quien ya tenía la plaza, la reserva de este pago NO
//     queda confirmada y lo que se le dice a la alumna nunca promete plaza («SIN plaza»/«NO hemos podido confirmar»).
//
// Límite honesto: `reservarPlazaTrasPagoPublico`/`reservarClasePagada` no se cargan aquí (alias `@/` y cliente de servidor), igual
// que en `reserva-tras-pago-ya-reservada.test.ts`: se ejercita la RPC `reservar_plaza` con los MISMOS parámetros que manda el
// webhook. La compensación en `pagos_clase` (COMPENSADA, sin segundo cobro) la cubren `resultado-pago-clase.test.ts` y la regla
// pura; aquí el «destino» que el motor común entregaría se pasa a `desenlaceParaChat`. No sustituye a una prueba con Stripe test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { desenlaceParaChat, mensajePagoResultado } from '../../lib/whatsapp-chat/pago-resultado.ts';
import { hashToken, nuevoToken } from '../../lib/whatsapp-chat/enlaces.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-wa2-${process.pid}-${Date.now()}-${n++}`;

async function sesionFutura(studioId: string, aforo: number): Promise<string> {
  const id = unico('sesion');
  const inicio = new Date(Date.now() + 3 * 86_400_000);
  const { error } = await admin.from('sesiones').insert({
    id, studio_id: studioId, aforo_maximo: aforo,
    inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
  });
  assert.equal(error, null, error?.message);
  return id;
}

// Los parámetros de `reservarPlazaTrasPagoPublico`: el pago ya es la prueba de derecho.
const reservarTrasPago = (studioId: string, sesionId: string, socioId: string, reservaId: string, conEspera = true) =>
  admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: reservaId,
    p_permite_lista_espera: conEspera, p_requiere_aprobacion: false, p_spot_id: null,
    p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: null,
  });

async function enlaceDePago(studioId: string, socioId: string, sesionId: string): Promise<string> {
  const id = unico('wp');
  const { error } = await admin.from('whatsapp_enlaces_pago').insert({
    id, studio_id: studioId, socio_id: socioId, sesion_id: sesionId, plan_id: 'plan-ficticio',
    contacto_ref: 'tel:+34600000001', token_hash: hashToken(nuevoToken()), importe_centimos: 1800,
    expira_en: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  assert.equal(error, null, error?.message);
  return id;
}

const reservarSalida = async (studioId: string, clave: string) =>
  (await admin.rpc('reservar_salida_whatsapp', { p_studio_id: studioId, p_clave: clave, p_token: unico('tok'), p_max_intentos: 3, p_caduca_minutos: 5 })).data as string;

const filasDe = async (sesionId: string, socioId: string) => {
  const { data, error } = await admin.from('reservas').select('id, estado').eq('sesion_id', sesionId).eq('socio_id', socioId);
  assert.equal(error, null, error?.message);
  return (data ?? []) as { id: string; estado: string }[];
};
const clase = (sesionId: string) => ({ sesionId, tipoId: 't', tipo: 'Pilates Mat', inicioISO: new Date(Date.now() + 3 * 86_400_000).toISOString(), ubicacion: 'Sala 1' });

test('el webhook reentregado (1 en serie + 8 a la vez) deja UNA reserva y UN solo aviso al chat', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const socioId = await crearSocia(admin, f.studioId);
    const sesionId = await sesionFutura(f.studioId, 5);
    const enlaceId = await enlaceDePago(f.studioId, socioId, sesionId);
    const reservaDelPago = unico('res-web-pi_ficticio');

    const primera = await reservarTrasPago(f.studioId, sesionId, socioId, reservaDelPago);
    assert.equal(primera.error, null, primera.error?.message);
    const rondas = await Promise.all(Array.from({ length: 8 }, () => reservarTrasPago(f.studioId, sesionId, socioId, reservaDelPago)));
    for (const r of rondas) {
      assert.ok(r.error, 'una reentrega no puede crear otra reserva');
      assert.match(r.error.message, /YA_RESERVADA/);
    }
    const filas = await filasDe(sesionId, socioId);
    assert.equal(filas.length, 1, 'una sola reserva por pago');
    assert.equal(filas[0].id, reservaDelPago);
    assert.equal(filas[0].estado, 'CONFIRMADA');

    // El aviso al chat: cada reentrega intenta reservar la misma clave; solo una puede enviar.
    const claves = await Promise.all(Array.from({ length: 9 }, () => reservarSalida(f.studioId, `pago:${enlaceId}:resultado`)));
    assert.equal(claves.filter((c) => c === 'RESERVADO').length, 1, 'un solo mensaje de «reserva confirmada»');
  } finally { await limpiarFixtures(admin, [f]); }
});

test('el aforo se agota entre el enlace y el pago: no se pisa a nadie, no hay reserva confirmada y el chat no promete plaza', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const [ella, otra] = await Promise.all([crearSocia(admin, f.studioId), crearSocia(admin, f.studioId)]);
    const sesionId = await sesionFutura(f.studioId, 1); // una sola plaza
    await enlaceDePago(f.studioId, ella, sesionId);      // ella recibe el enlace con plaza libre…

    const deOtra = await reservarTrasPago(f.studioId, sesionId, otra, unico('res-otra'));
    assert.equal(deOtra.error, null, deOtra.error?.message); // …y otra se lleva la última antes de que pague.

    // El webhook de su pago llega: con lista de espera (lo que manda el webhook) queda EN ESPERA, nunca confirmada.
    const reservaDelPago = unico('res-web-pi_ficticio');
    const conEspera = await reservarTrasPago(f.studioId, sesionId, ella, reservaDelPago);
    assert.equal(conEspera.error, null, conEspera.error?.message);
    assert.equal((conEspera.data as { estado: string }[])[0]?.estado, 'LISTA_ESPERA');
    // Y sin lista de espera disponible: ni siquiera hay reserva (otra socia sin pago previo, mismo rechazo).
    const sinEspera = await reservarTrasPago(f.studioId, sesionId, await crearSocia(admin, f.studioId), unico('res-web-pi_ficticio2'), false);
    assert.ok(sinEspera.error, 'sin plaza y sin lista de espera no hay reserva');

    const { data: confirmadas } = await admin.from('reservas').select('id').eq('sesion_id', sesionId).eq('estado', 'CONFIRMADA');
    assert.equal(confirmadas?.length, 1, 'el aforo (1) no se supera');
    assert.equal((await filasDe(sesionId, otra))[0].estado, 'CONFIRMADA', 'quien tenía la plaza la conserva');

    // Lo que se le cuenta a ella: derivado de la base de datos, nunca de la suposición.
    const suya = (await filasDe(sesionId, ella))[0];
    const confirmada = suya?.estado === 'CONFIRMADA';
    assert.equal(confirmada, false);
    const enEspera = mensajePagoResultado(desenlaceParaChat({ destino: { tipo: 'compensada', motivo: 'EN_ESPERA' }, reservaDeEstePagoConfirmada: confirmada }), clase(sesionId));
    assert.match(enEspera ?? '', /SIN plaza/);
    assert.match(enEspera ?? '', /no se te cobrará nada más/);
    const sinSitio = mensajePagoResultado(desenlaceParaChat({ destino: { tipo: 'compensada', motivo: 'SIN_PLAZA' }, reservaDeEstePagoConfirmada: false }), clase(sesionId));
    assert.match(sinSitio ?? '', /NO hemos podido confirmar/);
    for (const t of [enEspera, sinSitio]) assert.doesNotMatch(t ?? '', /reserva confirmada|✅/i);
  } finally { await limpiarFixtures(admin, [f]); }
});
