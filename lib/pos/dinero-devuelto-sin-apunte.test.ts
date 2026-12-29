import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmadoSinApuntar, dejarPendienteUnaVez, mensajeDevueltoSinApunte, type ReembolsoVisto } from './dinero-devuelto-sin-apunte.ts';

const re = (id: string, amount: number, extra: Partial<ReembolsoVisto> = {}): ReembolsoVisto =>
  ({ id, amount, currency: 'eur', status: 'succeeded', ...extra });
const mirar = (reembolsos: ReembolsoVisto[], enLineas = 0) => confirmadoSinApuntar({ reembolsos, studioId: 'e1', ventaId: 'v1', enLineas });

test('solo cuenta dinero confirmado que las líneas no recogen', () => {
  assert.deepEqual(mirar([re('re_1', 1000)]), { importe: 1000, ids: ['re_1'] });
  assert.equal(mirar([re('re_1', 1000)], 1000), null, 'ya apuntado');
  assert.equal(mirar([re('re_1', 1000, { status: 'pending' })]), null);
  assert.equal(mirar([re('re_1', 1000, { status: 'failed' })]), null);
});

test('aislamiento: ni otra venta, ni otro estudio, ni otra moneda', () => {
  assert.equal(mirar([
    re('re_v', 500, { metadata: { studioId: 'e1', ventaId: 'v2' } }),
    re('re_e', 500, { metadata: { studioId: 'e2', ventaId: 'v1' } }),
    re('re_usd', 500, { currency: 'usd' }),
  ]), null);
});

test('el mensaje dice que el dinero salió, con el id, y no invita a repetir', () => {
  const m = mensajeDevueltoSinApunte(1234, ['re_1']);
  assert.match(m, /YA está devuelto.*12,34 € \(re_1\)\. No lo devuelvas otra vez/);
  assert.doesNotMatch(m, /vuelve a intentarlo|devuélvelo o anúlalo/i);
});

test('reintentar no anota dos veces; si anotar falla, el siguiente intento lo vuelve a probar', async () => {
  const marcas = new Set<string>();
  let anotados = 0;
  let falla = true;
  const intento = (clave: string) => dejarPendienteUnaVez({
    clave,
    reclamar: async (c) => (marcas.has(c) ? false : Boolean(marcas.add(c))),
    anotar: async () => { if (falla) return false; anotados += 1; return true; },
    completar: async () => {},
    soltar: async (c) => { marcas.delete(c); },
  });
  await intento('a');
  falla = false;
  await intento('a');
  await intento('a');
  assert.equal(anotados, 1);
  await intento('b');
  assert.equal(anotados, 2, 'cada venta y reembolso, su pendiente');
});

test('las dos rutas avisan sin pedir otro reembolso ni forzar la retirada', () => {
  const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const normal = leer('../../app/api/pos/devolucion/route.ts');
  const desde = normal.indexOf('const devueltoSinApunte = async');
  const ayudante = normal.slice(desde, normal.indexOf('// ── 1. PRE-VUELO'));
  assert.ok(desde > 0);
  assert.doesNotMatch(ayudante, /refunds\.create|\.rpc\(/, 'el aviso solo lee');
  assert.match(normal, /errPrevio && porStripe && COMPRA_NO_SE_QUITA\.test/);
  const apunte = leer('../../app/api/pos/devolucion/apuntar/route.ts');
  assert.doesNotMatch(apunte, /refunds\.create/);
  assert.match(apunte, /if \(COMPRA_NO_SE_QUITA\.test\(codigo\)\) \{\s+await anotarDevolucionPendiente/);
});
