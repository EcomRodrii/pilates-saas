// ROOM 58 · el aviso de la lista de espera sale por el canal transaccional EXISTENTE (EMAIL del motor de notificaciones) y un
// fallo al avisar o al ofrecer NUNCA deshace la baja ni pierde el reintento. Datos 100 % ficticios, Postgres LOCAL de CI.
//
// Qué es real y qué es simulado aquí:
//   REAL      → el motor completo (`procesarEvento`: fila in-app, canal EMAIL, `notification_delivery`) contra la base de CI,
//               y el código del canal EMAIL (renderiza el correo y llama al SDK de Resend).
//   SIMULADO  → la red: `fetch` hacia api.resend.com se sustituye por un doble que anota la petición y contesta 200. No sale
//               ningún correo. El destinatario es ficticio (`…@rls-test.invalid`). El resto del tráfico (Supabase) pasa tal cual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barrerEsperaDeCuotas } from '../../lib/cuotas/espera.ts';
import { procesarEvento } from '../../lib/notifications/process.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

// El canal EMAIL resuelve la marca del estudio con `getSupabaseAdmin()` (singleton por proceso, y `node --test` da un proceso a
// cada fichero): se apunta a la base LOCAL de CI antes de la primera llamada. Nunca a producción.
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
const admin = clienteAdminLocal();
const sql = sqlLocal();
let n = 0;
const id = (p: string) => `${p}-av-${process.pid}-${Date.now()}-${++n}`;
type Evento = Parameters<typeof procesarEvento>[1];

async function conEstudio<T>(fn: (s: StudioFixture) => Promise<T>): Promise<T> {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    return await fn(s);
  } finally {
    await sql`drop trigger if exists trg_test_fallo_oferta on public.tarifa_espera`;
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

/** `fetch` con api.resend.com sustituido: anota la petición y contesta como Resend. Lo demás pasa tal cual. */
function conResendSimulado() {
  const original = globalThis.fetch;
  const enviados: { to: string[]; subject: string; idem: string | null }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes('api.resend.com')) return original(input, init);
    const body = JSON.parse(String(init?.body ?? '{}')) as { to: string[]; subject: string };
    const h = new Headers(init?.headers);
    enviados.push({ to: body.to, subject: body.subject, idem: h.get('idempotency-key') });
    return new Response(JSON.stringify({ id: `sim-${enviados.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const clave = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 're_ci_ficticia_sin_red';
  return { enviados, restaurar() { globalThis.fetch = original; if (clave === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = clave; } };
}

test('un fallo al OFRECER no revierte la baja: la suscripción queda cancelada y la espera se reintenta en el barrido', async () => {
  await conEstudio(async s => {
    const { q, planId, u2, susId } = await escenario(s);
    // Fallo forzado: cualquier oferta de ESTE estudio revienta dentro del mismo UPDATE que cancela la suscripción.
    await sql.unsafe(`create or replace function public.trg_test_fallo_oferta_fn() returns trigger language plpgsql as $f$ begin
      if new.estado = 'OFRECIDA' and new.studio_id = '${q}' then raise exception 'FALLO_SIMULADO_DE_OFERTA'; end if; return new; end $f$`);
    await sql.unsafe(`create trigger trg_test_fallo_oferta before update on public.tarifa_espera for each row execute function public.trg_test_fallo_oferta_fn()`);

    const baja = await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    assert.ok(!baja.error, `la cancelación no puede fallar por la espera: ${baja.error?.message}`);
    assert.equal((await admin.from('suscripciones').select('estado').eq('id', susId).single()).data?.estado, 'CANCELADA');
    assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).eq('socio_id', u2).single()).data?.estado, 'ESPERANDO', 'sin oferta todavía');

    // El fallo desaparece: el barrido ofrece a la primera y la avisa. Nada se perdió.
    await sql`drop trigger trg_test_fallo_oferta on public.tarifa_espera`;
    const avisados: string[] = [];
    const r = await barrerEsperaDeCuotas(admin, async e => { avisados.push(String(e.data.socioId)); return [0]; });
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
    const resend = conResendSimulado();
    try {
      // 1) El notificador cae: la baja sigue hecha, la oferta existe y NO queda marcada como avisada.
      const caido = await barrerEsperaDeCuotas(admin, async () => { throw new Error('motor caído'); });
      // La oferta ya la hizo el trigger al cancelarse la suscripción (el barrido no ofrece de nuevo): solo falla el aviso.
      assert.deepEqual([caido.ofertas, caido.avisos, caido.fallos], [0, 0, 1]);
      const f = (await admin.from('tarifa_espera').select('id, estado, avisada_en, oferta_n').eq('plan_id', planId).eq('socio_id', u2).single()).data!;
      assert.deepEqual([f.estado, f.avisada_en], ['OFRECIDA', null]);
      assert.equal((await admin.from('suscripciones').select('estado').eq('id', susId).single()).data?.estado, 'CANCELADA');
      assert.equal(resend.enviados.length, 0);

      // 2) Mientras el reclamo sigue vivo (5 min) nadie más lo reclama; al caducar, el siguiente barrido lo reintenta.
      const pronto = await barrerEsperaDeCuotas(admin, publicadorReal);
      assert.equal(pronto.avisos, 0, 'reclamo vivo: no se pisa');
      await admin.from('tarifa_espera').update({ aviso_reclamado_en: new Date(Date.now() - 6 * 60_000).toISOString() }).eq('id', f.id);
      const retry = await barrerEsperaDeCuotas(admin, publicadorReal);
      assert.deepEqual([retry.avisos, retry.fallos], [1, 0]);

      // 3) Salió UN correo, a la socia ficticia, por el canal EMAIL del motor; y quedó constancia de la entrega.
      assert.equal(resend.enviados.length, 1);
      assert.deepEqual(resend.enviados[0].to, [correoU2]);
      assert.match(resend.enviados[0].subject, /plaza/i);
      const noti = (await admin.from('notification').select('id, event_type, recipient_socio_id').eq('resource_id', f.id)).data!;
      assert.deepEqual(noti.map(x => [x.event_type, x.recipient_socio_id]), [['cuota.espera_plaza', u2]]);
      const entregas = (await admin.from('notification_delivery').select('channel, status').eq('notification_id', noti[0].id)).data!;
      assert.equal(entregas.find(e => e.channel === 'EMAIL')?.status, 'SENT');
      assert.ok((await admin.from('tarifa_espera').select('avisada_en').eq('id', f.id).single()).data?.avisada_en);

      // 4) Más barridos no repiten el aviso; la siguiente de la cola (u3) sigue sin oferta ni correo.
      await barrerEsperaDeCuotas(admin, publicadorReal);
      await Promise.all([barrerEsperaDeCuotas(admin, publicadorReal), barrerEsperaDeCuotas(admin, publicadorReal)]);
      assert.equal(resend.enviados.length, 1, 'ningún barrido repetido duplica el correo');
      assert.equal((await admin.from('tarifa_espera').select('estado').eq('plan_id', planId).eq('socio_id', u3).single()).data?.estado, 'ESPERANDO');
    } finally { resend.restaurar(); }
  });
});

test.after(async () => { await sql.end(); });
