import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarWhatsAppTexto } from './whatsapp.ts';

// fetch simulado: ninguna petición real a Meta.
const CREDS = { token: 'token-de-prueba', phoneId: '123' };
async function conFetch<T>(impl: typeof fetch, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = original; }
}
const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;

test('200 con id → ok', async () => {
  const r = await conFetch(json(200, { messages: [{ id: 'wamid.X' }] }), () => enviarWhatsAppTexto(CREDS, '+34600000001', 'hola'));
  assert.deepEqual(r, { ok: true, id: 'wamid.X' });
});

test('destino inválido → DEFINITIVO sin llamar a Meta', async () => {
  let llamadas = 0;
  const r = await conFetch((async () => { llamadas++; return new Response('{}'); }) as unknown as typeof fetch, () => enviarWhatsAppTexto(CREDS, 'abc', 'hola'));
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.clase, 'DEFINITIVO');
  assert.equal(llamadas, 0);
});

test('rechazo explícito de Meta: número inválido → DEFINITIVO; límite de ritmo → RECUPERABLE', async () => {
  const def = await conFetch(json(400, { error: { code: 131030, message: 'no permitido' } }), () => enviarWhatsAppTexto(CREDS, '+34600000001', 'hola'));
  assert.equal(!def.ok && def.clase, 'DEFINITIVO');
  const rec = await conFetch(json(429, { error: { code: 130429, message: 'rate' } }), () => enviarWhatsAppTexto(CREDS, '+34600000001', 'hola'));
  assert.equal(!rec.ok && rec.clase, 'RECUPERABLE');
});

test('5xx de Meta → INCIERTO', async () => {
  const r = await conFetch(json(503, { error: { message: 'unavailable' } }), () => enviarWhatsAppTexto(CREDS, '+34600000001', 'hola'));
  assert.equal(!r.ok && r.clase, 'INCIERTO');
});

test('timeout / corte de conexión (sin respuesta) → INCIERTO: Meta pudo aceptar el mensaje', async () => {
  for (const err of [Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), new TypeError('fetch failed')]) {
    const r = await conFetch((async () => { throw err; }) as unknown as typeof fetch, () => enviarWhatsAppTexto(CREDS, '+34600000001', 'hola'));
    assert.equal(!r.ok && r.clase, 'INCIERTO', err.message);
  }
});
