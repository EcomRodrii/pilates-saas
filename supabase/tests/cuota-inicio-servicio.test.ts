// Venta anticipada de una cuota, contra una base real: la Caja no la vende ni se activa sobre una tarifa que la Caja
// ya haya vendido (también a la vez), y una cuota sin empezar no regala clases teniendo un bono. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { leerPresupuesto } from '../../lib/pos/total-esperado.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-is-${process.pid}-${Date.now()}-${n++}`;
const dia = (d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() + d * 86_400_000));
const alta = async (tabla: string, fila: Record<string, unknown>) => {
  const { error } = await admin.from(tabla).insert(fila);
  assert.equal(error, null, error?.message);
  return fila.id as string;
};

async function conEstudio(cuerpo: (studio: StudioFixture, socio: string) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    await cuerpo(studio, await crearSocia(admin, studio.studioId));
  } finally {
    // Ventas y recibos no caen con el estudio (`on delete restrict`): primero las líneas.
    const ventas = ((await admin.from('ventas_pos').select('id').eq('studio_id', studio.studioId)).data ?? []).map((v) => v.id as string);
    if (ventas.length) await admin.from('ventas_pos_lineas').delete().in('venta_id', ventas);
    for (const t of ['ventas_pos', 'plazas_fijas', 'reservas', 'recibos', 'suscripciones', 'planes_tarifa', 'socios']) await admin.from(t).delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

const cuota = (studioId: string, extra: Record<string, unknown> = {}) => alta('planes_tarifa', {
  id: unico('plan'), studio_id: studioId, nombre: 'Mensual', tipo: 'MENSUAL', precio: 69, activo: true, controla_capacidad: true, limite_mensual: 8, ...extra,
});
const ponerInicio = (planId: string, fecha: string) => admin.from('planes_tarifa').update({ inicio_servicio: fecha }).eq('id', planId);

/** Los argumentos de una venta de Caja de esa tarifa, con el total que presupuesta la propia base. */
async function argumentosDeVenta(studio: StudioFixture, socio: string, planId: string) {
  const base = {
    p_studio_id: studio.studioId, p_socio_id: socio, p_lineas: [{ tipo: 'PLAN', referenciaId: planId, cantidad: 1 }],
    p_descuento_tipo: null, p_descuento_valor: null, p_codigo_descuento_id: null, p_metodo_pago: 'TARJETA', p_caja_id: null,
    p_vendido_por: studio.authUserId, p_vendido_por_nombre: 'Prueba', p_efectivo_recibido: null, p_idempotencia_clave: null,
    p_estado_inicial: 'PENDIENTE_PAGO', p_notas: null,
  };
  const pres = await admin.rpc('registrar_venta_pos', { ...base, p_venta_id: unico('vpos'), p_solo_calcular: true });
  const total = leerPresupuesto(pres.error?.message ?? '')?.total;
  assert.ok(total !== undefined, pres.error?.message);
  return { ...base, p_venta_id: unico('vpos'), p_total_esperado: total, p_solo_calcular: false };
}

const ventasDe = async (studioId: string) => (await admin.from('ventas_pos').select('id').eq('studio_id', studioId)).data?.length;

test('la Caja no vende una tarifa con inicio futuro, y no queda venta', () => conEstudio(async (studio, socio) => {
  // El presupuesto también escribe las líneas (y se deshace): la fecha se pone después.
  const planId = await cuota(studio.studioId);
  const args = await argumentosDeVenta(studio, socio, planId);
  assert.equal((await ponerInicio(planId, dia(30))).error, null);
  const r = await admin.rpc('registrar_venta_pos', args);
  assert.match(r.error?.message ?? '', /INICIO_FUTURO/);
  assert.equal(await ventasDe(studio.studioId), 0);
}));

test('una tarifa que la Caja ya vendió, aunque siga sin cobrar, no puede pasar a venta anticipada', () => conEstudio(async (studio, socio) => {
  const planId = await cuota(studio.studioId);
  const r = await admin.rpc('registrar_venta_pos', await argumentosDeVenta(studio, socio, planId));
  assert.equal(r.error, null, r.error?.message);
  assert.match((await ponerInicio(planId, dia(30))).error?.message ?? '', /INICIO_CON_CLIENTES/);
}));

/** La segunda conexión tiene que estar ESPERANDO a la primera antes de que esta confirme: si no, no es una carrera. */
async function hastaQueEspere(pid: number) {
  const sql = sqlLocal();
  try {
    for (let i = 0; i < 200; i++) {
      const [f] = await sql`select wait_event_type from pg_stat_activity where pid = ${pid}`;
      if (f?.wait_event_type === 'Lock') return;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.fail('la segunda operación no llegó a esperar a la primera');
  } finally {
    await sql.end();
  }
}

for (const primero of ['la fecha', 'la Caja'] as const) {
  test(`fecha de inicio y venta de Caja a la vez (primero ${primero}): la segunda se rechaza`, () => conEstudio(async (studio, socio) => {
    const planId = await cuota(studio.studioId);
    const args = await argumentosDeVenta(studio, socio, planId);
    const [a, b] = [sqlLocal(), sqlLocal()];
    try {
      type Sql = typeof a;
      const fecha = (s: Sql) => s`update planes_tarifa set inicio_servicio = ${dia(30)} where id = ${planId}`;
      const caja = (s: Sql) => s`select registrar_venta_pos(
        p_venta_id => ${args.p_venta_id}, p_studio_id => ${args.p_studio_id}, p_socio_id => ${args.p_socio_id},
        p_lineas => ${a.json(args.p_lineas)}, p_descuento_tipo => null, p_descuento_valor => null,
        p_codigo_descuento_id => null, p_metodo_pago => 'TARJETA', p_caja_id => null,
        p_vendido_por => ${args.p_vendido_por}, p_vendido_por_nombre => 'Prueba', p_efectivo_recibido => null,
        p_idempotencia_clave => null, p_estado_inicial => 'PENDIENTE_PAGO', p_notas => null,
        p_total_esperado => ${args.p_total_esperado}, p_solo_calcular => false)`;
      const [{ pid }] = await b`select pg_backend_pid() as pid`;
      let segunda!: Promise<string>;
      await a.begin(async (t) => {
        const tx = t as unknown as Sql; // la transacción se usa igual que la conexión
        await (primero === 'la fecha' ? fecha(tx) : caja(tx));
        segunda = (primero === 'la fecha' ? caja(b) : fecha(b)).then(() => 'entró', (e: Error) => e.message);
        await hastaQueEspere(pid);
      });
      assert.match(await segunda, primero === 'la fecha' ? /INICIO_FUTURO/ : /INICIO_CON_CLIENTES/);
      assert.equal(await ventasDe(studio.studioId), primero === 'la fecha' ? 0 : 1);
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
  }));
}

test('cuota sin empezar y bono vigente: la clase se descuenta del bono; sin bono no se entra', () => conEstudio(async (studio, socio) => {
  const studioId = studio.studioId;
  const tipo = await alta('tipos_clase', { id: unico('tipo'), studio_id: studioId, nombre: 'Reformer' });
  const clase = (dias: number) => {
    const inicio = Date.now() + dias * 86_400_000;
    return alta('sesiones', {
      id: unico('ses'), studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 5,
      inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 3_000_000).toISOString(),
    });
  };
  const reservar = (sesion: string) => admin.rpc('reservar_plaza_con_cobertura', {
    p_studio_id: studioId, p_sesion_id: sesion, p_socio_id: socio, p_reserva_id: unico('res-m'),
  });
  const planId = await cuota(studioId, { inicio_servicio: dia(30) });
  const susId = await alta('suscripciones', {
    id: unico('sus'), studio_id: studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA',
    fecha_inicio: dia(30), fecha_fin: dia(43), derechos_desde: dia(30),
  });
  assert.match((await reservar(await clase(3))).error?.message ?? '', /SIN_ENTITLEMENT/);

  // El panel tiene que poder leer la fecha con la sesión de la propietaria.
  const panel = await studio.comoPropietaria.from('suscripciones').select('derechos_desde').eq('id', susId).single();
  assert.equal(panel.data?.derechos_desde, dia(30), panel.error?.message);

  const planBono = await alta('planes_tarifa', { id: unico('plan'), studio_id: studioId, nombre: 'Bono', tipo: 'BONO', precio: 69, sesiones: 2 });
  const bono = await alta('suscripciones', {
    id: unico('sus'), studio_id: studioId, socio_id: socio, plan_id: planBono, estado: 'ACTIVA', fecha_inicio: dia(-1), sesiones_restantes: 2,
  });
  const r = await reservar(await clase(4));
  assert.equal(r.error, null, r.error?.message);
  assert.equal((await admin.from('suscripciones').select('sesiones_restantes').eq('id', bono).single()).data?.sesiones_restantes, 1);
}));

/** Cuota comprada y sin empezar (como la deja la compra online) y otra tarifa a la que intentar cambiar. */
async function comprada(studio: StudioFixture, socio: string) {
  const inicio = dia(30);
  const planId = await cuota(studio.studioId, { inicio_servicio: inicio });
  const otro = await cuota(studio.studioId, { precio: 59 });
  const susId = await alta('suscripciones', {
    id: unico('sus'), studio_id: studio.studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA',
    fecha_inicio: inicio, fecha_fin: dia(43), derechos_desde: inicio,
  });
  const intacta = async () => {
    const { data } = await admin.from('suscripciones').select('id, plan_id, estado, derechos_desde').eq('socio_id', socio);
    assert.deepEqual(data, [{ id: susId, plan_id: planId, estado: 'ACTIVA', derechos_desde: inicio }]);
  };
  return { planId, otro, susId, inicio, intacta };
}

test('el navegador no puede adelantar ni borrar la fecha de derechos', () => conEstudio(async (studio, socio) => {
  const { susId, intacta } = await comprada(studio, socio);
  for (const derechos_desde of [null, dia(0), dia(60)]) {
    const r = await studio.comoPropietaria.from('suscripciones').update({ derechos_desde }).eq('id', susId);
    assert.equal(r.error?.code, '42501', r.error?.message);
    assert.match(r.error?.message ?? '', /SUSCRIPCION_SOLO_SERVIDOR/);
  }
  await intacta();
}));

test('una cuota sin empezar no se cambia de plan por ningún camino', () => conEstudio(async (studio, socio) => {
  const { otro, susId, intacta } = await comprada(studio, socio);
  const cambio = {
    p_studio_id: studio.studioId, p_socio_id: socio, p_sus_actual_id: susId, p_plan_nuevo_id: otro,
    p_hoy: dia(0), p_fecha_fin_esperada: dia(43),
  };
  const nueva = unico('sus');
  const intentos = {
    'al renovar': () => admin.rpc('cambiar_cuota_al_renovar', cambio),
    'con diferencia': () => admin.rpc('cambiar_cuota_con_diferencia', { ...cambio, p_importe: 10, p_concepto: 'Diferencia' }),
    'asignar desde la ficha': () => admin.rpc('asignar_plan_completo', {
      p_studio_id: studio.studioId, p_socio_id: socio,
      p_suscripcion: { id: nueva, studio_id: studio.studioId, socio_id: socio, plan_id: otro, estado: 'ACTIVA', fecha_inicio: dia(0), es_cortesia: true },
      p_recibo_cuota: null, p_matricula: 'NO', p_matricula_recibo_id: null, p_cancelar: [susId],
      p_auditoria: { tabla: 'suscripciones', fila_id: nueva, studio_id: studio.studioId, socio_id: socio, operacion: 'INSERT', contexto: { accion: 'PRUEBA' } },
    }),
    'escribiendo el plan': () => admin.from('suscripciones').update({ plan_id: otro }).eq('id', susId),
  };
  for (const [camino, intento] of Object.entries(intentos)) {
    const r = await intento();
    assert.match(r.error?.message ?? '', /CUOTA_SIN_EMPEZAR/, camino);
    await intacta();
  }
  // Otra mensual no nace delante de la comprada, y reintentar la ya entregada sigue contestando «ya existía».
  const otra = { studio_id: studio.studioId, socio_id: socio, estado: 'ACTIVA', fecha_inicio: dia(0) };
  assert.match((await admin.from('suscripciones').insert({ ...otra, id: unico('sus'), plan_id: otro })).error?.message ?? '', /CUOTA_SIN_EMPEZAR/);
  assert.equal((await admin.from('suscripciones').insert({ ...otra, id: susId, plan_id: otro })).error?.code, '23505');
  await intacta();
  // Cancelarla sigue como siempre.
  assert.equal((await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId)).error, null);
}));

// La plaza fija sin confirmar retiene la fila de la clienta (clave foránea): el cambio de plan espera y, al entrar, se
// rechaza igual. La plaza queda dada con la cuota comprada.
test('cambiar de plan mientras se le da una plaza fija: el cambio no entra', () => conEstudio(async (studio, socio) => {
  const { otro, susId, inicio, intacta } = await comprada(studio, socio);
  const studioId = studio.studioId;
  const tipo = await alta('tipos_clase', { id: unico('tipo'), studio_id: studioId, nombre: 'Reformer' });
  const sala = await alta('salas', { id: unico('sala'), studio_id: studioId, nombre: 'Sala' });
  const fila = {
    id: unico('pf'), studio_id: studioId, socio_id: socio, dia_semana: 1, hora_inicio: '10:00', sala_id: sala,
    tipo_clase_id: tipo, vigencia_desde: inicio,
  };
  const [a, b] = [sqlLocal(), sqlLocal()];
  try {
    type Sql = typeof a;
    const [{ pid }] = await b`select pg_backend_pid() as pid`;
    let segunda!: Promise<string>;
    await a.begin(async (t) => {
      const tx = t as unknown as Sql;
      await tx`select dar_plaza_fija_con_cupo(${studioId}, ${a.json(fila)}, ${5})`;
      segunda = b`select cambiar_cuota_al_renovar(${studioId}, ${socio}, ${susId}, ${otro}, ${dia(0)}, ${dia(43)})`
        .then(() => 'entró', (e: Error) => e.message);
      await hastaQueEspere(pid);
    });
    assert.match(await segunda, /CUOTA_SIN_EMPEZAR/);
    await intacta();
    assert.equal((await admin.from('plazas_fijas').select('id').eq('studio_id', studioId)).data?.length, 1);
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
}));
