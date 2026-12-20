// Reactivar una suscripción cancelada (migr 20261220200000, `reactivar_suscripcion`),
// contra una base de datos real. La tabla de decisiones del producto:
//  · periodo pagado y vigente → sin cobrar, con lo que le quedaba;
//  · periodo vencido → ciclo nuevo con su recibo (nunca acceso gratis sin querer);
//  · recibo pendiente del periodo → ese mismo, sin duplicar;
//  · pausada → se reanuda (no se reactiva);
//  · cortesía → sin cobrar, solo con permiso, y queda auditada;
//  · Stripe → no se toca ni se crea recibo local.
// Y además: sin una segunda cuota mensual, importe confirmado igual al consultado, y el
// navegador ya no reactiva. Más: Stripe convive con un bono en el alta, y el periodo
// heredado se comprueba dentro de la transacción del alta. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';

const admin = clienteAdminLocal();
let n = 0;
const idUnico = (p: string) => `${p}-react-${process.pid}-${Date.now()}-${++n}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const HOY = dia(0);

async function conEstudio(prueba: (studio: StudioFixture) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await prueba(studio);
  } finally {
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function nuevoPlan(studioId: string, tipo: 'MENSUAL' | 'BONO', precio = 50) {
  const id = idUnico('plan');
  const { error } = await admin.from('planes_tarifa').insert(tipo === 'MENSUAL'
    ? { id, studio_id: studioId, nombre: 'Mensual', precio, tipo, activo: true, periodicidad_meses: 1 }
    : { id, studio_id: studioId, nombre: 'Bono 10', precio, tipo, sesiones: 10, activo: true });
  assert.ok(!error, error?.message);
  return id;
}

async function sus(studioId: string, socio: string, plan: string, o: Record<string, unknown> = {}) {
  const id = idUnico('sus');
  const { error } = await admin.from('suscripciones').insert({
    id, studio_id: studioId, socio_id: socio, plan_id: plan, estado: 'CANCELADA', fecha_inicio: dia(-20), fecha_fin: dia(10), ...o,
  });
  assert.ok(!error, error?.message);
  return id;
}

async function recibo(studioId: string, socio: string, susId: string, estado: string, importe = 50) {
  const id = `rec-${idUnico('r')}`;
  const { error } = await admin.from('recibos').insert({
    id, studio_id: studioId, socio_id: socio, suscripcion_id: susId, concepto: 'Cuota', importe, estado,
    fecha_vencimiento: dia(-20), fecha_cobro: estado === 'COBRADO' ? dia(-20) : null, intentos_reintento: 0,
    anulado_en: estado === 'ANULADO' ? new Date().toISOString() : null,
  });
  assert.ok(!error, error?.message);
  return id;
}

type OpcionesReactivar = { confirmar?: boolean; importe?: number; cortesia?: boolean; ciclo?: Record<string, unknown>; caso?: string };
/** Como la pantalla: al confirmar manda el caso que vio en la consulta (salvo que se fuerce otro). */
async function reactivar(studio: StudioFixture, susId: string, o: OpcionesReactivar = {}) {
  let caso = o.caso;
  if (o.confirmar && caso === undefined) caso = (await reactivarRpc(studio, susId, { ...o, confirmar: false })).data?.caso;
  return reactivarRpc(studio, susId, { ...o, caso });
}
function reactivarRpc(studio: StudioFixture, susId: string, o: OpcionesReactivar) {
  const ciclo = o.ciclo ?? { fecha_fin: dia(30), sesiones_restantes: null, importe: 50, concepto: 'Mensual' };
  return admin.rpc('reactivar_suscripcion', {
    p_studio_id: studio.studioId, p_suscripcion_id: susId, p_hoy: HOY,
    p_ciclo: o.confirmar ? { ...ciclo, caso_esperado: o.caso ?? null } : ciclo,
    p_recibo_id: `rec-react-${idUnico('x').replace(/[^A-Za-z0-9_-]/g, '')}`,
    p_cortesia_autorizada: o.cortesia ?? false, p_confirmar: o.confirmar ?? false, p_importe_esperado: o.importe ?? null,
    p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: susId, operacion: 'UPDATE', contexto: { accion: 'SUSCRIPCION_REACTIVADA' } },
  });
}

const recibosDe = async (susId: string) =>
  ((await admin.from('recibos').select('id, estado, importe').eq('suscripcion_id', susId)).data ?? []) as { id: string; estado: string; importe: number }[];
const leer = async (susId: string) =>
  (await admin.from('suscripciones').select('estado, fecha_fin, fecha_inicio, sesiones_restantes, baja_al_vencer').eq('id', susId).single()).data;

test('reactivar: periodo pagado y vigente → sin cobrar y con su fecha', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    await recibo(studio.studioId, socio, s, 'COBRADO');
    const c = await reactivar(studio, s);
    assert.ok(!c.error, c.error?.message);
    assert.deepEqual([c.data.caso, Number(c.data.importe)], ['PERIODO_PAGADO', 0]);
    assert.equal((await leer(s))?.estado, 'CANCELADA', 'consultar no escribe');
    const r = await reactivar(studio, s, { confirmar: true, importe: 0 });
    assert.ok(!r.error, r.error?.message);
    const tras = await leer(s);
    assert.deepEqual([tras?.estado, tras?.fecha_fin, tras?.baja_al_vencer], ['ACTIVA', dia(10), false]);
    assert.equal((await recibosDe(s)).length, 1, 'ningún recibo nuevo');
  });
});

test('reactivar: periodo vencido → ciclo nuevo desde hoy con su recibo', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'), { fecha_fin: dia(-5) });
    await recibo(studio.studioId, socio, s, 'COBRADO');
    const c = await reactivar(studio, s);
    assert.deepEqual([c.data.caso, Number(c.data.importe)], ['NUEVO_CICLO', 50]);
    // El importe tiene que ser el que se vio.
    assert.match((await reactivar(studio, s, { confirmar: true, importe: 0 })).error?.message ?? '', /REACTIVACION_CAMBIADA/);
    assert.equal((await leer(s))?.estado, 'CANCELADA');
    const r = await reactivar(studio, s, { confirmar: true, importe: 50 });
    assert.ok(!r.error, r.error?.message);
    const tras = await leer(s);
    assert.deepEqual([tras?.estado, tras?.fecha_inicio, tras?.fecha_fin], ['ACTIVA', HOY, dia(30)]);
    const pendientes = (await recibosDe(s)).filter(x => x.estado === 'PENDIENTE');
    assert.deepEqual(pendientes.map(x => Number(x.importe)), [50]);
    // Y no se pide un importe por encima del precio del plan.
    const otra = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'BONO', 80), { fecha_fin: dia(-5), sesiones_restantes: 0 });
    const caro = await reactivar(studio, otra, { ciclo: { fecha_fin: dia(90), sesiones_restantes: 10, importe: 500, concepto: 'Bono' } });
    assert.equal(caro.error?.code, '22023', caro.error?.message);
  });
});

test('reactivar: un recibo pendiente del periodo se recupera, no se duplica', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    const pendiente = await recibo(studio.studioId, socio, s, 'PENDIENTE', 45);
    const c = await reactivar(studio, s);
    assert.deepEqual([c.data.caso, Number(c.data.importe), c.data.recibo_id], ['RECIBO_PENDIENTE', 45, pendiente]);
    assert.ok(!(await reactivar(studio, s, { confirmar: true, importe: 45 })).error);
    const rs = await recibosDe(s);
    assert.deepEqual(rs.map(x => x.id), [pendiente]);
    assert.equal((await leer(s))?.estado, 'ACTIVA');
  });
});

test('reactivar: un recibo anulado o devuelto no cubre el periodo → ciclo nuevo cobrado', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    for (const estado of ['ANULADO', 'DEVUELTO']) {
      const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
      await recibo(studio.studioId, socio, s, estado);
      const c = await reactivar(studio, s);
      assert.equal(c.data.caso, 'NUEVO_CICLO', estado);
    }
  });
});

test('reactivar: una pausada no se reactiva (se reanuda con «Reanudar»), Stripe no se toca, y nunca dos cuotas mensuales', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const pausada = await sus(studio.studioId, socio, cuota, { estado: 'PAUSADA' });
    assert.match((await reactivar(studio, pausada)).error?.message ?? '', /CUOTA_PAUSADA/);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', pausada);

    const stripe = await sus(studio.studioId, socio, cuota, { stripe_subscription_id: 'sub_ficticia_react', fecha_fin: dia(-5) });
    assert.match((await reactivar(studio, stripe, { confirmar: true, importe: 50 })).error?.message ?? '', /CUOTA_STRIPE/);
    assert.equal((await recibosDe(stripe)).length, 0, 'sin recibo local para una cuota de Stripe');

    await sus(studio.studioId, socio, cuota, { estado: 'ACTIVA' });
    assert.match((await reactivar(studio, pausada)).error?.message ?? '', /CUOTA_DUPLICADA/);
  });
});

test('reactivar: una cortesía, solo autorizada, sin cobro, sin renovarse y auditada', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'), { es_cortesia: true, baja_al_vencer: true, fecha_fin: dia(-5) });
    assert.match((await reactivar(studio, s)).error?.message ?? '', /SIN_PERMISO_CORTESIA/);
    const c = await reactivar(studio, s, { cortesia: true });
    assert.deepEqual([c.data.caso, Number(c.data.importe)], ['CORTESIA', 0]);
    assert.ok(!(await reactivar(studio, s, { cortesia: true, confirmar: true, importe: 0 })).error);
    const tras = await leer(s);
    assert.deepEqual([tras?.estado, tras?.baja_al_vencer, tras?.fecha_fin], ['ACTIVA', true, dia(30)]);
    assert.equal((await recibosDe(s)).length, 0);
    const { data: audit } = await admin.from('auditoria_estudio').select('despues').eq('studio_id', studio.studioId).eq('fila_id', s);
    assert.ok((audit ?? []).some(a => (a.despues as { caso?: string })?.caso === 'CORTESIA'), 'queda registrada');
  });
});

test('reactivar: el navegador ya no reactiva, y la función no se puede llamar desde el cliente', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    await recibo(studio.studioId, socio, s, 'COBRADO');
    const upd = await studio.comoPropietaria.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', s);
    assert.match(upd.error?.message ?? '', /REACTIVAR_POR_SERVIDOR/);
    const rpc = await studio.comoPropietaria.rpc('reactivar_suscripcion', {
      p_studio_id: studio.studioId, p_suscripcion_id: s, p_hoy: HOY, p_ciclo: null, p_recibo_id: null,
      p_cortesia_autorizada: true, p_confirmar: true, p_importe_esperado: 0, p_auditoria: {},
    });
    assert.ok(rpc.error, 'el cliente no ejecuta reactivar_suscripcion');
    assert.equal((await leer(s))?.estado, 'CANCELADA');
  });
});

test('alta: con una cuota de Stripe activa se puede asignar un bono (no la toca); otra cuota mensual, no', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const bono = await nuevoPlan(studio.studioId, 'BONO', 80);
    const stripe = await sus(studio.studioId, socio, cuota, { estado: 'ACTIVA', stripe_subscription_id: 'sub_ficticia_alta' });
    const alta = (planId: string, cancelar: string[], susId = idUnico('sus')) => admin.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio,
      p_suscripcion: { id: susId, studio_id: studio.studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA', fecha_inicio: HOY, es_cortesia: false, baja_al_vencer: false,
        ...(planId === bono ? { sesiones_restantes: 10, fecha_fin: dia(90) } : { fecha_fin: dia(30) }) },
      p_recibo_cuota: { id: `rec-c-${susId}`, studio_id: studio.studioId, socio_id: socio, suscripcion_id: susId, concepto: 'Plan', importe: 50, estado: 'PENDIENTE', fecha_vencimiento: HOY },
      p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${susId}`, p_cancelar: cancelar,
      p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: susId, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
    });
    // Pedir darla de baja para un bono es una ficha desfasada: la base no la cuenta.
    assert.match((await alta(bono, [stripe])).error?.message ?? '', /PLAN_ANTERIOR_CAMBIADO/);
    const r = await alta(bono, []);
    assert.ok(!r.error, r.error?.message);
    assert.equal((await leer(stripe))?.estado, 'ACTIVA', 'la cuota de Stripe sigue igual');
    assert.match((await alta(cuota, [stripe])).error?.message ?? '', /CUOTA_STRIPE/);
  });
});

