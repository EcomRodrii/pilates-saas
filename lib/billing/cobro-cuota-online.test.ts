// El cobro del primer mes de una cuota comprada online: mismo motor que el panel, servidor manda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cobroCuotaOnline } from './cobro-cuota-online.ts';
import { claveCheckoutPlanModoA, claveCheckoutEmbebido } from './clave-checkout-embebido.ts';
import { prorrateoDeAlta } from './prorrateo.ts';

type Fila = Record<string, unknown>;

/** Supabase de mentira: cada tabla devuelve sus filas (sin filtrar: los tests lo dejan claro) o un error. */
function fakeAdmin(t: { studios?: Fila | null | 'error'; suscripciones?: Fila[]; recibos?: Fila[]; planes?: Fila[]; socios?: Fila[]; ventas?: Fila[]; lineas?: Fila[] }) {
  const lecturas: string[] = [];
  const cadena = (tabla: string, data: unknown, error: unknown = null) => {
    const c: Record<string, unknown> = {
      select() { return c; }, eq() { return c; }, in() { return c; }, gte() { return c; }, ilike() { return c; }, is() { return c; }, limit() { return c; },
      maybeSingle() { return Promise.resolve({ data, error }); },
      then(res: (v: unknown) => unknown) { return Promise.resolve({ data, error }).then(res); },
    };
    lecturas.push(tabla);
    return c;
  };
  return {
    lecturas,
    admin: {
      from(tabla: string) {
        if (tabla === 'studios') return t.studios === 'error' ? cadena(tabla, null, { message: 'column does not exist' }) : cadena(tabla, t.studios ?? null);
        if (tabla === 'suscripciones') return cadena(tabla, t.suscripciones ?? []);
        if (tabla === 'recibos') return cadena(tabla, t.recibos ?? []);
        if (tabla === 'planes_tarifa') return cadena(tabla, t.planes ?? []);
        if (tabla === 'socios') return cadena(tabla, t.socios ?? []);
        if (tabla === 'ventas_pos') return cadena(tabla, t.ventas ?? []);
        if (tabla === 'ventas_pos_lineas') return cadena(tabla, t.lineas ?? []);
        return cadena(tabla, null);
      },
    } as never,
  };
}

const PLAN = { tipo: 'MENSUAL', precio: 50, periodicidad_meses: 1 };
const BASE = { studioId: 'st-1', planId: 'p-m', plan: PLAN, socioId: 'soc-1', conSesion: false, conRecibo: false, hoyISO: '2026-10-15' };
const ACTIVO = { cobro_proporcional_alta_activo: true, cobro_proporcional_dias_minimos: 3 };

test('ajuste apagado, sin leer, o columna ausente (migración sin aplicar): se cobra como siempre', async () => {
  for (const studios of [{ cobro_proporcional_alta_activo: false }, null, 'error' as const]) {
    const r = await cobroCuotaOnline(fakeAdmin({ studios }).admin, BASE);
    assert.equal(r.tipo, 'normal');
  }
});

test('ajuste activo: el servidor recalcula el importe con el MISMO motor que el panel', async () => {
  const r = await cobroCuotaOnline(fakeAdmin({ studios: ACTIVO }).admin, BASE);
  assert.equal(r.tipo, 'prorrateo');
  if (r.tipo !== 'prorrateo') return;
  assert.equal(r.importe, 27.42);
  assert.equal(r.pr.fechaFin, '2026-10-31');
  assert.equal(r.importe, prorrateoDeAlta({ tipo: 'MENSUAL', precio: 50 }, '2026-10-15', 3, 'panel')!.importe);
});

test('pagar y reservar una clase, pagar un recibo, un bono o una trimestral no se prorratean', async () => {
  const { admin } = fakeAdmin({ studios: ACTIVO });
  assert.equal((await cobroCuotaOnline(admin, { ...BASE, conSesion: true })).tipo, 'normal');
  assert.equal((await cobroCuotaOnline(admin, { ...BASE, conRecibo: true })).tipo, 'normal');
  assert.equal((await cobroCuotaOnline(admin, { ...BASE, plan: { tipo: 'BONO', precio: 100 } })).tipo, 'normal');
  assert.equal((await cobroCuotaOnline(admin, { ...BASE, plan: { tipo: 'MENSUAL', precio: 140, periodicidad_meses: 3 } })).tipo, 'normal');
});

