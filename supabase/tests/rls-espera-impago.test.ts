// Lista de espera y «bloquear reservas con impago»: quien no puede reservar por un recibo fallido o devuelto
// tampoco entra desde la espera (directa ni con oferta). Un recibo pendiente sí deja. Estudio y datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-imp-${process.pid}-${Date.now()}-${n++}`;

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

type Escenario = Awaited<ReturnType<typeof montar>>;

async function montar(studioId: string, bloquear: boolean) {
  const { error } = await admin.from('studios').update({ bloquear_reserva_impago: bloquear, reserva_exigir_plan: false }).eq('id', studioId);
  assert.ok(!error, `estudio: ${error?.message}`);
  const tipo = id('tc');
  const sesion = id('ses');
  await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Ficticia' });
  const inicio = new Date(Date.now() + 3 * 24 * 3_600_000);
  await meter('sesiones', { id: sesion, studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 1,
    inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
  const clienta = async (recibo?: 'PENDIENTE' | 'FALLIDO' | 'DEVUELTO') => {
    const socio = await crearSocia(admin, studioId);
    if (recibo) await deber(socio, recibo);
    return socio;
  };
  const deber = (socio: string, estado: string) => meter('recibos', { id: id('rec'), studio_id: studioId, socio_id: socio,
    concepto: 'Cuota ficticia', importe: 50, estado, fecha_vencimiento: '2027-01-01' });
  const apuntar = async (socio: string, estado: 'CONFIRMADA' | 'LISTA_ESPERA', posicion: number | null = null) => {
    const reserva = id('res');
    await meter('reservas', { id: reserva, studio_id: studioId, sesion_id: sesion, socio_id: socio, estado, posicion_espera: posicion });
    return reserva;
  };
  const de = async (reserva: string) => {
    const { data } = await admin.from('reservas').select('estado, oferta_expira_en, posicion_espera').eq('id', reserva).single();
    return data as { estado: string; oferta_expira_en: string | null; posicion_espera: number | null };
  };
  const promocionar = async (plazo: number) => {
    const { error: e } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: studioId, p_sesion_id: sesion, p_plazo_minutos: plazo });
    assert.ok(!e, e?.message);
  };
  return { studioId, sesion, clienta, deber, apuntar, de, promocionar };
}

async function con(bloquear: boolean, prueba: (e: Escenario) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(await montar(studio.studioId, bloquear));
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

for (const estado of ['FALLIDO', 'DEVUELTO'] as const) {
  test(`promoción directa: con un recibo ${estado} no entra desde la espera y sube la siguiente`, async () => {
    await con(true, async e => {
      const debe = await e.apuntar(await e.clienta(estado), 'LISTA_ESPERA', 1);
      const siguiente = await e.apuntar(await e.clienta(), 'LISTA_ESPERA', 2);
      await e.promocionar(0);
      assert.equal((await e.de(debe)).estado, 'LISTA_ESPERA');
      assert.equal((await e.de(siguiente)).estado, 'CONFIRMADA');
      assert.equal((await e.de(debe)).posicion_espera, 1, 'conserva su sitio');
    });
  });
}

test('con oferta: a quien tiene un recibo fallido no se le ofrece la plaza', async () => {
  await con(true, async e => {
    const debe = await e.apuntar(await e.clienta('FALLIDO'), 'LISTA_ESPERA', 1);
    const siguiente = await e.apuntar(await e.clienta(), 'LISTA_ESPERA', 2);
    await e.promocionar(60);
    assert.equal((await e.de(debe)).oferta_expira_en, null);
    assert.ok((await e.de(siguiente)).oferta_expira_en);
  });
});

test('oferta ya hecha y recibo fallido después: no se puede aceptar y conserva su sitio', async () => {
  await con(true, async e => {
    const socio = await e.clienta();
    const reserva = await e.apuntar(socio, 'LISTA_ESPERA', 1);
    await e.promocionar(60);
    await e.deber(socio, 'FALLIDO');
    const { error } = await admin.rpc('aceptar_oferta_lista_espera', { p_studio_id: e.studioId, p_reserva_id: reserva, p_socio_id: socio });
    assert.match(error?.message ?? '', /RESERVA_BLOQUEADA_IMPAGO/);
    const queda = await e.de(reserva);
    assert.equal(queda.estado, 'LISTA_ESPERA');
    assert.ok(queda.oferta_expira_en);
  });
});

test('al cancelar otra clienta, quien tiene el recibo fallido tampoco sube', async () => {
  await con(true, async e => {
    const titular = await e.clienta();
    const suya = await e.apuntar(titular, 'CONFIRMADA');
    const debe = await e.apuntar(await e.clienta('FALLIDO'), 'LISTA_ESPERA', 1);
    const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: e.studioId, p_reserva_id: suya, p_socio_id: titular, p_omitir_penalizacion: true });
    assert.ok(!error, error?.message);
    assert.equal((await e.de(debe)).estado, 'LISTA_ESPERA');
  });
});

