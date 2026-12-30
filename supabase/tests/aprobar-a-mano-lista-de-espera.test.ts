// Donde el estudio aprueba cada reserva a mano, nadie sube solo de la lista de espera (migr 20261230093000): la plaza la da el
// estudio con «Ofrecer plaza». Una plaza ofrecida no se da a otra persona (20261230093200) y quien ya pagó espera delante de
// quien no (20261230093300). Con el ajuste apagado sigue subiendo sola, y lo que ya estaba en marcha —una oferta hecha, un pago
// recibido, una reserva pendiente— no se toca. Contra una base de datos real, con datos inventados.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { idsDe } from '../../lib/billing/ids-compra.ts';
import { pagoDeLaReserva } from '../../lib/lista-espera/pago-de-la-reserva.ts';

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
    aceptar: (reserva: string, socia: string) => rpc<{ estado: string }>('aceptar_oferta_lista_espera', { p_studio_id: studioId, p_reserva_id: reserva, p_socio_id: socia }),
  };
}

async function con(o: Parameters<typeof montar>[1], prueba: (e: Awaited<ReturnType<typeof montar>>) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(await montar(studio.studioId, o)); } finally { await limpiarFixtures(admin, [studio]); }
}

/**
 * Dos personas a la vez sobre la misma clase: `segunda` llega con `primera` hecha y sin confirmar, y tiene que PARARSE hasta
 * que termine. Si no espera, falla: el orden no puede depender de la suerte.
 */
async function aLaVez<T, U>(primera: (c: typeof db) => Promise<T>, segunda: (c: typeof db) => Promise<U>) {
  const A = sqlLocal(), B = sqlLocal();
  try {
    const pidB = (await B`select pg_backend_pid() as p`)[0].p as number;
    for (const c of [A, B]) await c`set lock_timeout = '15s'`;
    await A`begin`;
    const uno = await primera(A);
    let acabada = false;
    const pendiente = segunda(B).then((valor) => ({ valor, error: null }), (e: Error) => ({ valor: null, error: e.message }));
    void pendiente.then(() => { acabada = true; });
    let espero = false;
    for (let i = 0; i < 100 && !acabada && !espero; i++) {
      const [f] = await db`select wait_event_type as w from pg_stat_activity where pid = ${pidB}`;
      espero = f?.w === 'Lock';
      if (!espero) await new Promise((x) => setTimeout(x, 50));
    }
    await A`commit`;
    const dos = await pendiente;
    assert.ok(espero, `la segunda no esperó a la primera: ${JSON.stringify(dos)}`);
    return { uno, dos };
  } finally {
    await Promise.all([A.end(), B.end()]);
  }
}
type Dada = { promovida_socio_id: string | null; oferta_socio_id: string | null };
/** «Ofrecer plaza» por una conexión concreta. */
const ofrecerPor = (e: Awaited<ReturnType<typeof montar>>, plazo: number) => async (c: typeof db) =>
  (await c`select promovida_socio_id, oferta_socio_id from public.promocionar_siguiente_espera(${e.studioId}, ${e.sesion}, ${plazo})`)[0] as unknown as Dada;

