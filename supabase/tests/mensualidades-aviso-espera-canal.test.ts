// ROOM 58 · el aviso de la lista de espera sale por el canal transaccional EXISTENTE (EMAIL del motor de notificaciones) y un
// fallo al avisar o al ofrecer NUNCA deshace la baja ni pierde el reintento. Datos 100 % ficticios, Postgres LOCAL de CI.
//
// Qué es real y qué es simulado aquí:
//   REAL      → el motor (`procesarEvento`: resolución de la socia, regla del catálogo, fila in-app, canales declarados,
//               `notification_delivery` con su estado) contra la base de CI, y el barrido de la espera.
//   SIMULADO  → el ÚLTIMO tramo del canal EMAIL: `CANALES.EMAIL` se sustituye por un doble que anota destinatario y asunto y
//               contesta SENT. NO se ejercita aquí la plantilla del correo ni la llamada a Resend (el código del canal importa
//               módulos con alias `@/` que `node --test` no resuelve). Ningún correo sale; el destinatario es ficticio
//               (`…@rls-test.invalid`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerEsperaDeCuotas } from '../../lib/cuotas/espera.ts';
import { procesarEvento, retry } from '../../lib/notifications/process.ts';
import { CANALES } from '../../lib/notifications/channels.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, sqlLocal, ddlSinBloquear, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

// El interruptor de avisos reales va apagado por defecto: estas pruebas lo encienden explícitamente porque sus canales son dobles.
const barrer = (a: Parameters<typeof barrerEsperaDeCuotas>[0], pub: Parameters<typeof barrerEsperaDeCuotas>[1]) => barrerEsperaDeCuotas(a, pub, new Date(), { avisosReales: true, studioId: estudioActual });
// Los ficheros de test corren en paralelo sobre la misma base: cada barrido se limita al estudio de la prueba en curso (las pruebas de un fichero son secuenciales).
let estudioActual = '';
/** Solo un test crea el trigger; el resto no debe pedir bloqueos de DDL sobre `tarifa_espera` ni al limpiar. */
let triggerCreado = false;
const admin = clienteAdminLocal();
const sql = sqlLocal();
let n = 0;
const id = (p: string) => `${p}-av-${process.pid}-${Date.now()}-${++n}`;
type Evento = Parameters<typeof procesarEvento>[1];

async function conEstudio<T>(fn: (s: StudioFixture) => Promise<T>): Promise<T> {
  const s = await crearStudioConPropietaria(admin);
  estudioActual = s.studioId;
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    return await fn(s);
  } finally {
    if (triggerCreado) { await ddlSinBloquear(sql, 'drop trigger if exists trg_test_fallo_oferta on public.tarifa_espera'); triggerCreado = false; }
    await admin.from('notification_delivery').delete().in('notification_id', ((await admin.from('notification').select('id').eq('studio_id', q)).data ?? []).map(r => r.id as string));
    await admin.from('notification').delete().eq('studio_id', q);
    await admin.from('tarifa_espera').delete().eq('studio_id', q);
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('suscripciones').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await admin.from('socios').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
}

