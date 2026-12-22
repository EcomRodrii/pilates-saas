// «Máximo de altas activas» de una cuota (migr 20261217100000). Todo con cupo 1: es el caso que duele — la última plaza.
// Se llama con `admin` (service_role) como la app; las vías del panel (ficha) se prueban con el JWT de la propietaria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-cupo-${process.pid}-${Date.now()}-${++n}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const EN_31_MIN = () => new Date(Date.now() + 31 * 60_000).toISOString();

interface Montaje { studio: StudioFixture; plan: string }

async function conCuota<T>(maximo: number | null, fn: (m: Montaje) => Promise<T>): Promise<T> {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const plan = id('plan');
    const { error } = await admin.from('planes_tarifa').insert({
      id: plan, studio_id: studio.studioId, nombre: 'Cuota con cupo', precio: 69, tipo: 'MENSUAL', activo: true,
      ...(maximo != null ? { max_altas_activas: maximo } : {}),
    });
    assert.ok(!error, error?.message);
    return await fn({ studio, plan });
  } finally {
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

async function alta(m: Montaje, socio: string, opciones: { id?: string; estado?: string; fin?: string; cliente?: typeof admin } = {}) {
  return (opciones.cliente ?? admin).from('suscripciones').insert({
    id: opciones.id ?? id('sus'), studio_id: m.studio.studioId, socio_id: socio, plan_id: m.plan,
    estado: opciones.estado ?? 'ACTIVA', fecha_inicio: dia(-3), fecha_fin: opciones.fin ?? dia(27),
  });
}

// El alta desde la ficha del panel: desde el 20-dic va por el servidor, en una transacción
// (`asignar_plan_completo`, service_role) que aplica ella misma el cupo. El personal ya no
// inserta suscripciones con su JWT (sin política de INSERT): se comprueba abajo.
async function altaPanel(m: Montaje, socio: string) {
  const sus = id('sus');
  return admin.rpc('asignar_plan_completo', {
    p_studio_id: m.studio.studioId, p_socio_id: socio,
    p_suscripcion: { id: sus, studio_id: m.studio.studioId, socio_id: socio, plan_id: m.plan, estado: 'ACTIVA', fecha_inicio: dia(0), fecha_fin: dia(30), sesiones_restantes: null, es_cortesia: false, baja_al_vencer: false },
    p_recibo_cuota: null, p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: `rec-m-${sus}`, p_cancelar: [],
    p_auditoria: {
      studio_id: m.studio.studioId, actor_uid: m.studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus,
      operacion: 'INSERT', socio_id: socio, cambios: null, contexto: { accion: 'PLAN_ASIGNADO' }, antes: null, despues: null, motivo: null,
    },
  });
}

const reservar = (m: Montaje, clave: string, p: { expira?: string; idPlaza?: string } = {}) =>
  admin.rpc('tarifa_altas_reservar', {
    p_plan_id: m.plan, p_studio_id: m.studio.studioId, p_clave: clave, p_expira_en: p.expira ?? EN_31_MIN(),
    ...(p.idPlaza ? { p_id: p.idPlaza } : {}),
  });

// Lo que lee el panel (vía /api/planes/cupo-altas): máximo, ocupadas, reservadas en camino y las que quedan.
async function resumen(m: Montaje) {
  const { data, error } = await admin.rpc('tarifa_altas_ocupacion', { p_plan_id: m.plan, p_studio_id: m.studio.studioId });
  assert.ok(!error, error?.message);
  const f = (data as { maximo: number; vigentes: number; reservadas: number }[])[0];
  return { ...f, quedan: Math.max(0, f.maximo - f.vigentes - f.reservadas) };
}

test('de serie no hay límite: una tarifa sin máximo no cambia', async () => {
  await conCuota(null, async m => {
    for (let i = 0; i < 3; i++) {
      const { error } = await alta(m, await crearSocia(admin, m.studio.studioId));
      assert.ok(!error, error?.message);
    }
    const { data, error } = await reservar(m, id('cs'));
    assert.ok(!error, error?.message);
    assert.equal(data, null);
  });
});

test('solo una cuota puede llevar máximo, y entre 1 y 10000', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const mal = [
      { tipo: 'PUNTUAL', max_altas_activas: 1 },
      { tipo: 'MENSUAL', max_altas_activas: 0 },
      { tipo: 'MENSUAL', max_altas_activas: 10001 },
    ];
    for (const extra of mal) {
      const { error } = await admin.from('planes_tarifa').insert({ id: id('plan'), studio_id: studio.studioId, nombre: 'x', precio: 1, activo: true, ...extra });
      assert.ok(error, `debería rechazar ${JSON.stringify(extra)}`);
    }
  } finally {
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
});