test('con pocos días la compra online cobra la cuota ENTERA y el ciclo llega a fin del mes siguiente', async () => {
  const r = await cobroCuotaOnline(fakeAdmin({ studios: ACTIVO }).admin, { ...BASE, hoyISO: '2026-10-29' });
  assert.equal(r.tipo === 'prorrateo' && r.importe, 50);
  assert.equal(r.tipo === 'prorrateo' && r.pr.fechaFin, '2026-11-30');
});

test('cancelar → volver a comprar el mismo mes: no se cobra dos veces el mismo periodo', async () => {
  const sub = { id: 's-vieja', socio_id: 'soc-1', plan_id: 'p-m', estado: 'CANCELADA', fecha_fin: '2026-10-31' };
  const planes = [{ id: 'p-m', tipo: 'MENSUAL', periodicidad_meses: 1 }];
  for (const estado of ['COBRADO', 'FALLIDO', 'PENDIENTE']) {
    const r = await cobroCuotaOnline(
      fakeAdmin({ studios: ACTIVO, suscripciones: [sub], recibos: [{ suscripcion_id: 's-vieja', estado }], planes }).admin, BASE,
    );
    assert.equal(r.tipo, 'rechazo', estado);
    if (r.tipo === 'rechazo') { assert.equal(r.status, 409); assert.equal(r.codigo, 'periodo_ya_cobrado'); }
  }
  // Sin recibo (o anulado) en esa cuota, no hay periodo cobrado: es un alta de verdad.
  const sinCobro = await cobroCuotaOnline(
    fakeAdmin({ studios: ACTIVO, suscripciones: [sub], recibos: [{ suscripcion_id: 's-vieja', estado: 'ANULADO' }], planes }).admin, BASE,
  );
  assert.equal(sinCobro.tipo, 'prorrateo');
});

test('el periodo ya cobrado no se busca por un correo sin confirmar: eso diría si tiene cuota', async () => {
  const sub = { id: 's-vieja', socio_id: 'soc-9', plan_id: 'p-m', estado: 'CANCELADA', fecha_fin: '2026-10-31' };
  const datos = {
    studios: ACTIVO, socios: [{ id: 'soc-9' }], suscripciones: [sub],
    recibos: [{ suscripcion_id: 's-vieja', estado: 'COBRADO' }], planes: [{ id: 'p-m', tipo: 'MENSUAL', periodicidad_meses: 1 }],
  };
  const invitada = { ...BASE, socioId: null, email: 'alguien@example.com' };
  const sin = await cobroCuotaOnline(fakeAdmin(datos).admin, invitada);
  assert.equal(sin.tipo === 'rechazo' && sin.codigo, 'confirma-correo');
  const con = await cobroCuotaOnline(fakeAdmin(datos).admin, { ...invitada, emailVerificado: true });
  assert.equal(con.tipo === 'rechazo' && con.codigo, 'periodo_ya_cobrado');
});

test('una cuota que ya está viva no se compra otra vez, con o sin prorrateo y con o sin clase', async () => {
  const sub = (estado: string, fecha_fin: string | null) => ({ estado, fecha_fin, plan_id: 'p-m' });
  for (const studios of [ACTIVO, null]) {
    for (const viva of [sub('ACTIVA', '2026-10-31'), sub('ACTIVA', null), sub('PAUSADA', '2026-10-31')]) {
      for (const conSesion of [false, true]) {
        const r = await cobroCuotaOnline(fakeAdmin({ studios, suscripciones: [viva] }).admin, { ...BASE, conSesion });
        assert.equal(r.tipo === 'rechazo' && r.codigo, 'cuota-ya-activa');
      }
    }
  }
  // Pasada de fecha pero sin dar de baja (renovación en curso): la base tampoco admite otra, así que no se cobra.
  const enRenovacion = await cobroCuotaOnline(fakeAdmin({ suscripciones: [sub('ACTIVA', '2026-09-30')] }).admin, BASE);
  assert.equal(enRenovacion.tipo === 'rechazo' && enRenovacion.codigo, 'cuota-ya-activa');
  // Dada de baja, un bono, pagar un recibo que se debe o una invitada sin ficha: se cobra como siempre.
  const viva = sub('ACTIVA', '2026-10-31');
  for (const [suscripciones, extra] of [
    [[sub('CANCELADA', '2026-09-30')], {}], [[viva], { plan: { tipo: 'BONO', precio: 100 } }], [[viva], { conRecibo: true }], [[viva], { socioId: null, email: 'nueva@example.com', emailVerificado: true }],
  ] as const) {
    const r = await cobroCuotaOnline(fakeAdmin({ suscripciones: [...suscripciones] }).admin, { ...BASE, ...extra });
    assert.equal(r.tipo, 'normal');
  }
});

