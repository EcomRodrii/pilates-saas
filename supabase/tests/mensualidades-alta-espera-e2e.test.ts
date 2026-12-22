// ROOM 58 · alta en la lista de espera de una mensualidad AGOTADA → liberación de plaza → UN único aviso. Datos 100 % ficticios,
// Postgres LOCAL de CI. Ningún correo ni push reales: `CANALES.EMAIL`/`CANALES.PUSH` se sustituyen por dobles que solo anotan.
//
//   REAL      → compra rechazada por cuota completa (`reservarPlazaEtapa` + `esEtapaAgotada`/`mensajeDeAgotado`, lo que da el 409 del
//               checkout), alta (`apuntarseEnEspera`, la misma función que llama `POST /api/public/cuota-espera`), liberación por
//               cancelación de la suscripción (trigger), oferta, barrido, motor de notificaciones, preferencias y entregas.
//   SIMULADO  → el último tramo de EMAIL/PUSH (dobles) y el publicador del barrido (adaptador sobre `procesarEvento`, sin el salto
//               HTTP de `publish`). No se prueba aquí la ruta HTTP ni la pantalla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apuntarseEnEspera, barrerEsperaDeCuotas, avisosDeEsperaActivos, motivoDeApuntar } from '../../lib/cuotas/espera.ts';
import { esEtapaAgotada, mensajeDeAgotado, reservarPlazaEtapa } from '../../lib/opening/cupo.ts';
import { procesarEvento } from '../../lib/notifications/process.ts';
import { CANALES } from '../../lib/notifications/channels.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
// Los ficheros de test corren en paralelo sobre la misma base: cada barrido se limita al estudio de la prueba en curso.
let estudioActual = '';
let n = 0;
const id = (p: string) => `${p}-ae-${process.pid}-${Date.now()}-${++n}`;
type Evento = Parameters<typeof procesarEvento>[1];

async function conEstudio<T>(fn: (s: StudioFixture) => Promise<T>): Promise<T> {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  estudioActual = q;
  const cuentas: string[] = [];
  (s as StudioFixture & { cuentas?: string[] }).cuentas = cuentas;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    return await fn(s);
  } finally {
    await admin.from('notification_preference').delete().eq('studio_id', q);
    await admin.from('notification_delivery').delete().in('notification_id', ((await admin.from('notification').select('id').eq('studio_id', q)).data ?? []).map(r => r.id as string));
    await admin.from('notification').delete().eq('studio_id', q);
    await admin.from('tarifa_espera').delete().eq('studio_id', q);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('suscripciones').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await admin.from('socios').delete().eq('studio_id', q);
    for (const c of cuentas) await admin.auth.admin.deleteUser(c);
    await limpiarFixtures(admin, [s]);
  }
}

