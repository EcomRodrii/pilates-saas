// «Vino» marcado antes de que empiece la clase: saldo, plaza y carrera con el mínimo de asistentes. Datos ficticios, contra el Supabase LOCAL.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let datos: typeof import('../../lib/db/supabase-data-admin.ts');
let A: StudioFixture;
let n = 0;
const id = (p: string) => `${p}-vino-${randomUUID().slice(0, 8)}-${n++}`;
const sinError = (r: { error: { message: string } | null }, que: string) => assert.equal(r.error, null, `${que}: ${r.error?.message}`);

/** Una clase que empieza en 30 minutos: la lista ya está abierta. */
async function clase(aforo = 8) {
  const ses = id('ses'), inicio = new Date(Date.now() + 30 * 60_000);
  sinError(await admin.from('sesiones').insert({
    id: ses, studio_id: A.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: aforo, cancelada: false,
  }), 'sesión');
  return ses;
}
async function bono(socio: string, saldo: number) {
  const plan = id('plan'), sus = id('sus');
  sinError(await admin.from('planes_tarifa').insert({ id: plan, studio_id: A.studioId, nombre: 'Bono', precio: 10, tipo: 'BONO', sesiones: 10 }), 'plan');
  sinError(await admin.from('suscripciones').insert({
    id: sus, studio_id: A.studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: saldo,
  }), 'bono');
  return sus;
}
async function apuntada(ses: string, saldo = 4) {
  const socio = await crearSocia(admin, A.studioId), sus = await bono(socio, saldo), res = id('res');
  sinError(await admin.from('reservas').insert({ id: res, studio_id: A.studioId, sesion_id: ses, socio_id: socio, estado: 'CONFIRMADA', bono_consumo_rastreado: true }), 'reserva');
  const c = await admin.rpc('consumir_bono_interno', { p_reserva_id: res, p_suscripcion_id: sus, p_studio_id: A.studioId });
  assert.equal((c.data as { resultado: string }[])[0].resultado, 'CONSUMIDA');
  return { socio, sus, res };
}
const saldo = async (sus: string) => ((await admin.from('suscripciones').select('sesiones_restantes').eq('id', sus).single()).data as { sesiones_restantes: number }).sesiones_restantes;
const estado = async (res: string) => ((await admin.from('reservas').select('estado').eq('id', res).single()).data as { estado: string }).estado;
const cancelada = async (ses: string) => ((await admin.from('sesiones').select('cancelada').eq('id', ses).single()).data as { cancelada: boolean }).cancelada;
const vino = (res: string) => datos.checkinPublico({ studioId: A.studioId, reservaId: res });
const pide = (ses: string, socio: string, espera: boolean) => admin.rpc('reservar_plaza', {
  p_studio_id: A.studioId, p_sesion_id: ses, p_socio_id: socio, p_reserva_id: id('res'), p_permite_lista_espera: espera, p_requiere_aprobacion: false, p_exigir_entitlement: false,
});

before(async () => {
  datos = await import('../../lib/db/supabase-data-admin.ts');
  A = await crearStudioConPropietaria(admin);
});
after(async () => { await limpiarFixtures(admin, [A].filter(Boolean)); });

test('S1 · marcar «Vino» y deshacerlo no mueve el saldo', async () => {
  const x = await apuntada(await clase());
  assert.equal(await saldo(x.sus), 3);
  assert.ok('ok' in await vino(x.res));
  assert.equal(await estado(x.res), 'ASISTIDA');
  assert.equal(await saldo(x.sus), 3, 'la sesión ya se gastó al reservar');
  sinError(await admin.from('reservas').update({ estado: 'CONFIRMADA', check_in_en: null }).eq('id', x.res), 'deshacer');
  assert.equal(await saldo(x.sus), 3);
});

test('S2 · con «Vino» la plaza sigue ocupada: la siguiente va a la espera o no entra', async () => {
  const ses = await clase(2), a = await apuntada(ses);
  await apuntada(ses);
  await vino(a.res);
  const otra = await pide(ses, await crearSocia(admin, A.studioId), true);
  sinError(otra, 'pedir con espera');
  assert.equal((otra.data as { estado: string }[])[0].estado, 'LISTA_ESPERA');
  assert.ok((await pide(ses, await crearSocia(admin, A.studioId), false)).error, 'sin lista de espera se rechaza');
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', ses).in('estado', ['CONFIRMADA', 'ASISTIDA']);
  assert.equal(count, 2);
});

test('S3 · con «Vino» no puede reservar dos veces la misma clase, ni pierde otra sesión', async () => {
  const ses = await clase(), x = await apuntada(ses);
  await vino(x.res);
  assert.match((await pide(ses, x.socio, true)).error?.message ?? '', /YA_RESERVADA/);
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', ses).eq('socio_id', x.socio);
  assert.equal(count, 1);
  assert.equal(await saldo(x.sus), 3);
});

/** Lo que no puede pasar nunca: clase cancelada, ella «asistida» y la sesión gastada. */
async function coherente(ses: string, x: { res: string; sus: string }, cuando: string) {
  const [c, e, s] = [await cancelada(ses), await estado(x.res), await saldo(x.sus)];
  if (!c) assert.ok(e !== 'CANCELADA' && s === 3, `${cuando}: clase viva, reserva ${e}, saldo ${s}`);
  else assert.ok(e === 'CANCELADA' && s === 4, `${cuando}: clase cancelada, reserva ${e}, saldo ${s} (se queda fuera con la sesión gastada)`);
}

test('C1 · «Vino» entra con la clase ya marcada como cancelada y las reservas aún vivas', async () => {
  const ses = await clase(), x = await apuntada(ses);
  sinError(await admin.from('sesiones').update({ cancelada: true, cancelada_motivo: 'minimo_no_alcanzado' }).eq('id', ses), 'marca');
  await vino(x.res);
  await datos.cancelarSesionPorMinimoNoAlcanzado({ studioId: A.studioId, sesionId: ses });
  await coherente(ses, x, 'forzada');
});

test('C2 · «Vino» y la cancelación por mínimo a la vez, 20 veces', async () => {
  for (let i = 0; i < 20; i++) {
    const ses = await clase(), x = await apuntada(ses);
    await Promise.all([
      datos.cancelarSesionPorMinimoNoAlcanzado({ studioId: A.studioId, sesionId: ses }),
      new Promise((r) => setTimeout(r, i * 3)).then(() => vino(x.res)),
    ]);
    await coherente(ses, x, `vuelta ${i}`);
  }
});