const INVITADA = { ...BASE, socioId: null, email: ' Alguien@example.com ' };
const PLANES_I033 = [{ id: 'p-m', tipo: 'MENSUAL' }, { id: 'p-otra', tipo: 'MENSUAL' }];
/** Lo que la ficha de ese correo puede tener para que no se le venda otra cuota. */
const IMPEDIMENTOS = [
  { codigo: 'cuota-ya-activa', suscripciones: [{ estado: 'ACTIVA', fecha_fin: '2026-10-31', plan_id: 'p-m' }] },
  { codigo: 'cuota-ya-activa', suscripciones: [{ estado: 'PAUSADA', fecha_fin: null, plan_id: 'p-otra' }] },
  { codigo: 'cuota-ya-activa', suscripciones: [{ estado: 'ACTIVA', fecha_fin: '2026-09-30', plan_id: 'p-m' }] },
  { codigo: 'cuota-ya-activa', ventas: [{ id: 'v-1' }], lineas: [{ venta_id: 'v-1', referencia_id: 'p-m', tipo: 'PLAN', suscripcion_id: null }] },
  { codigo: 'cuota-sin-pagar', suscripciones: [{ id: 's-1', estado: 'ACTIVA', fecha_fin: '2026-09-30', plan_id: 'p-otra' }], recibos: [{ suscripcion_id: 's-1', estado: 'PENDIENTE', importe: 50 }] },
];

test('I-033: sin el correo confirmado no se consulta ninguna ficha y la respuesta es la misma para cualquiera', async () => {
  const respuestas = new Set<string>();
  const casos = [{ socios: [] as Fila[] }, ...IMPEDIMENTOS.map(c => ({ socios: [{ id: 'soc-1' }], ...c }))];
  for (const caso of casos) {
    for (const [email, emailVerificado] of [[INVITADA.email, false], [INVITADA.email, undefined], [null, true], ['  ', true]] as const) {
      for (const conSesion of [false, true]) {
        const f = fakeAdmin({ planes: PLANES_I033, ...caso });
        const r = await cobroCuotaOnline(f.admin, { ...INVITADA, email, emailVerificado, conSesion });
        respuestas.add(JSON.stringify(r));
        assert.deepEqual(f.lecturas, [], 'ni ficha, ni cuotas, ni nada');
      }
    }
  }
  assert.equal(respuestas.size, 1);
  assert.match([...respuestas][0], /"status":409,"codigo":"confirma-correo"/);
});

test('I-033: con el correo confirmado, la ficha de ese correo manda; la visitante nueva compra', async () => {
  const invitada = { ...INVITADA, emailVerificado: true };
  for (const caso of IMPEDIMENTOS) {
    const r = await cobroCuotaOnline(fakeAdmin({ socios: [{ id: 'soc-1' }], planes: PLANES_I033, ...caso }).admin, invitada);
    assert.equal(r.tipo === 'rechazo' && r.codigo, caso.codigo);
  }
  assert.equal((await cobroCuotaOnline(fakeAdmin({ socios: [] }).admin, invitada)).tipo, 'normal');
  const comodin = await cobroCuotaOnline(fakeAdmin({}).admin, { ...invitada, email: '*@example.com' });
  assert.equal(comodin.tipo === 'rechazo' && comodin.status, 503);
});

