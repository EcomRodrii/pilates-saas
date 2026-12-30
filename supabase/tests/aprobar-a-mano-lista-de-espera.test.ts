// Donde el estudio aprueba cada reserva a mano, nadie sube solo de la lista de espera (migr 20261230093000): la plaza la da el
// estudio con «Ofrecer plaza». Con el ajuste apagado, todo sigue igual; y lo que ya estaba en marcha —una oferta hecha, un
// pago recibido, una reserva pendiente— no se toca. Contra una base de datos real, con datos inventados.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal(), db = sqlLocal();
after(() => db.end());
let n = 0;
const id = (p: string) => `${p}-mano-${process.pid}-${Date.now()}-${n++}`;
const haceMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}
async function rpc<T = Record<string, unknown>>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  assert.ok(!error, `${fn}: ${error?.message}`);
  return (Array.isArray(data) ? data[0] : data) as T;
}

/** Una clase de una plaza, ocupada por `dentro`, y dos esperando: `una` llegó antes que `otra`. */
async function montar(studioId: string, o: { estudio: boolean; actividad?: boolean | null; plazo?: number; sinVenta?: boolean }) {
  const ajustar = async (campos: Record<string, unknown>) => {
    const { error } = await admin.from('studios').update(campos).eq('id', studioId);
    assert.ok(!error, error?.message);
  };
  // `sinVenta`: el estudio pide plan, pero su única tarifa está apagada. Sin nada a la venta, no se le pide a nadie.
  if (o.sinVenta) await meter('planes_tarifa', { id: id('plan'), studio_id: studioId, nombre: 'Suelta', precio: 20, tipo: 'PUNTUAL', sesiones: 1, activo: false });
  await ajustar({ requiere_aprobacion: o.estudio, reserva_exigir_plan: o.sinVenta ?? false, permite_lista_espera: true, lista_espera_plazo_aceptacion_minutos: o.plazo ?? 0 });
  const tipo = id('tc'), sesion = id('ses'), inicio = new Date(Date.now() + 3 * 86_400_000);
  await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Actividad', requiere_aprobacion: o.actividad ?? null });
  await meter('sesiones', { id: sesion, studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 1,
    inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
  const socias = { dentro: await crearSocia(admin, studioId), una: await crearSocia(admin, studioId), otra: await crearSocia(admin, studioId) };
  const r = { dentro: id('res'), una: id('res'), otra: id('res') };
  await meter('reservas', { id: r.dentro, studio_id: studioId, sesion_id: sesion, socio_id: socias.dentro, estado: 'CONFIRMADA', creado_en: haceMin(60) });
  await meter('reservas', { id: r.una, studio_id: studioId, sesion_id: sesion, socio_id: socias.una, estado: 'LISTA_ESPERA', posicion_espera: 1, creado_en: haceMin(10) });
  await meter('reservas', { id: r.otra, studio_id: studioId, sesion_id: sesion, socio_id: socias.otra, estado: 'LISTA_ESPERA', posicion_espera: 2, creado_en: haceMin(5) });
  return {
    studioId, sesion, tipo, socias, r, ajustar,
    /** Las reservas enteras, para comprobar que no se ha tocado nada. */
    foto: async (ids: string[]) => (await db`select to_jsonb(x) as fila from public.reservas x where x.id = any(${ids}::text[]) order by x.id`).map((f) => f.fila as Record<string, unknown>),
    estados: async () => {
      const { data, error } = await admin.from('reservas').select('id, estado, posicion_espera, oferta_expira_en').eq('sesion_id', sesion);
      assert.ok(!error, error?.message);
      return Object.fromEntries(Object.entries(r).map(([quien, reserva]) => {
        const f = data!.find((x) => x.id === reserva)!;
        return [quien, `${f.estado}:${f.posicion_espera ?? '-'}${f.oferta_expira_en ? ':oferta' : ''}`];
      }));
    },
    liberar: () => rpc<{ promovida_socio_id: string | null; oferta_socio_id: string | null }>('cancelar_reserva_plaza',
      { p_studio_id: studioId, p_reserva_id: r.dentro, p_socio_id: null, p_omitir_penalizacion: true }),
    /** Lo que hace «Ofrecer plaza». */
    ofrecer: (plazo = 0) => rpc<{ promovida_socio_id: string | null; oferta_socio_id: string | null }>('promocionar_siguiente_espera',
      { p_studio_id: studioId, p_sesion_id: sesion, p_plazo_minutos: plazo }),
    caducarOferta: async (reserva: string) => {
      const { error } = await admin.from('reservas').update({ oferta_expira_en: haceMin(1) }).eq('id', reserva);
      assert.ok(!error, error?.message);
      return rpc<{ cancelada: boolean; oferta_socio_id: string | null; promovida_socio_id: string | null }>('expirar_oferta_lista_espera', { p_studio_id: studioId, p_reserva_id: reserva });
    },
    aceptar: (reserva: string, socia: string) => rpc('aceptar_oferta_lista_espera', { p_studio_id: studioId, p_reserva_id: reserva, p_socio_id: socia }),
  };
}

async function con(o: Parameters<typeof montar>[1], prueba: (e: Awaited<ReturnType<typeof montar>>) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(await montar(studio.studioId, o)); } finally { await limpiarFixtures(admin, [studio]); }
}

for (const plazo of [0, 30]) {
  test(`aprobando a mano (plazo ${plazo}): se libera la plaza y quien espera sigue esperando, hasta que el estudio la ofrece`, async () => {
    await con({ estudio: true, plazo }, async (e) => {
      const antes = await e.foto([e.r.una, e.r.otra]);
      const l = await e.liberar();
      assert.deepEqual([l.promovida_socio_id, l.oferta_socio_id], [null, null]);
      assert.deepEqual(await e.foto([e.r.una, e.r.otra]), antes, 'ni su puesto, ni nada suyo');

      // El barrido de plazas libres y el botón de la clienta tampoco se lo saltan.
      const b = await rpc<{ promovida_socio_id: string | null; oferta_socio_id: string | null }>('promocionar_espera_de_sesion', { p_studio_id: e.studioId, p_sesion_id: e.sesion });
      assert.deepEqual([b.promovida_socio_id, b.oferta_socio_id], [null, null]);
      for (const simular of [true, false]) {
        const c = await rpc<{ puede: boolean }>('coger_plaza_desde_espera', { p_studio_id: e.studioId, p_reserva_id: e.r.una, p_socio_id: e.socias.una, p_simular: simular });
        assert.equal(c.puede, false);
      }
      assert.deepEqual(await e.foto([e.r.una, e.r.otra]), antes);

      const o = await e.ofrecer(plazo);
      assert.equal(o.promovida_socio_id ?? o.oferta_socio_id, e.socias.una, 'el estudio se la da a la primera');
      if (plazo) {
        assert.equal((await e.estados()).una, 'LISTA_ESPERA:1:oferta');
        await e.aceptar(e.r.una, e.socias.una);
      }
      assert.equal((await e.estados()).una, 'CONFIRMADA:-');
    });
  });

  test(`sin aprobar a mano (plazo ${plazo}): como siempre, sube o se le ofrece a la primera`, async () => {
    await con({ estudio: false, plazo }, async (e) => {
      const l = await e.liberar();
      assert.equal(plazo ? l.oferta_socio_id : l.promovida_socio_id, e.socias.una);
      assert.equal((await e.estados()).una, plazo ? 'LISTA_ESPERA:1:oferta' : 'CONFIRMADA:-');
    });
  });
}

test('con la venta apagada, quien espera ya no sube gratis si el estudio aprueba a mano', async () => {
  for (const aMano of [true, false]) {
    await con({ estudio: aMano, sinVenta: true }, async (e) => {
      const antes = await e.foto([e.r.una, e.r.otra]);
      const l = await e.liberar();
      if (!aMano) {
        // Sin el ajuste no cambia nada: sin nada a la venta no se pide plan, y sube.
        assert.equal(l.promovida_socio_id, e.socias.una);
        assert.equal((await e.estados()).una, 'CONFIRMADA:-');
        return;
      }
      assert.deepEqual([l.promovida_socio_id, l.oferta_socio_id], [null, null]);
      await rpc('promocionar_espera_de_sesion', { p_studio_id: e.studioId, p_sesion_id: e.sesion });
      assert.deepEqual(await e.foto([e.r.una, e.r.otra]), antes, 'nadie entra sin que el estudio lo diga');
      assert.equal((await e.ofrecer()).promovida_socio_id, e.socias.una, 'el estudio sí puede dársela');
    });
  }
});

test('manda la actividad y, si no dice nada, el estudio', async () => {
  await con({ estudio: false, actividad: true }, async (e) => { await e.liberar(); assert.equal((await e.estados()).una, 'LISTA_ESPERA:1'); });
  await con({ estudio: true, actividad: false }, async (e) => { await e.liberar(); assert.equal((await e.estados()).una, 'CONFIRMADA:-'); });
});

test('una oferta hecha antes de encenderlo se puede aceptar; si caduca, no pasa sola a la siguiente', async () => {
  await con({ estudio: false, plazo: 30 }, async (e) => {
    await e.liberar();
    await e.ajustar({ requiere_aprobacion: true });
    await e.aceptar(e.r.una, e.socias.una);
    assert.deepEqual(await e.estados(), { dentro: 'CANCELADA:-', una: 'CONFIRMADA:-', otra: 'LISTA_ESPERA:1' });
  });
  await con({ estudio: false, plazo: 30 }, async (e) => {
    await e.liberar();
    await e.ajustar({ requiere_aprobacion: true });
    const x = await e.caducarOferta(e.r.una);
    assert.deepEqual([x.cancelada, x.oferta_socio_id, x.promovida_socio_id], [true, null, null]);
    assert.deepEqual(await e.estados(), { dentro: 'CANCELADA:-', una: 'CANCELADA:-', otra: 'LISTA_ESPERA:1' });
  });
});

test('quien pagó y se quedó en espera conserva su pago y su prioridad, y es la primera cuando el estudio ofrece la plaza', async () => {
  await con({ estudio: true }, async (e) => {
    const pago = id('pc');
    await meter('pagos_clase', { id: pago, studio_id: e.studioId, pagador: `socio:${e.socias.otra}`, socio_id: e.socias.otra, sesion_id: e.sesion,
      plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(6), estado: 'PAGADO', pagado_en: haceMin(5) });
    await rpc('registrar_resultado_pago_clase', { p_id: pago, p_studio_id: e.studioId, p_estado: 'COMPENSADA', p_motivo: 'EN_ESPERA',
      p_reserva_id: e.r.otra, p_suscripcion_id: null, p_pagado_en: null, p_prioridad: true });
    const fotoPago = async () => (await db`select to_jsonb(p) as fila from public.pagos_clase p where p.id = ${pago}`)[0].fila;
    const antes = await fotoPago();
    await e.liberar();
    assert.deepEqual(await e.estados(), { dentro: 'CANCELADA:-', una: 'LISTA_ESPERA:2', otra: 'LISTA_ESPERA:1' });
    assert.deepEqual(await fotoPago(), antes);
    assert.equal((await e.ofrecer()).promovida_socio_id, e.socias.otra);
  });
});

test('un pago empezado antes de encenderlo sigue su curso: se cobra, espera el visto bueno y al aprobarlo tiene su plaza', async () => {
  await con({ estudio: false }, async (e) => {
    // Otra clase del estudio, con una plaza libre: es la que está pagando.
    const socia = await crearSocia(admin, e.studioId), sesion = id('ses-pago'), pago = id('pc'), reserva = id('res-web');
    const inicio = new Date(Date.now() + 5 * 86_400_000);
    await meter('sesiones', { id: sesion, studio_id: e.studioId, tipo_clase_id: e.tipo, aforo_maximo: 1,
      inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    await meter('pagos_clase', { id: pago, studio_id: e.studioId, pagador: `socio:${socia}`, socio_id: socia, sesion_id: sesion,
      plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(2), estado: 'ABIERTO' });
    await e.ajustar({ requiere_aprobacion: true });

    // Lo que hace el servidor al confirmarse el cobro: apunta el pago, pide la plaza y registra en qué acabó.
    const registrar = (campos: Record<string, unknown>) => rpc<{ estado: string; motivo: string | null }>('registrar_resultado_pago_clase', { p_id: pago, p_studio_id: e.studioId, ...campos });
    assert.equal((await registrar({ p_estado: 'PAGADO', p_pagado_en: new Date().toISOString() })).estado, 'PAGADO');
    const nueva = await rpc<{ estado: string }>('reservar_plaza', { p_studio_id: e.studioId, p_sesion_id: sesion, p_socio_id: socia, p_reserva_id: reserva,
      p_permite_lista_espera: true, p_requiere_aprobacion: true, p_spot_id: null, p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: null });
    assert.equal(nueva.estado, 'PENDIENTE_APROBACION');
    const r = await registrar({ p_estado: 'COMPENSADA', p_motivo: 'PENDIENTE_APROBACION', p_reserva_id: reserva });
    assert.deepEqual([r.estado, r.motivo], ['COMPENSADA', 'PENDIENTE_APROBACION']);

    // Nada automático la toca, ni a ella ni a su pago, y aprobarla no pide pagar otra vez.
    const fotoPago = async () => (await db`select to_jsonb(p) as fila from public.pagos_clase p where p.id = ${pago}`)[0].fila;
    const antes = { pago: await fotoPago(), reserva: await e.foto([reserva]) };
    await rpc('promocionar_espera_de_sesion', { p_studio_id: e.studioId, p_sesion_id: sesion });
    assert.deepEqual({ pago: await fotoPago(), reserva: await e.foto([reserva]) }, antes);
    assert.equal((await rpc<{ estado: string }>('resolver_reserva_pendiente', { p_studio_id: e.studioId, p_reserva_id: reserva, p_aprobar: true })).estado, 'CONFIRMADA');
    assert.deepEqual(await fotoPago(), antes.pago);
  });
});

test('al devolver la compra de quien tenía la oferta, la plaza tampoco pasa sola a la siguiente', async () => {
  for (const aMano of [true, false]) {
    await con({ estudio: false, plazo: 30 }, async (e) => {
      // La reserva nacida de un pago web: es la que `revertir_compra_de_clase` retira.
      const socia = await crearSocia(admin, e.studioId), web = id('res-web'), pago = id('pc');
      await meter('reservas', { id: web, studio_id: e.studioId, sesion_id: e.sesion, socio_id: socia, estado: 'LISTA_ESPERA', posicion_espera: 3, creado_en: haceMin(3) });
      await meter('pagos_clase', { id: pago, studio_id: e.studioId, pagador: `socio:${socia}`, socio_id: socia, sesion_id: e.sesion,
        plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(6), estado: 'PAGADO', pagado_en: haceMin(2) });
      await rpc('registrar_resultado_pago_clase', { p_id: pago, p_studio_id: e.studioId, p_estado: 'COMPENSADA', p_motivo: 'EN_ESPERA',
        p_reserva_id: web, p_suscripcion_id: null, p_pagado_en: null, p_prioridad: true });
      assert.equal((await e.liberar()).oferta_socio_id, socia, 'pagó: la oferta es suya');
      await e.ajustar({ requiere_aprobacion: aMano });
      await rpc('revertir_compra_de_clase', { p_studio_id: e.studioId, p_pago_clase_id: pago });
      assert.equal((await e.estados()).una, aMano ? 'LISTA_ESPERA:1' : 'LISTA_ESPERA:1:oferta');
    });
  }
});

test('otro estudio que no aprueba a mano no nota nada', async () => {
  await con({ estudio: true }, async (e) => {
    await con({ estudio: false }, async (otro) => {
      await Promise.all([e.liberar(), otro.liberar()]);
      assert.equal((await e.estados()).una, 'LISTA_ESPERA:1');
      assert.equal((await otro.estados()).una, 'CONFIRMADA:-');
    });
  });
});

// El panel cuenta las clases en las que le toca al estudio dar la plaza (migr 20261230093100). Solo cuenta: no avisa a nadie.
async function plazasPorDar(studioId: string) {
  const r = await rpc<{ plazasPorDar?: { clases: number; sesionId: string | null } }>('estado_estudio_conteos', {
    p_studio_id: studioId, p_user_id: '00000000-0000-0000-0000-000000000000', p_ahora: new Date().toISOString(), p_fuentes: ['plazasPorDar'],
    p_ambitos: [], p_roles_ficha: [], p_horas_limite: 12,
  });
  return r.plazasPorDar;
}

test('el panel dice qué clases tienen una plaza por dar, y deja de decirlo cuando se ofrece', async () => {
  await con({ estudio: true, plazo: 30 }, async (e) => {
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 0, sesionId: null }, 'clase llena: no hay nada que dar');
    await e.liberar();
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 1, sesionId: e.sesion });
    await e.ofrecer(30);
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 0, sesionId: null }, 'la plaza está ofrecida');
    await e.caducarOferta(e.r.una);
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 1, sesionId: e.sesion }, 'caducó: vuelve a tocarle al estudio');
    const { error } = await admin.from('sesiones').update({ cancelada: true }).eq('id', e.sesion);
    assert.ok(!error, error?.message);
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 0, sesionId: null }, 'clase cancelada');
  });
});

