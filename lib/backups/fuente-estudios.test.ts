import test from 'node:test';
import assert from 'node:assert/strict';
import { leerEstudiosEnLectura, refDeUrlSupabase, PROYECTO_PRODUCCION } from './fuente-estudios.ts';

const URL_OK = `https://${PROYECTO_PRODUCCION}.supabase.co`;
const respuesta = (filas: { id: string }[], total: string, status = 200) =>
  new Response(JSON.stringify(filas), { status, headers: { 'content-range': `0-${filas.length - 1}/${total}` } });
const ids = (n: number, desde = 0) => Array.from({ length: n }, (_, i) => ({ id: `s-${desde + i}` }));
const fake = (...rs: Response[]) => { const llamadas: { url: string; method?: string }[] = []; let i = 0;
  const fetchFn = (async (url: string, init?: RequestInit) => { llamadas.push({ url, method: init?.method }); return rs[i++]; }) as unknown as typeof fetch; return { fetchFn, llamadas }; };

test('origen incorrecto: otro proyecto, otro host o http → lanza sin hacer ninguna petición', async () => {
  for (const url of ['https://abcdefghij0123456789.supabase.co', 'http://' + PROYECTO_PRODUCCION + '.supabase.co', `https://${PROYECTO_PRODUCCION}.supabase.co.evil.com`, 'https://example.supabase.co', '']) {
    const { fetchFn, llamadas } = fake(respuesta(ids(1), '1'));
    await assert.rejects(leerEstudiosEnLectura(url, 'k', { fetchFn }), /no es el proyecto/);
    assert.equal(llamadas.length, 0, url);
  }
  assert.equal(refDeUrlSupabase(URL_OK), PROYECTO_PRODUCCION);
});

test('lista completa en una página: devuelve ids, total y proyecto; solo GET', async () => {
  const { fetchFn, llamadas } = fake(respuesta(ids(3), '3'));
  const l = await leerEstudiosEnLectura(URL_OK, 'k', { fetchFn, ahora: () => new Date('2026-12-21T10:00:00Z') });
  assert.deepEqual([l.ids.length, l.total, l.proyecto, l.generadoEn], [3, 3, PROYECTO_PRODUCCION, '2026-12-21T10:00:00.000Z']);
  assert.ok(llamadas.every(c => c.method === 'GET'));
});

test('lista parcial: menos ids que el total declarado → lanza', async () => {
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta(ids(3), '5')).fetchFn }), /incompleta: recibidos 3 de 5/);
});

test('paginación: dos páginas completas suman el total; si la segunda falla, lanza', async () => {
  const l = await leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta(ids(1000), '1001'), respuesta(ids(1, 1000), '1001')).fetchFn });
  assert.equal(l.ids.length, 1001);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta(ids(1000), '1001'), respuesta([], '1001', 500)).fetchFn }), /500/);
});

test('sin total, total cero, duplicados, total que cambia o respuesta rara → lanza', async () => {
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(new Response(JSON.stringify(ids(2)), { status: 200 })).fetchFn }), /total/);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta([], '0')).fetchFn }), /0 estudios/);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta([{ id: 'a' }, { id: 'a' }], '2')).fetchFn }), /repetidos/);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(respuesta(ids(1000), '1001'), respuesta(ids(1, 1000), '1002')).fetchFn }), /cambió/);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, 'k', { fetchFn: fake(new Response('{"a":1}', { status: 200, headers: { 'content-range': '0-0/1' } })).fetchFn }), /formato/);
  await assert.rejects(leerEstudiosEnLectura(URL_OK, '', { fetchFn: fake(respuesta(ids(1), '1')).fetchFn }), /clave/);
});
