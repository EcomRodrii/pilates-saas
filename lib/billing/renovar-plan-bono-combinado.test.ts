// Un bono combinado es de pago único: «Renovar» no puede dejar ni entregar un recibo que cobrar (la base no lo recarga, así
// que se cobraría sin dar nada). Datos ficticios, la ruta real sobre una base en memoria; no sale nada a la red.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoAlumna, fueraDeLocal, usarBase } from './stripe-mock-arnes.ts';

let POST: (req: unknown) => Promise<Response>;
/** Lo que la app cree que se renovaría, a partir de las mismas filas. */
let enLaApp: (suscripciones: Fila[], planes: Fila[]) => { id: string; pagoUnico?: boolean } | null;
let Req: new (url: string, init: RequestInit) => unknown;
const STUDIO = 'studio-arnes';

before(async () => {
  await arrancarArnes();
  Req = (await import('next/server.js')).NextRequest as unknown as typeof Req;
  POST = (await import('../../app/api/public/renovar-plan/route.ts')).POST as unknown as typeof POST;
  const { mapPlanTarifa, mapSuscripcion } = await import('../supabase-data.ts');
  const { proyectarBonos } = await import('../student/mapeo.ts');
  const { loQueTengo } = await import('../student/lo-que-tengo.ts');
  enLaApp = (suscripciones, planes) => loQueTengo({ bonos: proyectarBonos({
    planesTarifa: planes.map((f) => mapPlanTarifa(f as never)), socia: { suscripciones: suscripciones.map((f) => mapSuscripcion(f as never)) },
  } as never, Date.parse('2026-12-20T10:00:00Z')) }).renueva;
});

type Fila = Record<string, unknown>;
const REPARTO = [{ id: 'g1', sesiones: 2, tipos: ['t-ref'] }, { id: 'g2', sesiones: 2, tipos: ['t-yog', 't-fue'] }];
const bolsas = (restantes: number) => REPARTO.map((g) => ({ ...g, restantes }));
const combinada = (extra: Fila = {}): Fila => ({ tipo: 'BONO', reparto_sesiones: REPARTO, ...extra });
const DEBE: Fila = {
  id: 'rec-debe', studio_id: STUDIO, socio_id: 'soc-ana', suscripcion_id: 'sus-1', es_renovacion: true, estado: 'PENDIENTE', importe: 69,
  importe_devuelto: null, reembolso_stripe_id: null, reembolso_solicitado_en: null, cobro_off_session_clave: null, fecha_vencimiento: '2026-12-01',
};

/** Otra compra suya, activa y ANTERIOR a `sus-1`, de una tarifa que sí se renueva. */
const conCuota = { plan: { id: 'plan-2', studio_id: STUDIO, nombre: 'Cuota', precio: 50, tipo: 'MENSUAL', es_prueba: false, activo: true, reparto_sesiones: null },
  sus: { id: 'sus-2', studio_id: STUDIO, socio_id: 'soc-ana', plan_id: 'plan-2', estado: 'ACTIVA', fecha_inicio: '2026-11-15', fecha_fin: '2026-12-31', es_cortesia: false, bolsas: null } };

async function renovar(sus: Fila, plan: Fila, o: { recibos?: Fila[]; suscripcionId?: string; cuota?: boolean } = {}) {
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, slug: 'arnes' }],
    socios: [{ id: 'soc-ana', studio_id: STUDIO, auth_user_id: 'u-ana', email: 'ana@example.com', aceptacion_fecha: '2026-01-01', deleted_at: null, borrado_en: null, activo: true }],
    planes_tarifa: [{ id: 'plan-1', studio_id: STUDIO, nombre: 'Tarifa', precio: 69, es_prueba: false, activo: true, reparto_sesiones: null, ...plan }, ...(o.cuota ? [conCuota.plan] : [])],
    suscripciones: [{ id: 'sus-1', studio_id: STUDIO, socio_id: 'soc-ana', plan_id: 'plan-1', estado: 'ACTIVA', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', es_cortesia: false, bolsas: null, ...sus }, ...(o.cuota ? [conCuota.sus] : [])],
    recibos: o.recibos ?? [],
  });
  usarBase(db);
  comoAlumna({ userId: 'u-ana', email: 'ana@example.com' });
  const res = await POST(new Req('http://localhost/api/public/renovar-plan', {
    method: 'POST', headers: { authorization: 'Bearer x', 'content-type': 'application/json' },
    body: JSON.stringify({ studioId: STUDIO, ...(o.suscripcionId ? { suscripcionId: o.suscripcionId } : {}) }),
  }));
  const cuerpo = await res.json() as { reciboId?: string; codigo?: string; error?: string };
  if (!o.suscripcionId) {
    // El botón de la app: «Renovar» solo cuando la ruta lo aceptaría, y sobre la misma compra.
    const suya = enLaApp(db.tablas.suscripciones as Fila[], db.tablas.planes_tarifa as Fila[]);
    assert.equal(suya?.pagoUnico === true, cuerpo.codigo === 'BONO_DE_PAGO_UNICO', JSON.stringify([suya, cuerpo]));
    if (res.status === 200) assert.equal((db.tablas.recibos as Fila[]).find((r) => r.id === cuerpo.reciboId)?.suscripcion_id, suya?.id);
  }
  return { status: res.status, cuerpo, recibos: db.tablas.recibos };
}

