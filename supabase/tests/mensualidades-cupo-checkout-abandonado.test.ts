// ROOM 58 · checkout ABANDONADO en una tarifa con capacidad compartida y SIN tope propio (`max_altas_activas` NULL).
// Datos 100 % ficticios, Postgres LOCAL de CI, sin Stripe real (doble que solo contesta «caducada») y sin avisos.
//
//   REAL      → `tarifa_altas_reservar` (candado + capacidad), las RPC de liberar/confirmar y el CÓDIGO de recuperación de la
//               app (`recuperarPlazasDelEstudio`, `recuperarPlazasCaducadas`, `recuperarPlazasDeCapacidadCompartida`).
//   SIMULADO  → solo la respuesta de Stripe («la sesión caducó»). No se prueba la ruta HTTP del checkout.
//
// El fallo: la recuperación solo miraba tarifas con «máximo de altas». Una cuota con capacidad compartida y sin tope propio
// reserva plaza al abrir el cobro; abandonado, esa plaza contaba como ocupada para TODAS las cuotas del calendario y nadie la
// soltaba (ni el barrido horario, ni el TPV, ni otra cuota que quisiera comprar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { recuperarPlazasCaducadas, recuperarPlazasDeCapacidadCompartida, recuperarPlazasDelEstudio } from '../../lib/opening/cupo.ts';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-ca-${process.pid}-${Date.now()}-${++n}`;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const dentroDe = (min: number) => new Date(Date.now() + min * 60_000).toISOString();

function madrid(dia: string, hh: number): string {
  for (const off of ['+01:00', '+02:00']) {
    const d = new Date(`${dia}T${String(hh).padStart(2, '0')}:00:00${off}`);
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const g = (t: string) => p.find(x => x.type === t)!.value;
    if (`${g('year')}-${g('month')}-${g('day')}` === dia && Number(g('hour')) === hh) return d.toISOString();
  }
  throw new Error(`hora local inexistente ${dia} ${hh}`);
}

/** Stripe de mentira: toda sesión consultada está caducada (el cobro ya no puede ocurrir). */
const stripeCaducado = {
  checkout: { sessions: { retrieve: async (ref: string) => ({ id: ref, status: 'expired' }), expire: async () => ({}) } },
  paymentIntents: {},
} as unknown as Stripe;
/** Para las plazas SIN referencia de cobro no se consulta nada: cualquier uso de Stripe sería un fallo. */
const stripeProhibido = new Proxy({}, { get() { throw new Error('no debía llamarse a Stripe'); } }) as unknown as Stripe;

/** Dos cuotas con capacidad compartida y SIN tope propio sobre `aforo` plazas de renovación de UN solo tipo de clase. */
async function conCalendario<T>(aforo: number, fn: (c: { q: string; A: string; B: string }) => Promise<T>): Promise<T> {
  const s = await crearStudioConPropietaria(admin);
  const q = s.studioId;
  try {
    await admin.from('studios').update({ cobro_dia_1_activo: true }).eq('id', q);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
    const [y, m] = hoy.split('-').map(Number);
    const dia1 = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    const tipo = id('t');
    assert.ok(!(await admin.from('tipos_clase').insert({ id: tipo, studio_id: q, nombre: 'Pilates Fuerza' })).error);
    const sesion = async (dia: string, hh: number, af: number) => {
      const sala = id('sala');
      assert.ok(!(await admin.from('salas').insert({ id: sala, studio_id: q, nombre: sala, capacidad: 20 })).error);
      const inicio = madrid(dia, hh);
      const r = await admin.from('sesiones').insert({ id: id('ses'), studio_id: q, tipo_clase_id: tipo, sala_id: sala, inicio, fin: new Date(Date.parse(inicio) + 45 * 60_000).toISOString(), aforo_maximo: af });
      assert.ok(!r.error, r.error?.message);
    };
    // Ventana del alta (hoy → fin de mes): oferta de sobra, manda la renovación. Renovación: `aforo` plazas.
    await sesion(hoy, 8, 20); await sesion(hoy, 10, 20);
    await sesion(dia1, 10, aforo);
    const cuota = async (nombre: string) => {
      const pid = id('plan');
      const r = await admin.from('planes_tarifa').insert({ id: pid, studio_id: q, nombre, precio: 69, tipo: 'MENSUAL', activo: true, controla_capacidad: true, reparto_sesiones: [{ id: 'g1', sesiones: 1, tipos: [tipo] }] });
      assert.ok(!r.error, r.error?.message);
      return pid;
    };
    const A = await cuota('Fusión 4'); const B = await cuota('Mix 4');
    const ctl = await admin.from('planes_tarifa').select('max_altas_activas').in('id', [A, B]);
    assert.deepEqual((ctl.data ?? []).map(f => f.max_altas_activas), [null, null], 'sin tope propio');
    return await fn({ q, A, B });
  } finally {
    await admin.from('tarifa_altas_plazas').delete().eq('studio_id', q);
    await admin.from('suscripciones').delete().eq('studio_id', q);
    await admin.from('planes_tarifa').delete().eq('studio_id', q);
    await admin.from('sesiones').delete().eq('studio_id', q);
    await admin.from('salas').delete().eq('studio_id', q);
    await admin.from('tipos_clase').delete().eq('studio_id', q);
    await admin.from('socios').delete().eq('studio_id', q);
    await limpiarFixtures(admin, [s]);
  }
}