async function escenario(s: StudioFixture) {
  const q = s.studioId;
  const planId = id('plan');
  assert.ok(!(await admin.from('planes_tarifa').insert({ id: planId, studio_id: q, nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', activo: true, max_altas_activas: 1 })).error);
  const [u1, u2, u3] = [await crearSocia(admin, q), await crearSocia(admin, q), await crearSocia(admin, q)];
  const susId = id('sus');
  assert.ok(!(await admin.from('suscripciones').insert({ id: susId, studio_id: q, socio_id: u1, plan_id: planId, estado: 'ACTIVA', fecha_inicio: '2027-01-01', fecha_fin: '2027-01-31' })).error);
  for (const u of [u2, u3]) assert.ok(!(await admin.rpc('tarifa_espera_apuntar', { p_studio_id: q, p_plan_id: planId, p_socio_id: u })).error);
  return { q, planId, u1, u2, u3, susId };
}

/** Publicador REAL (el motor) adaptado a la firma del barrido: devuelve una lista con lo que creó. */
const publicadorReal = async (e: Evento) => new Array((await procesarEvento(admin, e)).creadas).fill(0);

/** `CANALES.EMAIL` sustituido: anota a quién y con qué asunto saldría el correo, y contesta SENT. */
function conCanalEmailSimulado() {
  const original = CANALES.EMAIL;
  const enviados: { to: string; subject: string }[] = [];
  CANALES.EMAIL = {
    nombre: 'EMAIL',
    async enviar({ notificacion, destinatario }) {
      if (!destinatario.email) return { status: 'SKIPPED', error: 'destinatario sin email' };
      enviados.push({ to: destinatario.email, subject: notificacion.title });
      return { status: 'SENT', providerId: `sim-${enviados.length}` };
    },
  };
  return { enviados, restaurar() { CANALES.EMAIL = original; } };
}

test('un fallo al OFRECER no revierte la baja: la suscripción queda cancelada y la espera se reintenta en el barrido', async () => {
  await conEstudio(async s => {
    const { q, planId, u2, susId } = await escenario(s);
    // Fallo forzado: cualquier oferta de ESTE estudio revienta dentro del mismo UPDATE que cancela la suscripción.
    await ddlSinBloquear(sql, `create or replace function public.trg_test_fallo_oferta_fn() returns trigger language plpgsql as $f$ begin
      if new.estado = 'OFRECIDA' and new.studio_id = '${q}' then raise exception 'FALLO_SIMULADO_DE_OFERTA'; end if; return new; end $f$`);
    triggerCreado = true;
    await ddlSinBloquear(sql, `create trigger trg_test_fallo_oferta before update on public.tarifa_espera for each row execute function public.trg_test_fallo_oferta_fn()`);

    const baja = await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    assert.ok(!baja.error, `la cancelación no puede fallar por la espera: ${baja.error?.message}`);
    assert.equal((await admin.from('suscripciones').select('estado').eq('id', susId).single()).data?.estado, 'CANCELADA');
    assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).eq('socio_id', u2).single()).data?.estado, 'ESPERANDO', 'sin oferta todavía');

    // El fallo desaparece: el barrido ofrece a la primera y la avisa. Nada se perdió.
    await ddlSinBloquear(sql, 'drop trigger trg_test_fallo_oferta on public.tarifa_espera');
    triggerCreado = false;
    const avisados: string[] = [];
    const r = await barrer(admin, async e => { avisados.push(String(e.data.socioId)); return [0]; });
    assert.deepEqual([r.ofertas, r.avisos, r.fallos], [1, 1, 0]);
    assert.deepEqual(avisados, [u2]);
  });
});

test('aviso por el canal EMAIL existente con destinatario ficticio; un fallo al notificar no pierde el reintento y nunca duplica', async () => {
  await conEstudio(async s => {
    const { planId, u2, u3, susId } = await escenario(s);
    const correoU2 = (await admin.from('socios').select('email').eq('id', u2).single()).data!.email as string;
    assert.match(correoU2, /@rls-test\.invalid$/, 'destinatario ficticio');
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    const resend = conCanalEmailSimulado();
    try {
      // 1) El notificador cae: la baja sigue hecha, la oferta existe y NO queda marcada como avisada.
      const caido = await barrer(admin, async () => { throw new Error('motor caído'); });
      // La oferta ya la hizo el trigger al cancelarse la suscripción (el barrido no ofrece de nuevo): solo falla el aviso.
      assert.deepEqual([caido.ofertas, caido.avisos, caido.fallos], [0, 0, 1]);
      const f = (await admin.from('tarifa_espera').select('id, estado, avisada_en, oferta_n').eq('plan_id', planId).eq('socio_id', u2).single()).data!;
      assert.deepEqual([f.estado, f.avisada_en], ['OFRECIDA', null]);
      assert.equal((await admin.from('suscripciones').select('estado').eq('id', susId).single()).data?.estado, 'CANCELADA');
      assert.equal(resend.enviados.length, 0);

      // 2) Mientras el reclamo sigue vivo (5 min) nadie más lo reclama; al caducar, el siguiente barrido lo reintenta.
      const pronto = await barrer(admin, publicadorReal);
      assert.equal(pronto.avisos, 0, 'reclamo vivo: no se pisa');
      await admin.from('tarifa_espera').update({ aviso_reclamado_en: new Date(Date.now() - 6 * 60_000).toISOString() }).eq('id', f.id);
      const retry = await barrer(admin, publicadorReal);
      assert.deepEqual([retry.avisos, retry.fallos], [1, 0]);

      // 3) El motor entregó UN correo, a la socia ficticia, por el canal EMAIL declarado en el catálogo; y quedó constancia de la entrega.
      assert.equal(resend.enviados.length, 1);
      assert.equal(resend.enviados[0].to, correoU2);
      assert.match(resend.enviados[0].subject, /plaza/i);
      const noti = (await admin.from('notification').select('id, event_type, recipient_socio_id').eq('resource_id', f.id)).data!;
      assert.deepEqual(noti.map(x => [x.event_type, x.recipient_socio_id]), [['cuota.espera_plaza', u2]]);
      const entregas = (await admin.from('notification_delivery').select('channel, status').eq('notification_id', noti[0].id)).data!;
      assert.equal(entregas.find(e => e.channel === 'EMAIL')?.status, 'SENT');
      assert.ok((await admin.from('tarifa_espera').select('avisada_en').eq('id', f.id).single()).data?.avisada_en);

      // 4) Más barridos no repiten el aviso; la siguiente de la cola (u3) sigue sin oferta ni correo.
      await barrer(admin, publicadorReal);
      await Promise.all([barrer(admin, publicadorReal), barrer(admin, publicadorReal)]);
      assert.equal(resend.enviados.length, 1, 'ningún barrido repetido duplica el correo');
      assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).eq('socio_id', u3).single()).data?.estado, 'ESPERANDO');
    } finally { resend.restaurar(); }
  });
});