for (const plazo of [0, 30]) {
  test(`dos «Ofrecer plaza» a la vez (plazo ${plazo}): una sola plaza se da una sola vez`, async () => {
    await con({ estudio: true, plazo }, async (e) => {
      await e.liberar();
      const { uno, dos } = await aLaVez(ofrecerPor(e, plazo), ofrecerPor(e, plazo));
      assert.equal(uno.oferta_socio_id ?? uno.promovida_socio_id, e.socias.una);
      assert.deepEqual(dos, { valor: { promovida_socio_id: null, oferta_socio_id: null }, error: null });
      const estados = await e.estados();
      assert.equal(estados.una, plazo ? 'LISTA_ESPERA:1:oferta' : 'CONFIRMADA:-');
      assert.doesNotMatch(estados.otra, /oferta|CONFIRMADA/);
      if (plazo) {
        // Quien la tenía la acepta y es suya: nadie se la ha pisado.
        assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, 'CONFIRMADA');
      }
      // Y con la clase llena, otra pulsación tampoco hace nada.
      const mas = await e.ofrecer(plazo);
      assert.deepEqual([mas.promovida_socio_id, mas.oferta_socio_id], [null, null]);
    });
  });

  test(`dos «Ofrecer plaza» a la vez (plazo ${plazo}) con dos plazas libres: una para cada una`, async () => {
    await con({ estudio: true, plazo }, async (e) => {
      await e.liberar();
      const { error } = await admin.from('sesiones').update({ aforo_maximo: 2 }).eq('id', e.sesion);
      assert.ok(!error, error?.message);
      const { uno, dos } = await aLaVez(ofrecerPor(e, plazo), ofrecerPor(e, plazo));
      assert.equal(dos.error, null);
      assert.deepEqual([uno, dos.valor!].map((x) => x.oferta_socio_id ?? x.promovida_socio_id), [e.socias.una, e.socias.otra]);
    });
  });
}

test('aprobar una pendiente no le quita la plaza a quien la tiene ofrecida: sigue pendiente, y su pago intacto', async () => {
  await con({ estudio: true, plazo: 30 }, async (e) => {
    const socia = await crearSocia(admin, e.studioId), pendiente = id('res-web'), pago = id('pc');
    await meter('reservas', { id: pendiente, studio_id: e.studioId, sesion_id: e.sesion, socio_id: socia, estado: 'PENDIENTE_APROBACION', creado_en: haceMin(2) });
    await meter('pagos_clase', { id: pago, studio_id: e.studioId, pagador: `socio:${socia}`, socio_id: socia, sesion_id: e.sesion,
      plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(3), estado: 'PAGADO', pagado_en: haceMin(2) });
    await rpc('registrar_resultado_pago_clase', { p_id: pago, p_studio_id: e.studioId, p_estado: 'COMPENSADA', p_motivo: 'PENDIENTE_APROBACION', p_reserva_id: pendiente });
    const foto = async () => ({ reserva: await e.foto([pendiente]), pago: (await db`select to_jsonb(p) as fila from public.pagos_clase p where p.id = ${pago}`)[0].fila });
    await e.liberar();
    const antes = await foto();

    // A la vez: la oferta se está haciendo cuando otra persona pulsa «Aprobar».
    const aprobarPor = async (c: typeof db) => (await c`select estado from public.resolver_reserva_pendiente(${e.studioId}, ${pendiente}, true)`)[0].estado as string;
    const { uno, dos } = await aLaVez(ofrecerPor(e, 30), aprobarPor);
    assert.equal(uno.oferta_socio_id, e.socias.una);
    assert.match(dos.error ?? '', /PLAZA_OFRECIDA/);
    assert.deepEqual(await foto(), antes);

    // Caducada la oferta, la plaza vuelve a estar libre y se aprueba sin pagar otra vez.
    await e.caducarOferta(e.r.una);
    assert.equal(await aprobarPor(db), 'CONFIRMADA');
    assert.deepEqual((await foto()).pago, antes.pago);
  });
});

/** Alguien que reserva directamente con un bono de 2. `aMano` es lo que manda el servidor cuando la actividad (o el estudio) aprueba a mano. */
async function quienReserva(e: Awaited<ReturnType<typeof montar>>, aMano = false) {
  const socia = await crearSocia(admin, e.studioId), plan = id('plan'), bono = id('sus'), reserva = id('res-directa');
  await meter('planes_tarifa', { id: plan, studio_id: e.studioId, nombre: 'Bono', precio: 20, tipo: 'BONO', sesiones: 2 });
  await meter('suscripciones', { id: bono, studio_id: e.studioId, socio_id: socia, plan_id: plan, estado: 'ACTIVA',
    fecha_inicio: haceMin(1440).slice(0, 10), sesiones_restantes: 2 });
  return {
    reserva,
    por: async (c: typeof db) => (await c`select estado from public.reservar_plaza(p_studio_id => ${e.studioId}, p_sesion_id => ${e.sesion},
      p_socio_id => ${socia}, p_reserva_id => ${reserva}, p_requiere_aprobacion => ${aMano}, p_suscripcion_id => ${bono})`)[0].estado as string,
    saldo: async () => (await db`select sesiones_restantes as s from public.suscripciones where id = ${bono}`)[0].s as number,
  };
}