test('cupo 1: dos compras simultáneas por la última plaza, solo una se aparta', async () => {
  await conCuota(1, async m => {
    const [a, b] = await Promise.all([reservar(m, id('cs-a')), reservar(m, id('cs-b'))]);
    const ok = [a, b].filter(r => !r.error);
    const llenas = [a, b].filter(r => r.error?.message.includes('CUPO_ALTAS_LLENO'));
    assert.equal(ok.length, 1, JSON.stringify([a.error, b.error]));
    assert.equal(llenas.length, 1);
    const r = await resumen(m);
    assert.deepEqual([r.maximo, r.vigentes, r.reservadas, r.quedan], [1, 0, 1, 0]);
  });
});

test('cupo 1: la misma compra reintentada no aparta una segunda plaza', async () => {
  await conCuota(1, async m => {
    const clave = id('cs');
    const a = await reservar(m, clave);
    const b = await reservar(m, clave);
    assert.ok(!a.error && !b.error);
    assert.equal(a.data, b.data);
  });
});

test('cupo 1: pago pendiente aparta la plaza; abandonado y liberado, vuelve; nunca por reloj', async () => {
  await conCuota(1, async m => {
    const clave = id('cs');
    const { data: plaza, error } = await reservar(m, clave, { expira: new Date(Date.now() - 60_000).toISOString() });
    assert.ok(!error, error?.message);
    const ref = `cs_test_${Date.now()}`;
    assert.equal((await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref })).data, true);
    // Con el plazo ya vencido, SIGUE apartada: solo se suelta cuando el cobro ya no puede completarse.
    assert.equal((await reservar(m, id('cs-otra'))).error?.message.includes('CUPO_ALTAS_LLENO'), true);
    // Un reintento del mismo intento con otra referencia no la libera, ni liberar «si es de otro cobro».
    assert.equal((await admin.rpc('tarifa_altas_liberar_si_es_de', { p_id: plaza, p_ref: 'pi_de_otro' })).data, false);
    // El cobro ya no puede ocurrir (Stripe lo confirmó): vuelve a la venta.
    assert.equal((await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref })).data, true);
    assert.ok(!(await reservar(m, id('cs-nueva'))).error);
  });
});

test('cupo 1: confirmación repetida (webhook dos veces) cuenta una sola vez', async () => {
  await conCuota(1, async m => {
    const socio = await crearSocia(admin, m.studio.studioId);
    const { data: plaza } = await reservar(m, id('cs'));
    const ref = `cs_test_${Date.now()}`;
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref });
    const susId = id('sus');
    for (let i = 0; i < 2; i++) {
      const c = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId });
      assert.ok(!c.error, c.error?.message);
    }
    // Confirmada y todavía sin suscripción: sigue apartada (no se puede colar otra entre medias).
    assert.equal((await reservar(m, id('cs-otra'))).error?.message.includes('CUPO_ALTAS_LLENO'), true);
    const { error } = await alta(m, socio, { id: susId });
    assert.ok(!error, `la suscripción de una compra reservada entra sin volver a contar: ${error?.message}`);
    // Y de nuevo, repetido: no falla ni cuenta de más.
    const c3 = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId });
    assert.equal(c3.data, 'CONFIRMADA');
    const r = await resumen(m);
    assert.deepEqual([r.vigentes, r.reservadas, r.quedan], [1, 0, 0]);
    const { data: filas } = await admin.from('tarifa_altas_plazas').select('estado').eq('plan_id', m.plan);
    assert.deepEqual(filas?.map(f => f.estado), ['CONFIRMADA']);
  });
});

test('cupo 1: una plaza ya entregada no se puede soltar aunque pase el tiempo', async () => {
  await conCuota(1, async m => {
    const { data: plaza } = await reservar(m, id('cs'));
    const ref = `pi_test_${Date.now()}`;
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref });
    await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: id('sus-pendiente') });
    assert.equal((await admin.rpc('tarifa_altas_liberar', { p_id: plaza })).data, false);
    assert.equal((await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref })).data, false);
  });
});