test('alta: el periodo ya pagado se comprueba DENTRO de la transacción (si el recibo se anuló, no se guarda nada)', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const vieja = await sus(studio.studioId, socio, cuota);
    const cobrado = await recibo(studio.studioId, socio, vieja, 'COBRADO');
    const alta = (heredado: unknown) => {
      const susId = idUnico('sus');
      return admin.rpc('asignar_plan_completo', {
        p_studio_id: studio.studioId, p_socio_id: socio,
        p_suscripcion: { id: susId, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: HOY, fecha_fin: dia(10), es_cortesia: false, baja_al_vencer: false },
        p_recibo_cuota: null, p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${susId}`, p_cancelar: [],
        p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: susId, operacion: 'INSERT', socio_id: socio,
          contexto: { accion: 'PLAN_ASIGNADO', prorrateo_aplicable: true, periodo_heredado: heredado } },
      }).then(r => ({ ...r, susId }));
    };
    // El servidor leyó «pagado», pero el recibo se anuló entre medias: no se regala el periodo.
    assert.ok(!(await admin.from('recibos').update({ estado: 'ANULADO', anulado_en: new Date().toISOString() }).eq('id', cobrado)).error);
    const r1 = await alta({ fecha_fin: dia(10), estado: 'pagado' });
    assert.match(r1.error?.message ?? '', /PERIODO_CAMBIADO/);
    assert.equal((await admin.from('suscripciones').select('id').eq('id', r1.susId)).data?.length, 0);
    // Con lo que hay de verdad (nada que heredar), sí.
    assert.ok(!(await admin.from('recibos').update({ estado: 'COBRADO', anulado_en: null }).eq('id', cobrado)).error);
    const r2 = await alta({ fecha_fin: dia(10), estado: 'pagado' });
    assert.ok(!r2.error, r2.error?.message);
  });
});

test('Caja: las mismas reglas de cuota que el panel (ni segunda cuota mensual ni volver a vender un periodo ya pagado); un bono sí', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const otraCuota = await nuevoPlan(studio.studioId, 'MENSUAL', 70);
    const bono = await nuevoPlan(studio.studioId, 'BONO', 80);
    const vender = (planId: string) => admin.rpc('registrar_venta_pos', {
      p_venta_id: idUnico('vpos'), p_studio_id: studio.studioId, p_socio_id: socio,
      p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null,
      p_metodo_pago: 'TARJETA', p_caja_id: null, p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba',
      p_efectivo_recibido: null, p_idempotencia_clave: null, p_estado_inicial: 'PAGADA', p_notas: null, p_solo_calcular: true,
    });
    // Una cuota cancelada con el periodo cobrado: no se vende otra vez (se reactiva).
    const vieja = await sus(studio.studioId, socio, cuota);
    await recibo(studio.studioId, socio, vieja, 'COBRADO');
    assert.match((await vender(cuota)).error?.message ?? '', /PERIODO_YA_PAGADO/);
    // Con otra cuota mensual activa (también de Stripe): no.
    await sus(studio.studioId, socio, otraCuota, { estado: 'ACTIVA', stripe_subscription_id: 'sub_ficticia_caja' });
    assert.match((await vender(cuota)).error?.message ?? '', /CUOTA_YA_ACTIVA/);
    // Un bono convive con la cuota: sale el presupuesto (la RPC lo devuelve en su excepción).
    const pres = await vender(bono);
    assert.ok(leerPresupuesto(pres.error?.message ?? ''), pres.error?.message);
  });
});

test('reactivar lo vendido en la Caja: con la venta cobrada, sin cobrar otra vez; sin recibo ni venta cobrada, se revisa (ni doble cobro ni gratis)', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const bono = await nuevoPlan(studio.studioId, 'BONO', 80);
    const pres = await admin.rpc('registrar_venta_pos', {
      p_venta_id: idUnico('vpos'), p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: bono, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
      p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
      p_estado_inicial: 'PAGADA', p_notas: null, p_solo_calcular: true,
    });
    const total = leerPresupuesto(pres.error?.message ?? '')?.total;
    assert.ok(total, pres.error?.message);
    const venta = idUnico('vpos');
    const v = await admin.rpc('registrar_venta_pos', {
      p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: bono, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
      p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
      p_estado_inicial: 'PENDIENTE_PAGO', p_notas: null, p_total_esperado: total, p_solo_calcular: false,
    });
    try {
      assert.ok(!v.error, v.error?.message);
      const s = await sus(studio.studioId, socio, bono, { sesiones_restantes: 6, fecha_fin: dia(60) });
      assert.ok(!(await admin.from('ventas_pos_lineas').update({ suscripcion_id: s }).eq('venta_id', venta)).error);
      // Venta aún por cobrar y sin recibo propio: que lo revisen.
      assert.match((await reactivar(studio, s)).error?.message ?? '', /REVISAR_PAGO/);
      // Cobrada: es su pago; se reactiva sin cobrar y con sus 6 sesiones.
      assert.ok(!(await admin.from('ventas_pos').update({ estado: 'PAGADA', pago_estado: 'PAGADO' }).eq('id', venta)).error);
      const c = await reactivar(studio, s);
      assert.deepEqual([c.data?.caso, Number(c.data?.importe)], ['PERIODO_PAGADO', 0], c.error?.message);
      assert.ok(!(await reactivar(studio, s, { confirmar: true, importe: 0 })).error);
      const tras = await leer(s);
      assert.deepEqual([tras?.estado, tras?.sesiones_restantes], ['ACTIVA', 6]);
      assert.equal((await recibosDe(s)).length, 0);
    } finally {
      await admin.from('ventas_pos_lineas').delete().eq('venta_id', venta);
      await admin.from('ventas_pos').delete().eq('id', venta);
    }
  });
});

test('reactivar: vigente sin recibo propio ni venta (periodo heredado o importado) → se revisa, no se cobra a ciegas', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    assert.match((await reactivar(studio, s)).error?.message ?? '', /REVISAR_PAGO/);
    assert.equal((await recibosDe(s)).length, 0);
  });
});

test('alta: una cuota vendida en la Caja y aún sin entregar cuenta como cuota (no se asigna otra)', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const venta = idUnico('vpos');
    const pres = await admin.rpc('registrar_venta_pos', {
      p_venta_id: idUnico('vpos'), p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: cuota, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
      p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
      p_estado_inicial: 'PAGADA', p_notas: null, p_solo_calcular: true,
    });
    const total = leerPresupuesto(pres.error?.message ?? '')?.total;
    assert.ok(total, pres.error?.message);
    const v = await admin.rpc('registrar_venta_pos', {
      p_venta_id: venta, p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: cuota, cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
      p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
      p_estado_inicial: 'PENDIENTE_PAGO', p_notas: null, p_total_esperado: total, p_solo_calcular: false,
    });
    try {
      assert.ok(!v.error, v.error?.message);
      const susId = idUnico('sus');
      const r = await admin.rpc('asignar_plan_completo', {
        p_studio_id: studio.studioId, p_socio_id: socio,
        p_suscripcion: { id: susId, studio_id: studio.studioId, socio_id: socio, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: HOY, es_cortesia: false, baja_al_vencer: false },
        p_recibo_cuota: null, p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${susId}`, p_cancelar: [],
        p_auditoria: { studio_id: studio.studioId, actor_uid: studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: susId, operacion: 'INSERT', socio_id: socio, contexto: { accion: 'PLAN_ASIGNADO' } },
      });
      assert.match(r.error?.message ?? '', /CUOTA_EN_CAJA/);
    } finally {
      await admin.from('ventas_pos_lineas').delete().eq('venta_id', venta);
      await admin.from('ventas_pos').delete().eq('id', venta);
    }
  });
});