const casos: [string, Fila, Fila, { recibos?: Fila[]; suscripcionId?: string }?][] = [
  ['agotado y aún vigente', { bolsas: bolsas(0) }, combinada()],
  ['pidiéndolo por su id', { bolsas: bolsas(0) }, combinada(), { suscripcionId: 'sus-1' }],
  ['caducado, como última compra', { estado: 'EXPIRADA', bolsas: bolsas(1) }, combinada()],
  ['cancelado', { estado: 'CANCELADA', bolsas: bolsas(1) }, combinada()],
  ['importado y terminado, sin saber de qué actividad era su saldo', { estado: 'CANCELADA', bolsas: [] }, combinada()],
  ['terminado antes de que su tarifa repartiera', { estado: 'EXPIRADA', bolsas: null }, combinada()],
  ['comprado como combinado, con la tarifa cambiada después a normal', { bolsas: bolsas(0) }, { tipo: 'BONO' }],
  ['con la tarifa ya archivada', { bolsas: bolsas(0) }, combinada({ activo: false })],
];
for (const [nombre, sus, plan, o] of casos) {
  test(`combinado ${nombre}: 409 y ningún recibo`, async () => {
    const r = await renovar(sus, plan, o);
    assert.equal(r.status, 409, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.codigo, 'BONO_DE_PAGO_UNICO');
    assert.equal(r.recibos.length, 0);
    assert.deepEqual(fueraDeLocal(), []);
  });
}

test('un recibo de renovación que ya estuviera pendiente no se entrega para pagar, ni se toca', async () => {
  const r = await renovar({ bolsas: bolsas(0) }, combinada(), { recibos: [{ ...DEBE }] });
  assert.equal(r.status, 409, JSON.stringify(r.cuerpo));
  assert.deepEqual([r.cuerpo.codigo, r.cuerpo.reciboId], ['BONO_DE_PAGO_UNICO', undefined]);
  assert.deepEqual(r.recibos, [DEBE]);
  assert.match(String(r.cuerpo.error), /Antes de comprar otro, pregunta a tu estudio si ya tienes un pago/, 'no la manda a pagar otra vez');
});

test('con una cuota normal activa y un combinado más nuevo, renovar es la cuota; pidiendo el combinado, 409', async () => {
  const r = await renovar({ bolsas: bolsas(0) }, combinada(), { cuota: true });
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  assert.deepEqual(r.recibos.map((x) => [x.suscripcion_id, x.importe]), [['sus-2', 50]]);
  const pedida = await renovar({ bolsas: bolsas(0) }, combinada(), { cuota: true, suscripcionId: 'sus-1' });
  assert.deepEqual([pedida.status, pedida.cuerpo.codigo, pedida.recibos.length], [409, 'BONO_DE_PAGO_UNICO', 0]);
});

test('un bono normal que sigue activo, de una tarifa que después pasó a repartir, tampoco tapa la cuota', async () => {
  const r = await renovar({ bolsas: null }, combinada(), { cuota: true });
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  assert.deepEqual(r.recibos.map((x) => [x.suscripcion_id, x.importe]), [['sus-2', 50]]);
  const solo = await renovar({ bolsas: null }, combinada());
  assert.deepEqual([solo.status, solo.cuerpo.codigo, solo.recibos.length], [409, 'BONO_DE_PAGO_UNICO', 0]);
});

test('lo demás se renueva como siempre: bono normal, cuota y cuota que reparte por actividad', async () => {
  for (const plan of [{ tipo: 'BONO' }, { tipo: 'MENSUAL' }, { tipo: 'MENSUAL', reparto_sesiones: REPARTO }]) {
    const r = await renovar({}, plan);
    assert.equal(r.status, 200, JSON.stringify([plan, r.cuerpo]));
    assert.deepEqual(r.recibos.map((x) => [x.id, x.estado, x.importe, x.es_renovacion]), [[r.cuerpo.reciboId, 'PENDIENTE', 69, true]]);
    const debe = await renovar({}, plan, { recibos: [{ ...DEBE }] });
    assert.deepEqual([debe.status, debe.cuerpo.reciboId], [200, 'rec-debe'], JSON.stringify([plan, debe.cuerpo]));
  }
});