test('cupo 1: un pago que llega tarde, con la plaza ya liberada, se entrega y el panel lo enseña por encima', async () => {
  await conCuota(1, async m => {
    const { data: plaza } = await reservar(m, id('cs'));
    const ref = `cs_test_${Date.now()}`;
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref });
    await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref });
    // Otra compra coge el hueco…
    assert.ok(!(await reservar(m, id('cs-otra'))).error);
    // …y el pago olvidado llega: el dinero entró, se entrega igual.
    const susId = id('sus');
    const c = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId });
    assert.equal(c.data, 'TARDIA');
    const { error } = await alta(m, await crearSocia(admin, m.studio.studioId), { id: susId });
    assert.ok(!error, error?.message);
    const r = await resumen(m);
    assert.equal(r.vigentes + r.reservadas, 2);
    assert.equal(r.quedan, 0);
  });
});

test('cupo 1: renovar con el cupo lleno no ocupa otra plaza ni se bloquea', async () => {
  await conCuota(1, async m => {
    const socio = await crearSocia(admin, m.studio.studioId);
    const susId = id('sus');
    assert.ok(!(await alta(m, socio, { id: susId })).error);
    const { error } = await admin.from('suscripciones').update({ fecha_fin: dia(57), estado: 'ACTIVA', baja_al_vencer: false }).eq('id', susId);
    assert.ok(!error, error?.message);
    const r = await resumen(m);
    assert.deepEqual([r.vigentes, r.quedan], [1, 0]);
    // Ni siquiera con el JWT del personal (extender el ciclo no es un alta).
    const { error: e2 } = await m.studio.comoPropietaria.from('suscripciones').update({ fecha_fin: dia(87) }).eq('id', susId);
    assert.ok(!e2, e2?.message);
  });
});

test('cupo 1: una baja programada sigue ocupando; efectiva, libera', async () => {
  await conCuota(1, async m => {
    const susId = id('sus');
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId), { id: susId })).error);
    await admin.from('suscripciones').update({ baja_al_vencer: true }).eq('id', susId);
    assert.equal((await reservar(m, id('cs'))).error?.message.includes('CUPO_ALTAS_LLENO'), true, 'programada: sigue ocupando');
    assert.equal((await resumen(m)).quedan, 0);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    assert.equal((await resumen(m)).quedan, 1, 'efectiva: libera');
    assert.ok(!(await reservar(m, id('cs-2'))).error);
  });
});

test('cupo 1: una pausa conserva la plaza; reanudar no pide otra', async () => {
  await conCuota(1, async m => {
    const susId = id('sus');
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId), { id: susId })).error);
    await admin.from('suscripciones').update({ estado: 'PAUSADA' }).eq('id', susId);
    assert.equal((await reservar(m, id('cs'))).error?.message.includes('CUPO_ALTAS_LLENO'), true, 'pausada: la plaza sigue reservada');
    const { error } = await m.studio.comoPropietaria.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', susId);
    assert.ok(!error, `reanudar no es un alta nueva: ${error?.message}`);
    assert.equal((await resumen(m)).vigentes, 1);
  });
});

test('cierre manual: una baja no reabre la venta, y el máximo no toca «Disponible para vender»', async () => {
  await conCuota(1, async m => {
    const susId = id('sus');
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId), { id: susId })).error);
    await admin.from('planes_tarifa').update({ activo: false }).eq('id', m.plan);
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', susId);
    const { data: plan } = await admin.from('planes_tarifa').select('activo, max_altas_activas').eq('id', m.plan).single();
    assert.equal(plan?.activo, false, 'sigue cerrada: lo decide quien la cerró');
    assert.equal(plan?.max_altas_activas, 1);
    assert.equal((await resumen(m)).quedan, 1);
  });
});

test('rebajar el máximo por debajo de las altas no cancela a nadie: solo bloquea las nuevas', async () => {
  await conCuota(3, async m => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const susId = id('sus');
      ids.push(susId);
      assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId), { id: susId })).error);
    }
    const { error } = await m.studio.comoPropietaria.from('planes_tarifa').update({ max_altas_activas: 1 }).eq('id', m.plan);
    assert.ok(!error, error?.message);
    const { data } = await admin.from('suscripciones').select('id, estado').in('id', ids);
    assert.deepEqual(data?.map(s => s.estado), ['ACTIVA', 'ACTIVA', 'ACTIVA']);
    const r = await resumen(m);
    assert.deepEqual([r.maximo, r.vigentes, r.quedan], [1, 3, 0]);
    assert.equal((await reservar(m, id('cs'))).error?.message.includes('CUPO_ALTAS_LLENO'), true);
  });
});

