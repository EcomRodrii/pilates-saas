import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoAlumna, usarBase } from './stripe-mock-arnes.ts';
import { cicloYCobroDeAlta } from './prorrateo.ts';

// Lo mismo comprado de dos maneras el 18/01/2027 por 69 €: una cuota que se renueva el día 1 y un bono combinado de pago
// único. Se ejecutan los dos trabajos diarios de verdad (renovaciones e impagos) con el reloj en cada fecha; ningún cobro sale
// de aquí: sin clave de Stripe, el de impagos dice qué recibos IRÍA a cobrar y los deja como estaban.

type Fila = Record<string, unknown>;
type Trabajo = { fn: (c: { event: { data: unknown }; step: unknown }) => Promise<unknown> };
let trabajos: Record<'renovarLista' | 'renovar' | 'impagosLista' | 'impagos', Trabajo>;
let POST: (req: unknown) => Promise<Response>;
let Req: new (url: string, init: RequestInit) => unknown;
let clave: string | undefined;

before(async () => {
  await arrancarArnes();
  clave = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  const r = await import('../inngest/renovaciones.ts');
  const d = await import('../inngest/dunning.ts');
  trabajos = { renovarLista: r.renovacionesDispatcher, renovar: r.procesarRenovacionesEstudio, impagosLista: d.dunningDispatcher, impagos: d.procesarDunningEstudio } as never;
  Req = (await import('next/server.js')).NextRequest as unknown as typeof Req;
  POST = (await import('../../app/api/public/renovar-plan/route.ts')).POST as unknown as typeof POST;
});
after(() => { mock.timers.reset(); if (clave !== undefined) process.env.STRIPE_SECRET_KEY = clave; });

const STUDIO = 'studio-arnes';
const REPARTO = [{ id: 'g1', sesiones: 2, tipos: ['t-ref'] }, { id: 'g2', sesiones: 2, tipos: ['t-yog', 't-fue'] }];
const ALTA = '2027-01-18T10:00:00Z';

const plan = (id: string, extra: Fila) => ({
  id, studio_id: STUDIO, nombre: id, precio: 69, activo: true, es_prueba: false, reparto_sesiones: REPARTO, sesiones: null, validez_dias: null, periodicidad_meses: 1, ...extra,
});
const CUOTA = plan('cuota', { tipo: 'MENSUAL' });
const BONO = plan('bono', { tipo: 'BONO', sesiones: 4, validez_dias: 30, periodicidad_meses: null });

/** El primer ciclo, con la misma función que usan el panel y la entrega (y el prorrateo que el estudio tiene encendido). */
const alta = (p: Fila) => cicloYCobroDeAlta({
  tipo: p.tipo as 'BONO', sesiones: p.sesiones as number | null, validezDias: p.validez_dias as number | null, precio: p.precio as number,
  periodicidadMeses: (p.periodicidad_meses ?? undefined) as 1 | undefined,
}, ALTA, '2027-01-18', true);

function estudioConLasDos() {
  const compra = (p: Fila, extra: Fila = {}) => ({
    id: `sus-${p.id}`, studio_id: STUDIO, socio_id: `soc-${p.id}`, plan_id: p.id, estado: 'ACTIVA', fecha_inicio: '2027-01-18', fecha_fin: alta(p).fechaFin,
    sesiones_restantes: alta(p).sesionesRestantes, bolsas: null, baja_al_vencer: false, stripe_subscription_id: null, es_cortesia: false, ...extra,
  });
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, slug: 'arnes', nombre: 'Estudio de prueba', stripe_account_id: 'acct_prueba', suspendido_en: null, cobro_dia_1_activo: true }],
    // Las dos con tarjeta guardada: al bono no lo salva no tener con qué cobrarle.
    socios: [CUOTA, BONO].map(p => ({
      id: `soc-${p.id}`, studio_id: STUDIO, auth_user_id: `u-${p.id}`, email: `${p.id}@example.com`, activo: true, aceptacion_fecha: '2027-01-18',
      deleted_at: null, borrado_en: null, stripe_payment_method_id: `pm_${p.id}`, stripe_customer_id: `cus_${p.id}`,
    })),
    planes_tarifa: [CUOTA, BONO].map(p => ({ ...p })),
    suscripciones: [compra(CUOTA), compra(BONO, { bolsas: REPARTO.map(g => ({ ...g, restantes: 1 })), sesiones_restantes: 2 })],
    recibos: [CUOTA, BONO].map(p => ({
      id: `rec-${p.id}`, studio_id: STUDIO, socio_id: `soc-${p.id}`, suscripcion_id: `sus-${p.id}`, importe: alta(p).importe, estado: 'COBRADO', es_renovacion: false,
      fecha_vencimiento: '2027-01-18', fecha_cobro: '2027-01-18', proximo_reintento: null,
    })),
  });
  usarBase(db);
  return db;
}