test('I-033: bonos, clases sueltas y recibos no piden confirmar nada', async () => {
  for (const extra of [{ plan: { tipo: 'BONO', precio: 100 } }, { plan: { tipo: 'PUNTUAL', precio: 15 } }, { conRecibo: true }]) {
    const f = fakeAdmin({});
    const r = await cobroCuotaOnline(f.admin, { ...INVITADA, email: null, ...extra });
    assert.equal(r.tipo, 'normal');
    assert.ok(!f.lecturas.includes('socios'));
  }
});

test('I-033: solo cuenta como confirmado el correo de la sesión que compra', () => {
  const hospedado = leer('app/api/stripe/checkout/route.ts');
  assert.match(hospedado, /\(await verificarUsuarioSupabase\(req\)\)\?\.email\.toLowerCase\(\) === socioEmail/);
  assert.match(hospedado, /socioId, email: socioEmail, emailVerificado,/);
  // El incrustado exige ficha cuando hay sesión: su invitada nunca está confirmada.
  // (La guarda de un solo cobro sí recibe el correo, pero el de la sesión: nunca el que escribe el navegador.)
  const incrustado = leer('app/api/public/checkout-embebido/route.ts');
  assert.match(incrustado, /socioId, email: socioEmail, conSesion: !!body\.sesionId, conRecibo: false,/);
  assert.match(incrustado, /emailVerificado: emailDeSesion,/);
  assert.match(incrustado, /emailDeSesion = usuario\.email\?\.toLowerCase\(\) \?\? null;/);
});

// ── Idempotencia del cobro: otro importe o fin de ciclo es OTRO cobro; sin prorrateo, la clave de siempre ──
const ahora = Date.UTC(2026, 9, 15, 10, 0, 0);
const datosModoA = { studioId: 'st-1', planId: 'p-1', socioId: 'soc-1', socioEmail: null, codigoDescuentoId: null, metodos: ['card'] };
const datosEmbebido = { studioId: 'st-1', planId: 'p-1', socioId: 'soc-1', socioEmail: null, sesionId: null, codigoDescuentoId: null };

test('las claves de Stripe: sin prorrateo no cambian (compras en vuelo), con él llevan importe y fin de ciclo', () => {
  const sin = claveCheckoutPlanModoA(datosModoA, ahora);
  assert.equal(claveCheckoutPlanModoA({ ...datosModoA, prorrateo: null }, ahora), sin);
  const con = claveCheckoutPlanModoA({ ...datosModoA, prorrateo: { importeCentimos: 2742, cicloFin: '2026-10-31' } }, ahora);
  assert.notEqual(con, sin);
  assert.ok(con!.endsWith('-p2742-2026-10-31'));
  assert.notEqual(con, claveCheckoutPlanModoA({ ...datosModoA, prorrateo: { importeCentimos: 2800, cicloFin: '2026-10-31' } }, ahora));
  const sinE = claveCheckoutEmbebido(datosEmbebido, ahora);
  assert.equal(claveCheckoutEmbebido({ ...datosEmbebido, prorrateo: null }, ahora), sinE);
  assert.ok(claveCheckoutEmbebido({ ...datosEmbebido, prorrateo: { importeCentimos: 2742, cicloFin: '2026-10-31' } }, ahora).endsWith('-p2742-2026-10-31'));
  // El mismo intento (doble clic, mismo minuto, mismo importe) sigue siendo la MISMA clave: un solo cobro.
  const p = { importeCentimos: 2742, cicloFin: '2026-10-31' };
  assert.equal(claveCheckoutEmbebido({ ...datosEmbebido, prorrateo: p }, ahora), claveCheckoutEmbebido({ ...datosEmbebido, prorrateo: p }, ahora + 5000));
});