test('el personal no inserta suscripciones con su JWT: el alta va por el servidor', async () => {
  await conCuota(null, async m => {
    const socio = await crearSocia(admin, m.studio.studioId);
    const { error } = await alta(m, socio, { cliente: m.studio.comoPropietaria });
    assert.match(error?.message ?? '', /row-level security/, 'el INSERT directo del personal debería rechazarse (RLS)');
    const { count } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('studio_id', m.studio.studioId).eq('socio_id', socio);
    assert.equal(count, 0);
  });
});

test('asignar desde la ficha con la cuota llena: se rechaza y no se crea nada', async () => {
  await conCuota(1, async m => {
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId))).error);
    const otra = await crearSocia(admin, m.studio.studioId);
    const { error } = await altaPanel(m, otra);
    assert.ok(error?.message.includes('CUPO_ALTAS_LLENO'), `debería parar con el cupo lleno: ${error?.message}`);
    const { count } = await admin.from('suscripciones').select('id', { count: 'exact', head: true }).eq('studio_id', m.studio.studioId).eq('socio_id', otra);
    assert.equal(count, 0);
  });
});

test('asignar desde la ficha con sitio: entra; y apartar una plaza online la ocupa antes que el panel', async () => {
  await conCuota(1, async m => {
    const { data: plaza } = await reservar(m, id('cs'));
    assert.ok(plaza);
    const { error } = await altaPanel(m, await crearSocia(admin, m.studio.studioId));
    assert.ok(error?.message.includes('CUPO_ALTAS_LLENO'), 'una compra en camino aparta su plaza también frente al panel');
    await admin.rpc('tarifa_altas_liberar', { p_id: plaza });
    const { error: e2 } = await altaPanel(m, await crearSocia(admin, m.studio.studioId));
    assert.ok(!e2, e2?.message);
  });
});

test('cupo 1: panel y compra online a la vez por la última plaza, solo uno', async () => {
  await conCuota(1, async m => {
    const socio = await crearSocia(admin, m.studio.studioId);
    const [panel, online] = await Promise.all([altaPanel(m, socio), reservar(m, id('cs'))]);
    const ganan = [!panel.error, !online.error].filter(Boolean).length;
    assert.equal(ganan, 1, JSON.stringify([panel.error, online.error]));
    const r = await resumen(m);
    assert.equal(r.vigentes + r.reservadas, 1);
  });
});

test('reactivar a mano una cuota cancelada con la tarifa llena: rechazado; por servidor (renovación pagada) pasa', async () => {
  await conCuota(1, async m => {
    const vieja = id('sus');
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId), { id: vieja, estado: 'CANCELADA' })).error);
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId))).error);
    const { error } = await m.studio.comoPropietaria.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', vieja);
    assert.match(error?.message ?? '', /CUPO_ALTAS_LLENO|REACTIVAR_POR_SERVIDOR/);
    const { error: e2 } = await admin.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', vieja);
    assert.ok(!e2, `un cobro ya hecho nunca se rechaza: ${e2?.message}`);
  });
});

test('una venta ya cobrada (service_role) sin plaza apartada se admite aunque esté llena', async () => {
  await conCuota(1, async m => {
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId))).error);
    const { error } = await alta(m, await crearSocia(admin, m.studio.studioId));
    assert.ok(!error, error?.message);
    const r = await resumen(m);
    assert.deepEqual([r.vigentes, r.quedan], [2, 0]);
  });
});

test('mismo id que una plaza de etapa de lanzamiento: la reserva lo respeta', async () => {
  await conCuota(1, async m => {
    const clave = id('cs');
    const idEtapa = crypto.randomUUID();
    const { data } = await reservar(m, clave, { idPlaza: idEtapa });
    assert.equal(data, idEtapa);
    assert.equal((await admin.rpc('tarifa_altas_asignar_ref', { p_id: idEtapa, p_ref: `cs_test_${Date.now()}` })).data, true);
  });
});

