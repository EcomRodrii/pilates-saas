// Devolver en la Caja una venta con un bono o una cuota ya entregados (migr 20261229113000_devolver_bono_en_caja),
// contra una base de datos real:
//  · sin usar: se apunta la devolución entera y la compra queda anulada y a cero, sea bono, bono combinado o cuota;
//  · empezado: se rechaza en el cálculo previo, que va ANTES de devolver el dinero, y también al apuntarla. Nada cambia;
//  · renovada con otro recibo o cambiada por otra cuota: no se devuelve por la venta original, que dejaría otra viva sin pagar;
//  · una cuota devuelta ya no tiene el periodo pagado: ni se reactiva gratis, ni impide venderla otra vez, ni conserva fecha
//    a la que una renovación pueda sumarse. Con esa renovación a medias, reactivarla no crea otro recibo;
//  · de un ticket con más cosas se devuelve lo que se pide, y solo eso cuenta como devuelto;
//  · devolver dos veces, o dos a la vez, devuelve una.
//
// Se llama con `admin` (service_role), como `/api/pos/devolucion`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-db-${process.pid}-${Date.now()}-${contador++}`;
const bien = <T>(r: { data: T; error: { message: string } | null }, que: string) => { assert.ok(!r.error, `${que}: ${r.error?.message}`); return r.data; };

const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

type Clase = 'normal' | 'combinado' | 'cuota';

/** Una venta de la Caja ya entregada, como la deja `entregarVentaPOS`: su compra existe y la línea la señala. */
async function vendido(studio: StudioFixture, clase: Clase, usadas = 0, conLibre = false) {
  const socioId = await crearSocia(admin, studio.studioId);
  const [planId, susId, ventaId] = [idUnico('plan'), idUnico('sus'), idUnico('vpos')];
  const tipos = [idUnico('tc'), idUnico('tc')];
  bien(await admin.from('tipos_clase').insert(tipos.map((id, i) => ({ id, studio_id: studio.studioId, nombre: `Tipo ${i}` }))), 'tipos');
  if (clase === 'combinado') bien(await admin.from('studios').update({ bonos_combinados_activo: true, bonos_combinados_tarifa_cerrada: 'OCULTAS', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: true }).eq('id', studio.studioId), 'venta abierta');
  bien(await admin.from('planes_tarifa').insert({
    id: planId, studio_id: studio.studioId, nombre: 'Mix 4', precio: 69, tipo: clase === 'cuota' ? 'MENSUAL' : 'BONO', activo: true,
    ...(clase === 'cuota' ? {} : { sesiones: 4, validez_dias: 30 }),
    ...(clase === 'combinado' ? { reparto_sesiones: tipos.map((t, i) => ({ id: `g${i + 1}`, sesiones: 2, tipos: [t] })) } : {}),
  }), 'tarifa');
  bien(await admin.rpc('registrar_venta_pos', {
    p_venta_id: ventaId, p_studio_id: studio.studioId, p_socio_id: socioId, p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }, ...(conLibre ? [{ tipo: 'LIBRE', nombre: 'Calcetines', precioUnitario: 10, cantidad: 1 }] : [])],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'EFECTIVO', p_caja_id: null,
    p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: conLibre ? 79 : 69, p_idempotencia_clave: null,
    p_estado_inicial: 'PAGADA', p_notas: null,
  }), 'venta');
  bien(await admin.from('suscripciones').insert({
    id: susId, studio_id: studio.studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: dia(-10),
    fecha_fin: dia(20), sesiones_restantes: clase === 'cuota' ? null : 4,
  }), 'compra');
  bien(await admin.from('ventas_pos_lineas').update({ suscripcion_id: susId }).eq('venta_id', ventaId).eq('tipo', 'PLAN'), 'línea entregada');
  const lineas = bien(await admin.from('ventas_pos_lineas').select('id, tipo').eq('venta_id', ventaId), 'líneas')!;
  const lineaDe = (plan: boolean) => [{ lineaId: lineas.find((l) => (l.tipo === 'PLAN') === plan)!.id as string, cantidad: 1 }];
  if (usadas) bien(await admin.from('suscripciones').update({ sesiones_restantes: 4 - usadas }).eq('id', susId), 'uso');
  const devolver = (simular: boolean, soloLineas: ReturnType<typeof lineaDe> | null = null) => admin.rpc('devolver_venta_pos', {
    p_devolucion_id: idUnico('dev'), p_venta_id: ventaId, p_studio_id: studio.studioId, p_lineas: soloLineas, p_motivo: 'prueba',
    p_caja_id: null, p_por: studio.authUserId, p_por_nombre: 'Prueba', p_simular: simular,
  });
  const como = async () => {
    const s = bien(await admin.from('suscripciones').select('estado, fecha_fin, sesiones_restantes, bolsas').eq('id', susId).single(), 'leer compra')!;
    const v = bien(await admin.from('ventas_pos').select('importe_devuelto, devuelta_en').eq('id', ventaId).single(), 'leer venta')!;
    const bolsas = s.bolsas as { restantes: number }[] | null;
    return { estado: s.estado, fin: s.fecha_fin, quedan: s.sesiones_restantes, bolsas: bolsas?.map((b) => b.restantes) ?? null, devuelto: Number(v.importe_devuelto ?? 0), entera: v.devuelta_en !== null };
  };
  return { devolver, como, lineaDe, socioId, planId, susId };
}

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await prueba(studio); } finally { await limpiarFixtures(admin, [studio]); }
}