const reservar = (plan: string, q: string, clave: string, expira: string) =>
  admin.rpc('tarifa_altas_reservar', { p_plan_id: plan, p_studio_id: q, p_clave: clave, p_expira_en: expira });
const estado = async (idPlaza: string) => (await admin.from('tarifa_altas_plazas').select('estado').eq('id', idPlaza).single()).data?.estado;

test('la última plaza vuelve al caducar el intento: el barrido (cron/TPV) ya recupera tarifas con capacidad compartida y sin tope propio', async () => {
  await conCalendario(1, async ({ q, A, B }) => {
    const a = await reservar(A, q, 'a-1', hace(5));            // checkout abandonado de la cuota A (plazo vencido, sin cobro)
    assert.ok(!a.error, a.error?.message);
    // Mientras nadie la suelta, ocupa la plaza: B no cabe (lado seguro, no se vende de más).
    const sin = await reservar(B, q, 'b-1', dentroDe(31));
    assert.match(sin.error?.message ?? '', /CAPACIDAD_LLENA/);

    const n1 = await recuperarPlazasDelEstudio(admin, q);        // el barrido horario, sin elegir tarifa
    assert.equal(n1, 1);
    assert.equal(await estado(a.data as string), 'LIBERADA');
    const b = await reservar(B, q, 'b-1', dentroDe(31));
    assert.ok(!b.error, 'la última plaza vuelve a estar disponible');
    assert.equal(await estado(b.data as string), 'RESERVADA');
    // Y ahora sí está llena otra vez: nada se vendió de más.
    const otra = await reservar(A, q, 'a-2', dentroDe(31));
    assert.match(otra.error?.message ?? '', /CAPACIDAD_LLENA/);
  });
});

test('quien compra OTRA cuota que comparte el calendario recupera la plaza vencida de la primera (checkout y TPV)', async () => {
  await conCalendario(1, async ({ q, A, B }) => {
    const a = await reservar(A, q, 'a-1', hace(5));
    assert.ok(!a.error, a.error?.message);
    // Camino del checkout: `recuperarPlazasCaducadas(B)` no ve la plaza de A; la de capacidad compartida sí.
    assert.equal(await recuperarPlazasCaducadas(admin, stripeProhibido, B, q, null), 0);
    assert.equal(await estado(a.data as string), 'RESERVADA');
    assert.equal(await recuperarPlazasDeCapacidadCompartida(admin, stripeProhibido, B, q, null), 1);
    assert.equal(await estado(a.data as string), 'LIBERADA');
    const b = await reservar(B, q, 'b-1', dentroDe(31));
    assert.ok(!b.error, b.error?.message);

    // Camino del TPV / «cupo-altas»: pide SOLO la tarifa B y recupera también la plaza vencida de A (comparten calendario).
    assert.equal((await admin.rpc('tarifa_altas_liberar', { p_id: b.data })).data, true);
    const a2 = await reservar(A, q, 'a-2', hace(1));
    assert.ok(!a2.error, a2.error?.message);
    assert.equal(await recuperarPlazasDelEstudio(admin, q, [B]), 1);
    assert.equal(await estado(a2.data as string), 'LIBERADA');
  });
});

test('NO libera intentos vigentes: solo el vencido vuelve; el que está dentro de su plazo conserva su plaza', async () => {
  await conCalendario(2, async ({ q, A, B }) => {
    const vencido = await reservar(A, q, 'a-1', hace(5));
    const vigente = await reservar(B, q, 'b-1', dentroDe(20));
    assert.ok(!vencido.error && !vigente.error);
    assert.match((await reservar(A, q, 'a-2', dentroDe(31))).error?.message ?? '', /CAPACIDAD_LLENA/, 'llena con los dos');

    assert.equal(await recuperarPlazasDelEstudio(admin, q), 1);
    assert.equal(await estado(vencido.data as string), 'LIBERADA');
    assert.equal(await estado(vigente.data as string), 'RESERVADA', 'el vigente no se toca');
    // Repetir el barrido no suelta más: el vigente sigue dentro de su plazo.
    assert.equal(await recuperarPlazasDelEstudio(admin, q), 0);
    assert.equal(await estado(vigente.data as string), 'RESERVADA');
    // Hay UN hueco, no dos.
    assert.ok(!(await reservar(A, q, 'a-2', dentroDe(31))).error);
    assert.match((await reservar(A, q, 'a-3', dentroDe(31))).error?.message ?? '', /CAPACIDAD_LLENA/);
  });
});

