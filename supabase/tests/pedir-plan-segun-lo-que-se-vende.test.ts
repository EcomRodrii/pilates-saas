// Cuándo se pide plan para reservar según lo que haya encendido, con bonos combinados de por medio, y que cerrar, reabrir y apagar no cambia nada más.
// Y qué pasa al dejar de vender: quién reserva sin pagar, qué lo frena, y que un pago ya empezado se entrega.
// Contra una base de datos real, con las migraciones aplicadas. Datos inventados y sin red. La venta cerrada en sí, en bonos-combinados-venta-y-remesa.test.ts.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { entregarPlanComprado } from '../../lib/billing/entregar-plan-comprado.ts';

// El código del servidor lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

let servidor: typeof import('../../lib/db/supabase-data-admin.ts');
before(async () => { servidor = await import('../../lib/db/supabase-data-admin.ts'); });

const admin = clienteAdminLocal();
let n = 0;
const idUnico = (p: string) => `${p}-pp-${process.pid}-${Date.now()}-${n++}`;
type Fila = Record<string, unknown>;

/** Cuatro actividades y cuatro tarifas apagadas: A y B entran en el combinado, C y D no. D no pide plan nunca. Las sueltas cubren A, B y C. */
async function conEstudio(prueba: (c: Awaited<ReturnType<typeof montar>>) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(await montar(studio.studioId)); } finally {
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function montar(studioId: string) {
  const bien = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; assert.ok(!error, error?.message); };
  const ajustar = (cambios: Fila) => bien(admin.from('studios').update(cambios).eq('id', studioId));
  await ajustar({ reserva_exigir_plan: true });
  const tipos: Record<string, string> = {};
  for (const t of ['a', 'b', 'c', 'd']) {
    tipos[t] = idUnico(t);
    await bien(admin.from('tipos_clase').insert({ id: tipos[t], studio_id: studioId, nombre: t, reserva_exigir_plan: t === 'd' ? false : null }));
  }
  const plan = async (cubre: string[], o: Fila) => {
    const id = idUnico('plan');
    await bien(admin.from('planes_tarifa').insert({ id, studio_id: studioId, nombre: id, validez_dias: 30, activo: false, ...o }));
    for (const t of cubre) await bien(admin.from('plan_tipos_clase').insert({ studio_id: studioId, plan_id: id, tipo_clase_id: tipos[t] }));
    return id;
  };
  const sueltas = [await plan(['a', 'b'], { tipo: 'PUNTUAL', precio: 20, sesiones: 1 }), await plan(['c'], { tipo: 'PUNTUAL', precio: 15, sesiones: 1 })];
  const combinado = await plan(['a', 'b'], {
    tipo: 'BONO', precio: 60, sesiones: 4, reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipos.a] }, { id: 'g2', sesiones: 2, tipos: [tipos.b] }],
  });
  /** Una clase de esa actividad pasado mañana, con sitio. */
  const clase = async (t: string) => {
    const id = idUnico('ses'), inicio = Date.now() + 2 * 86_400_000;
    await bien(admin.from('sesiones').insert({
      id, studio_id: studioId, tipo_clase_id: tipos[t], aforo_maximo: 5, inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 3000_000).toISOString(),
    }));
    return id;
  };
  return {
    studioId,
    combinado,
    ajustar,
    clase,
    ajustarTipo: (t: string, cambios: Fila) => bien(admin.from('tipos_clase').update(cambios).eq('id', tipos[t])),
    /** Alguien nuevo, sin plan, reserva desde la app: el estado en que queda, o por qué no entra. */
    reservaSinPlan: async (t: string) => {
      const socioId = await crearSocia(admin, studioId);
      const r = await servidor.crearReservaPublica({ studioId, sesionId: await clase(t), socioId, authUserId: null, avisar: false });
      return 'ok' in r ? { como: r.estado, id: r.reservaId } : { como: r.codigo, id: null };
    },
    aprobar: async (reserva: string) => {
      const { data, error } = await admin.rpc('resolver_reserva_pendiente', { p_studio_id: studioId, p_reserva_id: reserva, p_aprobar: true });
      assert.ok(!error, error?.message);
      return (data as { estado: string }[])[0].estado;
    },
    encender: (ids: string[], activo: boolean) => bien(admin.from('planes_tarifa').update({ activo }).in('id', ids)),
    sueltas,
    abrir: () => ajustar({ bonos_combinados_activo: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: true }),
    cerrar: () => ajustar({ bonos_combinados_venta_abierta: false }),
    /** Las actividades que piden plan. */
    piden: async () => {
      const si: string[] = [];
      for (const [t, id] of Object.entries(tipos)) {
        const { data, error } = await admin.rpc('reserva_exige_plan', { p_studio_id: studioId, p_tipo_clase_id: id });
        assert.ok(!error, error?.message);
        if (data === true) si.push(t);
      }
      return si.join('');
    },
    venta: async () => (await admin.rpc('estado_venta_tarifa', { p_studio_id: studioId, p_plan_id: combinado })).data as string | null,
    tarifas: async () => ((await admin.from('planes_tarifa').select('*').eq('studio_id', studioId).order('id')).data ?? []).map((t) => ({ ...t, activo: null })),
  };
}

