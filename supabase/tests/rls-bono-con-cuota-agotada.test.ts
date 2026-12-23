// El tope de una cuota limita esa cuota, no un bono comprado aparte; y una cuota con baja programada solo paga clases
// hasta su último día (migración 20261223110000). Contra una base de datos real.
//
// Enero de 2028: ninguna clase cae en el pasado y las semanas quedan fijas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-bonoresp-${process.pid}-${Date.now()}-${contador++}`;
const hoy = () => new Date().toISOString().slice(0, 10);
const ENE = (dia: number) => new Date(Date.UTC(2028, 0, dia, 12, 0, 0));

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

async function conEstudio(prueba: (c: Awaited<ReturnType<typeof montar>>) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(await montar(studio.studioId));
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

async function montar(studioId: string) {
  const tipo = idUnico('tc');
  await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Reformer' });
  const socio = await crearSocia(admin, studioId);

  const suscripcion = async (plan: Record<string, unknown>, sus: Record<string, unknown>, quien = socio) => {
    const planId = idUnico('plan');
    await meter('planes_tarifa', { id: planId, studio_id: studioId, nombre: 'Plan', precio: 10, ...plan });
    const id = idUnico('sus');
    await meter('suscripciones', {
      id, studio_id: studioId, socio_id: quien, plan_id: planId, estado: 'ACTIVA', fecha_inicio: hoy(), ...sus,
    });
    return id;
  };

  return {
    studioId,
    socio,
    cuota: (plan: Record<string, unknown>, sus: Record<string, unknown> = {}) =>
      suscripcion({ tipo: 'MENSUAL', ...plan }, { sesiones_restantes: null, ...sus }),
    bono: (saldo: number, quien = socio) =>
      suscripcion({ tipo: 'BONO', sesiones: 10 }, { sesiones_restantes: saldo }, quien),
    async clase(dia: number, aforo = 10) {
      const id = idUnico('ses');
      await meter('sesiones', {
        id, studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: aforo,
        inicio: ENE(dia).toISOString(), fin: new Date(ENE(dia).getTime() + 50 * 60_000).toISOString(),
      });
      return id;
    },
    async reservar(sesionId: string, quien = socio) {
      const id = idUnico('res');
      const { data, error } = await admin.rpc('reservar_plaza', {
        p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: quien, p_reserva_id: id, p_spot_id: null,
      });
      const fila = (data as { estado: string; bono_resultado: string | null }[] | null)?.[0];
      return { id, error: error?.message ?? null, estado: fila?.estado, bono: fila?.bono_resultado };
    },
    async saldo(susId: string) {
      const { data } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', susId).single();
      return (data as { sesiones_restantes: number }).sesiones_restantes;
    },
    async cancelar(reservaId: string) {
      const { error } = await admin.rpc('cancelar_reserva_plaza', {
        p_studio_id: studioId, p_reserva_id: reservaId, p_socio_id: null, p_omitir_penalizacion: false,
      });
      assert.ok(!error, error?.message);
      // La devolución del bono es un segundo paso (lo da la app).
      const { error: e2 } = await admin.rpc('devolver_sesion_bono_por_reserva', { p_studio_id: studioId, p_reserva_id: reservaId });
      assert.ok(!e2, e2?.message);
    },
  };
}

test('mes agotado: paga el bono, se informa como descontado ahora, y sin saldo vuelve el rechazo', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_mensual: 1 });
    const bono = await c.bono(1);
    assert.equal((await c.reservar(await c.clase(4))).error, null);
    assert.equal(await c.saldo(bono), 1, 'mientras la cuota puede, el bono no se toca');
    const segunda = await c.reservar(await c.clase(11));
    assert.equal(segunda.error, null);
    assert.equal(segunda.bono, 'CONSUMIDA');
    assert.equal(await c.saldo(bono), 0);
    assert.match((await c.reservar(await c.clase(18))).error ?? 'entró', /LIMITE_MENSUAL/);
  });
});

