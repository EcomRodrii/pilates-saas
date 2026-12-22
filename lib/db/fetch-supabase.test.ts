import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearFetchSupabase } from './fetch-supabase.ts';

const caida = (status = 530) => new Response('<!doctype html><title>Error 1001</title>', { status, headers: { 'content-type': 'text/html; charset=UTF-8' } });
const bien = () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });

function servidor(...respuestas: Response[]) {
  let llamadas = 0;
  const f = (async () => respuestas[Math.min(llamadas++, respuestas.length - 1)].clone()) as typeof fetch;
  return { fetch: crearFetchSupabase(f, [0, 0]), llamadas: () => llamadas };
}

test('una lectura aguanta un corte momentáneo', async () => {
  const s = servidor(caida(), bien());
  assert.equal((await s.fetch('https://x.invalid')).status, 200);
  assert.equal(s.llamadas(), 2);
});

test('si el corte sigue, el error se cuenta en una frase y no con la página HTML', async () => {
  const s = servidor(caida());
  const r = await s.fetch('https://x.invalid');
  assert.equal(r.status, 530);
  assert.match((await r.json()).message, /^Supabase no responde \(HTTP 530/);
  assert.equal(s.llamadas(), 3);
});

test('una escritura no se repite nunca', async () => {
  const s = servidor(caida(), bien());
  assert.equal((await s.fetch('https://x.invalid', { method: 'POST' })).status, 530);
  assert.equal(s.llamadas(), 1);
});

test('el 503 y el 520 ya los reintenta la librería', async () => {
  for (const status of [503, 520]) {
    const s = servidor(caida(status), bien());
    await s.fetch('https://x.invalid');
    assert.equal(s.llamadas(), 1, String(status));
  }
});

test('un error normal de la base de datos pasa tal cual', async () => {
  const s = servidor(new Response('{"message":"permission denied"}', { status: 403, headers: { 'content-type': 'application/json' } }));
  assert.equal((await (await s.fetch('https://x.invalid')).json()).message, 'permission denied');
  assert.equal(s.llamadas(), 1);
});
