// Bonos combinados: la venta cerrada y abierta, encenderlos en todos los estudios, y su renovación fuera de la remesa SEPA. Contra una
// base de datos real, con las migraciones 20261228130000, 20261228131000 y 20261231020000 ya aplicadas. Datos inventados y sin red. Lo de antes, en bonos-combinados.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, ddlSinBloquear, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { entregarPlanComprado } from '../../lib/billing/entregar-plan-comprado.ts';
import { entregarVentaPOS } from '../../lib/pos/venta-servidor.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';
import { erroresPlan, formularioAPlan, planVacio } from '../../lib/planes/formulario.ts';
import { planTarifaToDb } from '../../lib/supabase-data.ts';
import type { PlanTarifa } from '../../lib/types.ts';

const admin = clienteAdminLocal();
let n = 0;
const idUnico = (p: string) => `${p}-gv-${process.pid}-${Date.now()}-${n++}`;
const dia = (d: number) => new Date(Date.parse(`${HOY}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
// Sin su espera de 5 s: aquí manda la de `ddlSinBloquear`, que cede antes ante los demás ficheros.
const sqlDe = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/^set lock_timeout = '5s';$/m, '');
const VENTA = 'migrations/20261228131000_venta_bonos_combinados_cerrada.sql', REMESA = 'migrations/20261228130000_remesa_bono_pago_unico.sql';
const EDITOR = 'migrations/20261231020000_bonos_combinados_editor_en_todos.sql';
const REVERTIR = 'verificacion/bonos-combinados/';
const ABRIR = `${REVERTIR}abrir-venta-en-todos.sql`, CERRAR = `${REVERTIR}cerrar-venta-en-todos.sql`, DESHACER = `${REVERTIR}revertir-encendido.sql`;
/** Cómo nace hoy un estudio: con el editor y la venta abierta. */
const NACE = { bonos_combinados_en_todos: true, bonos_combinados_activo: true, bonos_combinados_venta_abierta: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR' };
/** El estudio de serie con la venta cerrada: como estaba antes del paso 2. */
const VENTA_CERRADA = { bonos_combinados_venta_abierta: false };
const CERRADO_SIN_DECIDIR = { bonos_combinados_en_todos: false, bonos_combinados_activo: true, bonos_combinados_venta_abierta: false, bonos_combinados_tarifa_cerrada: null, bonos_combinados_cobro_abierto: null };
/** El error, con su código y el recibo que lo paró. */
const rechazo = (r: { error: { code: string; message: string; details: string } | null }) => [r.error?.code, r.error?.message, r.error?.details];
const RECHAZO = (id: string) => ['P0001', 'BONO_DE_PAGO_UNICO', `recibo=${id}`];
type Fila = Record<string, unknown>;

/** Sin decir nada, con la función encendida y la venta cerrada y sin decidir. Con `interruptores: {}`, como nace de verdad. */
async function conEstudio(prueba: (c: Awaited<ReturnType<typeof montar>>) => Promise<void>, interruptores: Fila = CERRADO_SIN_DECIDIR) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(await montar(studio, interruptores)); } finally {
    // Sus ventas y recibos no caen con el estudio (`on delete restrict`): primero las líneas.
    const ventas = ((await admin.from('ventas_pos').select('id').eq('studio_id', studio.studioId)).data ?? []).map((v) => v.id as string);
    if (ventas.length) await admin.from('ventas_pos_lineas').delete().in('venta_id', ventas);
    for (const t of ['ventas_pos', 'reservas', 'recibos', 'suscripciones', 'planes_tarifa', 'socios']) await admin.from(t).delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function montar(studio: StudioFixture, interruptores: Fila) {
  const studioId = studio.studioId;
  const meter = async (tabla: string, fila: Fila) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
    return fila.id as string;
  };
  const ajustar = (cambios: Fila) => admin.from('studios').update(cambios).eq('id', studioId);
  const bien = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; assert.ok(!error, error?.message); };
  await bien(ajustar({ ...interruptores, cancelacion_ventana_horas: 1 }));
  const [a, b] = [idUnico('tc'), idUnico('tc')];
  for (const id of [a, b]) await meter('tipos_clase', { id, studio_id: studioId, nombre: id });
  const socio = await crearSocia(admin, studioId);
  const REPARTO = [{ id: 'g1', sesiones: 2, tipos: [a] }, { id: 'g2', sesiones: 2, tipos: [b] }];
  const plan = (o: Fila) => meter('planes_tarifa', { id: idUnico('plan'), studio_id: studioId, nombre: 'Tarifa', activo: true, ...o });
  const combinada = async (o: Fila = {}) => {
    const id = await plan({ tipo: 'BONO', precio: 69, sesiones: 4, validez_dias: 30, reparto_sesiones: REPARTO, ...o });
    for (const t of [a, b]) await meter('plan_tipos_clase', { studio_id: studioId, plan_id: id, tipo_clase_id: t });
    return id;
  };
  return {
    studio, studioId, socio, a, b, REPARTO, meter, ajustar, bien, plan, combinada,
    bono: () => plan({ tipo: 'BONO', precio: 69, sesiones: 4, validez_dias: 30 }),
    cuota: () => plan({ tipo: 'MENSUAL', precio: 80, periodicidad_meses: 1 }),
    abrir: () => bien(ajustar({ bonos_combinados_tarifa_cerrada: 'VISIBLES', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: true })),
    cerrar: () => bien(ajustar({ bonos_combinados_venta_abierta: false })),
    comprar: (planId: string, o: Fila = {}) => meter('suscripciones', { id: idUnico('sus'), studio_id: studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA', fecha_inicio: HOY, ...o }),
    renovacion: (sus: string, o: Fila = {}) => meter('recibos', {
      id: idUnico('rec'), studio_id: studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Renovación', importe: 60, estado: 'PENDIENTE', es_renovacion: true, fecha_vencimiento: HOY, ...o,
    }),
    // El mismo UPDATE que `dbUpdateRecibosBatch`, con el rol del navegador.
    alBanco: (ids: string[], de = 'PENDIENTE', a2 = 'EN_CURSO') => studio.comoPropietaria.from('recibos').update({ estado: a2 }).in('id', ids).eq('estado', de).select('id, cargo_pedido_para'),
    estados: async (ids: string[]) => {
      const { data } = await admin.from('recibos').select('id, estado').in('id', ids);
      return ids.map((i) => (data as { id: string; estado: string }[]).find((r) => r.id === i)?.estado);
    },
    venta: (planId: string, estado: string, clave: string | null = null) => vender(studio, socio, planId, estado, clave),
    asignar: (planId: string) => asignar(studio, socio, planId),
    reactivar: (sus: string, caso: string, importe = 0, ciclo: Fila = {}) => admin.rpc('reactivar_suscripcion', {
      p_studio_id: studioId, p_suscripcion_id: sus, p_hoy: HOY, p_ciclo: { ...ciclo, caso_esperado: caso }, p_recibo_id: idUnico('rec'),
      p_cortesia_autorizada: false, p_confirmar: true, p_importe_esperado: importe,
      p_auditoria: { studio_id: studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'UPDATE', contexto: { accion: 'SUSCRIPCION_REACTIVADA' } },
    }),
    compras: async () => ((await admin.from('suscripciones').select('id, plan_id, estado, sesiones_restantes, bolsas').eq('studio_id', studioId).order('id')).data ?? []) as Fila[],
    estadoVenta: async (planId: string) => (await admin.rpc('estado_venta_tarifa', { p_studio_id: studioId, p_plan_id: planId })).data as string | null,
  };
}

async function vender(studio: StudioFixture, socio: string, planId: string, estado: string, clave: string | null) {
  const base = {
    p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
    p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: clave, p_estado_inicial: estado, p_notas: null,
  };
  const calculo = await admin.rpc('registrar_venta_pos', { ...base, p_idempotencia_clave: null, p_venta_id: idUnico('vpos'), p_solo_calcular: true });
  const p = leerPresupuesto(calculo.error?.message ?? '');
  const id = idUnico('vpos');
  // Aunque el cálculo se rechace, se intenta la venta: la guardia tiene que estar en las dos.
  const r = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: id, p_total_esperado: p?.total ?? 69, p_solo_calcular: false });
  return { id, calculo: p ? null : calculo.error?.message ?? null, error: r.error?.message ?? null, data: r.data as unknown };
}

async function asignar(studio: StudioFixture, socio: string, planId: string) {
  const id = idUnico('sus');
  const { error } = await admin.rpc('asignar_plan_completo', {
    p_studio_id: studio.studioId, p_socio_id: socio,
    p_suscripcion: { id, studio_id: studio.studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA', fecha_inicio: HOY, fecha_fin: dia(30), sesiones_restantes: 4, es_cortesia: false, baja_al_vencer: false },
    p_recibo_cuota: { id: idUnico('rec'), studio_id: studio.studioId, socio_id: socio, suscripcion_id: id, concepto: 'Alta', importe: 69, estado: 'PENDIENTE', fecha_vencimiento: HOY, fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0 },
    p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: idUnico('rec-m'), p_cancelar: [],
    p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: id, operacion: 'INSERT', socio_id: socio, cambios: null, contexto: { accion: 'PLAN_ASIGNADO' }, antes: null, despues: null, motivo: null },
  });
  return { id, error: error?.message ?? null };
}

// ── Remesa ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('remesa mixta con el rol del navegador: error con nombre, cero marcados; sin el de pago único salen todas', async () => {
  await conEstudio(async (c) => {
    const [cuota, normal, unico] = [await c.renovacion(await c.comprar(await c.cuota())), await c.renovacion(await c.comprar(await c.bono())), await c.renovacion(await c.comprar(await c.combinada()))];
    const compra = await c.renovacion(await c.comprar(await c.combinada()), { es_renovacion: false, concepto: 'Compra' });
    const mixta = await c.alBanco([cuota, normal, compra, unico]);
    assert.equal(mixta.status, 400);
    assert.deepEqual(rechazo(mixta), RECHAZO(unico));
    assert.equal(mixta.data, null);
    assert.deepEqual(await c.estados([cuota, normal, compra, unico]), Array(4).fill('PENDIENTE'));
    const buena = await c.alBanco([cuota, normal, compra]);
    assert.ok(!buena.error, buena.error?.message);
    assert.deepEqual(buena.data!.map((r) => r.id).sort(), [cuota, normal, compra].sort());
    assert.ok(buena.data!.every((r) => r.cargo_pedido_para), 'con su día de cargo');
    assert.deepEqual(await c.estados([unico]), ['PENDIENTE']);
    // Deshacer la remesa sigue igual.
    assert.equal((await c.alBanco([cuota, normal, compra], 'EN_CURSO', 'PENDIENTE')).data?.length, 3);
  });
});

test('conciliar, corregir, deshacer y SEPA de Stripe no se miran, ni en un bono de pago único', async () => {
  await conEstudio(async (c) => {
    // Cada caso, con su compra: una suscripción solo admite una renovación viva a la vez (`recibos_renovacion_viva_por_suscripcion`).
    const renovacion = async (o: Fila = {}) => c.renovacion(await c.comprar(await c.combinada()), o);
    const cambiar = (id: string, x: Fila) => c.bien(admin.from('recibos').update(x).eq('id', id));
    // Uno que ya estaba en el banco antes de poner la guardia.
    const r = await renovacion({ estado: 'EN_CURSO' });
    await cambiar(r, { estado: 'COBRADO', fecha_cobro: HOY });
    await cambiar(r, { estado: 'EN_CURSO', fecha_cobro: null });
    await cambiar(r, { estado: 'DEVUELTO' });
    const otraVez = await admin.from('recibos').update({ estado: 'EN_CURSO' }).eq('id', r);
    assert.equal(otraVez.error?.message, 'BONO_DE_PAGO_UNICO', 'devuelto y otra vez al banco sí es un cobro nuevo');
    const enBanco = await renovacion({ estado: 'EN_CURSO' });
    assert.equal((await c.alBanco([enBanco], 'EN_CURSO', 'PENDIENTE')).data?.length, 1);
    const stripe = await renovacion();
    await cambiar(stripe, { estado: 'EN_CURSO', metodo_cobro: 'SEPA', sepa_estado: 'processing', stripe_payment_intent_id: idUnico('pi') });
    await cambiar(await renovacion(), { estado: 'COBRADO', fecha_cobro: HOY, metodo_cobro: 'EFECTIVO' });
  });
});

test('crear el recibo desde el navegador: el de pago único no, la cuota sí; restaurar una copia que lo lleva entra entera', async () => {
  await conEstudio(async (c) => {
    const [susCuota, susUnico] = [await c.comprar(await c.cuota()), await c.comprar(await c.combinada())];
    const fila = (sus: string) => ({ id: idUnico('rec'), studio_id: c.studioId, socio_id: c.socio, suscripcion_id: sus, concepto: 'Renovación', importe: 60, estado: 'PENDIENTE', es_renovacion: true, fecha_vencimiento: HOY });
    const mala = fila(susUnico);
    assert.equal((await c.studio.comoPropietaria.from('recibos').insert(mala)).error?.message, 'BONO_DE_PAGO_UNICO');
    const buena = fila(susCuota);
    await c.bien(c.studio.comoPropietaria.from('recibos').insert(buena));
    const plantilla = (await admin.from('recibos').select('*').eq('id', buena.id).single()).data as Fila;
    // Se pierde y se recupera de la copia. Con él aún vivo, la base se salta el de la copia: no caben dos renovaciones de la misma cuota.
    await c.bien(admin.from('recibos').delete().eq('id', buena.id));
    const [copiaMala, copiaBuena] = [{ ...plantilla, ...fila(susUnico) }, { ...plantilla, ...fila(susCuota) }];
    await c.bien(admin.rpc('restaurar_backup', { p_studio_id: c.studioId, p_snapshot: { _meta: { studio_id: c.studioId }, recibos: [copiaMala, copiaBuena] } }));
    assert.deepEqual(await c.estados([copiaMala.id, copiaBuena.id]), ['PENDIENTE', 'PENDIENTE']);
    assert.deepEqual(rechazo(await c.alBanco([copiaMala.id])), RECHAZO(copiaMala.id), 'restaurado, pero al banco no llega');
  });
});

test('convertir la tarifa y mandar al banco a la vez: espera y decide con la tarifa nueva; las cuotas no esperan', async () => {
  await conEstudio(async (c) => {
    const plan = await c.bono();
    const viejo = await c.renovacion(await c.comprar(plan, { estado: 'EXPIRADA', sesiones_restantes: 0, fecha_fin: dia(-3) }), { tras_cancelar_cuota: 'SIN_REINTENTOS' });
    const cuota = await c.renovacion(await c.comprar(await c.cuota()));
    const sql = sqlLocal();
    try {
      let espera!: Promise<Awaited<ReturnType<typeof c.alBanco>>>;
      let resuelto = false;
      await sql.begin(async (t) => {
        await t`update public.planes_tarifa set reparto_sesiones = ${t.json(c.REPARTO)} where id = ${plan}`;
        espera = Promise.resolve(c.alBanco([viejo])).then((r) => { resuelto = true; return r; });
        assert.equal((await c.alBanco([cuota])).data?.length, 1, 'la cuota no espera a nadie');
        await new Promise((r) => setTimeout(r, 500));
        assert.equal(resuelto, false, 'el del bono espera a que acabe la conversión');
      });
      assert.deepEqual(rechazo(await espera), RECHAZO(viejo));
    } finally { await sql.end(); }
  });
});

// ── Venta ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('cerrada y sin decidir: no se abre sin las dos decisiones, ni apagado, ni desde el panel; encender no abre', async () => {
  await conEstudio(async (c) => {
    const plan = await c.combinada();
    assert.equal(await c.estadoVenta(plan), 'CERRADA_SIN_DECIDIR');
    const decidida = /studios_venta_bonos_combinados_decidida/;
    for (const x of [{}, { bonos_combinados_tarifa_cerrada: 'VISIBLES' }, { bonos_combinados_cobro_abierto: 'RESPETAR' }]) {
      assert.match((await c.ajustar({ ...x, bonos_combinados_venta_abierta: true })).error?.message ?? 'abierta', decidida);
    }
    assert.ok((await c.ajustar({ bonos_combinados_tarifa_cerrada: 'OTRA' })).error);
    for (const x of [{ bonos_combinados_venta_abierta: true }, { bonos_combinados_tarifa_cerrada: 'OCULTAS' }, { bonos_combinados_cobro_abierto: 'CANCELAR' }]) {
      assert.equal((await c.studio.comoPropietaria.from('studios').update(x).eq('id', c.studioId)).error?.code, '42501', 'el panel no lo cambia');
    }
    await c.abrir();
    assert.equal(await c.estadoVenta(plan), 'ABIERTA');
    await c.bien(c.ajustar({ bonos_combinados_activo: false }));
    assert.equal(await c.estadoVenta(plan), 'CERRADA_VISIBLE');
    assert.match((await c.ajustar({ bonos_combinados_venta_abierta: true })).error?.message ?? 'abierta', decidida);
    await c.bien(c.ajustar({ bonos_combinados_activo: true }));
    assert.equal(await c.estadoVenta(plan), 'CERRADA_VISIBLE', 'encender no abre');
    await c.bien(c.ajustar({ bonos_combinados_tarifa_cerrada: 'OCULTAS' }));
    assert.equal(await c.estadoVenta(plan), 'CERRADA_OCULTA');
    assert.equal(await c.estadoVenta(await c.bono()), 'ABIERTA');
    assert.equal(await c.estadoVenta('no-existe'), null, 'lo que no conoce no es ABIERTA');
    assert.ok((await c.studio.comoPropietaria.rpc('estado_venta_tarifa', { p_studio_id: c.studioId, p_plan_id: plan })).error, 'no es para el navegador');
  });
});

test('cerrada: ni Caja, ni alta, ni ciclo nuevo; abierta, los tres. Lo que no es combinado, siempre. Las tarifas no cambian', async () => {
  await conEstudio(async (c) => {
    const [combinada, interna, bono, cuota] = [await c.combinada(), await c.combinada({ activo: false, venta_interna: true }), await c.bono(), await c.cuota()];
    const tarifas = async () => (await admin.from('planes_tarifa').select('*').eq('studio_id', c.studioId).order('id')).data;
    const antes = await tarifas();
    const terminada = await c.comprar(combinada, { estado: 'CANCELADA', sesiones_restantes: 0, fecha_fin: dia(-2) });
    const ciclo = { importe: 69, fecha_fin: dia(30), sesiones_restantes: 4 };
    const compras = await c.compras();
    for (const p of [combinada, interna]) {
      const v = await c.venta(p, 'PAGADA');
      assert.match(v.calculo ?? 'calculó', /PLAN_INACTIVO/); assert.match(v.error ?? 'vendió', /PLAN_INACTIVO/);
      assert.equal((await c.asignar(p)).error, 'PLAN_NO_VALIDO');
    }
    assert.equal((await c.reactivar(terminada, 'NUEVO_CICLO', 69, ciclo)).error?.message, 'PLAN_NO_VALIDO');
    assert.deepEqual(await c.compras(), compras, 'ni una compra nueva ni un cambio');
    for (const p of [bono, cuota]) {
      const v = await c.venta(p, 'PAGADA');
      assert.equal(v.error, null);
      // Entregada, como hace la ruta: una cuota cobrada y sin entregar no deja reactivar nada de esa persona.
      assert.equal((await entregarVentaPOS(admin, { studioId: c.studioId, ventaId: v.id })).suscripcionesCreadas, 1);
    }
    assert.equal((await c.asignar(bono)).error, null);

    await c.abrir();
    const vendida = await c.venta(combinada, 'PAGADA');
    assert.deepEqual([vendida.calculo, vendida.error], [null, null]);
    // Caja solo vende lo publicado. «Venta interna» es para asignar desde el panel, y abrir la venta no lo cambia.
    const enCaja = await c.venta(interna, 'PAGADA');
    assert.match(enCaja.calculo ?? 'calculó', /PLAN_INACTIVO/); assert.match(enCaja.error ?? 'vendió', /PLAN_INACTIVO/);
    for (const p of [combinada, interna]) assert.equal((await c.asignar(p)).error, null);
    assert.equal((await c.reactivar(terminada, 'NUEVO_CICLO', 69, ciclo)).error, null);
    await c.cerrar();
    await c.bien(c.ajustar({ bonos_combinados_activo: false }));
    assert.deepEqual(await tarifas(), antes, 'precio, publicación y archivado, iguales');
  });
});

test('con la venta cerrada, la API no convierte en combinado lo que hoy se vende; retirándolo antes, sí; lo comprado no cambia', () => conEstudio(async (c) => {
  const como = c.studio.comoPropietaria;
  const cambios = { reparto_sesiones: c.REPARTO, sesiones: 4, validez_dias: 30 };
  const convertir = (id: string, extra: Fila = {}) => como.from('planes_tarifa').update({ ...cambios, ...extra }).eq('id', id).select('id');
  const no = async (p: PromiseLike<{ error: { message: string } | null }>) => assert.equal((await p).error?.message, 'CONVERSION_RETIRA_DE_LA_VENTA');
  const tarifa = async (id: string) => (await admin.from('planes_tarifa').select('tipo, activo, venta_interna, reparto_sesiones').eq('id', id).single()).data!;

  const bono = await c.bono();
  const compra = await c.comprar(bono, { estado: 'CANCELADA' });
  const comprada = async () => (await admin.from('suscripciones').select('*').eq('id', compra).single()).data!;
  const [antes, compraAntes] = [await tarifa(bono), await comprada()];

  await no(convertir(bono));
  // La escritura que la retiraba en silencio: se oculta y se convierte a la vez.
  await no(convertir(bono, { activo: false }));
  // Por el guardado completo, que cambia la tarifa desde una función.
  await no(como.rpc('guardar_tarifa', { p_plan_id: bono, p_cambios: { ...cambios, activo: false }, p_tipos: null, p_huella: null }));
  assert.deepEqual(await tarifa(bono), antes, 'no se ha escrito nada');

  // La que solo se asigna desde el panel, y una cuota que pasa a bono.
  await no(convertir(await c.plan({ tipo: 'BONO', precio: 69, sesiones: 4, validez_dias: 30, activo: false, venta_interna: true })));
  await no(convertir(await c.cuota(), { tipo: 'BONO', periodicidad_meses: null }));

  // Retirada antes a propósito, se convierte.
  await c.bien(como.from('planes_tarifa').update({ activo: false }).eq('id', bono));
  await c.bien(convertir(bono));
  assert.deepEqual(await comprada(), compraAntes, 'lo comprado sigue igual');

  // Con la venta abierta no hay nada que proteger.
  await c.abrir();
  await c.bien(convertir(await c.bono()));
}));

test('cerrar un estudio no cierra otro', async () => {
  await conEstudio((uno) => conEstudio(async (otro) => {
    const [a, b] = [await uno.combinada(), await otro.combinada()];
    await uno.abrir(); await otro.abrir(); await uno.cerrar();
    assert.deepEqual([await uno.estadoVenta(a), await otro.estadoVenta(b)], ['CERRADA_VISIBLE', 'ABIERTA']);
    assert.equal(await uno.estadoVenta(b), null, 'la tarifa de otro no se contesta');
  }));
});

/** El `update` de un fichero de «en todos», palabra por palabra pero solo en un estudio: así se puede dejar hecho sin tocar los de otras pruebas. */
async function soloEn(fichero: string, id: string) {
  const texto = sqlDe(fichero), desde = texto.slice(texto.indexOf('with c as ('));
  const acotado = desde.replace(/\n {2}returning 1\)/, `\n     and s.id = '${id}'\n  returning 1)`);
  assert.ok(desde.startsWith('with c as (') && acotado !== desde, `${fichero}: no se ha podido acotar`);
  const sql = sqlLocal();
  try { return Number(Object.values((await sql.unsafe(acotado))[0])[0]); } finally { await sql.end(); }
}

for (const [como, apagar] of [
  ['apagar la función', (c: Awaited<ReturnType<typeof montar>>) => c.bien(c.ajustar({ bonos_combinados_activo: false }))],
  ['cerrar-venta-en-todos.sql', async (c) => assert.equal(await soloEn(CERRAR, c.studioId), 1)],
  ['revertir-encendido.sql', async (c) => assert.equal(await soloEn(DESHACER, c.studioId), 1)],
] as [string, (c: Awaited<ReturnType<typeof montar>>) => Promise<unknown>][]) test(`${como}: lo empezado antes se entrega (Caja a medias, su reintento, el pago online y el aviso repetido) y lo nuevo no se vende`, async () => {
  await conEstudio(async (c) => {
    const plan = await c.combinada();
    await c.bien(c.ajustar({ bonos_combinados_venta_abierta: true }));
    const clave = idUnico('clave');
    const v = await c.venta(plan, 'PENDIENTE_PAGO', clave);
    assert.equal(v.error, null);
    await apagar(c);
    // El mismo cobro, repetido por un doble toque: devuelve la venta que ya había, no un «no».
    assert.equal((await c.venta(plan, 'PENDIENTE_PAGO', clave)).error, null);
    // Se paga como en el mostrador: la confirmación del cobro, y su aviso repetido no aplica dos veces.
    const confirmar = async () => {
      const { data, error } = await admin.rpc('confirmar_pago_venta_pos', {
        p_venta_id: v.id, p_studio_id: c.studioId, p_payment_intent_id: `pi_caja_${v.id}`, p_importe_confirmado: 69, p_metodo_pago: 'TARJETA',
      });
      assert.ok(!error, error?.message);
      const [fila] = data as { r_aplicado: boolean; r_estado: string }[];
      return [fila.r_aplicado, fila.r_estado];
    };
    assert.deepEqual([await confirmar(), await confirmar()], [[true, 'PAGADA'], [false, 'PAGADA']]);
    const entrega = { studioId: c.studioId, ventaId: v.id };
    assert.equal((await entregarVentaPOS(admin, entrega)).suscripcionesCreadas, 1);
    assert.equal((await entregarVentaPOS(admin, entrega)).suscripcionesCreadas, 0);

    const pago = `pi_${process.pid}${Date.now()}`.padEnd(27, '0');
    const online = () => entregarPlanComprado(admin, {
      sessionId: pago, studioId: c.studioId, planId: plan, socioId: c.socio, email: null, nombre: null, importeCobradoCentimos: 6900, paymentIntentId: pago, origenLead: null,
    } as Parameters<typeof entregarPlanComprado>[1], {
      notificar: async () => {}, enviarEmail: async () => {}, apuntarCaja: async () => {}, otorgarCreditos: async () => {}, renovar: async () => ({}), reevaluarEspera: async () => {},
      sellar: async () => ({ ok: true }),
    });
    assert.ok((await online()).ok); assert.ok((await online()).ok);
    const compras = await c.compras();
    assert.deepEqual(compras.map((s) => [s.estado, s.sesiones_restantes, (s.bolsas as unknown[]).length]), Array(2).fill(['ACTIVA', 4, 2]));
    assert.match((await c.venta(plan, 'PAGADA')).error ?? 'vendió', /PLAN_INACTIVO/);
    assert.equal((await c.asignar(plan)).error, 'PLAN_NO_VALIDO');
    assert.deepEqual(await c.compras(), compras);
  }, {});
});

test('lo ya comprado sigue entero con todo apagado: reactivar el periodo pagado, reservar, cancelar y subir de la lista de espera', async () => {
  await conEstudio(async (c) => {
    const plan = await c.combinada();
    const sus = await c.comprar(plan, { estado: 'CANCELADA', sesiones_restantes: 4, fecha_fin: dia(20) });
    await c.renovacion(sus, { es_renovacion: false, concepto: 'Compra', importe: 69, estado: 'COBRADO', fecha_cobro: HOY });
    await c.bien(c.ajustar({ bonos_combinados_activo: false }));
    await c.bien(c.reactivar(sus, 'PERIODO_PAGADO'));
    const clase = (tipo: string, d: number, aforo = 10) => c.meter('sesiones', {
      id: idUnico('ses'), studio_id: c.studioId, tipo_clase_id: tipo, aforo_maximo: aforo, inicio: `${dia(d)}T09:00:00Z`, fin: `${dia(d)}T09:50:00Z`,
    });
    const reservar = async (sesion: string, socio = c.socio) => {
      const id = idUnico('res');
      const { data, error } = await admin.rpc('reservar_plaza', { p_studio_id: c.studioId, p_sesion_id: sesion, p_socio_id: socio, p_reserva_id: id, p_suscripcion_id: 'elige-la-base' });
      return { id, error: error?.message ?? null, estado: (data as { estado: string }[] | null)?.[0]?.estado };
    };
    const saldo = async () => (((await c.compras()).find((s) => s.id === sus)!.bolsas) as { restantes: number }[]).map((x) => x.restantes);
    const una = await reservar(await clase(c.a, 1));
    assert.deepEqual([una.error, una.estado, await saldo()], [null, 'CONFIRMADA', [1, 2]]);
    await c.bien(admin.rpc('cancelar_reserva_plaza', { p_studio_id: c.studioId, p_reserva_id: una.id, p_socio_id: null, p_omitir_penalizacion: false }));
    await c.bien(admin.rpc('devolver_sesion_bono_por_reserva', { p_studio_id: c.studioId, p_reserva_id: una.id }));
    assert.deepEqual(await saldo(), [2, 2]);
    const otra = await crearSocia(admin, c.studioId);
    await c.comprar(plan, { socio_id: otra });
    const llena = await clase(c.b, 3, 1);
    const titular = await reservar(llena, otra), espera = await reservar(llena);
    assert.deepEqual([titular.estado, espera.estado], ['CONFIRMADA', 'LISTA_ESPERA']);
    await c.bien(admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', titular.id));
    await c.bien(admin.rpc('promocionar_siguiente_espera', { p_studio_id: c.studioId, p_sesion_id: llena, p_plazo_minutos: 0 }));
    assert.equal((await admin.from('reservas').select('estado').eq('id', espera.id).single()).data?.estado, 'CONFIRMADA');
    assert.deepEqual(await saldo(), [2, 1]);
  });
});

// ── Marcha atrás. Siempre en una transacción que se deshace; las demás pruebas usan estas tablas a la vez. ───────────────────────

async function ensayar(guion: string): Promise<string> {
  const sql = sqlLocal();
  try {
    await ddlSinBloquear(sql, `${guion}\ndo $$ begin raise exception 'ENSAYO_OK'; end $$;`);
    return 'sin ENSAYO_OK';
  } catch (e) { return (e as Error).message; } finally { await sql.end(); }
}

test('quitar la guardia con una tarifa publicada y la venta cerrada se para; quitar antes los bonos combinados, también', async () => {
  await conEstudio(async (c) => {
    const plan = await c.combinada();
    assert.match(await ensayar(sqlDe(`${REVERTIR}revertir-venta.sql`)), /^VENTA_CERRADA: \d+ /);
    assert.match(await ensayar(sqlDe(`${REVERTIR}revertir.sql`)), /^ORDEN: /);
    assert.equal(await c.estadoVenta(plan), 'CERRADA_SIN_DECIDIR', 'la guardia sigue puesta');
  });
});

test('ida, vuelta y otra vez ida: quitar las dos no deja nada suyo, y volver a ponerlas deja las funciones iguales', async () => {
  const comprobar = (que: string, paso: string) => `do $$ begin if not (${que}) then raise exception '${paso}'; end if; end $$;`;
  const PARCHEADAS = "('registrar_venta_pos', 'asignar_plan_completo', 'reactivar_suscripcion')";
  const definiciones = `(select string_agg(pg_get_functiondef(p.oid), '' order by p.proname) from pg_proc as p where p.pronamespace = 'public'::regnamespace and p.proname in ${PARCHEADAS})`;
  const suyo = `(select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('estado_venta_tarifa', 'studios_venta_bonos_combinados_trg', 'suscripcion_de_pago_unico', 'recibos_pago_unico_trg'))
    + (select count(*) from pg_trigger where tgname in ('trg_studios_venta_bonos_combinados', 'trg_recibos_pago_unico_al_banco', 'trg_recibos_pago_unico_al_crear'))
    + (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'studios' and column_name in ('bonos_combinados_venta_abierta', 'bonos_combinados_tarifa_cerrada', 'bonos_combinados_cobro_abierto'))`;
  assert.equal(await ensayar([
    // Las tarifas de las demás pruebas, con la venta abierta solo en esta transacción: si no, se pararía por ellas.
    'lock table public.studios, public.planes_tarifa in share row exclusive mode;',
    `update public.studios as s set bonos_combinados_activo = true, bonos_combinados_tarifa_cerrada = 'VISIBLES', bonos_combinados_cobro_abierto = 'RESPETAR', bonos_combinados_venta_abierta = true
      where exists (select 1 from public.planes_tarifa as p where p.studio_id = s.id and p.tipo = 'BONO' and p.reparto_sesiones is not null);`,
    `create temp table antes on commit drop as select ${definiciones} as texto;`,
    comprobar(`${suyo} = 10`, 'no están las diez piezas'),
    sqlDe(`${REVERTIR}revertir-venta.sql`), sqlDe(`${REVERTIR}revertir-remesa.sql`),
    comprobar(`${suyo} = 0`, 'queda algo sin quitar'),
    comprobar(`strpos(${definiciones}, 'estado_venta_tarifa') = 0`, 'queda un parche'),
    comprobar(`not exists (select 1 from pg_trigger where tgname = 'trg_planes_tarifa_no_retirar_al_combinar')`, 'el freno se queda sin su columna'),
    sqlDe(REMESA), sqlDe(VENTA),
    comprobar(`${suyo} = 10 and ${definiciones} = (select texto from antes)`, 'al volver a ponerlas no queda igual'),
  ].join('\n')), 'ENSAYO_OK');
});

// ── En todos los estudios: el editor (paso 1) y la venta (paso 2). Lo que recorre estudios ajenos, en una transacción que se deshace. ──

const INTERRUPTORES = Object.keys(NACE).join(', ');
const si = (que: string, paso: string) => `do $$ begin if not coalesce((${que}), false) then raise exception '${paso}'; end if; end $$;`;
const lista = (ids: string[]) => ids.map((id) => `'${id}'`).join(', ');
/** Que nadie más cree, borre ni abra nada mientras se cuenta. */
const SOLO = 'lock table public.studios, public.planes_tarifa in share row exclusive mode;';
/** Todo lo que se vende, se ha vendido o se ha reservado en esos estudios, en un texto. */
const foto = (ids: string[]) => `(select string_agg(t.fila, '|' order by t.fila) from (${['planes_tarifa', 'suscripciones', 'recibos', 'ventas_pos', 'reservas']
  .map((t) => `select '${t}' || to_jsonb(x)::text as fila from public.${t} as x where x.studio_id in (${lista(ids)})`).join(' union all ')}) as t)`;
const filas = (ids: string[]) => `(select string_agg(to_jsonb(s)::text, '|' order by s.id) from public.studios as s where s.id in (${lista(ids)}))`;
const TODOS = `(select md5(string_agg(to_jsonb(s)::text, '|' order by s.id)) from public.studios as s)`;
/** Función, venta, qué se ve cerrada, pagos abiertos y si sigue los cambios de todos. */
const estan = (id: string, valores: string) => `select concat_ws(' ', bonos_combinados_activo, bonos_combinados_venta_abierta, coalesce(bonos_combinados_tarifa_cerrada, '-'), coalesce(bonos_combinados_cobro_abierto, '-'), bonos_combinados_en_todos) = '${valores}'
  from public.studios where id = '${id}'`;
const nuevo = (id: string) => `insert into public.studios (id, nombre) values ('${id}', 'Nuevo');`;
const APAGADO = { bonos_combinados_en_todos: false, bonos_combinados_activo: false, bonos_combinados_venta_abierta: false, bonos_combinados_tarifa_cerrada: null, bonos_combinados_cobro_abierto: null };

test('un estudio nuevo nace con el editor y con la venta abierta, también si lo da de alta el navegador', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const id = idUnico('alta');
  try {
    const leido = await studio.comoPropietaria.from('studios').select(INTERRUPTORES).eq('id', studio.studioId).single();
    assert.deepEqual(leido.data, NACE, `lo que lee el panel: ${leido.error?.message}`);
    // Lo que manda `dbCreateStudio`: ninguna de estas columnas, porque no puede.
    const alta = await studio.comoPropietaria.from('studios').insert({ id, nombre: 'Alta', plan: 'BASE', owner_auth_user_id: studio.authUserId, slug: id, tipo_cuenta: 'ESTUDIO' });
    assert.ok(!alta.error, alta.error?.message);
    assert.deepEqual((await admin.from('studios').select(INTERRUPTORES).eq('id', id).single()).data, NACE);
  } finally {
    await admin.from('studios').delete().eq('id', id);
    await limpiarFixtures(admin, [studio]);
  }
});

test('con la venta cerrada la dueña lo crea en Productos en borrador; abrirla no lo publica: lo publica ella', async () => {
  await conEstudio(async (c) => {
    const formulario = {
      ...planVacio(), nombre: 'Combinado 4', precio: '69', tipo: 'BONO' as const, validezDias: '30',
      reparto: [{ id: 'g1', sesiones: '2', tipos: [c.a] }, { id: 'g2', sesiones: '2', tipos: [c.b] }],
    };
    assert.deepEqual(erroresPlan(formulario), {});
    // En borrador: con la venta cerrada, el formulario no lo deja publicar (`publicable`).
    const plan = { ...formularioAPlan(formulario), activo: false, id: idUnico('plan'), studioId: c.studioId } as PlanTarifa;
    // Con su sesión y sus permisos: lo mismo que manda `dbInsertPlanTarifa`.
    const suya = c.studio.comoPropietaria;
    await c.bien(suya.from('planes_tarifa').insert(planTarifaToDb(plan)));
    await c.bien(suya.from('plan_tipos_clase').insert([c.a, c.b].map((t) => ({ plan_id: plan.id, tipo_clase_id: t, studio_id: c.studioId, limite_semanal: null }))));
    assert.equal(await c.estadoVenta(plan.id), 'CERRADA_OCULTA');
    assert.match((await c.venta(plan.id, 'PAGADA')).error ?? 'vendió', /PLAN_INACTIVO/);
    assert.equal((await c.asignar(plan.id)).error, 'PLAN_NO_VALIDO');
    assert.deepEqual(await c.compras(), []);

    // Abrir la venta no lo publica: lo publica ella.
    assert.equal(await soloEn(ABRIR, c.studioId), 1);
    assert.equal(await c.estadoVenta(plan.id), 'ABIERTA');
    assert.match((await c.venta(plan.id, 'PAGADA')).error ?? 'vendió', /PLAN_INACTIVO/);
    await c.bien(suya.from('planes_tarifa').update({ activo: true }).eq('id', plan.id));
    const enCaja = await c.venta(plan.id, 'PAGADA');
    assert.deepEqual([enCaja.calculo, enCaja.error], [null, null]);
    assert.equal((await entregarVentaPOS(admin, { studioId: c.studioId, ventaId: enCaja.id })).suscripcionesCreadas, 1);
    assert.equal((await c.asignar(plan.id)).error, null);
    const bolsas = [c.a, c.b].map((t, i) => ({ id: `g${i + 1}`, tipos: [t], sesiones: 2, restantes: 2 }));
    assert.deepEqual((await c.compras()).map((s) => [s.plan_id, s.estado, s.sesiones_restantes, s.bolsas]), Array(2).fill([plan.id, 'ACTIVA', 4, bolsas]));
  }, VENTA_CERRADA);
});

type Estudio = Awaited<ReturnType<typeof montar>>;
/** Varios estudios a la vez, cada uno con sus interruptores. */
const conEstudios = (interruptores: Fila[], prueba: (...e: Estudio[]) => Promise<void>, ya: Estudio[] = []): Promise<void> => (ya.length === interruptores.length
  ? prueba(...ya) : conEstudio((c) => conEstudios(interruptores, prueba, [...ya, c]), interruptores[ya.length]));
/** Abierto a mano con los mismos valores que pondrían los dos pasos: solo se distingue por ir aparte. */
const A_MANO = { ...NACE, bonos_combinados_en_todos: false, bonos_combinados_venta_abierta: true };

test('los dos pasos y su vuelta atrás: no publican, no venden y no tocan al que ya tiene uno creado ni a ninguno tocado a mano', async () => {
  // Uno vende lo de siempre. Los demás van aparte: apagado con un bono combinado guardado sin publicar; con el editor a mano, la venta
  // cerrada y uno publicado; cerrado a propósito con todo decidido; decidido y apagado; y abierto a mano.
  await conEstudios([APAGADO, APAGADO, CERRADO_SIN_DECIDIR, { ...A_MANO, bonos_combinados_venta_abierta: false }, { ...A_MANO, bonos_combinados_activo: false, bonos_combinados_venta_abierta: false }, A_MANO],
    async (normal, preparado, cerrado, decidido, apagado, abierto) => {
      await normal.comprar(await normal.bono()); await normal.cuota();
      const guardado = await preparado.combinada();
      assert.equal((await admin.from('planes_tarifa').select('activo').eq('id', guardado).single()).data?.activo, false, 'apagado, entra sin publicar');
      for (const e of [cerrado, decidido, abierto]) await e.combinada();
      const ids = [normal, preparado, cerrado, decidido, apagado, abierto].map((e) => e.studioId), aparte = ids.slice(1);
      const resto = `(select (to_jsonb(s) - '{${Object.keys(NACE).join(',')}}'::text[])::text from public.studios as s where s.id = '${ids[0]}')`;
      const vendibles = `(select count(*) from public.planes_tarifa as p where p.tipo = 'BONO' and p.reparto_sesiones is not null and public.estado_venta_tarifa(p.studio_id, p.id) = 'ABIERTA')`;
      const uno = idUnico('nuevo'), dos = idUnico('nuevo');
      const igual = (paso: string) => [
        si(`select resto = ${resto} from antes`, `${paso}: cambia algo más del estudio`),
        si(`select aparte = ${filas(aparte)} from antes`, `${paso}: toca un estudio que va aparte`),
        si(`select todo = ${foto(ids)} from antes`, `${paso}: cambia una tarifa, una compra, un recibo o una reserva`),
      ];
      assert.equal(await ensayar([
        SOLO,
        // La base ya trae el paso 2: se ensaya desde como estaba antes, con la venta cerrada de serie.
        'alter table public.studios alter column bonos_combinados_venta_abierta set default false;',
        `create temp table antes on commit drop as select ${foto(ids)} as todo, ${filas(aparte)} as aparte, ${resto} as resto, ${vendibles} as vendibles;`,
        sqlDe(EDITOR),
        si(estan(ids[0], 't f OCULTAS RESPETAR t'), 'paso 1: el normal no queda con el editor y la venta cerrada'),
        si(`select vendibles = ${vendibles} from antes`, 'paso 1: pone a la venta un bono combinado'),
        nuevo(uno), si(estan(uno, 't f OCULTAS RESPETAR t'), 'paso 1: el nuevo no nace con el editor y la venta cerrada'),
        ...igual('paso 1'),
        `create temp table tras_uno on commit drop as select ${TODOS} as todos;`,
        sqlDe(EDITOR), si(`select todos = ${TODOS} from tras_uno`, 'repetir el paso 1 cambia algo'),

        sqlDe(ABRIR),
        si(estan(ids[0], 't t OCULTAS RESPETAR t'), 'paso 2: el normal no queda a la venta'),
        nuevo(dos), si(estan(dos, 't t OCULTAS RESPETAR t'), 'paso 2: el nuevo no nace a la venta'),
        ...igual('paso 2'),
        `create temp table tras_dos on commit drop as select ${TODOS} as todos;`,
        sqlDe(ABRIR), si(`select todos = ${TODOS} from tras_dos`, 'repetir el paso 2 cambia algo'),

        sqlDe(DESHACER), si(estan(ids[0], 'f f - - f'), 'deshacer: el normal no vuelve a estar apagado'), ...igual('deshacer'),
      ].join('\n')), 'ENSAYO_OK');
    });
});

test('cerrar la venta y deshacerlo todo: ninguno a la venta, lo comprado igual, los nuevos nacen cerrados o apagados y se puede repetir', async () => {
  await conEstudios([{ ...NACE, bonos_combinados_venta_abierta: true }, A_MANO], async (c, aMano) => {
    const plan = await c.combinada();
    assert.equal((await c.asignar(plan)).error, null);
    const [uno, dos] = [idUnico('nuevo'), idUnico('nuevo')];
    const estado = (cual: string) => si(`select public.estado_venta_tarifa('${c.studioId}', '${plan}') = '${cual}'`, `no está en ${cual}`);
    assert.equal(await ensayar([
      SOLO,
      `create temp table antes on commit drop as select ${foto([c.studioId])} as todo, ${filas([c.studioId])} as fila;`, estado('ABIERTA'),
      sqlDe(CERRAR), sqlDe(CERRAR),
      si('select not exists (select 1 from public.studios where bonos_combinados_venta_abierta)', 'queda alguno a la venta'),
      si(estan(c.studioId, 't f OCULTAS RESPETAR t'), 'cerrar la venta toca algo más'), estado('CERRADA_OCULTA'),
      nuevo(uno), si(estan(uno, 't f OCULTAS RESPETAR t'), 'el nuevo no nace cerrado'),
      sqlDe(ABRIR), si(`select fila = ${filas([c.studioId])} from antes`, 'cerrar y volver a abrir no deja lo mismo'),
      si(estan(aMano.studioId, 't f OCULTAS RESPETAR f'), 'volver a abrir toca al que va aparte'),
      sqlDe(DESHACER), sqlDe(DESHACER),
      si(estan(c.studioId, 'f f - - f'), 'no queda apagado'), estado('CERRADA_SIN_DECIDIR'),
      nuevo(dos), si(estan(dos, 'f f - - f'), 'el nuevo no nace apagado'),
      si(`select todo = ${foto([c.studioId])} from antes`, 'cambia una tarifa, una compra, un recibo o una reserva'),
    ].join('\n')), 'ENSAYO_OK');
  });
});

test('la comprobación solo da números, cada estudio cae en una línea, y el paso 2 no abre a los que van aparte', async () => {
  await conEstudios([APAGADO, { ...A_MANO, bonos_combinados_venta_abierta: false }, VENTA_CERRADA], async (preparado, cerrado, listo) => {
    await preparado.combinada(); await listo.combinada();
    const sql = sqlLocal();
    try {
      const r = await sql.unsafe(sqlDe(`${REVERTIR}estado-encendido.sql`)) as unknown as { n: number; que: string; cuantos: string }[];
      assert.deepEqual(r.map((f) => [f.n, ...Object.keys(f)]), Array.from({ length: 10 }, (_, k) => [k + 1, 'n', 'que', 'cuantos']));
      const texto = JSON.stringify(r);
      assert.ok(!texto.includes('RLS test studio') && [preparado, cerrado, listo].every((e) => !texto.includes(e.studioId)), 'ni nombres ni identificadores');
      const de = (n: number) => Number(r[n - 1].cuantos);
      assert.equal(de(2) + de(3) + de(4) + de(5) + de(6), de(1), texto);
      assert.ok([3, 5, 6, 8].every((n) => de(n) >= 1), texto);
      assert.equal(r[8].cuantos, 'con el editor y la venta abierta');
    } finally { await sql.end(); }
    // Lo que promete: el paso 2 abre a los de la línea 3 y a ninguno de los que van aparte.
    assert.deepEqual([await soloEn(ABRIR, listo.studioId), await soloEn(ABRIR, preparado.studioId), await soloEn(ABRIR, cerrado.studioId)], [1, 0, 0]);
  });
});