test('un intento con cobro en Stripe solo se suelta si Stripe confirma que caducó; si no contesta, conserva la plaza', async () => {
  await conCalendario(1, async ({ q, A }) => {
    const a = await reservar(A, q, 'a-1', hace(5));
    const ref = 'cs_test_ficticio_1';
    assert.equal((await admin.rpc('tarifa_altas_asignar_ref', { p_id: a.data, p_ref: ref })).data, true);
    // Sin cuenta de Stripe a mano (o Stripe caído) no se puede saber: se queda reservada (mejor no vender que vender de más).
    assert.equal(await recuperarPlazasCaducadas(admin, stripeProhibido, A, q, null), 0);
    const caido = { checkout: { sessions: { retrieve: async () => { throw new Error('Stripe no contesta'); } } } } as unknown as Stripe;
    assert.equal(await recuperarPlazasCaducadas(admin, caido, A, q, 'acct_ficticia'), 0);
    assert.equal(await estado(a.data as string), 'RESERVADA');
    // Stripe confirma «caducada» → vuelve.
    assert.equal(await recuperarPlazasCaducadas(admin, stripeCaducado, A, q, 'acct_ficticia'), 1);
    assert.equal(await estado(a.data as string), 'LIBERADA');
  });
});

test('confirmación de pago TARDÍA tras liberar y revender la plaza: una sola alta, sin duplicar ni perder el cobro', async () => {
  await conCalendario(1, async ({ q, A, B }) => {
    const ref = 'cs_test_ficticio_tardio';
    const a = await reservar(A, q, 'a-1', hace(5));
    assert.equal((await admin.rpc('tarifa_altas_asignar_ref', { p_id: a.data, p_ref: ref })).data, true);
    assert.equal(await recuperarPlazasCaducadas(admin, stripeCaducado, A, q, 'acct_ficticia'), 1);
    // Otra compradora se lleva la última plaza.
    const b = await reservar(B, q, 'b-1', dentroDe(31));
    assert.ok(!b.error, b.error?.message);

    // Llega tarde el webhook del pago de A: el dinero entró, la alta es válida y se entrega UNA vez.
    const socia = await crearSocia(admin, q);
    const susId = id('sus');
    const c1 = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId });
    assert.equal(c1.data, 'TARDIA');
    const c2 = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId }); // reintento del webhook
    assert.notEqual(c2.data, 'TARDIA');
    assert.ok(!(await admin.from('suscripciones').insert({ id: susId, studio_id: q, socio_id: socia, plan_id: A, estado: 'ACTIVA', fecha_inicio: '2027-01-01', fecha_fin: '2027-01-31' })).error);
    const c3 = await admin.rpc('tarifa_altas_confirmar_por_ref', { p_ref: ref, p_suscripcion_id: susId }); // y otro, ya con la suscripción
    assert.equal(c3.data, 'CONFIRMADA');

    const filas = (await admin.from('tarifa_altas_plazas').select('id, estado, clave').eq('plan_id', A)).data ?? [];
    assert.equal(filas.length, 1, 'una sola fila de plaza para esa alta');
    assert.equal(filas[0].estado, 'CONFIRMADA');
    const o = (await admin.rpc('tarifa_altas_ocupacion', { p_plan_id: A, p_studio_id: q })).data as { vigentes: number; reservadas: number }[];
    assert.deepEqual([o[0].vigentes, o[0].reservadas], [1, 0], 'cuenta una vez: como suscripción, no también como reserva');
    assert.equal((await admin.from('suscripciones').select('id').eq('plan_id', A)).data?.length, 1, 'una sola suscripción');
    // La plaza revendida a B sigue siendo suya (vigente): el pago tardío no se la quitó.
    assert.equal(await estado(b.data as string), 'RESERVADA');
    // Nada nuevo cabe: la capacidad está por encima del aforo (el dinero ya entró), y no se vende más.
    assert.match((await reservar(A, q, 'a-2', dentroDe(31))).error?.message ?? '', /CAPACIDAD_LLENA/);
  });
});