test('con una clase suelta recién pagada se gasta esa, no un bono que ya tenía', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_mensual: 1 });
    const antiguo = await c.bono(3);
    await c.reservar(await c.clase(4));
    const comprada = await c.bono(1);
    const { error } = await admin.rpc('reservar_plaza', {
      p_studio_id: c.studioId, p_sesion_id: await c.clase(11), p_socio_id: c.socio, p_reserva_id: idUnico('res'),
      p_spot_id: null, p_consumir_suscripcion_id: comprada,
    });
    assert.ok(!error, error?.message);
    assert.equal(await c.saldo(comprada), 0);
    assert.equal(await c.saldo(antiguo), 3);
  });
});

test('semana agotada: primero la recuperación, después el bono', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_semanal: 1 });
    const bono = await c.bono(2);
    const rec = idUnico('rec');
    await meter('recuperaciones', { id: rec, studio_id: c.studioId, socio_id: c.socio, motivo: 'test', caduca_el: '2028-03-01' });
    assert.equal((await c.reservar(await c.clase(3))).error, null);
    assert.equal((await c.reservar(await c.clase(4))).error, null);
    assert.equal(await c.saldo(bono), 2, 'la recuperación paga antes que el bono');
    assert.equal((await c.reservar(await c.clase(5))).error, null);
    assert.equal(await c.saldo(bono), 1);
  });
});

test('cancelar a tiempo devuelve la sesión al bono, y lo pagado con bono no gasta cupo de la cuota', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_mensual: 1 });
    const bono = await c.bono(1);
    const primera = await c.reservar(await c.clase(4));
    const conBono = await c.reservar(await c.clase(11));
    await c.cancelar(conBono.id);
    assert.equal(await c.saldo(bono), 1);
    await c.cancelar(primera.id);
    // Si la clase que pagó el bono contara en la cuota, el tope de 1 al mes seguiría lleno al volver a reservar.
    const otra = await c.reservar(await c.clase(18));
    assert.equal(otra.error, null);
    assert.equal(await c.saldo(bono), 1, 'vuelve a pagar la cuota, no el bono');
  });
});

test('baja programada: hasta su último día paga la cuota; después, solo un bono', async () => {
  await conEstudio(async c => {
    await c.cuota({}, { fecha_fin: '2028-01-15', baja_al_vencer: true });
    assert.equal((await c.reservar(await c.clase(15))).error, null);
    assert.match((await c.reservar(await c.clase(17))).error ?? 'entró', /SIN_ENTITLEMENT/);
    const bono = await c.bono(1);
    assert.equal((await c.reservar(await c.clase(18))).error, null);
    assert.equal(await c.saldo(bono), 0);
  });
});

test('el máximo de clases por día del estudio sigue mandando aunque haya bono', async () => {
  await conEstudio(async c => {
    await admin.from('studios').update({ reserva_max_por_dia: 1 }).eq('id', c.studioId);
    await c.cuota({ limite_mensual: 1 });
    const bono = await c.bono(3);
    await c.reservar(await c.clase(4));
    const { error } = await admin.rpc('reservar_plaza_con_max_diario', {
      p_studio_id: c.studioId, p_sesion_id: await c.clase(4), p_socio_id: c.socio, p_reserva_id: idUnico('res'),
    });
    assert.match(error?.message ?? 'entró', /MAX_POR_DIA/);
    assert.equal(await c.saldo(bono), 3);
  });
});