test('cambiar de cuota a una tarifa llena se rechaza antes de crear nada; con sitio, pasa', async () => {
  await conCuota(1, async m => {
    // Tarifa de origen sin máximo y tarifa de destino (esta) con cupo 1, ya llena.
    const origen = id('plan-origen');
    await admin.from('planes_tarifa').insert({ id: origen, studio_id: m.studio.studioId, nombre: 'Origen', precio: 50, tipo: 'MENSUAL', activo: true });
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId))).error);
    const socio = await crearSocia(admin, m.studio.studioId);
    const actual = id('sus-actual');
    const { error: e0 } = await admin.from('suscripciones').insert({
      id: actual, studio_id: m.studio.studioId, socio_id: socio, plan_id: origen, estado: 'ACTIVA', fecha_inicio: dia(-3), fecha_fin: dia(27),
    });
    assert.ok(!e0, e0?.message);
    const cambiar = () => admin.rpc('cambiar_cuota_con_diferencia', {
      p_studio_id: m.studio.studioId, p_socio_id: socio, p_sus_actual_id: actual, p_plan_nuevo_id: m.plan,
      p_importe: 19, p_concepto: 'Cambio de cuota', p_hoy: dia(0), p_fecha_fin_esperada: dia(27),
    });
    const r = await cambiar();
    assert.ok(r.error?.message.includes('CUPO_ALTAS_LLENO'), r.error?.message);
    const { data: sigue } = await admin.from('suscripciones').select('estado').eq('id', actual).single();
    assert.equal(sigue?.estado, 'ACTIVA', 'todo o nada: la cuota de origen no se toca');
    await admin.from('planes_tarifa').update({ max_altas_activas: 2 }).eq('id', m.plan);
    const r2 = await cambiar();
    assert.ok(!r2.error, r2.error?.message);
  });
});

test('el máximo y las plazas son solo del servidor: ni el JWT del personal las lee ni las toca', async () => {
  await conCuota(1, async m => {
    for (const [fn, args] of [
      ['tarifa_altas_ocupacion', { p_plan_id: m.plan, p_studio_id: m.studio.studioId }],
      ['tarifa_altas_reservar', { p_plan_id: m.plan, p_studio_id: m.studio.studioId, p_clave: id('x'), p_expira_en: EN_31_MIN() }],
      ['tarifa_altas_exigir', { p_plan_id: m.plan, p_studio_id: m.studio.studioId }],
    ] as const) {
      const { error } = await m.studio.comoPropietaria.rpc(fn, args);
      assert.ok(error, `${fn} no debe poder llamarla el personal`);
    }
    const { data: filas } = await m.studio.comoPropietaria.from('tarifa_altas_plazas').select('id');
    assert.ok(!filas || filas.length === 0, 'la tabla no se lee con el JWT');
    const { error: e2 } = await m.studio.comoPropietaria.from('tarifa_altas_plazas').insert({ studio_id: m.studio.studioId, plan_id: m.plan, clave: 'x' });
    assert.ok(e2, 'ni se escribe');
  });
});

// Revisión del PR: la limpieza comprueba el pago en Stripe (lento) y DESPUÉS suelta. Entre medias, otra limpieza puede soltar
// esa misma fila y otro comprador reutilizarla (mismo id, `intento` + 1). Soltar por id liberaría una reserva nueva y viva.
test('la limpieza anterior NO suelta la reserva nueva: la liberación solo vale para el intento comprobado', async () => {
  await conCuota(1, async m => {
    const clave = id('cs');
    const { data: plaza } = await reservar(m, clave, { expira: new Date(Date.now() - 60_000).toISOString() });
    const ref1 = `cs_test_${Date.now()}`;
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref1 });
    // La limpieza A leyó (id, ref1, intento 0) y está esperando a Stripe…
    const foto = { p_id: plaza, p_ref: ref1, p_intento: 0 };
    // …mientras la limpieza B suelta esa fila y otro comprador la reutiliza (mismo intento de compra, nueva reserva).
    assert.equal((await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref1 })).data, true);
    const nueva = await reservar(m, clave);
    assert.equal(nueva.data, plaza, 'misma fila');
    const { data: antes } = await admin.from('tarifa_altas_plazas').select('estado, intento, stripe_ref').eq('id', plaza as string).single();
    assert.deepEqual([antes?.estado, antes?.intento, antes?.stripe_ref], ['RESERVADA', 1, null]);
    // La limpieza A termina de comprobar y suelta: no debe tocar la reserva nueva.
    assert.equal((await admin.rpc('tarifa_altas_liberar_intento', foto)).data, false);
    const { data: despues } = await admin.from('tarifa_altas_plazas').select('estado, intento').eq('id', plaza as string).single();
    assert.deepEqual([despues?.estado, despues?.intento], ['RESERVADA', 1]);
    assert.equal((await reservar(m, id('cs-otra'))).error?.message.includes('CUPO_ALTAS_LLENO'), true, 'el cupo sigue ocupado por la reserva nueva');
  });
});

