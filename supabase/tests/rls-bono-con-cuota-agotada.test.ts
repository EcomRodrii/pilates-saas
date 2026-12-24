// El tope de una cuota limita esa cuota, no un bono comprado aparte; y una cuota con baja programada solo paga clases
// hasta su último día (migración 20261223110000). Contra una base de datos real.
//
// Enero de 2028: ninguna clase cae en el pasado y las semanas quedan fijas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal,
} from '../../lib/db/rls-test-helpers.ts';
import { comprobarPlazaAntesDeCobrar, previsualizarReservaPublica, soltarReservasTrasBaja } from '../../lib/db/supabase-data-admin.ts';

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

// Antes de cobrar la clase se preguntaba como si no fuera a comprar nada: con la cuota de baja salía `sin-plan` y no
// se podía pagar.
test('baja programada: la clase posterior se puede comprar, con el resto de comprobaciones intactas', async () => {
  await conEstudio(async c => {
    await c.cuota({}, { fecha_fin: '2028-01-15', baja_al_vencer: true });
    const despues = await c.clase(17);
    const antesDeCobrar = (sesionId: string, conCompra = true) => comprobarPlazaAntesDeCobrar(admin, {
      studioId: c.studioId, sesionId, socioId: c.socio, email: null, spotId: null, conCompra,
    });
    assert.deepEqual(await antesDeCobrar(despues), { ok: true });
    // Sin comprar, la regla no cambia: esa clase no la paga la cuota.
    assert.match((await c.reservar(despues)).error ?? 'entró', /SIN_ENTITLEMENT/);
    // Algo que no dará saldo (un plan sin sesiones) no abre el cobro.
    assert.equal((await antesDeCobrar(despues, false)).ok, false);
    // Llena: sigue sin cobrarse.
    const llena = await c.clase(18, 1);
    const otra = await crearSocia(admin, c.studioId);
    await c.bono(1, otra);
    assert.equal((await c.reservar(llena, otra)).error, null);
    const r = await antesDeCobrar(llena);
    assert.equal(!r.ok && r.codigo, 'llena-con-espera');
    // Y lo comprado paga la reserva.
    const comprada = await c.bono(1);
    assert.equal((await c.reservar(despues)).error, null);
    assert.equal(await c.saldo(comprada), 0);
    // Con el bono ya gastado, no se le vuelve a cobrar la plaza que ya tiene.
    const repetida = await antesDeCobrar(despues);
    assert.equal(!repetida.ok && repetida.codigo, 'ya-reservada');
  });
});

// Límite conocido: el tope de la cuota se mira aunque la clase ya no la pague ella.
test('baja programada: con el tope del mes agotado, la clase posterior de ese mes no se vende; la del siguiente, sí', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_mensual: 1 }, { fecha_fin: '2028-01-15', baja_al_vencer: true });
    assert.equal((await c.reservar(await c.clase(4))).error, null);
    const antesDeCobrar = async (sesionId: string) => comprobarPlazaAntesDeCobrar(admin, {
      studioId: c.studioId, sesionId, socioId: c.socio, email: null, spotId: null, conCompra: true,
    });
    const mismoMes = await antesDeCobrar(await c.clase(17));
    assert.equal(!mismoMes.ok && mismoMes.codigo, 'limite-mensual');
    assert.deepEqual(await antesDeCobrar(await c.clase(40)), { ok: true });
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