// ── Contratos de las rutas: lo que no puede cambiar sin que alguien lo decida ──
const leer = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('las dos rutas de checkout: el servidor calcula ANTES del descuento y la matrícula, y la metadata viaja', () => {
  for (const ruta of ['app/api/stripe/checkout/route.ts', 'app/api/public/checkout-embebido/route.ts']) {
    const f = leer(ruta).replace(/^\s*\/\/.*$/gm, '');
    const iCuota = f.indexOf('cobroCuotaOnline(admin');
    const iDescuento = f.indexOf('resolverDescuentoCheckout(');
    assert.ok(iCuota > 0 && iDescuento > iCuota, `${ruta}: la cuota se calcula antes del descuento`);
    assert.ok(f.indexOf('cobroCuotaOnline(admin') < f.indexOf('reservarMatricula(') || !f.includes('reservarMatricula('), `${ruta}: la matrícula no se prorratea`);
    assert.doesNotMatch(f, /cuotaEsperadaCentimos/, `${ruta}: el cliente nunca decide el importe`);
    assert.match(f, /prorrateo: cuotaProrrateada/, `${ruta}: la clave de idempotencia lleva el prorrateo`);
    assert.match(f, /conSesion: !!body\.sesionId/, `${ruta}: «pagar y reservar» no se prorratea`);
  }
  assert.match(leer('app/api/stripe/checkout/route.ts'), /metadata\.cicloFin = cobroCuota\.pr\.fechaFin/);
  assert.match(leer('lib/billing/pago-embebido-parametros.ts'), /metadata\.cicloFin = d\.cicloFin/);
});

test('webhook (sesión y PaymentIntent) y conciliador pasan el ciclo prometido; nunca lo recalculan', () => {
  const w = leer('app/api/stripe/webhook/route.ts');
  assert.match(w, /cicloFinISO: session\.metadata\?\.cicloFin/);
  assert.match(w, /cicloFinISO: pi\.metadata\.cicloFin/);
  assert.match(leer('lib/inngest/conciliar-cobros.ts'), /cicloFinISO: sesion\?\.metadata\?\.cicloFin \?\? pi\?\.metadata\?\.cicloFin/);
  assert.doesNotMatch(leer('lib/billing/entregar-plan-comprado.ts').replace(/^\s*\/\/.*$/gm, ''), /prorrateoDeAlta|cobroCuotaOnline/);
});

test('las dos rutas: el rechazo (cuota ya activa) sale antes de crear nada en Stripe', () => {
  for (const ruta of ['app/api/stripe/checkout/route.ts', 'app/api/public/checkout-embebido/route.ts']) {
    const f = leer(ruta).replace(/^\s*\/\/.*$/gm, '');
    const iRechazo = f.indexOf("cobroCuota.tipo === 'rechazo'");
    assert.ok(iRechazo > 0, ruta);
    for (const crea of ['stripe.customers.create(', 'stripe.paymentIntents.create(', 'stripe.checkout.sessions.create(', 'reservarMatricula(']) {
      const i = f.indexOf(crea, f.indexOf('export async function POST'));
      assert.ok(i < 0 || i > iRechazo, `${ruta}: ${crea} va antes del rechazo`);
    }
  }
});

test('una segunda cuota mensual de OTRO plan tampoco se compra (misma regla que el panel y la Caja); un bono no estorba', async () => {
  const otra = { estado: 'ACTIVA', fecha_fin: '2026-11-10', plan_id: 'p-otra' };
  const r = await cobroCuotaOnline(fakeAdmin({ suscripciones: [otra], planes: [{ id: 'p-otra', tipo: 'MENSUAL' }] }).admin, BASE);
  assert.equal(r.tipo === 'rechazo' && r.codigo, 'cuota-ya-activa');
  assert.match(r.tipo === 'rechazo' ? r.error : '', /otra cuota mensual/);
  const conBono = await cobroCuotaOnline(fakeAdmin({ suscripciones: [{ ...otra, plan_id: 'p-bono' }], planes: [{ id: 'p-bono', tipo: 'BONO' }] }).admin, BASE);
  assert.equal(conBono.tipo, 'normal');
});