/** Una cuota con UNA sola alta posible, ya ocupada por `u1`; `u2` y `u3` son las que querrían entrar. */
async function cuotaAgotada(s: StudioFixture) {
  const q = s.studioId;
  const planId = id('plan');
  assert.ok(!(await admin.from('planes_tarifa').insert({ id: planId, studio_id: q, nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', activo: true, max_altas_activas: 1 })).error);
  const [u1, u2, u3] = [await crearSocia(admin, q), await crearSocia(admin, q), await crearSocia(admin, q)];
  const susId = id('sus');
  assert.ok(!(await admin.from('suscripciones').insert({ id: susId, studio_id: q, socio_id: u1, plan_id: planId, estado: 'ACTIVA', fecha_inicio: '2027-01-01', fecha_fin: '2027-01-31' })).error);
  return { q, planId, u1, u2, u3, susId };
}

/** Publicador adaptado al barrido: el motor REAL, devolviendo creadas/omitidas/fallos de verdad. */
const publicador = async (e: Evento) => {
  const r = await procesarEvento(admin, e);
  return { creadas: new Array(r.creadas).fill(0), omitidas: r.omitidas, fallos: 0 };
};

function dobles() {
  const o = { EMAIL: CANALES.EMAIL, PUSH: CANALES.PUSH };
  const enviados: { canal: string; to: string }[] = [];
  CANALES.EMAIL = { nombre: 'EMAIL', async enviar({ destinatario }) { enviados.push({ canal: 'EMAIL', to: destinatario.email ?? '' }); return { status: 'SENT', providerId: 'sim-email' }; } };
  CANALES.PUSH = { nombre: 'PUSH', async enviar({ destinatario }) { enviados.push({ canal: 'PUSH', to: destinatario.socioId ?? '' }); return { status: 'SENT', providerId: 'sim-push' }; } };
  return { enviados, restaurar() { CANALES.EMAIL = o.EMAIL; CANALES.PUSH = o.PUSH; } };
}

test('el interruptor de avisos reales está APAGADO por defecto y solo "1" lo enciende', () => {
  assert.equal(avisosDeEsperaActivos({}), false);
  assert.equal(avisosDeEsperaActivos({ CUOTA_ESPERA_AVISOS_REALES: 'true' }), false);
  assert.equal(avisosDeEsperaActivos({ CUOTA_ESPERA_AVISOS_REALES: '1' }), true);
});

test('cuota agotada → compra rechazada como "completa" → alta en la lista (idempotente) → plaza libre → UN solo aviso, sin reservar plaza', async () => {
  await conEstudio(async s => {
    const { q, planId, u1, u2, u3, susId } = await cuotaAgotada(s);

    // 1) La compra de u2 choca con la cuota completa y el checkout lo contesta como agotado (409), no como error interno.
    const err = await reservarPlazaEtapa(admin, planId, q, id('clave')).then(() => null, e => e);
    assert.ok(err, 'sin plaza no hay compra');
    assert.ok(esEtapaAgotada(err), 'se reconoce como agotado → 409');
    assert.equal(mensajeDeAgotado(err), 'Esta cuota está completa de momento.');

    // 2) Alta desde la propia pantalla (misma función que la ruta). Dos pulsaciones no duplican.
    const a1 = await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u2 });
    const a2 = await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u2 });
    const a3 = await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u3 });
    assert.deepEqual([a1.posicion, a1.nueva, a2.posicion, a2.nueva, a3.posicion], [1, true, 1, false, 2]);
    assert.equal((await admin.from('tarifa_espera').select('id').eq('plan_id', planId)).data?.length, 2);
    // La lista de la cuota va aparte de las clases: apuntarse no crea ninguna reserva ni entrada en la espera de una clase.
    const reservas = await admin.from('reservas').select('id').eq('studio_id', q);
    assert.ok(!reservas.error);
    assert.equal(reservas.data.length, 0);
    // Quien ya tiene la cuota no entra.
    await assert.rejects(apuntarseEnEspera(admin, { studioId: q, planId, socioId: u1 }), e => motivoDeApuntar(e) === 'YA_TIENE_LA_TARIFA');

    const d = dobles();
    try {
      // Aún sin hueco: el barrido no ofrece ni avisa a nadie.
      const vacio = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      assert.deepEqual([vacio.ofertas, vacio.avisos, vacio.fallos], [0, 0, 0]);

      // 3) u1 se da de baja: la plaza queda libre y se OFRECE a la primera (u2), sin reservarla.
      await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
      const f = (await admin.from('tarifa_espera').select('id, estado, avisada_en').eq('plan_id', planId).eq('socio_id', u2).single()).data!;
      assert.deepEqual([f.estado, f.avisada_en], ['OFRECIDA', null]);
      assert.equal((await admin.from('tarifa_altas_plazas').select('id').eq('plan_id', planId)).data?.length, 0, 'la oferta NO reserva plaza');

      // 4) Aviso único aunque se barra varias veces y a la vez.
      await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      await Promise.all([1, 2, 3].map(() => barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual })));
      const noti = (await admin.from('notification').select('recipient_socio_id, event_type').eq('studio_id', q)).data!;
      assert.deepEqual(noti.map(x => [x.event_type, x.recipient_socio_id]), [['cuota.espera_plaza', u2]], 'una sola notificación, a la primera');
      assert.ok(d.enviados.length <= 2 && d.enviados.every(e => e.canal === 'EMAIL' || e.canal === 'PUSH'));
      assert.equal(d.enviados.filter(e => e.canal === 'EMAIL').length, 1, 'un solo correo (simulado)');
      assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).eq('socio_id', u3).single()).data?.estado, 'ESPERANDO');
    } finally { d.restaurar(); }
  });
});