test('reactivar: cuota vencida con su recibo de RENOVACIÓN por cobrar → ese recibo (ningún otro); periodo también pasado → se revisa', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const plan = await nuevoPlan(studio.studioId, 'MENSUAL');
    // Venció hace 3 días; el cron creó el recibo de renovación con vencimiento ese día.
    const s = await sus(studio.studioId, socio, plan, { fecha_inicio: dia(-33), fecha_fin: dia(-3) });
    await recibo(studio.studioId, socio, s, 'COBRADO');
    const renovacion = `rec-${idUnico('ren')}`;
    assert.ok(!(await admin.from('recibos').insert({ id: renovacion, studio_id: studio.studioId, socio_id: socio, suscripcion_id: s, concepto: 'Cuota', importe: 50,
      estado: 'PENDIENTE', fecha_vencimiento: dia(-3), intentos_reintento: 0, es_renovacion: true })).error);
    const c = await reactivar(studio, s);
    assert.deepEqual([c.data?.caso, Number(c.data?.importe), c.data?.recibo_id], ['RECIBO_PENDIENTE', 50, renovacion], c.error?.message);
    assert.ok(!(await reactivar(studio, s, { confirmar: true, importe: 50 })).error);
    assert.equal((await recibosDe(s)).length, 2, 'ningún recibo nuevo: el cobro de la renovación alarga la cuota');
    assert.deepEqual([(await leer(s))?.estado, (await leer(s))?.fecha_fin], ['ACTIVA', dia(-3)], 'sigue con su fecha: la alarga el cobro de la renovación');

    // Un recibo MANUAL por cobrar de este periodo: ni se reutiliza (no alarga la cuota) ni se
    // crea otro (segundo cobro del mismo periodo): que lo revisen.
    const otraSocia = await crearSocia(admin, studio.studioId);
    const manual = await sus(studio.studioId, otraSocia, plan, { fecha_inicio: dia(-33), fecha_fin: dia(-3) });
    assert.ok(!(await admin.from('recibos').insert({ id: `rec-${idUnico('man')}`, studio_id: studio.studioId, socio_id: otraSocia, suscripcion_id: manual, concepto: 'Cuota', importe: 50,
      estado: 'PENDIENTE', fecha_vencimiento: dia(-3), intentos_reintento: 0 })).error);
    assert.match((await reactivar(studio, manual)).error?.message ?? '', /REVISAR_PAGO/);
    assert.equal((await recibosDe(manual)).length, 1);

    const vieja = await sus(studio.studioId, await crearSocia(admin, studio.studioId), plan, { fecha_inicio: dia(-80), fecha_fin: dia(-50) });
    assert.ok(!(await admin.from('recibos').insert({ id: `rec-${idUnico('ren')}`, studio_id: studio.studioId, socio_id: (await admin.from('suscripciones').select('socio_id').eq('id', vieja).single()).data?.socio_id,
      suscripcion_id: vieja, concepto: 'Cuota', importe: 50, estado: 'PENDIENTE', fecha_vencimiento: dia(-50), intentos_reintento: 0, es_renovacion: true })).error);
    assert.match((await reactivar(studio, vieja)).error?.message ?? '', /REVISAR_PAGO/);
  });
});

