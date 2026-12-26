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

// ── I-048: la cuota sin plaza se enseña agotada, no se vende ─────────────────
function tarifa(o: { maximo?: number | null; ocupadas?: number; controlada?: boolean; cabe?: boolean; apartadas?: number }) {
  const db = baseEnMemoria(
    { tarifa_altas_plazas: Array.from({ length: o.apartadas ?? 0 }, (_, i) => ({ id: `ap-${i}`, studio_id: STUDIO, estado: 'RESERVADA' })) },
    {
      tarifa_disponibilidad: () => ({ data: [{
        existe: true, cerrada_a_mano: false, completa: true, motivo: '', cupo_maximo: o.maximo ?? null, cupo_ocupadas: o.ocupadas ?? 0,
        cupo_reservadas: o.apartadas ?? 0, cupo_quedan: 0, capacidad_controlada: o.controlada === true, capacidad_cabe: o.cabe !== false,
        capacidad_verificable: true, capacidad_bloqueo: null,
      }], error: null }),
    },
  );
  return db.cliente as never;
}

test('I-048: llena con altas vigentes → agotada', async () => {
  const { cuotaSinPlaza } = await import('../cuotas/espera.ts');
  assert.equal(await cuotaSinPlaza(tarifa({ maximo: 3, ocupadas: 3 }), STUDIO, 'p'), true);
  assert.equal(await cuotaSinPlaza(tarifa({ maximo: 3, ocupadas: 3, apartadas: 1 }), STUDIO, 'p'), true);
});

test('I-048: llena solo por un intento a medias → se sigue ofreciendo (el cobro recupera la plaza y decide)', async () => {
  const { cuotaSinPlaza } = await import('../cuotas/espera.ts');
  assert.equal(await cuotaSinPlaza(tarifa({ maximo: 3, ocupadas: 2, apartadas: 1 }), STUDIO, 'p'), false);
  assert.equal(await cuotaSinPlaza(tarifa({ controlada: true, cabe: false, apartadas: 1 }), STUDIO, 'p'), false);
});

test('I-048: sin sitio en el calendario y nada apartado → agotada; con hueco, como siempre', async () => {
  const { cuotaSinPlaza } = await import('../cuotas/espera.ts');
  assert.equal(await cuotaSinPlaza(tarifa({ controlada: true, cabe: false }), STUDIO, 'p'), true);
  assert.equal(await cuotaSinPlaza(tarifa({ controlada: true, cabe: true }), STUDIO, 'p'), false);
  assert.equal(await cuotaSinPlaza(tarifa({ maximo: 3, ocupadas: 1 }), STUDIO, 'p'), false);
});

test('I-048: la ruta marca la agotada y la hoja no le pone botón de pago', () => {
  const ruta = fuente('app/api/public/opciones-clase/route.ts');
  assert.match(ruta, /await cuotaSinPlaza\(admin, studioId, o\.planId\)/);
  assert.match(ruta, /agotada: true/);
  const hoja = fuente('components/student/domain/HojaPagarYReservar.tsx');
  assert.match(hoja, /const conCobro = !!op && !op\.gratis && !op\.agotada && !sinCobro;/);
  assert.match(hoja, /conOpciones && op\?\.agotada \?/);
});