test('concurrencia: limpieza vieja y nueva reserva a la vez, la reserva nueva nunca queda liberada', async () => {
  for (let i = 0; i < 8; i++) {
    await conCuota(1, async m => {
      const clave = id('cs');
      const { data: plaza } = await reservar(m, clave);
      const ref1 = `cs_test_${Date.now()}_${i}`;
      await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref1 });
      await admin.rpc('tarifa_altas_liberar_por_ref', { p_ref: ref1 });
      const [vieja, nueva] = await Promise.all([
        admin.rpc('tarifa_altas_liberar_intento', { p_id: plaza, p_ref: ref1, p_intento: 0 }),
        reservar(m, clave),
      ]);
      assert.ok(!nueva.error, nueva.error?.message);
      assert.equal(vieja.data, false, 'la fila ya estaba liberada o ya es otro intento');
      const { data } = await admin.from('tarifa_altas_plazas').select('estado, intento').eq('id', plaza as string).single();
      assert.deepEqual([data?.estado, data?.intento], ['RESERVADA', 1]);
    });
  }
});

test('un pago realmente caducado (mismo intento, misma referencia) sí vuelve a abrir el cupo', async () => {
  await conCuota(1, async m => {
    const { data: plaza } = await reservar(m, id('cs'), { expira: new Date(Date.now() - 60_000).toISOString() });
    const ref = `cs_test_${Date.now()}`;
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: ref });
    assert.equal((await admin.rpc('tarifa_altas_liberar_intento', { p_id: plaza, p_ref: ref, p_intento: 0 })).data, true);
    assert.equal((await resumen(m)).quedan, 1);
    assert.ok(!(await reservar(m, id('cs-nueva'))).error);
  });
});

test('sin referencia: solo suelta el intento que seguía sin referencia, no uno que ya cobra', async () => {
  await conCuota(1, async m => {
    const { data: plaza } = await reservar(m, id('cs'));
    // Lo comprobado fue «sin referencia, intento 0»; antes de soltar, el cobro llega y la liga.
    await admin.rpc('tarifa_altas_asignar_ref', { p_id: plaza, p_ref: `cs_test_${Date.now()}` });
    assert.equal((await admin.rpc('tarifa_altas_liberar_intento', { p_id: plaza, p_ref: null, p_intento: 0 })).data, false);
    assert.equal((await resumen(m)).quedan, 0);
  });
});

test('cambio cobrando la diferencia: respeta el cupo de la tarifa nueva, como el alta', async () => {
  await conCuota(1, async m => {
    assert.ok(!(await alta(m, await crearSocia(admin, m.studio.studioId))).error, 'la tarifa con cupo 1 ya está llena');
    const barata = id('plan');
    assert.ok(!(await admin.from('planes_tarifa').insert({ id: barata, studio_id: m.studio.studioId, nombre: 'Cuota barata', precio: 40, tipo: 'MENSUAL', activo: true, periodicidad_meses: 1 })).error);
    const socio = await crearSocia(admin, m.studio.studioId);
    const actual = id('sus');
    assert.ok(!(await admin.from('suscripciones').insert({ id: actual, studio_id: m.studio.studioId, socio_id: socio, plan_id: barata, estado: 'ACTIVA', fecha_inicio: dia(-3), fecha_fin: dia(27) })).error);
    const r = await admin.rpc('cambiar_cuota_con_diferencia', {
      p_studio_id: m.studio.studioId, p_socio_id: socio, p_sus_actual_id: actual, p_plan_nuevo_id: m.plan,
      p_importe: 20, p_concepto: 'Diferencia', p_hoy: dia(0), p_fecha_fin_esperada: dia(27),
    });
    assert.match(r.error?.message ?? '', /CUPO_ALTAS_LLENO/);
    const { data } = await admin.from('suscripciones').select('estado').eq('id', actual).single();
    assert.equal(data?.estado, 'ACTIVA', 'no se deshizo la cuota actual');
  });
});
