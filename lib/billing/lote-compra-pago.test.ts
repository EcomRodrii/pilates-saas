import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrancarArnes, baseEnMemoria, comoAlumna, usarBase } from './stripe-mock-arnes.ts';

// Lote de compra y pago (26-dic-2026). Las rutas REALES contra una base en memoria: ninguna habla con Stripe,
// así que corre siempre (sin stripe-mock).

const STUDIO = 'studio-lote';
const SOCIA = 'soc-lote';
const RECIBO = 'rec-lote-renovacion-1';

let NextRequestCtor: new (url: string, init?: RequestInit) => unknown;
before(async () => {
  await arrancarArnes();
  NextRequestCtor = (await import('next/server.js')).NextRequest as unknown as typeof NextRequestCtor;
  comoAlumna({ userId: 'u-lote', email: 'alumna@example.com' });
});

async function get(ruta: string, url: string) {
  const { GET } = await import(ruta) as { GET: (req: never) => Promise<Response> };
  const res = await GET(new NextRequestCtor(`http://localhost:3001${url}`, { headers: { authorization: 'Bearer token-de-prueba' } }) as never);
  return (await res.json()) as Record<string, unknown>;
}

// ── I-049: «Tu plan sigue activo hasta» ──────────────────────────────────────
function renovacionPagada(entrega: boolean | null, fechaFin: string) {
  usarBase(baseEnMemoria({
    socios: [{ id: SOCIA, studio_id: STUDIO, auth_user_id: 'u-lote', borrado_en: null }],
    recibos: [{
      id: RECIBO, studio_id: STUDIO, socio_id: SOCIA, estado: 'COBRADO', importe: 50, importe_devuelto: 0,
      reembolso_stripe_id: null, reembolso_solicitado_en: null, es_renovacion: true, suscripcion_id: 'sus-lote',
      entrega_aplicada: entrega,
    }],
    suscripciones: [{ id: 'sus-lote', studio_id: STUDIO, socio_id: SOCIA, fecha_fin: fechaFin }],
  }));
  return get('../../app/api/public/estado-pago/route.ts', `/api/public/estado-pago?studioId=${STUDIO}&reciboId=${RECIBO}`);
}

test('I-049: cobrado y la renovación aún sin anotar → pagado, SIN la fecha vieja', async () => {
  const r = await renovacionPagada(null, '2028-02-29');
  assert.deepEqual(r.recibo, { situacion: 'COBRADO' });
});

test('I-049: la renovación no se aplicó → tampoco se enseña la fecha anterior', async () => {
  const r = await renovacionPagada(false, '2028-02-29');
  assert.deepEqual(r.recibo, { situacion: 'COBRADO' });
});

test('I-049: renovación aplicada → la fecha nueva', async () => {
  const r = await renovacionPagada(true, '2028-03-31');
  assert.deepEqual(r.recibo, { situacion: 'COBRADO', renovadoHasta: '2028-03-31' });
});

// ── I-060: el aviso de la lista de planes ────────────────────────────────────
const fuente = (ruta: string) => readFileSync(join(import.meta.dirname, '..', '..', ruta), 'utf8');

test('I-060: el aviso de una compra rechazada sale junto al plan pulsado, se anuncia y se trae a la vista', () => {
  const s = fuente('components/checkout-widget/lista-planes.tsx');
  assert.match(s, /\{error\?\.planId === plan\.id && aviso\}/);
  assert.match(s, /<p role="alert" ref=\{traerALaVista\}/);
  assert.match(s, /scrollIntoView\(\{ block: 'nearest' \}\)/);
});

test('I-060: con sesión y sin ficha se piden sus datos, no «Inicia sesión»', () => {
  assert.match(fuente('components/checkout-widget/lista-planes.tsx'), /faltanDatos \? 'Completa tus datos' : 'Inicia sesión'/);
  assert.match(fuente('app/widget-bundle/main.tsx'), /faltanDatos: walkInSinFicha,/);
});
