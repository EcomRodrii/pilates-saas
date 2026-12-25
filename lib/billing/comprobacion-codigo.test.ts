import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CODIGO_SIN_COMPROBAR, avisoTotalBizum, codigoQueViaja, leerComprobacion, totalHaCambiado } from './comprobacion-codigo.ts';
import { comprarConBizum, comprobarCodigo, iniciarCompra } from '../student/comprar.ts';

/** Cambia `fetch` por uno que anota cada petición y contesta lo que toque a su ruta. Sin respuesta: sin red. */
async function conRed(respuestas: Record<string, () => Response>, hacer: () => Promise<void>) {
  const original = globalThis.fetch;
  const peticiones: { ruta: string; cuerpo: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const ruta = String(url);
    const respuesta = respuestas[ruta];
    if (!respuesta) throw new TypeError('sin red');
    peticiones.push({ ruta, cuerpo: JSON.parse(String(init?.body ?? '{}')) });
    return respuesta();
  }) as typeof fetch;
  try { await hacer(); } finally { globalThis.fetch = original; }
  return peticiones;
}
const json = (status: number, cuerpo: unknown) => () => new Response(JSON.stringify(cuerpo), { status });
const VALIDAR = '/api/public/validar-codigo-descuento';
const TARJETA = '/api/public/checkout-embebido';
const BIZUM = '/api/stripe/checkout';

test('solo un 200 con «no» y motivo es un rechazo; lo demás es «sin comprobar»', () => {
  assert.deepEqual(leerComprobacion(200, { ok: true, descuento: 5 }), { ok: true, descuento: 5 });
  assert.deepEqual(leerComprobacion(200, { ok: false, motivo: 'Ha caducado' }), { ok: false, motivo: 'Ha caducado' });
  const sinSaber: [number, unknown][] = [
    [429, { error: 'Demasiadas peticiones' }], [500, null], [503, { ok: false, motivo: 'Servidor no configurado' }],
    [200, {}], [400, { ok: false, motivo: 'Falta información' }],
  ];
  for (const [status, cuerpo] of sinSaber) {
    assert.deepEqual(leerComprobacion(status, cuerpo), { ok: false, motivo: CODIGO_SIN_COMPROBAR, sinRespuesta: true }, String(status));
  }
  assert.deepEqual(leerComprobacion(401, { ok: false, motivo: 'Tu sesión ha caducado.' }), { ok: false, motivo: 'Tu sesión ha caducado.', sinRespuesta: true });
});

test('viaja todo código salvo el rechazado expresamente', () => {
  assert.equal(codigoQueViaja(' VERANO ', null), 'VERANO');
  assert.equal(codigoQueViaja('VERANO', { ok: true }), 'VERANO');
  assert.equal(codigoQueViaja('VERANO', { ok: false, sinRespuesta: true }), 'VERANO');
  assert.equal(codigoQueViaja('VERANO', { ok: false }), null);
  assert.equal(codigoQueViaja('  ', null), null);
});

test('429, 5xx y sin red: queda sin comprobar, y el código viaja por tarjeta y por Bizum', async () => {
  const casos: [string, (() => Response) | null][] = [['429', json(429, { error: 'x' })], ['503', json(503, {})], ['sin red', null]];
  for (const [nombre, validar] of casos) {
    const respuestas: Record<string, () => Response> = { [TARJETA]: json(409, { error: 'x' }), [BIZUM]: json(409, { error: 'x' }) };
    if (validar) respuestas[VALIDAR] = validar;
    const peticiones = await conRed(respuestas, async () => {
      const r = await comprobarCodigo('st', 'VERANO', 70, null);
      assert.equal(!r.ok && r.sinRespuesta, true, nombre);
      const viaja = codigoQueViaja('VERANO', r.ok ? { ok: true } : r);
      await iniciarCompra('st', 'bono', null, viaja);
      await comprarConBizum('st', 'bono', null, null, viaja, true, 7000);
    });
    const tarjeta = peticiones.filter((p) => p.ruta === TARJETA);
    const bizum = peticiones.filter((p) => p.ruta === BIZUM);
    assert.ok(tarjeta.length > 0 && bizum.length > 0, nombre);
    assert.equal(tarjeta[0].cuerpo.codigoDescuento, 'VERANO', nombre);
    assert.equal(bizum[0].cuerpo.codigoDescuento, 'VERANO', nombre);
    assert.equal(bizum[0].cuerpo.totalMostradoCentimos, 7000, nombre);
  }
});

test('un rechazo expreso no viaja, y un total distinto vuelve con su cifra para confirmarlo al reintentar', async () => {
  const peticiones = await conRed({
    [VALIDAR]: json(200, { ok: false, motivo: 'Ha caducado' }),
    [BIZUM]: json(409, { error: 'El total es ahora otro', codigo: 'total-cambiado', totalCentimos: 6000 }),
  }, async () => {
    const r = await comprobarCodigo('st', 'VIEJO', 70, null);
    const viaja = codigoQueViaja('VIEJO', r.ok ? { ok: true } : r);
    const pago = await comprarConBizum('st', 'bono', null, null, viaja, true, 7000);
    assert.equal(!pago.ok && pago.totalCentimos, 6000);
    await comprarConBizum('st', 'bono', null, null, viaja, true, 6000);
  });
  const bizum = peticiones.filter((p) => p.ruta === BIZUM);
  assert.equal(bizum.length, 2);
  assert.equal('codigoDescuento' in bizum[0].cuerpo, false);
  assert.equal(bizum[1].cuerpo.totalMostradoCentimos, 6000);
  assert.match(avisoTotalBizum(6000), /60,00 €.*pulsa Bizum otra vez/);
});

test('el total distinto se rechaza; el mismo, o ninguno enseñado, pasa', () => {
  assert.equal(totalHaCambiado(7000, 6000), true);
  assert.equal(totalHaCambiado('6000', 6000), true);
  assert.equal(totalHaCambiado(6000, 6000), false);
  assert.equal(totalHaCambiado(undefined, 6000), false);
});

test('/api/stripe/checkout compara el total antes de abrir el pago y devuelve la matrícula gratis apartada', () => {
  const f = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8');
  const puerta = f.indexOf('totalHaCambiado(body.totalMostradoCentimos, totalCentimos)');
  assert.ok(puerta > f.indexOf('reservarMatricula(admin'), 'después de saber la matrícula');
  assert.ok(puerta < f.indexOf('stripe.checkout.sessions.create('), 'antes de crear la sesión');
  assert.match(f.slice(puerta, puerta + 600), /liberarCupoMatricula\(admin[\s\S]*total-cambiado/);
});