// Lo que hace quien reserva directamente lo elige cada estudio («Guardar la plaza ofrecida mientras corre el plazo»), y no cambia.
for (const guardar of [false, true]) {
  test(`quien reserva directamente con la plaza ofrecida a otra persona: ${guardar ? 'a la espera, si el estudio la guarda' : 'la toma, si el estudio no la guarda'}`, async () => {
    await con({ estudio: false, plazo: 30 }, async (e) => {
      await e.ajustar({ lista_espera_reserva_plaza_ofrecida: guardar });
      assert.equal((await e.liberar()).oferta_socio_id, e.socias.una);
      // Reservar exige derecho: sin plan ni bono se rechaza; con un bono de 2, entra y gasta una solo si tiene la plaza.
      const sinBono = await admin.rpc('reservar_plaza', { p_studio_id: e.studioId, p_sesion_id: e.sesion,
        p_socio_id: await crearSocia(admin, e.studioId), p_reserva_id: id('res') });
      assert.match(sinBono.error?.message ?? '', /SIN_ENTITLEMENT/);
      const directa = await quienReserva(e);
      assert.equal(await directa.por(db), guardar ? 'LISTA_ESPERA' : 'CONFIRMADA');
      assert.equal(await directa.saldo(), guardar ? 2 : 1);
      // «Ofrecer plaza» no la ofrece a otra persona en ninguno de los dos casos.
      const o = await e.ofrecer(30);
      assert.deepEqual([o.promovida_socio_id, o.oferta_socio_id], [null, null]);
      assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, guardar ? 'CONFIRMADA' : 'AFORO_LLENO');
    });
  });
}

