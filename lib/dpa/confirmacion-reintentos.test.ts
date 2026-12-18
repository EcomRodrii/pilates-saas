import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esperaTrasIntentos, tocaReintentar } from './confirmacion-reintentos.ts';

const ahora = new Date('2026-12-20T12:00:00Z');
const hace = (ms: number) => new Date(ahora.getTime() - ms).toISOString();

test('la espera crece (×3) y tiene tope', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(esperaTrasIntentos), [0, 300_000, 900_000, 2_700_000, 8_100_000]);
  assert.equal(esperaTrasIntentos(20), 6 * 3_600_000);
});

test('solo se reintenta lo que no salió, cuando toca y mientras queden intentos', () => {
  assert.equal(tocaReintentar({ estado: 'PENDIENTE', intentos: 0, actualizada_en: hace(0) }, ahora), true);
  assert.equal(tocaReintentar({ estado: 'FALLIDA', intentos: 1, actualizada_en: hace(60_000) }, ahora), false, 'aún dentro de la espera');
  assert.equal(tocaReintentar({ estado: 'FALLIDA', intentos: 1, actualizada_en: hace(301_000) }, ahora), true);
  assert.equal(tocaReintentar({ estado: 'FALLIDA', intentos: 5, actualizada_en: hace(10 * 3_600_000) }, ahora), false, 'agotados');
  assert.equal(tocaReintentar({ estado: 'ENVIANDO', intentos: 1, actualizada_en: hace(60_000) }, ahora), false, 'otra petición lo tiene reservado');
  assert.equal(tocaReintentar({ estado: 'ENVIANDO', intentos: 1, actualizada_en: hace(16 * 60_000) }, ahora), true, 'reserva abandonada');
  for (const estado of ['ENVIADA', 'OMITIDA']) assert.equal(tocaReintentar({ estado, intentos: 0, actualizada_en: hace(1e9) }, ahora), false);
});