/** Los dos trabajos de un día, como los lanza el programador: primero la lista de estudios y luego el de cada uno. */
async function dia(fecha: string): Promise<string[]> {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: Date.parse(`${fecha}T08:30:00Z`) });
  const pasos: string[] = [];
  const correr = async (t: Trabajo, data: unknown = {}) => {
    const enviados: { data: unknown }[] = [];
    const step = {
      run: async (id: string, f: () => Promise<unknown>) => { pasos.push(id); return f(); },
      sendEvent: async (_id: string, e: { data: unknown } | { data: unknown }[]) => { enviados.push(...[e].flat()); },
    };
    await t.fn({ event: { data }, step });
    return enviados;
  };
  for (const [lista, uno] of [['renovarLista', 'renovar'], ['impagosLista', 'impagos']] as const) {
    for (const e of await correr(trabajos[lista])) await correr(trabajos[uno], e.data);
  }
  return pasos.filter(p => p.startsWith('dunning-'));
}

test('el 18/01 por 69 €: la cuota cobra 31,16 € hasta el 31/01; el bono, los 69 € enteros y 30 días desde la compra', () => {
  assert.deepEqual([alta(CUOTA).importe, alta(CUOTA).fechaFin], [31.16, '2027-01-31']);
  assert.deepEqual([alta(BONO).importe, alta(BONO).fechaFin, alta(BONO).sesionesRestantes, alta(BONO).prorrateo], [69, '2027-02-17', 4, null]);
  // Los días los pone cada tarifa: 30 no es de nadie más que de esta.
  for (const [dias, fin] of [[7, '2027-01-25'], [45, '2027-03-04'], [90, '2027-04-18']] as const) assert.equal(alta({ ...BONO, validez_dias: dias }).fechaFin, fin);
});

test('el 01/02 la cuota se renueva por 69 €; al bono no se le crea recibo, ni se le cobra, ni se le rellena, ni ese día ni al caducar', async () => {
  const db = estudioConLasDos();
  const bono = () => structuredClone((db.tablas.suscripciones as Fila[]).find(s => s.id === 'sus-bono'));
  const recibos = () => (db.tablas.recibos as Fila[]).map(r => [r.id, r.importe, r.estado]);
  const [antes, deAlta] = [bono(), recibos()];
  assert.deepEqual(deAlta, [['rec-cuota', 31.16, 'COBRADO'], ['rec-bono', 69, 'COBRADO']]);

  assert.deepEqual(await dia('2027-01-31'), []);
  assert.deepEqual(recibos(), deAlta, 'el último día del mes aún no toca nada');

  assert.deepEqual(await dia('2027-02-01'), ['dunning-rec-renov-sus-cuota-2027-02'], 'solo va a cobrar la cuota');
  assert.deepEqual(recibos(), [...deAlta, ['rec-renov-sus-cuota-2027-02', 69, 'PENDIENTE']]);

  // El día 2, el último día del bono, el siguiente y un mes después: nada nuevo suyo.
  for (const fecha of ['2027-02-02', '2027-02-17', '2027-02-18', '2027-03-18']) {
    assert.ok((await dia(fecha)).every(p => p.includes('sus-cuota')), fecha);
  }
  assert.deepEqual((db.tablas.recibos as Fila[]).filter(r => r.socio_id === 'soc-bono').map(r => r.id), ['rec-bono']);
  assert.deepEqual(bono(), antes, 'su compra queda como estaba: mismas bolsas, saldo y fecha');
});

test('y pedir su renovación a mano se rechaza sin crear recibo, el 01/02 y después de caducar; la cuota sí la acepta', async () => {
  const pedir = async (quien: string) => {
    comoAlumna({ userId: `u-${quien}`, email: `${quien}@example.com` });
    const res = await POST(new Req('http://localhost/api/public/renovar-plan', {
      method: 'POST', headers: { authorization: 'Bearer x', 'content-type': 'application/json' }, body: JSON.stringify({ studioId: STUDIO }),
    }));
    return [res.status, (await res.json() as { codigo?: string }).codigo ?? null];
  };
  const db = estudioConLasDos();
  const suyos = () => (db.tablas.recibos as Fila[]).filter(r => r.socio_id === 'soc-bono').length;
  for (const fecha of ['2027-02-01', '2027-02-18']) {
    mock.timers.reset();
    mock.timers.enable({ apis: ['Date'], now: Date.parse(`${fecha}T10:00:00Z`) });
    assert.deepEqual(await pedir('bono'), [409, 'BONO_DE_PAGO_UNICO'], fecha);
    assert.equal(suyos(), 1);
  }
  assert.deepEqual(await pedir('cuota'), [200, null]);
});
