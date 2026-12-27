// «Renovar mi plan» (datos ficticios, base en memoria): comprar de nuevo exige las condiciones; pagar lo que ya se debe, no.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, comoAlumna, usarBase, fueraDeLocal } from './stripe-mock-arnes.ts';

let POST: (req: unknown) => Promise<Response>;
let Req: new (url: string, init: RequestInit) => unknown;
const STUDIO = 'studio-arnes';

before(async () => {
  await arrancarArnes();
  Req = (await import('next/server.js')).NextRequest as unknown as typeof Req;
  POST = (await import('../../app/api/public/renovar-plan/route.ts')).POST as unknown as typeof POST;
});

function montar(o: { aceptada?: boolean; recibos?: Record<string, unknown>[] } = {}) {
  const db = baseEnMemoria({
    studios: [{ id: STUDIO, slug: 'arnes' }],
    socios: [{ id: 'soc-ana', studio_id: STUDIO, auth_user_id: 'u-ana', email: 'ana@example.com', aceptacion_fecha: o.aceptada ? '2026-01-01' : null, deleted_at: null, borrado_en: null, activo: true }],
    planes_tarifa: [{ id: 'plan-bono', studio_id: STUDIO, nombre: 'Bono 8', precio: 80, tipo: 'BONO', es_prueba: false, activo: true }],
    suscripciones: [{ id: 'sus-1', studio_id: STUDIO, socio_id: 'soc-ana', plan_id: 'plan-bono', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: '2027-01-31', es_cortesia: false }],
    recibos: o.recibos ?? [],
  });
  usarBase(db);
  comoAlumna({ userId: 'u-ana', email: 'ana@example.com' });
  return db;
}

const renovar = async (extra: Record<string, unknown> = {}) => {
  const res = await POST(new Req('http://localhost/api/public/renovar-plan', {
    method: 'POST', headers: { authorization: 'Bearer x', 'content-type': 'application/json' },
    body: JSON.stringify({ studioId: STUDIO, ...extra }),
  }));
  return { status: res.status, cuerpo: await res.json() as { reciboId?: string; codigo?: string; error?: string } };
};

test('compra nueva sin condiciones aceptadas: no se crea ningún recibo que cobrar', async () => {
  const db = montar();
  const r = await renovar({ aceptada: true, esDeuda: true });
  assert.equal(r.status, 409, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.codigo, 'CONDICIONES_PENDIENTES');
  assert.equal(db.tablas.recibos.length, 0);
  assert.deepEqual(fueraDeLocal(), []);
});

test('compra nueva con las condiciones aceptadas: se prepara como siempre', async () => {
  const db = montar({ aceptada: true });
  const r = await renovar();
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  assert.equal(db.tablas.recibos.length, 1);
});

test('lo que ya se debe (renovación pendiente, p. ej. la automática) se paga sin condiciones', async () => {
  const db = montar({ recibos: [{ id: 'rec-debe', studio_id: STUDIO, socio_id: 'soc-ana', suscripcion_id: 'sus-1', es_renovacion: true, estado: 'PENDIENTE', importe: 80, importe_devuelto: null, reembolso_stripe_id: null, reembolso_solicitado_en: null, cobro_off_session_clave: null, fecha_vencimiento: '2026-12-01' }] });
  const r = await renovar();
  assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
  assert.equal(r.cuerpo.reciboId, 'rec-debe');
  assert.equal(db.tablas.recibos.length, 1);
});

test('sin poder leer la ficha no se crea nada', async () => {
  const db = montar({ aceptada: true });
  // La primera lectura de `socios` es la que identifica a la alumna; falla la siguiente, la de sus condiciones.
  const cliente = db.cliente as unknown as { from: (t: string) => unknown };
  const from = cliente.from.bind(cliente);
  let deSocios = 0;
  const rota: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit']) rota[m] = () => rota;
  rota.maybeSingle = async () => ({ data: null, error: { message: 'fallo de fixture' } });
  usarBase({ ...db, cliente: { ...db.cliente as object, from: (t: string) => (t === 'socios' && ++deSocios > 1 ? rota : from(t)) } as never });
  const r = await renovar();
  assert.equal(r.status, 503, JSON.stringify(r.cuerpo));
  assert.equal(db.tablas.recibos.length, 0);
});
