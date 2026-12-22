// Una reserva activa no entra en una clase futura cancelada, ni por INSERT ni por un UPDATE que la reactive (migr 20261222150000), contra el Supabase LOCAL.
//
//   · `reservar_plaza` (el camino de la alumna, el mostrador y el pago tardío) rechaza con SESION_CANCELADA una clase cancelada.
//   · Una inserción directa de una reserva activa en una clase futura cancelada también se rechaza; una clase viva, no.
//   · Lo histórico no se toca: estados que no ocupan plaza (ASISTIDA, CANCELADA…) y clases ya dadas siguen entrando.
//   · Carrera real: con la cancelación sin confirmar, la reserva ESPERA; al confirmarse, se rechaza. Y a la inversa, una
//     reserva ya insertada (sin confirmar) hace esperar a la cancelación, que la verá y la cancelará con su derecho.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
let A: StudioFixture;
let socia: string;
let n = 0;
const id = (p: string) => `${p}-rcc-${randomUUID().slice(0, 8)}-${n++}`;

async function clase(dias: number, cancelada: boolean) {
  const sid = id('ses');
  const inicio = new Date(Date.now() + dias * 86_400_000);
  const { error } = await admin.from('sesiones').insert({
    id: sid, studio_id: A.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_000_000).toISOString(),
    aforo_maximo: 8, cancelada,
  });
  assert.equal(error, null, error?.message);
  return sid;
}
const reservar = (sesionId: string, estado: string) => admin.from('reservas').insert({
  id: id('res'), studio_id: A.studioId, sesion_id: sesionId, socio_id: socia, estado,
});

before(async () => {
  A = await crearStudioConPropietaria(admin);
  socia = await crearSocia(admin, A.studioId);
});
after(async () => {
  await limpiarFixtures(admin, [A].filter(Boolean));
  await sql.end();
});

test('una reserva activa no entra en una clase futura cancelada; en una viva sí', async () => {
  const cancelada = await clase(5, true);
  for (const estado of ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']) {
    const { error } = await reservar(cancelada, estado);
    assert.match(error?.message ?? '', /SESION_CANCELADA/, estado);
  }
  const viva = await clase(5, false);
  assert.equal((await reservar(viva, 'CONFIRMADA')).error, null);
});

test('reservar_plaza rechaza una clase cancelada con SESION_CANCELADA y no crea nada', async () => {
  const ses = await clase(6, true);
  const { error } = await admin.rpc('reservar_plaza', {
    p_studio_id: A.studioId, p_sesion_id: ses, p_socio_id: socia, p_reserva_id: id('res'),
    p_permite_lista_espera: true, p_requiere_aprobacion: false, p_exigir_entitlement: false,
  });
  assert.match(error?.message ?? '', /SESION_CANCELADA/);
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', ses);
  assert.equal(count, 0);
});

test('lo histórico no se toca: estados que no ocupan plaza y clases ya dadas siguen entrando', async () => {
  const futuraCancelada = await clase(7, true);
  for (const estado of ['CANCELADA', 'ASISTIDA', 'NO_ASISTIO']) {
    assert.equal((await reservar(futuraCancelada, estado)).error, null, estado);
  }
  const pasadaCancelada = await clase(-3, true);
  assert.equal((await reservar(pasadaCancelada, 'CONFIRMADA')).error, null, 'una clase ya dada no la toca');
});

test('carrera: la reserva espera a la cancelación sin confirmar y se rechaza al confirmarse', async () => {
  const ses = await clase(8, false);
  let rechazo = '';
  let resuelto = false;
  await sql.begin(async (tx) => {
    await tx`update sesiones set cancelada = true where id = ${ses}`;
    void Promise.resolve(reservar(ses, 'CONFIRMADA')).then((r) => { resuelto = true; rechazo = r.error?.message ?? ''; });
    await new Promise((ok) => setTimeout(ok, 700));
    assert.equal(resuelto, false, 'la reserva tenía que esperar al candado de la cancelación');
    // Al terminar la transacción (commit) se libera y la inserción ve la clase cancelada.
  });
  await new Promise((ok) => setTimeout(ok, 700));
  assert.equal(resuelto, true);
  assert.match(rechazo, /SESION_CANCELADA/);
});