test('interruptor APAGADO: hay oferta pero no sale ni campana, ni correo, ni push; encendido, el siguiente barrido avisa (una vez)', async () => {
  await conEstudio(async s => {
    const { q, planId, u2, susId } = await cuotaAgotada(s);
    await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u2 });
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    const d = dobles();
    try {
      const apagado = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: false, studioId: estudioActual });
      assert.deepEqual([apagado.avisos, apagado.pausados, apagado.fallos], [0, 1, 0]);
      assert.equal((await admin.from('notification').select('id').eq('studio_id', q)).data?.length, 0, 'ni siquiera la campana');
      assert.equal(d.enviados.length, 0);
      const f = (await admin.from('tarifa_espera').select('avisada_en, aviso_reclamado_en').eq('plan_id', planId).single()).data!;
      assert.deepEqual([f.avisada_en, f.aviso_reclamado_en], [null, null], 'ni reclamada ni marcada: nada que reintentar a ciegas');

      // La oferta caduca mientras los avisos siguen apagados: NO se gasta el turno (nadie la avisó). Con los avisos apagados el
      // barrido ni siquiera la toca; al encenderlos la base la devuelve a la cola y se vuelve a ofrecer (oferta nº 2) con aviso.
      await admin.from('tarifa_espera').update({ oferta_expira_en: new Date(Date.now() - 3_600_000).toISOString() }).eq('plan_id', planId);
      const aunApagado = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: false, studioId: estudioActual });
      assert.deepEqual([aunApagado.ofertas, aunApagado.avisos], [0, 0]);
      assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).single()).data?.estado, 'OFRECIDA', 'apagado no caduca nada');
      const encendido = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      assert.deepEqual([encendido.ofertas, encendido.avisos, encendido.pausados, encendido.fallos], [1, 1, 0, 0]);
      const f2 = (await admin.from('tarifa_espera').select('estado, oferta_n').eq('plan_id', planId).single()).data!;
      assert.deepEqual([f2.estado, f2.oferta_n], ['OFRECIDA', 2], 'conservó su turno: se la volvió a ofrecer, no se perdió');
      assert.equal((await admin.from('notification').select('id').eq('studio_id', q)).data?.length, 1);
    } finally { d.restaurar(); }
  });
});

test('sin canal habilitado (todo apagado en sus preferencias) NO es un fallo: no se reintenta ni se crea nada', async () => {
  await conEstudio(async s => {
    const { q, planId, u2, susId } = await cuotaAgotada(s);
    // u2 con cuenta y TODOS los canales de la categoría apagados.
    const email = `${id('cuenta')}@rls-test.invalid`;
    const { data: u, error } = await admin.auth.admin.createUser({ email, password: id('pw'), email_confirm: true });
    assert.ok(!error && u.user);
    (s as StudioFixture & { cuentas?: string[] }).cuentas!.push(u.user!.id);
    await admin.from('socios').update({ auth_user_id: u.user!.id }).eq('id', u2);
    assert.ok(!(await admin.from('notification_preference').insert({
      id: id('pref'), studio_id: q, user_id: u.user!.id, category: 'reservas', inapp: false, push: false, email: false, whatsapp: false, sms: false,
    })).error);
    await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u2 });
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);

    const d = dobles();
    try {
      const r = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      assert.deepEqual([r.avisos, r.omitidos, r.fallos], [0, 1, 0], 'omitido por sus preferencias, no fallo');
      assert.equal((await admin.from('notification').select('id').eq('studio_id', q)).data?.length, 0);
      assert.equal(d.enviados.length, 0, 'ni correo ni push: lo había apagado');
      assert.ok((await admin.from('tarifa_espera').select('avisada_en').eq('plan_id', planId).single()).data?.avisada_en, 'cerrado: no se reintenta cada hora');
      const otra = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      assert.deepEqual([otra.omitidos, otra.fallos], [0, 0]);
    } finally { d.restaurar(); }
  });
});

test('contraste: un error REAL al crear el aviso sigue siendo reintentable (no se da por avisada)', async () => {
  await conEstudio(async s => {
    const { q, planId, u2, susId } = await cuotaAgotada(s);
    await apuntarseEnEspera(admin, { studioId: q, planId, socioId: u2 });
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    const roto = await barrerEsperaDeCuotas(admin, async () => ({ creadas: [], omitidas: 0, fallos: 1 }), new Date(), { avisosReales: true, studioId: estudioActual });
    assert.deepEqual([roto.avisos, roto.omitidos, roto.fallos], [0, 0, 1]);
    assert.equal((await admin.from('tarifa_espera').select('avisada_en').eq('plan_id', planId).single()).data?.avisada_en, null);
    // Caducado el reclamo, el siguiente barrido (ya con el motor sano) la avisa.
    await admin.from('tarifa_espera').update({ aviso_reclamado_en: new Date(Date.now() - 6 * 60_000).toISOString() }).eq('plan_id', planId);
    const d = dobles();
    try {
      const ok = await barrerEsperaDeCuotas(admin, publicador, new Date(), { avisosReales: true, studioId: estudioActual });
      assert.deepEqual([ok.avisos, ok.fallos], [1, 0]);
    } finally { d.restaurar(); }
  });
});