// Lo mismo cuando coinciden en el mismo instante, en los dos órdenes. Hay dos plazas, una ocupada: nunca salen más de dos confirmadas.
for (const caso of [
  { nombre: 'aprobando a mano', aMano: true, guardar: false, trasLaOferta: 'PENDIENTE_APROBACION', aceptar: 'CONFIRMADA' },
  { nombre: 'si el estudio guarda la ofrecida', aMano: false, guardar: true, trasLaOferta: 'LISTA_ESPERA', aceptar: 'CONFIRMADA' },
  { nombre: 'si el estudio no la guarda', aMano: false, guardar: false, trasLaOferta: 'CONFIRMADA', aceptar: 'AFORO_LLENO' },
]) {
  const montarDos = (prueba: (e: Awaited<ReturnType<typeof montar>>, confirmadas: () => Promise<number>) => Promise<void>) =>
    con({ estudio: caso.aMano, plazo: 30 }, async (e) => {
      await e.ajustar({ lista_espera_reserva_plaza_ofrecida: caso.guardar });
      const { error } = await admin.from('sesiones').update({ aforo_maximo: 2 }).eq('id', e.sesion);
      assert.ok(!error, error?.message);
      await prueba(e, async () => (await db`select count(*)::int as n from public.reservas where sesion_id = ${e.sesion} and estado = 'CONFIRMADA'`)[0].n as number);
    });

  test(`reservar mientras se está ofreciendo la plaza, ${caso.nombre}: ${caso.trasLaOferta}`, async () => {
    await montarDos(async (e, confirmadas) => {
      const directa = await quienReserva(e, caso.aMano);
      const { uno, dos } = await aLaVez(ofrecerPor(e, 30), directa.por);
      assert.equal(uno.oferta_socio_id, e.socias.una);
      assert.deepEqual(dos, { valor: caso.trasLaOferta, error: null });
      // Solo se gasta la sesión de quien se queda la plaza.
      assert.equal(await directa.saldo(), caso.trasLaOferta === 'CONFIRMADA' ? 1 : 2);
      assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, caso.aceptar);
      assert.equal(await confirmadas(), 2);
      if (caso.aMano) {
        // La plaza ya es de quien la aceptó: aprobar a quien reservó la deja en la espera, sin gastarle nada.
        assert.equal((await rpc<{ estado: string }>('resolver_reserva_pendiente', { p_studio_id: e.studioId, p_reserva_id: directa.reserva, p_aprobar: true })).estado, 'LISTA_ESPERA');
        assert.deepEqual([await directa.saldo(), await confirmadas()], [2, 2]);
      }
    });
  });

  test(`ofrecer la plaza mientras alguien la está reservando, ${caso.nombre}`, async () => {
    await montarDos(async (e, confirmadas) => {
      const directa = await quienReserva(e, caso.aMano);
      const { uno, dos } = await aLaVez(directa.por, ofrecerPor(e, 30));
      // Una pendiente no ocupa plaza, así que se ofrece a la primera de la espera; una confirmada sí, y no queda nada que ofrecer.
      assert.equal(uno, caso.aMano ? 'PENDIENTE_APROBACION' : 'CONFIRMADA');
      assert.deepEqual(dos, { valor: { promovida_socio_id: null, oferta_socio_id: caso.aMano ? e.socias.una : null }, error: null });
      if (caso.aMano) assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, 'CONFIRMADA');
      assert.equal(await confirmadas(), 2);
    });
  });

  // La última plaza, con quien la tiene ofrecida aceptándola y otra persona reservándola en el mismo instante.
  for (const primero of ['acepta', 'reserva']) {
    test(`aceptar la oferta y reservar a la vez, ${caso.nombre}: ${primero} antes`, async () => {
      await montarDos(async (e, confirmadas) => {
        const directa = await quienReserva(e, caso.aMano);
        assert.equal((await e.ofrecer(30)).oferta_socio_id, e.socias.una);
        const aceptarPor = async (c: typeof db) => (await c`select * from public.aceptar_oferta_lista_espera(${e.studioId}, ${e.r.una}, ${e.socias.una})`)[0].estado as string;
        const { uno, dos } = primero === 'acepta' ? await aLaVez(aceptarPor, directa.por) : await aLaVez(directa.por, aceptarPor);
        assert.equal(dos.error, null);
        const [oferta, reserva] = primero === 'acepta' ? [uno, dos.valor] : [dos.valor, uno];
        // Quien acepta primero se la queda siempre; si llega antes la reserva, depende de si la ofrecida está protegida.
        assert.equal(oferta, primero === 'acepta' ? 'CONFIRMADA' : caso.aceptar);
        assert.equal(reserva, caso.aMano ? 'PENDIENTE_APROBACION' : primero === 'acepta' ? 'LISTA_ESPERA' : caso.trasLaOferta);
        assert.equal(await directa.saldo(), reserva === 'CONFIRMADA' ? 1 : 2);
        assert.equal(await confirmadas(), 2);
      });
    });
  }
}

test('una oferta ya caducada que nadie ha retirado aún no guarda la plaza: la toma quien reserva, y aceptarla llega tarde', async () => {
  await con({ estudio: false, plazo: 30 }, async (e) => {
    await e.ajustar({ lista_espera_reserva_plaza_ofrecida: true });
    assert.equal((await e.liberar()).oferta_socio_id, e.socias.una);
    const { error } = await admin.from('reservas').update({ oferta_expira_en: haceMin(1) }).eq('id', e.r.una);
    assert.ok(!error, error?.message);
    assert.equal(await (await quienReserva(e)).por(db), 'CONFIRMADA');
    await assert.rejects(e.aceptar(e.r.una, e.socias.una), /OFERTA_CADUCADA/);
  });
});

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