test('carrera inversa: una reserva ya insertada (sin confirmar) hace esperar a la cancelación, que la ve', async () => {
  const ses = await clase(9, false);
  const reservaId = id('res');
  let cancelado = false;
  let pendienteCancelar: Promise<unknown> = Promise.resolve();
  await sql.begin(async (tx) => {
    await tx`insert into reservas (id, studio_id, sesion_id, socio_id, estado) values (${reservaId}, ${A.studioId}, ${ses}, ${socia}, 'CONFIRMADA')`;
    pendienteCancelar = Promise.resolve(admin.from('sesiones').update({ cancelada: true }).eq('id', ses)).then(() => { cancelado = true; });
    await new Promise((ok) => setTimeout(ok, 700));
    assert.equal(cancelado, false, 'la cancelación tenía que esperar a la reserva en curso');
  });
  await pendienteCancelar;
  // La cancelación ve la reserva: la RPC de cancelación la cancela con su derecho.
  const { data, error } = await admin.rpc('cancelar_reservas_de_sesion', { p_studio_id: A.studioId, p_sesion_id: ses, p_motivo: 'estudio_cancela_clase' });
  assert.equal(error, null, error?.message);
  assert.equal((data as unknown[]).length, 1);
});

test('un UPDATE que reactiva una reserva (asistida, no vino o cancelada → activa) en una clase futura cancelada se rechaza', async () => {
  const viva = await clase(10, false);
  const ids: string[] = [];
  for (const estado of ['ASISTIDA', 'NO_ASISTIO', 'CANCELADA']) {
    const rid = id('res');
    const { error } = await admin.from('reservas').insert({ id: rid, studio_id: A.studioId, sesion_id: viva, estado, socio_id: socia });
    assert.equal(error, null, error?.message);
    ids.push(rid);
  }
  // Con la clase viva, deshacer la asistencia sigue funcionando.
  assert.equal((await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', ids[0])).error, null);
  assert.equal((await admin.from('reservas').update({ estado: 'ASISTIDA' }).eq('id', ids[0])).error, null);
  await admin.from('sesiones').update({ cancelada: true }).eq('id', viva);
  for (const rid of ids) {
    const { error } = await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', rid);
    assert.match(error?.message ?? '', /SESION_CANCELADA/, rid);
  }
  // Y mover una reserva activa a una clase cancelada tampoco.
  const otraViva = await clase(11, false);
  const rid = id('res');
  assert.equal((await admin.from('reservas').insert({ id: rid, studio_id: A.studioId, sesion_id: otraViva, socio_id: socia, estado: 'CONFIRMADA' })).error, null);
  const { error } = await admin.from('reservas').update({ sesion_id: viva }).eq('id', rid);
  assert.match(error?.message ?? '', /SESION_CANCELADA/);
});

test('la lista de espera no se promueve en una clase cancelada y lo ya activo no se vigila', async () => {
  const ses = await clase(12, false);
  const espera = id('res');
  assert.equal((await admin.from('reservas').insert({ id: espera, studio_id: A.studioId, sesion_id: ses, socio_id: socia, estado: 'LISTA_ESPERA', posicion_espera: 1 })).error, null);
  await admin.from('sesiones').update({ cancelada: true }).eq('id', ses);
  const { data, error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: A.studioId, p_sesion_id: ses, p_plazo_minutos: 0 });
  assert.equal(error, null, error?.message);
  assert.equal(((data as { promovida_socio_id: string | null }[])[0]?.promovida_socio_id) ?? null, null, 'no se promueve nadie');
  const { data: fila } = await admin.from('reservas').select('estado').eq('id', espera).single();
  assert.equal((fila as { estado: string }).estado, 'LISTA_ESPERA');
  // Activa → activa en la misma clase no se vigila (la promoción ya serializa con la cancelación).
  assert.equal((await admin.from('reservas').update({ estado: 'CONFIRMADA' }).eq('id', espera)).error, null);
});
