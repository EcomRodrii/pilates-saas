// «Ha venido» sobre una falta mientras el cron de penalizaciones ya está cobrándola (Tentare Manager).
// Contra el Supabase LOCAL del job `calidad-rls`, con datos ficticios y SIN Stripe: el cobro es un contador.
//
// El motor de pagos NO se toca. El orden de pasos es el real (`crearReciboYCobrar`, lib/billing/penalizacion-aprobar-reglas.ts)
// y los accesos a datos son los mismos UPDATE con compare-and-set que `procesarUna` (lib/inngest/penalizaciones.ts), contra la
// base real; la corrección entra por la ruta real `/api/gestion/lista`, que dispara el trigger real. Solo el cobro es falso.
// (`procesarUna` no se exporta y llama a Stripe: por eso el acceso a datos está reflejado aquí. Si cambia el del cron, este
// test no se entera: lo protege la revisión, no el compilador.)
//
// Qué se demuestra, por punto del solape:
//   · Antes de enlazar el recibo (penalización DETECTADA): la corrección la anula y NO hay cargo ni recibo.
//   · Después de enlazar (RECIBO_CREADO), en automático: el trigger no la revierte, el cobro SIGUE y la corrección avisa
//     de que hay un recibo. La asistencia queda corregida y el dinero, para conciliar (anular/devolver desde Cobros).
//   · En manual (PENDIENTE_APROBACION): la corrección la anula, el recibo no se arma y nada lo cobra.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSesion, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { crearReciboYCobrar, type IoCronPenalizacion } from '../../lib/billing/penalizacion-aprobar-reglas.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const IMPORTE = 12;

let lista: typeof import('../../app/api/gestion/lista/route.ts');
let A: StudioFixture;
let recepcion: InstructoraFixture;
let token = '';
let clase: string;

const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());

async function ha(reservaId: string) {
  const r = await lista.POST(new NextRequest('http://localhost/api/gestion/lista', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sesionId: clase, reservaId, accion: 'asistio' }),
  }));
  return { status: r.status, cuerpo: await r.json() as { aviso?: string; cambio?: boolean } };
}

async function faltaConPenalizacion() {
  const socioId = await crearSocia(admin, A.studioId);
  const reservaId = `res-cv-${randomUUID()}`;
  const { error } = await admin.from('reservas').insert({ id: reservaId, studio_id: A.studioId, sesion_id: clase, socio_id: socioId, estado: 'CONFIRMADA' });
  assert.equal(error, null, error?.message);
  const { error: eFalta } = await admin.from('reservas').update({ estado: 'NO_ASISTIO' }).eq('id', reservaId);
  assert.equal(eFalta, null, eFalta?.message);
  const { data } = await admin.from('penalizaciones').select('id, estado').eq('reserva_id', reservaId).eq('tipo', 'NO_SHOW').single();
  assert.equal(data?.estado, 'DETECTADA', 'punto de partida: la falta penaliza');
  return { socioId, reservaId, penId: data!.id as string, reciboId: `rec-penaliz-${data!.id}` };
}

type Punto = 'antesDeEnlazar' | 'antesDeArmar' | 'dentroDeCobrar';