test('si el proveedor rechaza el correo: el aviso in-app existe y la oferta queda avisada, la entrega EMAIL queda FAILED (no «enviada») y solo se reintenta a mano', async () => {
  await conEstudio(async s => {
    const { planId, u2, susId } = await escenario(s);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    const original = CANALES.EMAIL;
    let intentos = 0;
    CANALES.EMAIL = {
      nombre: 'EMAIL',
      async enviar() { intentos++; return intentos === 1 ? { status: 'FAILED', error: 'The `to` field must be a valid email address.' } : { status: 'SENT', providerId: 'sim-reintento' }; },
    };
    try {
      const r = await barrer(admin, publicadorReal);
      assert.deepEqual([r.avisos, r.fallos], [1, 0], 'el aviso (fila in-app) está hecho aunque el correo falle');
      const f = (await admin.from('tarifa_espera').select('id, avisada_en').eq('plan_id', planId).eq('socio_id', u2).single()).data!;
      assert.ok(f.avisada_en);
      const notiId = (await admin.from('notification').select('id').eq('resource_id', f.id).single()).data!.id as string;
      const entrega = async () => (await admin.from('notification_delivery').select('status, error').eq('notification_id', notiId).eq('channel', 'EMAIL').single()).data!;
      const fallida = await entrega();
      assert.equal(fallida.status, 'FAILED');
      assert.match(String(fallida.error), /valid email/);

      // Los barridos siguientes NO reenvían solos un FAILED (decisión del motor: se reintenta a mano desde el centro de avisos).
      await barrer(admin, publicadorReal);
      assert.equal(intentos, 1);
      assert.equal((await entrega()).status, 'FAILED');

      // Reintento manual del motor: ahora el proveedor acepta → SENT. (Aceptado por el proveedor, no «entregado».)
      assert.deepEqual(await retry(admin, notiId), { reintentados: 1, enviados: 1 });
      assert.equal((await entrega()).status, 'SENT');
    } finally { CANALES.EMAIL = original; }
  });
});

test.after(async () => { await sql.end(); });
