import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificarFalloWhatsApp } from './clasificar-fallo.ts';

test('sin respuesta (timeout, corte de conexión, excepción) → INCIERTO: Meta pudo aceptar el mensaje', () => {
  for (const msg of ['The operation was aborted due to timeout', 'socket hang up', 'ECONNRESET', 'fetch failed', 'AbortError']) {
    assert.equal(clasificarFalloWhatsApp({ excepcion: new Error(msg) }), 'INCIERTO', msg);
  }
});

test('errores previos a conectar (DNS, conexión rechazada) → RECUPERABLE: la petición no llegó a Meta', () => {
  for (const code of ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH']) {
    assert.equal(clasificarFalloWhatsApp({ excepcion: Object.assign(new Error(code), { code }) }), 'RECUPERABLE', code);
  }
});

test('límite de ritmo de Meta y HTTP 429 → RECUPERABLE (rechazo explícito, no se envió)', () => {
  for (const codigoMeta of [4, 17, 32, 613, 80007, 130429, 131048, 131056]) {
    assert.equal(clasificarFalloWhatsApp({ status: 400, codigoMeta }), 'RECUPERABLE', String(codigoMeta));
  }
  assert.equal(clasificarFalloWhatsApp({ status: 429 }), 'RECUPERABLE');
});

test('5xx de Meta → INCIERTO (el servidor pudo procesar el mensaje antes de fallar)', () => {
  for (const status of [408, 500, 502, 503, 504]) assert.equal(clasificarFalloWhatsApp({ status }), 'INCIERTO');
});

test('otros 4xx (número inválido, fuera de ventana, token revocado) → DEFINITIVO', () => {
  for (const [status, codigoMeta] of [[400, 131030], [400, 131047], [401, 190], [403, 10], [404, undefined]] as const) {
    assert.equal(clasificarFalloWhatsApp({ status, codigoMeta }), 'DEFINITIVO', `${status}/${codigoMeta}`);
  }
});

test('un 5xx o 408 con código de ritmo de Meta sigue siendo INCIERTO (el servidor pudo procesarlo)', () => {
  for (const status of [408, 500, 503]) assert.equal(clasificarFalloWhatsApp({ status, codigoMeta: 131048 }), 'INCIERTO', String(status));
});