for (const clase of ['normal', 'combinado', 'cuota'] as const) {
  test(`${clase} sin usar: se devuelve entero y la compra queda anulada`, () => conEstudio(async (studio) => {
    const { devolver, como } = await vendido(studio, clase);
    const antes = await como();
    const previo = bien(await devolver(true), 'cálculo previo') as { r_importe_devuelto: number; r_es_total: boolean }[];
    assert.deepEqual([Number(previo[0].r_importe_devuelto), previo[0].r_es_total], [69, true]);
    assert.deepEqual(await como(), antes, 'el cálculo previo no escribe');
    bien(await devolver(false), 'devolución');
    assert.deepEqual(await como(), { estado: 'CANCELADA', fin: clase === 'cuota' ? null : dia(20), quedan: 0, bolsas: clase === 'combinado' ? [0, 0] : null, devuelto: 69, entera: true });
    assert.match((await devolver(false)).error?.message ?? '', /NADA_QUE_DEVOLVER/);
  }));
}

test('empezado: se dice antes de devolver el dinero, y nada cambia', () => conEstudio(async (studio) => {
  const { devolver, como } = await vendido(studio, 'normal', 1);
  const antes = await como();
  for (const simular of [true, false]) assert.match((await devolver(simular)).error?.message ?? '', /BONO_YA_EMPEZADO:Mix 4:1/, `simular=${simular}`);
  assert.equal(Number((await devolver(true)).error?.details), 69, 'el importe va en el detalle: hace falta para apuntar un dinero que ya se devolvió fuera');
  assert.deepEqual(await como(), antes);
}));

test('dos a la vez: se devuelve una', () => conEstudio(async (studio) => {
  const { devolver, como } = await vendido(studio, 'combinado');
  const r = await Promise.all([devolver(false), devolver(false)]);
  assert.equal(r.filter((x) => !x.error).length, 1);
  assert.equal((await como()).devuelto, 69);
}));

test('renovada con otro recibo: la venta original no se devuelve, y nada cambia', () => conEstudio(async (studio) => {
  for (const clase of ['normal', 'cuota'] as const) {
    const { devolver, como, socioId, susId } = await vendido(studio, clase);
    bien(await admin.from('recibos').insert({
      id: idUnico('rec'), studio_id: studio.studioId, socio_id: socioId, suscripcion_id: susId, concepto: 'Renovación', importe: 69,
      estado: 'COBRADO', fecha_vencimiento: dia(-1), es_renovacion: true,
    }), 'recibo de la renovación');
    const antes = await como();
    for (const simular of [true, false]) assert.match((await devolver(simular)).error?.message ?? '', /COMPRA_RENOVADA:Mix 4/, `${clase}, simular=${simular}`);
    assert.deepEqual(await como(), antes);
  }
}));