test('una cuota comprada en la Caja y aún sin entregar también cuenta; una de otro plan en renovación (fin pasado), también', async () => {
  const enCaja = await cobroCuotaOnline(fakeAdmin({
    ventas: [{ id: 'v-1' }], lineas: [{ referencia_id: 'p-caja' }], planes: [{ id: 'p-caja', tipo: 'MENSUAL' }],
  }).admin, BASE);
  assert.equal(enCaja.tipo === 'rechazo' && enCaja.codigo, 'cuota-ya-activa');
  const enRenovacion = await cobroCuotaOnline(fakeAdmin({
    suscripciones: [{ estado: 'ACTIVA', fecha_fin: '2026-10-01', plan_id: 'p-otra' }], planes: [{ id: 'p-otra', tipo: 'MENSUAL' }],
  }).admin, BASE);
  assert.equal(enRenovacion.tipo === 'rechazo' && enRenovacion.codigo, 'cuota-ya-activa');
});

// I-021: la cuota vencida no cuenta como vigente, y se vendía la misma otra vez con la anterior sin pagar.
test('cuota vencida con su recibo sin pagar: el motivo es la deuda; sin deuda y sin dar de baja, ya la tiene', async () => {
  const vencida = { id: 's-1', estado: 'ACTIVA', fecha_fin: '2026-10-01', plan_id: 'p-m' };
  const planes = [{ id: 'p-m', tipo: 'MENSUAL' }];
  const con = await cobroCuotaOnline(fakeAdmin({ suscripciones: [vencida], recibos: [{ suscripcion_id: 's-1', estado: 'PENDIENTE', importe: 50 }], planes }).admin, BASE);
  assert.equal(con.tipo === 'rechazo' && con.codigo, 'cuota-sin-pagar');
  const sin = await cobroCuotaOnline(fakeAdmin({ suscripciones: [vencida], recibos: [], planes }).admin, BASE);
  // Sin deuda no es «sin pagar», pero sigue de alta y la base no admite otra: no se cobra.
  assert.equal(sin.tipo === 'rechazo' && sin.codigo, 'cuota-ya-activa');
  // Reembolsado entero: no es deuda. Dada de baja por agotar reintentos: sí.
  const devuelto = await cobroCuotaOnline(fakeAdmin({ suscripciones: [vencida], recibos: [{ suscripcion_id: 's-1', estado: 'DEVUELTO', importe: 50, importe_devuelto: 50 }], planes }).admin, BASE);
  assert.equal(devuelto.tipo === 'rechazo' && devuelto.codigo, 'cuota-ya-activa');
  const baja = { ...vencida, estado: 'CANCELADA' };
  const porImpago = await cobroCuotaOnline(fakeAdmin({ suscripciones: [baja], recibos: [{ suscripcion_id: 's-1', estado: 'FALLIDO', importe: 50 }], planes }).admin, BASE);
  assert.equal(porImpago.tipo === 'rechazo' && porImpago.codigo, 'cuota-sin-pagar');
  const voluntaria = await cobroCuotaOnline(fakeAdmin({ suscripciones: [baja], recibos: [{ suscripcion_id: 's-1', estado: 'PENDIENTE', importe: 50 }], planes }).admin, BASE);
  assert.equal(voluntaria.tipo, 'normal');
  for (const marca of [{ tras_cancelar_cuota: 'REINTENTAR' }, { disputa_estado: 'lost' }]) {
    const r = await cobroCuotaOnline(fakeAdmin({ suscripciones: [baja], recibos: [{ suscripcion_id: 's-1', estado: 'FALLIDO', importe: 50, ...marca }], planes }).admin, BASE);
    assert.equal(r.tipo, 'normal');
  }
});

test('con la cuota sin pagar, OTRA cuota se rechaza por la deuda, no por «ya tienes otra»', async () => {
  const vencida = { id: 's-1', estado: 'ACTIVA', fecha_fin: '2026-10-01', plan_id: 'p-otra' };
  const r = await cobroCuotaOnline(fakeAdmin({
    suscripciones: [vencida], recibos: [{ suscripcion_id: 's-1', estado: 'PENDIENTE', importe: 69 }], planes: [{ id: 'p-otra', tipo: 'MENSUAL' }],
  }).admin, BASE);
  assert.equal(r.tipo === 'rechazo' && r.codigo, 'cuota-sin-pagar');
});