test('pedir plan mira si hay algo encendido, no si se puede comprar: con el combinado solo, también lo pide lo que él no cubre', async () => {
  await conEstudio(async (c) => {
    assert.equal(await c.piden(), '', 'sin nada encendido se reserva sin plan');
    await c.abrir();
    assert.equal(await c.piden(), '', 'abrir la venta no enciende nada');
    await c.encender([c.combinado], true);
    assert.equal(await c.piden(), 'abc', 'C lo pide aunque no haya nada que comprar para ella; D nunca');
    await c.cerrar();
    assert.equal(await c.venta(), 'CERRADA_OCULTA');
    assert.equal(await c.piden(), 'abc', 'con la venta cerrada y el bono encendido se sigue pidiendo');
    await c.encender([c.combinado], false);
    assert.equal(await c.piden(), '');
  });
});

test('sueltas primero, bono después y vuelta atrás dos veces: se pide plan todo el rato y las tarifas no cambian', async () => {
  await conEstudio(async (c) => {
    const antes = await c.tarifas();
    await c.encender(c.sueltas, true);
    assert.equal(await c.piden(), 'abc');
    for (const vuelta of ['primera', 'segunda']) {
      await c.abrir();
      assert.equal(await c.venta(), 'ABIERTA', vuelta);
      await c.encender([c.combinado], true);
      assert.equal(await c.piden(), 'abc', vuelta);
      await c.cerrar();
      assert.equal(await c.venta(), 'CERRADA_OCULTA', vuelta);
      await c.encender([c.combinado], false);
      assert.equal(await c.piden(), 'abc', `${vuelta}: quedan las sueltas`);
    }
    assert.deepEqual(await c.tarifas(), antes, 'solo cambia si están encendidas');
    await c.encender(c.sueltas, false);
    assert.equal(await c.piden(), '', 'apagarlo todo vuelve a dejar reservar sin plan');
  });
});

test('sin nada a la venta se reserva sin pagar: «aprobar a mano» frena lo que lo hereda del estudio, no lo que se confirma por su cuenta', async () => {
  await conEstudio(async (c) => {
    assert.equal((await c.reservaSinPlan('a')).como, 'CONFIRMADA', 'sin freno entra gratis');
    await c.ajustar({ requiere_aprobacion: true });
    await c.ajustarTipo('b', { requiere_aprobacion: false });
    const pendiente = await c.reservaSinPlan('a');
    assert.equal(pendiente.como, 'PENDIENTE_APROBACION');
    assert.equal((await c.reservaSinPlan('b')).como, 'CONFIRMADA', 'el ajuste de la actividad gana al del estudio: esta sigue entrando gratis');
    await c.ajustarTipo('b', { requiere_aprobacion: null });
    assert.equal((await c.reservaSinPlan('b')).como, 'PENDIENTE_APROBACION', 'heredando, también se frena');
    assert.equal(await c.aprobar(pendiente.id!), 'CONFIRMADA', 'aprobar a quien no tiene plan le da la plaza: no hay nada que lo impida');
  });
});