test('una oferta hecha antes, a quien no tiene plan ni ha pagado, se respeta: puede aceptarla y nadie se la quita', async () => {
  await con({ estudio: false, plazo: 30 }, async (e) => {
    // Se ofrece cuando no se pedía plan. Después el estudio lo pide, cierra la venta y aprueba a mano.
    assert.equal((await e.liberar()).oferta_socio_id, e.socias.una);
    const antes = await e.foto([e.r.una]);
    await meter('planes_tarifa', { id: id('plan'), studio_id: e.studioId, nombre: 'Suelta', precio: 20, tipo: 'PUNTUAL', sesiones: 1, activo: false });
    await e.ajustar({ requiere_aprobacion: true, reserva_exigir_plan: true });
    const o = await e.ofrecer(30);
    assert.deepEqual([o.promovida_socio_id, o.oferta_socio_id], [null, null], 'su plaza no está libre');
    assert.deepEqual(await e.foto([e.r.una]), antes);
    assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, 'CONFIRMADA');
    assert.equal((await e.estados()).otra, 'LISTA_ESPERA:1');
  });
});

test('con la venta apagada, una actividad que se confirma sola sigue haciéndolo; si pasa a heredar del estudio, espera', async () => {
  await con({ estudio: true, actividad: false, sinVenta: true }, async (e) => {
    await e.liberar();
    assert.equal((await e.estados()).una, 'CONFIRMADA:-', 'lo que dice la actividad manda sobre el estudio');
  });
  await con({ estudio: true, actividad: false, sinVenta: true }, async (e) => {
    const { error } = await admin.from('tipos_clase').update({ requiere_aprobacion: null }).eq('id', e.tipo);
    assert.ok(!error, error?.message);
    await e.liberar();
    assert.equal((await e.estados()).una, 'LISTA_ESPERA:1');
  });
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

for (const sinVenta of [false, true]) test(`quien pagó y se quedó en espera conserva su pago y va delante de quien no ha pagado${sinVenta ? ', también con la venta apagada' : ''}`, async () => {
  await con({ estudio: true, sinVenta }, async (e) => {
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
    // La plaza ya está dada: quien no ha pagado sigue esperando, aunque se vuelva a pulsar.
    assert.equal((await e.ofrecer()).promovida_socio_id, null);
    assert.match((await e.estados()).una, /^LISTA_ESPERA:\d$/);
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

/** Una reserva pagada desde la web que se quedó pendiente de aprobar, como la deja el servidor. */
async function pagadaPendiente(e: Awaited<ReturnType<typeof montar>>, o: { pagadaHace: number; reservadaHace: number; reserva?: string }) {
  const socia = await crearSocia(admin, e.studioId), reserva = o.reserva ?? id('res-web'), pago = id('pc');
  await meter('reservas', { id: reserva, studio_id: e.studioId, sesion_id: e.sesion, socio_id: socia, estado: 'PENDIENTE_APROBACION', creado_en: haceMin(o.reservadaHace) });
  await meter('pagos_clase', { id: pago, studio_id: e.studioId, pagador: `socio:${socia}`, socio_id: socia, sesion_id: e.sesion,
    plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(o.pagadaHace + 1), estado: 'PAGADO', pagado_en: haceMin(o.pagadaHace) });
  await rpc('registrar_resultado_pago_clase', { p_id: pago, p_studio_id: e.studioId, p_estado: 'COMPENSADA', p_motivo: 'PENDIENTE_APROBACION', p_reserva_id: reserva });
  return {
    socia, reserva, pago,
    aprobar: () => rpc<{ estado: string; posicion_espera: number | null }>('resolver_reserva_pendiente', { p_studio_id: e.studioId, p_reserva_id: reserva, p_aprobar: true }),
  };
}
// Lo decide el estudio a mano: al vencer, la base solo cierra la reserva, y el servidor avisa al estudio con lo que lee
// `pagoDeLaReserva`. Con Bizum o el enlace de WhatsApp, el plan y el recibo llevan el id de la sesión de pago y no el del cobro.
for (const caso of [
  { como: 'dentro de la web', sesionDePago: false, vence: 'se le pasa el plazo para aceptar la plaza' },
  { como: 'con Bizum', sesionDePago: true, vence: 'se le pasa el plazo para aceptar la plaza' },
  { como: 'dentro de la web', sesionDePago: false, vence: 'la clase empieza sin que nadie la apruebe' },
  { como: 'con Bizum', sesionDePago: true, vence: 'la clase empieza sin que nadie la apruebe' },
]) {
  test(`una clase suelta pagada ${caso.como}, si ${caso.vence}: avisa al estudio y el dinero no se mueve, ni devuelto ni cobrado otra vez`, async () => {
    await con({ estudio: true, plazo: 30 }, async (e) => {
      const azar = () => `${process.pid}x${Date.now()}x${n++}`.padEnd(24, 'a').slice(-24);
      const cobro = `pi_${azar()}`, ids = idsDe(caso.sesionDePago ? `cs_test_${azar()}` : cobro);
      const p = await pagadaPendiente(e, { pagadaHace: 30, reservadaHace: 29, reserva: idsDe(cobro).reservaId });
      const plan = id('plan'), hoy = haceMin(30).slice(0, 10);
      await meter('planes_tarifa', { id: plan, studio_id: e.studioId, nombre: 'Suelta', precio: 15, tipo: 'PUNTUAL', sesiones: 1, activo: true });
      await meter('suscripciones', { id: ids.suscripcionId, studio_id: e.studioId, socio_id: p.socia, plan_id: plan, estado: 'ACTIVA', sesiones_restantes: 1, fecha_inicio: hoy });
      const recibo = { studio_id: e.studioId, socio_id: p.socia, estado: 'COBRADO', fecha_vencimiento: hoy, stripe_payment_intent_id: cobro };
      // La matrícula va con el mismo cobro y no dice qué clase compró.
      await meter('recibos', { ...recibo, id: ids.reciboMatriculaId, suscripcion_id: null, concepto: 'Matrícula', importe: 30 });
      await meter('recibos', { ...recibo, id: ids.reciboId, suscripcion_id: ids.suscripcionId, concepto: 'Suelta', importe: 15 });
      const dinero = async () => (await db`
        select 'pago' as de, to_jsonb(x) as fila from public.pagos_clase x where x.studio_id = ${e.studioId}
        union all select 'recibo', to_jsonb(x) from public.recibos x where x.studio_id = ${e.studioId}
        union all select 'plan', to_jsonb(x) from public.suscripciones x where x.studio_id = ${e.studioId} order by 1, 2`).map((f) => [f.de, f.fila]);
      const antes = await dinero();
      assert.equal(antes.length, 4);

      if (caso.vence.startsWith('se le pasa')) {
        assert.equal((await p.aprobar()).estado, 'LISTA_ESPERA');
        await e.liberar();
        assert.equal((await e.ofrecer(30)).oferta_socio_id, p.socia);
        const x = await e.caducarOferta(p.reserva);
        assert.deepEqual([x.cancelada, x.oferta_socio_id, x.promovida_socio_id], [true, null, null], 'y la plaza no pasa sola a nadie');
        // Repetir el barrido no la da por vencida otra vez: es lo que mira el servidor antes de avisar.
        const otra = await rpc<{ cancelada: boolean }>('expirar_oferta_lista_espera', { p_studio_id: e.studioId, p_reserva_id: p.reserva });
        assert.equal(otra.cancelada, false);
      } else {
        const { error } = await admin.from('sesiones').update({ inicio: haceMin(1) }).eq('id', e.sesion);
        assert.ok(!error, error?.message);
        // Aunque el estudio la apruebe tarde, ya no entra: lo mismo que hace el barrido.
        assert.equal((await p.aprobar()).estado, 'CANCELADA');
      }
      assert.equal((await e.foto([p.reserva]))[0].estado, 'CANCELADA');
      assert.deepEqual(await dinero(), antes);
      const fila = { id: p.reserva, studio_id: e.studioId, socio_id: p.socia };
      assert.deepEqual(await pagoDeLaReserva(admin, fila), { avisarSocia: true, avisarEstudio: true, sesionesRestantes: 1, paymentIntentId: cobro, fechaFin: null });

      // Si ya la ha gastado en otra clase no queda nada que resolver; y a otra persona no se le cuenta lo de esta.
      assert.equal((await pagoDeLaReserva(admin, { ...fila, socio_id: e.socias.una }))?.avisarSocia, false);
      const saldo = async (sesiones: number) => {
        const { error } = await admin.from('suscripciones').update({ sesiones_restantes: sesiones }).eq('id', ids.suscripcionId);
        assert.ok(!error, error?.message);
      };
      await saldo(0);
      assert.equal((await pagoDeLaReserva(admin, fila))?.avisarEstudio, false);
      // Si el estudio ya le devolvió el dinero, tampoco, aunque la clase siga en su saldo: ni al estudio ni a ella.
      await saldo(1);
      assert.equal((await pagoDeLaReserva(admin, fila))?.avisarEstudio, true);
      const { error } = await admin.from('recibos').update({ estado: 'DEVUELTO', fecha_devolucion: hoy, importe_devuelto: 15 }).eq('id', ids.reciboId);
      assert.ok(!error, error?.message);
      const devuelta = await pagoDeLaReserva(admin, fila);
      assert.deepEqual([devuelta?.avisarSocia, devuelta?.avisarEstudio], [false, false]);
    });
  });
}

/** Quién espera, por orden de puesto. */
const cola = async (e: Awaited<ReturnType<typeof montar>>) =>
  (await db`select socio_id, posicion_espera as n from public.reservas where sesion_id = ${e.sesion} and estado = 'LISTA_ESPERA' order by posicion_espera, id`)
    .map((f) => [f.n, f.socio_id]);
const pagosDe = async (e: Awaited<ReturnType<typeof montar>>) =>
  (await db`select to_jsonb(p) as fila from public.pagos_clase p where p.studio_id = ${e.studioId} order by p.id`).map((f) => f.fila);

for (const sinVenta of [false, true]) test(`una reserva ya pagada que se aprueba con la clase llena espera delante de quien no ha pagado; entre pagadas, por orden de pago${sinVenta ? ' (venta apagada)' : ''}`, async () => {
  await con({ estudio: true, sinVenta }, async (e) => {
    // Reservaron después que `una` y `otra`, que no han pagado. La que pagó antes se aprueba la última.
    const primera = await pagadaPendiente(e, { pagadaHace: 30, reservadaHace: 2 });
    const segunda = await pagadaPendiente(e, { pagadaHace: 20, reservadaHace: 4 });
    const pagos = await pagosDe(e);
    const a = await segunda.aprobar();
    assert.deepEqual([a.estado, a.posicion_espera], ['LISTA_ESPERA', 1], 'el puesto que se dice es el de verdad');
    const b = await primera.aprobar();
    assert.deepEqual([b.estado, b.posicion_espera], ['LISTA_ESPERA', 1]);
    assert.deepEqual(await cola(e), [[1, primera.socia], [2, segunda.socia], [3, e.socias.una], [4, e.socias.otra]]);

    // Se libera la plaza: no sube nadie solo, y el estudio la da por ese mismo orden, sin cobrar ni tocar ningún pago.
    await e.liberar();
    assert.deepEqual((await cola(e)).map(([, s]) => s), [primera.socia, segunda.socia, e.socias.una, e.socias.otra]);
    assert.equal((await e.ofrecer()).promovida_socio_id, primera.socia);
    assert.equal((await e.ofrecer()).promovida_socio_id, null, 'una plaza, una persona');
    assert.deepEqual(await pagosDe(e), pagos, 'ni un pago nuevo ni uno cambiado');
    // Lo que hace el servidor al darle la plaza: su pago queda resuelto con esa reserva.
    const r = await rpc<{ estado: string; cambiado: boolean }>('registrar_resultado_pago_clase', { p_id: primera.pago, p_studio_id: e.studioId, p_estado: 'RESERVADA', p_reserva_id: primera.reserva });
    assert.deepEqual([r.estado, r.cambiado], ['RESERVADA', true]);
  });
});

test('quien pagó y entró directamente en la espera y quien pagó y se aprobó sin plaza comparten orden: el de su pago', async () => {
  await con({ estudio: true }, async (e) => {
    // `otra` pagó hace 25 minutos y ya esperaba con prioridad.
    const suyo = id('pc');
    await meter('pagos_clase', { id: suyo, studio_id: e.studioId, pagador: `socio:${e.socias.otra}`, socio_id: e.socias.otra, sesion_id: e.sesion,
      plan_id: 'plan-x', importe_centimos: 1500, plaza_comprobada_en: haceMin(26), estado: 'PAGADO', pagado_en: haceMin(25) });
    await rpc('registrar_resultado_pago_clase', { p_id: suyo, p_studio_id: e.studioId, p_estado: 'COMPENSADA', p_motivo: 'EN_ESPERA', p_reserva_id: e.r.otra, p_prioridad: true });
    const antes = await pagadaPendiente(e, { pagadaHace: 40, reservadaHace: 1 }), despues = await pagadaPendiente(e, { pagadaHace: 10, reservadaHace: 90 });
    await despues.aprobar(); await antes.aprobar();
    assert.deepEqual((await cola(e)).map(([, s]) => s), [antes.socia, e.socias.otra, despues.socia, e.socias.una]);
    // Un pago que ya no está vivo no da puesto: vuelve a contar solo cuándo reservó.
    const { error } = await admin.from('pagos_clase').update({ estado: 'REEMBOLSADA' }).eq('id', antes.pago);
    assert.ok(!error, error?.message);
    await db`select public.renumerar_lista_espera(${e.sesion})`;
    assert.deepEqual((await cola(e)).map(([, s]) => s), [e.socias.otra, despues.socia, e.socias.una, antes.socia]);
  });
});

test('ir delante no quita una plaza ya ofrecida a quien no ha pagado', async () => {
  await con({ estudio: true, plazo: 30 }, async (e) => {
    await e.liberar();
    assert.equal((await e.ofrecer(30)).oferta_socio_id, e.socias.una);
    const pagada = await pagadaPendiente(e, { pagadaHace: 30, reservadaHace: 2 });
    // Con la plaza ofrecida no se aprueba; cuando `una` la acepta, la clase está llena y la pagada espera la primera.
    const { error } = await admin.rpc('resolver_reserva_pendiente', { p_studio_id: e.studioId, p_reserva_id: pagada.reserva, p_aprobar: true });
    assert.match(error?.message ?? '', /PLAZA_OFRECIDA/);
    assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, 'CONFIRMADA');
    assert.deepEqual([(await pagada.aprobar()).posicion_espera, (await e.estados()).una], [1, 'CONFIRMADA:-']);
    assert.deepEqual(await cola(e), [[1, pagada.socia], [2, e.socias.otra]]);
  });
  // Con la oferta viva y otra plaza libre: esa es para la pagada, y la ofrecida sigue siendo de quien la tenía.
  await con({ estudio: true, plazo: 30 }, async (e) => {
    const pagada = await pagadaPendiente(e, { pagadaHace: 30, reservadaHace: 2 });
    const aforo = async (n: number) => { const { error } = await admin.from('sesiones').update({ aforo_maximo: n }).eq('id', e.sesion); assert.ok(!error, error?.message); };
    await aforo(3);
    await meter('reservas', { id: id('res'), studio_id: e.studioId, sesion_id: e.sesion, socio_id: await crearSocia(admin, e.studioId), estado: 'CONFIRMADA', creado_en: haceMin(70) });
    assert.equal((await e.ofrecer(30)).oferta_socio_id, e.socias.una);
    await aforo(2); // la clase se queda llena con la oferta todavía viva
    assert.equal((await pagada.aprobar()).posicion_espera, 1);
    const oferta = (await e.foto([e.r.una]))[0].oferta_expira_en;
    await aforo(4);
    assert.equal((await e.ofrecer(30)).oferta_socio_id, pagada.socia);
    assert.equal((await e.foto([e.r.una]))[0].oferta_expira_en, oferta);
    assert.equal((await e.aceptar(e.r.una, e.socias.una)).estado, 'CONFIRMADA');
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