/** Los accesos a datos del cron contra la base real; el cobro es un contador y `alVuelo` mete la corrección en el punto pedido. */
function ioReal(f: { penId: string; reciboId: string; socioId: string }, cuenta: { cargos: number }, alVuelo?: { punto: Punto; hacer: () => Promise<void> }): IoCronPenalizacion {
  const en = async (punto: Punto) => { if (alVuelo?.punto === punto) await alVuelo.hacer(); };
  const rid = f.reciboId;
  const tocadas = (data: unknown[] | null, error: unknown) => ({ error: !!error, tocadas: data?.length ?? 0 });
  return {
    insertarRecibo: async () => {
      const { error } = await admin.from('recibos').insert({
        id: rid, studio_id: A.studioId, socio_id: f.socioId, suscripcion_id: null, concepto: 'Penalización — no-show',
        importe: IMPORTE, estado: 'PENDIENTE', fecha_vencimiento: hoy(), proximo_reintento: null,
      });
      return error ? { code: error.code } : null;
    },
    enlazarRecibo: async (e) => {
      await en('antesDeEnlazar');
      const { data, error } = await admin.from('penalizaciones').update({ recibo_id: rid, estado: e.estado })
        .eq('id', f.penId).in('estado', [...e.desde]).select('id');
      return tocadas(data, error);
    },
    leerPunteroRecibo: async () => {
      const { data, error } = await admin.from('penalizaciones').select('recibo_id').eq('id', f.penId).maybeSingle();
      return error ? { ok: false } : { ok: true, reciboId: (data?.recibo_id as string | null | undefined) ?? null };
    },
    borrarRecibo: async () => {
      await admin.from('recibos').delete().eq('id', rid).eq('estado', 'PENDIENTE').is('proximo_reintento', null);
    },
    desarmarRecibo: async () => {
      const { data, error } = await admin.from('recibos').update({ proximo_reintento: null }).eq('id', rid).eq('estado', 'PENDIENTE').select('id');
      return tocadas(data, error);
    },
    armarRecibo: async () => {
      await en('antesDeArmar');
      const { data, error } = await admin.from('recibos').update({ proximo_reintento: new Date().toISOString() })
        .eq('id', rid).eq('estado', 'PENDIENTE').is('proximo_reintento', null).select('id');
      return tocadas(data, error);
    },
    leerArmadoRecibo: async () => {
      const { data, error } = await admin.from('recibos').select('estado, proximo_reintento').eq('id', rid).maybeSingle();
      return error ? { ok: false } : { ok: true, estado: (data?.estado as string | undefined) ?? null, armado: !!data?.proximo_reintento };
    },
    devolverPenalizacion: async (e) => {
      const { data, error } = await admin.from('penalizaciones').update({ estado: e.estado }).eq('id', f.penId).in('estado', [...e.desde]).select('id');
      return tocadas(data, error);
    },
    cobrar: async () => {
      await en('dentroDeCobrar');
      // Sin Stripe: el mismo guardia que `cobrarReciboOffSession` (solo un recibo PENDIENTE se cobra) y un contador de cargos.
      const { data } = await admin.from('recibos').update({ estado: 'COBRADO', fecha_cobro: hoy() }).eq('id', rid).eq('estado', 'PENDIENTE').select('id');
      if (!data?.length) return { ok: false, errorCode: 'NO_PENDIENTE', error: 'no pendiente' };
      cuenta.cargos++;
      return { ok: true, status: 'succeeded' };
    },
    leerRecibo: async () => {
      const { data, error } = await admin.from('recibos').select('estado').eq('id', rid).maybeSingle();
      return error ? { ok: false } : { ok: true, estado: (data?.estado as string | undefined) ?? null };
    },
    cerrarPenalizacion: async (e) => {
      const { data, error } = await admin.from('penalizaciones').update({ estado: e.estado, procesada_en: new Date().toISOString() })
        .eq('id', f.penId).in('estado', [...e.desde]).select('id');
      return tocadas(data, error);
    },
    leerEstadoPenalizacion: async () => {
      const { data } = await admin.from('penalizaciones').select('estado').eq('id', f.penId).maybeSingle();
      return (data?.estado as string | undefined) ?? null;
    },
    notificarPago: async () => { /* el aviso al cliente no es lo que se prueba */ },
    alertar: () => { /* sin Sentry */ },
  };
}

const penalizacion = async (penId: string) =>
  (await admin.from('penalizaciones').select('estado, recibo_id').eq('id', penId).single()).data as { estado: string; recibo_id: string | null };
const recibo = async (id: string) =>
  (await admin.from('recibos').select('estado, proximo_reintento').eq('id', id).maybeSingle()).data as { estado: string; proximo_reintento: string | null } | null;
const reserva = async (id: string) =>
  (await admin.from('reservas').select('estado, check_in_en').eq('id', id).single()).data as { estado: string; check_in_en: string | null };