test('con dos plazas libres y una ofrecida, queda una por dar; el día que el centro cierra, ninguna', async () => {
  await con({ estudio: true, plazo: 30 }, async (e) => {
    await e.liberar();
    const { error } = await admin.from('sesiones').update({ aforo_maximo: 2 }).eq('id', e.sesion);
    assert.ok(!error, error?.message);
    await e.ofrecer(30);
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 1, sesionId: e.sesion });
    const { data } = await admin.from('sesiones').select('inicio').eq('id', e.sesion).single();
    const dia = new Date(data!.inicio as string).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    await meter('cierres_estudio', { id: id('cie'), studio_id: e.studioId, desde: dia, hasta: dia });
    assert.deepEqual(await plazasPorDar(e.studioId), { clases: 0, sesionId: null }, 'ese día no se puede dar');
  });
});

test('la cuenta del panel sigue al ajuste: solo donde se aprueba a mano, y cada estudio la suya', async () => {
  // Con gente esperando y plaza libre: se quita a quien estaba dentro sin pasar por la cancelación, que la daría sola.
  const vaciar = async (e: Awaited<ReturnType<typeof montar>>) => {
    const { error } = await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', e.r.dentro);
    assert.ok(!error, error?.message);
  };
  await con({ estudio: true }, async (e) => {
    await vaciar(e);
    await con({ estudio: false }, async (otro) => {
      await vaciar(otro);
      assert.deepEqual(await plazasPorDar(otro.studioId), { clases: 0, sesionId: null });
      assert.deepEqual(await plazasPorDar(e.studioId), { clases: 1, sesionId: e.sesion });
    });
  });
  await con({ estudio: true, actividad: false }, async (e) => { await vaciar(e); assert.equal((await plazasPorDar(e.studioId))?.clases, 0); });
  await con({ estudio: false, actividad: true }, async (e) => { await vaciar(e); assert.equal((await plazasPorDar(e.studioId))?.clases, 1); });
});
