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

// ── I-040: lo que caduca antes del día de la clase ───────────────────────────
test('I-040: caduca antes si no llega al día de la clase; el último día vale; sin validez y la cuota, nunca', async () => {
  const { caducaAntesDeLaClase } = await import('../bono-logic.ts');
  const hoy = new Date('2026-12-01T10:00:00Z');
  const clase = '2026-12-11T18:00:00Z';
  assert.equal(caducaAntesDeLaClase({ tipo: 'PUNTUAL', validezDias: 9 }, clase, hoy), true);
  assert.equal(caducaAntesDeLaClase({ tipo: 'PUNTUAL', validezDias: 10 }, clase, hoy), false, 'caduca el mismo día de la clase');
  assert.equal(caducaAntesDeLaClase({ tipo: 'BONO', validezDias: null }, clase, hoy), false);
  assert.equal(caducaAntesDeLaClase({ tipo: 'MENSUAL', validezDias: 1 }, clase, hoy), false);
});

test('I-040: el día es el del estudio, no el de UTC', async () => {
  const { caducaAntesDeLaClase } = await import('../bono-logic.ts');
  // 23:30 UTC del 1 es ya el 2 en Madrid: con 9 días caduca el 11, el día de la clase.
  assert.equal(caducaAntesDeLaClase({ tipo: 'BONO', validezDias: 9 }, '2026-12-11T18:00:00Z', new Date('2026-12-01T23:30:00Z')), false);
});

test('I-040: las opciones de la clase se filtran también para la lista de espera, y se dice si no queda nada', () => {
  const ruta = fuente('app/api/public/opciones-clase/route.ts');
  assert.match(ruta, /const aTiempo = opciones\.filter\(\(o\) => llega\(o\.planId\)\);/);
  assert.match(ruta, /aTiempo\.filter\(\(o\) => o\.tipo === 'bono' && !o\.noPagable\)/);
  assert.match(ruta, /pagosOnline \? aTiempo\.filter/);
  assert.match(ruta, /codigo: 'caduca-antes'/);
});

test('I-040: la página pública tampoco ofrece lo que caduca antes; sin fecha de clase, como siempre', async () => {
  const { planesComprablesParaReservar } = await import('../reserva-planes-comprables.ts');
  const planes = [
    { id: 'suelta', tipo: 'PUNTUAL', precio: 12, activo: true, validezDias: 1 },
    { id: 'bono', tipo: 'BONO', precio: 80, activo: true, validezDias: 90 },
  ] as never;
  const enUnMes = new Date(Date.now() + 30 * 86_400_000).toISOString();
  assert.deepEqual(planesComprablesParaReservar('tc', planes, enUnMes).map((p) => p.id), ['bono']);
  assert.deepEqual(planesComprablesParaReservar('tc', planes).map((p) => p.id), ['suelta', 'bono']);
});

test('I-040: la página pública pasa la hora de la clase y WhatsApp no manda el enlace', () => {
  const pagina = fuente('app/reservar/[slug]/page.tsx');
  assert.match(pagina, /planesComprablesParaReservar\(bookingSesion\.tipoClaseId, planesTarifa, bookingSesion\.inicio\)/);
  // La prueba de pago se decide en un solo sitio, y lo usan quien tiene sesión y quien no.
  assert.match(pagina, /!\(sesion && caducaAntesDeLaClase\(oferta, sesion\.inicio\)\)/);
  assert.match(pagina, /const oferta = pruebaDePagoPara\(sesionDelGate\);/);
  assert.match(pagina, /setDatosPlan\(pruebaDePagoPara\(sesiones\.find/);
  assert.doesNotMatch(pagina, /setDatosPlan\(ofertaPruebaPara/);
  assert.match(fuente('lib/whatsapp-chat/reservas-servidor.ts'), /if \(caducaAntesDeLaClase\(plan, ses\.inicio as string\)\) return nada\(/);
});