test('cambiada por otra cuota: la venta original no se devuelve, y ninguna de las dos cambia', () => conEstudio(async (studio) => {
  for (const comoSeCambio of ['camb', 'renov', 'otra vez la misma']) {
    const { devolver, como, socioId, planId, susId } = await vendido(studio, 'cuota');
    const otroPlan = idUnico('plan');
    bien(await admin.from('planes_tarifa').insert({ id: otroPlan, studio_id: studio.studioId, nombre: 'Otra', precio: 69, tipo: 'MENSUAL', activo: true }), 'otra tarifa');
    const cambio = { p_studio_id: studio.studioId, p_socio_id: socioId, p_sus_actual_id: susId, p_plan_nuevo_id: otroPlan, p_hoy: dia(0), p_fecha_fin_esperada: dia(20) };
    if (comoSeCambio === 'otra vez la misma') {
      // Cancelada en la ficha y dada otra vez: la nueva hereda el periodo ya pagado, a 0 €.
      bien(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId), 'baja a mano');
      bien(await admin.from('suscripciones').insert({ id: `sus-${comoSeCambio}-${susId}`, studio_id: studio.studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA', fecha_inicio: dia(0), fecha_fin: dia(20) }), 'otra vez');
    } else bien(comoSeCambio === 'camb'
      ? await admin.rpc('cambiar_cuota_con_diferencia', { ...cambio, p_importe: 10, p_concepto: 'Diferencia' })
      : await admin.rpc('cambiar_cuota_al_renovar', cambio), 'cambio de cuota');
    const antes = await como();
    for (const simular of [true, false]) assert.match((await devolver(simular)).error?.message ?? '', /COMPRA_CAMBIADA:Mix 4/, `${comoSeCambio}, simular=${simular}`);
    assert.deepEqual(await como(), antes);
    const nueva = bien(await admin.from('suscripciones').select('estado, fecha_fin').eq('id', `sus-${comoSeCambio}-${susId}`).single(), 'la nueva')!;
    assert.deepEqual(nueva, { estado: 'ACTIVA', fecha_fin: dia(20) });
  }
}));

test('cuota devuelta: reactivarla es empezar otro periodo, no recuperar el que se devolvió', () => conEstudio(async (studio) => {
  const caso = async (devuelta: 'nada' | 'todo' | 'solo la cuota' | 'solo lo otro') => {
    const v = await vendido(studio, 'cuota', 0, devuelta.startsWith('solo'));
    if (devuelta !== 'nada') bien(await v.devolver(false, devuelta === 'todo' ? null : v.lineaDe(devuelta === 'solo la cuota')), 'devolución');
    if (devuelta === 'nada' || devuelta === 'solo lo otro') bien(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', v.susId), 'baja a mano');
    const anterior = bien(await admin.rpc('periodo_cuota_anterior', { p_studio_id: studio.studioId, p_socio_id: v.socioId, p_plan_id: v.planId, p_hoy: dia(0) }), 'periodo anterior') as { estado: string } | null;
    const r = bien(await admin.rpc('reactivar_suscripcion', {
      p_studio_id: studio.studioId, p_suscripcion_id: v.susId, p_hoy: dia(0), p_ciclo: { fecha_fin: dia(30), sesiones_restantes: null, importe: 69, concepto: 'Mensual' },
      p_recibo_id: `rec-${v.susId}`, p_cortesia_autorizada: false, p_confirmar: false, p_importe_esperado: null, p_auditoria: null,
    }), 'reactivar') as { caso: string; importe: number };
    return [anterior?.estado ?? null, r.caso, Number(r.importe)];
  };
  assert.deepEqual(await caso('nada'), ['pagado', 'PERIODO_PAGADO', 0], 'cancelada sin devolver: su periodo sigue pagado');
  assert.deepEqual(await caso('todo'), [null, 'NUEVO_CICLO', 69], 'devuelta: se cobra');
  assert.deepEqual(await caso('solo la cuota'), [null, 'NUEVO_CICLO', 69], 'devuelta ella sola de un ticket con más cosas: se cobra');
  assert.deepEqual(await caso('solo lo otro'), ['pagado', 'PERIODO_PAGADO', 0], 'devuelto solo lo otro: la cuota sigue pagada');
}));

test('cuota devuelta con su renovación a medias: reactivarla no crea un segundo recibo', () => conEstudio(async (studio) => {
  for (const estado of ['PENDIENTE', 'EN_CURSO'] as const) {
    const v = await vendido(studio, 'cuota');
    bien(await v.devolver(false), 'devolución');
    bien(await admin.from('recibos').insert({
      id: idUnico('rec'), studio_id: studio.studioId, socio_id: v.socioId, suscripcion_id: v.susId, concepto: 'Renovación', importe: 69,
      estado, fecha_vencimiento: dia(0), es_renovacion: true,
    }), 'recibo que ella dejó a medias');
    const r = await admin.rpc('reactivar_suscripcion', {
      p_studio_id: studio.studioId, p_suscripcion_id: v.susId, p_hoy: dia(0), p_ciclo: { fecha_fin: dia(30), sesiones_restantes: null, importe: 69, concepto: 'Mensual' },
      p_recibo_id: `rec-${v.susId}`, p_cortesia_autorizada: false, p_confirmar: false, p_importe_esperado: null, p_auditoria: null,
    });
    assert.match(r.error?.message ?? '', /REVISAR_PAGO/, estado);
  }
}));

test('cuota vendida por error, cancelada y cobrada otra vez el mismo día: la primera venta sí se devuelve', () => conEstudio(async (studio) => {
  for (const como of ['venta', 'recibo'] as const) {
    const v = await vendido(studio, 'cuota');
    const primera = bien(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', v.susId).select('fecha_fin').single(), 'baja a mano')!;
    const buena = idUnico('sus');
    const entregar = async () => bien(await admin.from('suscripciones').insert({ id: buena, studio_id: studio.studioId, socio_id: v.socioId, plan_id: v.planId, estado: 'ACTIVA', fecha_inicio: dia(0), fecha_fin: primera.fecha_fin }), 'la buena');
    if (como === 'venta') {
      // La mensual no se vuelve a vender en la Caja con el periodo pagado (PERIODO_YA_PAGADO); la trimestral, sí.
      bien(await admin.from('planes_tarifa').update({ periodicidad_meses: 3 }).eq('id', v.planId), 'trimestral');
      const venta = idUnico('vpos');
      bien(await admin.rpc('registrar_venta_pos', {
        p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: v.socioId, p_lineas: [{ tipo: 'PLAN', referenciaId: v.planId, cantidad: 1 }],
        p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'EFECTIVO', p_caja_id: null,
        p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: 69, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null,
      }), 'su venta');
      await entregar();
      bien(await admin.from('ventas_pos_lineas').update({ suscripcion_id: buena }).eq('venta_id', venta).eq('tipo', 'PLAN'), 'su línea');
    } else {
      await entregar();
      bien(await admin.from('recibos').insert({ id: `rec-${buena}`, studio_id: studio.studioId, socio_id: v.socioId, suscripcion_id: buena, concepto: 'Cuota', importe: 69, estado: 'COBRADO', fecha_vencimiento: dia(0), fecha_cobro: dia(0) }), 'su recibo');
    }
    bien(await v.devolver(true), `cálculo previo (${como})`);
    bien(await v.devolver(false), `devolución (${como})`);
    const quedan = bien(await admin.from('suscripciones').select('id, estado').in('id', [v.susId, buena]), 'quedan')!;
    assert.deepEqual(Object.fromEntries(quedan.map((s) => [s.id, s.estado])), { [v.susId]: 'CANCELADA', [buena]: 'ACTIVA' }, como);
  }
}));