test('reactivar: con un recibo FALLIDO (reintentos agotados) no se reactiva: se cobra o anula antes en Pagos', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    // Vencida y con el FALLIDO de un periodo anterior: tampoco se olvida esa deuda.
    const vieja = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'), { fecha_inicio: dia(-70), fecha_fin: dia(-10) });
    await recibo(studio.studioId, socio, vieja, 'FALLIDO');
    assert.match((await reactivar(studio, vieja)).error?.message ?? '', /RECIBO_IMPAGADO/);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    await recibo(studio.studioId, socio, s, 'FALLIDO');
    assert.match((await reactivar(studio, s)).error?.message ?? '', /RECIBO_IMPAGADO/);
    assert.equal((await leer(s))?.estado, 'CANCELADA');
    assert.equal((await recibosDe(s)).length, 1);
  });
});

test('reactivar: si el caso cambió entre la consulta y la confirmación (aunque el importe coincida), no se confirma', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const s = await sus(studio.studioId, socio, await nuevoPlan(studio.studioId, 'MENSUAL'));
    await recibo(studio.studioId, socio, s, 'PENDIENTE');
    assert.match((await reactivar(studio, s, { confirmar: true, importe: 50, caso: 'NUEVO_CICLO' })).error?.message ?? '', /REACTIVACION_CAMBIADA/);
    assert.match((await reactivar(studio, s, { confirmar: true, importe: 50, caso: null as unknown as string })).error?.message ?? '', /REACTIVACION_CAMBIADA/);
    assert.equal((await leer(s))?.estado, 'CANCELADA');
  });
});

test('Caja: dos cuotas mensuales en la MISMA venta tampoco', async () => {
  await conEstudio(async studio => {
    const socio = await crearSocia(admin, studio.studioId);
    const cuota = await nuevoPlan(studio.studioId, 'MENSUAL');
    const r = await admin.rpc('registrar_venta_pos', {
      p_venta_id: idUnico('vpos'), p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: cuota, cantidad: 1 }, { tipo: 'PLAN', referenciaId: await nuevoPlan(studio.studioId, 'MENSUAL'), cantidad: 1 }],
      p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
      p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
      p_estado_inicial: 'PAGADA', p_notas: null, p_solo_calcular: true,
    });
    assert.match(r.error?.message ?? '', /CUOTA_YA_ACTIVA/);
  });
});