before(async () => {
  lista = await import('../../app/api/gestion/lista/route.ts');
  A = await crearStudioConPropietaria(admin);
  recepcion = await crearInstructora(admin, A.studioId, 'RECEPCION');
  clase = await crearSesion(admin, A.studioId, {});
  const { error } = await admin.from('studios').update({ penalizacion_aplica_no_show: true, penalizacion_importe_eur: IMPORTE }).eq('id', A.studioId);
  assert.equal(error, null, error?.message);
  token = (await recepcion.comoInstructora.auth.getSession()).data.session!.access_token;
});

after(async () => {
  await limpiarFixtures(admin, [A].filter(Boolean));
  if (recepcion) await admin.auth.admin.deleteUser(recepcion.authUserId).catch(() => {});
});

test('antes de enlazar el recibo: la corrección anula la penalización y no hay cargo ni recibo', async () => {
  const f = await faltaConPenalizacion();
  const cuenta = { cargos: 0 };
  let corregida: Awaited<ReturnType<typeof ha>> | null = null;
  const r = await crearReciboYCobrar(
    ioReal(f, cuenta, { punto: 'antesDeEnlazar', hacer: async () => { corregida = await ha(f.reservaId); } }),
    { reciboId: f.reciboId, automatico: true },
  );
  assert.equal(corregida!.status, 200);
  assert.equal(r.paso, 'YA_NO_DETECTADA');
  assert.equal(cuenta.cargos, 0, 'no se cobra');
  assert.equal(await recibo(f.reciboId), null, 'el recibo creado en esta pasada se borra');
  assert.equal((await penalizacion(f.penId)).estado, 'OMITIDA_REVERTIDA');
  assert.equal((await reserva(f.reservaId)).estado, 'ASISTIDA');
});

for (const punto of ['antesDeArmar', 'dentroDeCobrar'] as const) {
  test(`cobro automático ya iniciado (${punto}): el cobro sigue, la asistencia se corrige y la corrección avisa del recibo`, async () => {
    const f = await faltaConPenalizacion();
    const cuenta = { cargos: 0 };
    let corregida: Awaited<ReturnType<typeof ha>> | null = null;
    const r = await crearReciboYCobrar(
      ioReal(f, cuenta, { punto, hacer: async () => { corregida = await ha(f.reservaId); } }),
      { reciboId: f.reciboId, automatico: true },
    );
    assert.equal(r.paso, 'COBRO');
    // Caso exacto que queda: con el cobro ya decidido (RECIBO_CREADO) el trigger no revierte y el cargo entra una sola vez.
    assert.equal(cuenta.cargos, 1, 'un solo cargo');
    assert.equal((await penalizacion(f.penId)).estado, 'COBRADA');
    assert.equal((await recibo(f.reciboId))?.estado, 'COBRADO');
    // La corrección sí se hizo, y avisa a recepción de que hay un recibo para conciliar.
    assert.equal(corregida!.status, 200);
    assert.equal(corregida!.cuerpo.cambio, true);
    assert.match(corregida!.cuerpo.aviso ?? '', /recibo/i);
    const rv = await reserva(f.reservaId);
    assert.equal(rv.estado, 'ASISTIDA');
    assert.ok(rv.check_in_en);
  });
}

test('cobro manual (PENDIENTE_APROBACION): la corrección la anula, el recibo no se arma y nada lo cobra', async () => {
  const f = await faltaConPenalizacion();
  const cuenta = { cargos: 0 };
  const r = await crearReciboYCobrar(ioReal(f, cuenta), { reciboId: f.reciboId, automatico: false });
  assert.equal(r.paso, 'ESPERA_APROBACION');
  assert.equal((await penalizacion(f.penId)).estado, 'PENDIENTE_APROBACION');

  const corregida = await ha(f.reservaId);
  assert.equal(corregida.status, 200);
  assert.equal((await penalizacion(f.penId)).estado, 'OMITIDA_REVERTIDA');
  const rec = await recibo(f.reciboId);
  assert.equal(rec?.estado, 'PENDIENTE');
  assert.equal(rec?.proximo_reintento, null, 'sin armar: el dunning no lo cobra');
  assert.equal(cuenta.cargos, 0);
  assert.equal((await reserva(f.reservaId)).estado, 'ASISTIDA');
});