test('un recibo pendiente no impide entrar', async () => {
  await con(true, async e => {
    const reserva = await e.apuntar(await e.clienta('PENDIENTE'), 'LISTA_ESPERA', 1);
    await e.promocionar(0);
    assert.equal((await e.de(reserva)).estado, 'CONFIRMADA');
  });
});

test('sin el bloqueo encendido, el recibo fallido no cambia nada', async () => {
  await con(false, async e => {
    const reserva = await e.apuntar(await e.clienta('FALLIDO'), 'LISTA_ESPERA', 1);
    await e.promocionar(0);
    assert.equal((await e.de(reserva)).estado, 'CONFIRMADA');
  });
});

const aceptar = (e: Escenario, reserva: string, socio: string) =>
  admin.rpc('aceptar_oferta_lista_espera', { p_studio_id: e.studioId, p_reserva_id: reserva, p_socio_id: socio });

for (const [bloquear, recibo] of [[true, 'PENDIENTE'], [false, 'FALLIDO'], [false, 'DEVUELTO']] as const) {
  test(`aceptar la oferta: con bloqueo ${bloquear ? 'encendido' : 'apagado'} y recibo ${recibo} entra`, async () => {
    await con(bloquear, async e => {
      const socio = await e.clienta();
      const reserva = await e.apuntar(socio, 'LISTA_ESPERA', 1);
      await e.promocionar(60);
      await e.deber(socio, recibo);
      const { error } = await aceptar(e, reserva, socio);
      assert.ok(!error, error?.message);
      assert.equal((await e.de(reserva)).estado, 'CONFIRMADA');
    });
  });
}

test('oferta rechazada por un recibo devuelto: al saldarlo, la misma oferta se puede aceptar', async () => {
  await con(true, async e => {
    const socio = await e.clienta();
    const reserva = await e.apuntar(socio, 'LISTA_ESPERA', 1);
    await e.promocionar(60);
    await e.deber(socio, 'DEVUELTO');
    assert.match((await aceptar(e, reserva, socio)).error?.message ?? '', /RESERVA_BLOQUEADA_IMPAGO/);
    assert.equal((await e.de(reserva)).posicion_espera, 1);
    const { error: pago } = await admin.from('recibos').update({ estado: 'COBRADO' }).eq('studio_id', e.studioId).eq('socio_id', socio);
    assert.ok(!pago, pago?.message);
    const { error } = await aceptar(e, reserva, socio);
    assert.ok(!error, error?.message);
    assert.equal((await e.de(reserva)).estado, 'CONFIRMADA');
  });
});

test('dos repasos a la vez por una plaza: entra una sola y quien debe sigue en su sitio', async () => {
  await con(true, async e => {
    const debe = await e.apuntar(await e.clienta('FALLIDO'), 'LISTA_ESPERA', 1);
    const resto = [await e.apuntar(await e.clienta(), 'LISTA_ESPERA', 2), await e.apuntar(await e.clienta(), 'LISTA_ESPERA', 3)];
    await Promise.all([e.promocionar(0), e.promocionar(0), e.promocionar(0)]);
    const estados = await Promise.all(resto.map(async r => (await e.de(r)).estado));
    assert.deepEqual(estados, ['CONFIRMADA', 'LISTA_ESPERA']);
    assert.equal((await e.de(debe)).estado, 'LISTA_ESPERA');
  });
});