test('una tarifa encendida que no se puede comprar frena todas las actividades que piden plan, sin aprobar nada a mano', async () => {
  await conEstudio(async (c) => {
    await c.ajustar({ bonos_combinados_activo: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: false });
    await c.encender([c.combinado], true);
    assert.equal(await c.venta(), 'CERRADA_OCULTA', 'con la venta cerrada');
    await c.ajustarTipo('b', { requiere_aprobacion: false });
    for (const t of ['a', 'b', 'c']) assert.equal((await c.reservaSinPlan(t)).como, 'sin-plan', t);
    assert.equal((await c.reservaSinPlan('d')).como, 'CONFIRMADA', 'la que no pide plan nunca sigue igual');
  });
});

for (const [propio, que] of [
  [null, 'la plaza queda pendiente y al aprobarla gasta esa clase'], [false, 'y si la actividad se confirma por su cuenta la plaza entra sola y gasta esa clase'],
] as const) test(`dejar de vender con un pago a medias: se entrega una vez, ${que}`, async () => {
  await conEstudio(async (c) => {
    await c.ajustarTipo('a', { requiere_aprobacion: propio });
    await c.encender(c.sueltas, true);
    const socioId = await crearSocia(admin, c.studioId), sesionId = await c.clase('a');
    // Con el tamaño de los de Stripe: la entrega saca sus ids de los 24 primeros caracteres.
    const pago = `pi_s${process.pid}${Date.now()}`.padEnd(27, '0');
    // Lo que se hace si algo falla: el freno, y las tarifas fuera de la venta. El cobro llega después.
    await c.ajustar({ requiere_aprobacion: true });
    await c.encender(c.sueltas, false);

    const facturas = new Set<string>();
    const cobrado = async () => {
      const entrega = await entregarPlanComprado(admin, {
        sessionId: pago, studioId: c.studioId, planId: c.sueltas[0], socioId, email: null, nombre: null,
        importeCobradoCentimos: 2000, paymentIntentId: pago, origenLead: null,
      } as Parameters<typeof entregarPlanComprado>[1], {
        notificar: async () => {}, enviarEmail: async () => {}, apuntarCaja: async () => {}, otorgarCreditos: async () => {},
        renovar: async () => ({}), reevaluarEspera: async () => {},
        // Emitir de verdad dejaría una factura que ya no se puede borrar: se mira qué factura pide.
        sellar: async (_admin, p) => { facturas.add(`${p.reciboId}|${p.facturaId}`); return { ok: true }; },
      });
      assert.ok(entrega.ok, JSON.stringify(entrega));
      const plaza = await servidor.reservarPlazaTrasPagoPublico({
        studioId: c.studioId, sesionId, socioId, paymentIntentId: pago, suscripcionEntregadaId: entrega.suscripcionId,
      });
      assert.ok(plaza.ok, JSON.stringify(plaza));
      return { suscripcion: entrega.suscripcionId, reserva: plaza.reservaId, estado: plaza.estado };
    };
    const queda = async () => (await admin.from('suscripciones').select('id, estado, sesiones_restantes').eq('studio_id', c.studioId)).data;

    const primera = await cobrado();
    assert.equal(primera.estado, propio === null ? 'PENDIENTE_APROBACION' : 'CONFIRMADA', 'heredando, también quien ha pagado espera a que la aprueben');
    assert.deepEqual(await cobrado(), primera, 'el aviso de pago repetido no hace nada nuevo');
    assert.deepEqual(await queda(), [{ id: primera.suscripcion, estado: 'ACTIVA', sesiones_restantes: propio === null ? 1 : 0 }], 'pendiente no gasta; confirmada, una vez');
    assert.deepEqual((await admin.from('recibos').select('importe, estado').eq('studio_id', c.studioId)).data, [{ importe: 20, estado: 'COBRADO' }]);
    assert.equal(facturas.size, 1);

    if (propio === null) assert.equal(await c.aprobar(primera.reserva), 'CONFIRMADA');
    assert.deepEqual(await queda(), [{ id: primera.suscripcion, estado: 'ACTIVA', sesiones_restantes: 0 }], 'gasta la que pagó');
  });
});