test('lista de espera: al promocionar, una cuota agotada gasta el bono', async () => {
  await conEstudio(async c => {
    // Sin plazo para aceptar: al liberarse una plaza, la siguiente entra confirmada.
    await admin.from('studios').update({ lista_espera_plazo_aceptacion_minutos: 0 }).eq('id', c.studioId);
    await c.cuota({ limite_mensual: 1 });
    const bono = await c.bono(1);
    await c.reservar(await c.clase(4));
    const otra = await crearSocia(admin, c.studioId);
    await c.bono(1, otra);
    const llena = await c.clase(11, 1);
    const primera = await c.reservar(llena, otra);
    assert.equal((await c.reservar(llena)).estado, 'LISTA_ESPERA');
    assert.equal(await c.saldo(bono), 1, 'en espera no se gasta nada');
    await c.cancelar(primera.id);
    const { data } = await admin.from('reservas').select('estado, bono_suscripcion_id').eq('sesion_id', llena).eq('socio_id', c.socio).single();
    assert.deepEqual(data, { estado: 'CONFIRMADA', bono_suscripcion_id: bono });
    assert.equal(await c.saldo(bono), 0);
  });
});

test('cuota repartida: mover una reserva ya cobrada a un grupo agotado no la deja sin cobrar', async () => {
  await conEstudio(async c => {
    const clase1 = await c.clase(4);
    const { data } = await admin.from('sesiones').select('tipo_clase_id').eq('id', clase1).single();
    const reformer = (data as { tipo_clase_id: string }).tipo_clase_id;
    const suelo = idUnico('tc');
    await meter('tipos_clase', { id: suelo, studio_id: c.studioId, nombre: 'Suelo' });
    await c.cuota({ reparto_sesiones: [{ id: 'r', sesiones: 1, tipos: [reformer] }, { id: 's', sesiones: 1, tipos: [suelo] }] });
    await c.reservar(clase1);
    const deSuelo = await c.clase(5);
    await admin.from('sesiones').update({ tipo_clase_id: suelo }).eq('id', deSuelo);
    const movida = await c.reservar(deSuelo);
    assert.equal(movida.error, null);
    await c.bono(1);
    const { error } = await admin.from('reservas').update({ sesion_id: await c.clase(11) }).eq('id', movida.id);
    assert.match(error?.message ?? 'movida', /LIMITE_MENSUAL/);
  });
});

test('baja efectiva: se sueltan las reservas posteriores al último día, no las que pagó un bono', async () => {
  await conEstudio(async c => {
    const cuota = await c.cuota();
    const despues = await c.reservar(await c.clase(11));
    const conBono = await c.reservar(await c.clase(4));
    assert.equal(despues.error, null);
    const bono = await c.bono(1);
    await admin.from('reservas').update({ bono_suscripcion_id: bono }).eq('id', conBono.id);
    // Pidió la baja después de reservar, y ya se ha hecho efectiva.
    const { error } = await admin.from('suscripciones')
      .update({ estado: 'CANCELADA', baja_al_vencer: true, fecha_fin: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()) })
      .eq('id', cuota);
    assert.ok(!error, error?.message);
    const { data, error: e2 } = await admin.rpc('reservas_sin_cuota_tras_baja', { p_studio_id: c.studioId });
    assert.ok(!e2, e2?.message);
    assert.deepEqual((data as { reserva_id: string }[]).map(f => f.reserva_id), [despues.id]);
  });
});

test('recepción (sin exigir plan) no confirma contra una cuota de baja; con un bono sí, y lo gasta', async () => {
  await conEstudio(async c => {
    await c.cuota({}, { baja_al_vencer: true, fecha_fin: ENE(8).toISOString().slice(0, 10) });
    const mostrador = async (sesionId: string) => admin.rpc('reservar_plaza', {
      p_studio_id: c.studioId, p_sesion_id: sesionId, p_socio_id: c.socio, p_reserva_id: idUnico('res'),
      p_spot_id: null, p_saltar_gate_impago: true, p_exigir_entitlement: false,
    });
    assert.match((await mostrador(await c.clase(11))).error?.message ?? 'confirmada', /SIN_ENTITLEMENT/);
    assert.equal((await mostrador(await c.clase(4))).error, null);
    const bono = await c.bono(1);
    assert.equal((await mostrador(await c.clase(12))).error, null);
    assert.equal(await c.saldo(bono), 0);
  });
});