test('ficha de quien ya está en espera con la cuota agotada: lo dice, y no escribe nada', async () => {
  await conEstudio(async c => {
    await c.cuota({ limite_mensual: 1 });
    const gastada = await c.clase(4);
    await c.reservar(gastada);
    const otra = await crearSocia(admin, c.studioId);
    await c.bono(1, otra);
    const llena = await c.clase(11, 1);
    await c.reservar(llena, otra);
    assert.equal((await c.reservar(llena)).estado, 'LISTA_ESPERA');
    const ver = (sesionId: string) => previsualizarReservaPublica(admin, { studioId: c.studioId, socioId: c.socio, sesionId });
    const filas = async () => (await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('studio_id', c.studioId)).count;
    const antes = await filas();
    assert.deepEqual(await ver(llena), {
      puede: true, estado: 'LISTA_ESPERA', paga: { origen: 'ninguno' },
      avisoEspera: 'Tu cuota no tiene clases disponibles para esta: si se libera una plaza, no se te asignará.',
    });
    // Con la plaza ya suya, como hasta ahora.
    assert.deepEqual(await ver(gastada), { puede: true, estado: 'CONFIRMADA', paga: { origen: 'ninguno' } });
    assert.equal(await filas(), antes);
    // Con la plaza ya ofrecida (el cupo se le agotó después), no se le habla de «si se libera».
    await admin.from('reservas').update({ oferta_expira_en: new Date(Date.now() + 3_600_000).toISOString() })
      .eq('studio_id', c.studioId).eq('sesion_id', llena).eq('socio_id', c.socio);
    assert.equal((await ver(llena) as { avisoEspera?: string }).avisoEspera,
      'Tienes una plaza ofrecida: al aceptarla se comprobará si tu cuota o tu bono la cubren.');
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

const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

async function darDeBaja(cuota: string) {
  const { error } = await admin.from('suscripciones')
    .update({ estado: 'CANCELADA', baja_al_vencer: true, fecha_fin: hoyMadrid() }).eq('id', cuota);
  assert.ok(!error, error?.message);
}

const estadoDe = async (reservaId: string) =>
  (await admin.from('reservas').select('estado, cancelada_tardia, oferta_expira_en').eq('id', reservaId).single()).data as
    { estado: string; cancelada_tardia: boolean | null; oferta_expira_en: string | null };

test('entre la lista y la cancelación vuelve a haber cuota: no se cancela, ni con la reactivación a medio confirmar', async () => {
  await conEstudio(async c => {
    const cuota = await c.cuota();
    const reserva = await c.reservar(await c.clase(11));
    await darDeBaja(cuota);
    const { data: lista } = await admin.rpc('reservas_sin_cuota_tras_baja', { p_studio_id: c.studioId });
    assert.equal((lista as unknown[]).length, 1);

    const sql = sqlLocal();
    try {
      let cancelacion: PromiseLike<{ data: unknown; error: unknown }> | null = null;
      await sql.begin(async tx => {
        await tx`update suscripciones set estado = 'ACTIVA', baja_al_vencer = false, fecha_fin = null where id = ${cuota}`;
        cancelacion = admin.rpc('cancelar_reserva_tras_baja', { p_studio_id: c.studioId, p_reserva_id: reserva.id }).then(r => r);
        await new Promise(r => setTimeout(r, 500));
      });
      const r = await cancelacion!;
      assert.equal(r.error, null);
      assert.equal(r.data, null);
    } finally {
      await sql.end();
    }
    assert.equal((await estadoDe(reserva.id)).estado, 'CONFIRMADA');
  });
});

test('barrido completo de la app: libera la plaza, sube la lista de espera, sin penalización ni saldo, y no repite', async () => {
  await conEstudio(async c => {
    const cuota = await c.cuota();
    const sesion = await c.clase(11, 1);
    const reserva = await c.reservar(sesion);
    const conBono = await c.reservar(await c.clase(4));
    const bonoSuyo = await c.bono(3);
    await admin.from('reservas').update({ bono_suscripcion_id: bonoSuyo }).eq('id', conBono.id);
    const otra = await crearSocia(admin, c.studioId);
    const bonoDeOtra = await c.bono(2, otra);
    const enEspera = await c.reservar(sesion, otra);
    assert.equal(enEspera.estado, 'LISTA_ESPERA');
    await darDeBaja(cuota);

    const primera = await soltarReservasTrasBaja(admin, { studioId: c.studioId });
    assert.deepEqual(primera, { canceladas: [reserva.id], fallidas: 0 });
    const soltada = await estadoDe(reserva.id);
    assert.equal(soltada.estado, 'CANCELADA');
    assert.equal(soltada.cancelada_tardia, false);
    assert.equal((await estadoDe(conBono.id)).estado, 'CONFIRMADA');
    assert.equal(await c.saldo(bonoSuyo), 3);
    const subida = await estadoDe(enEspera.id);
    assert.ok(subida.estado === 'CONFIRMADA' || subida.oferta_expira_en, 'sube o recibe la oferta');
    if (subida.estado === 'CONFIRMADA') assert.equal(await c.saldo(bonoDeOtra), 1);
    const contar = async (tabla: string) =>
      (await admin.from(tabla).select('*', { count: 'exact', head: true }).eq('studio_id', c.studioId)).count;
    assert.equal(await contar('penalizaciones'), 0);
    assert.equal(await contar('recuperaciones'), 0);
    const avisos = await contar('notification');

    assert.deepEqual(await soltarReservasTrasBaja(admin, { studioId: c.studioId }), { canceladas: [], fallidas: 0 });
    assert.equal(await contar('notification'), avisos);
  });
});
