import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { avisoSinCargar, filasNuevas, NUEVAS_MAX } from './consultas-nuevas.ts';

// Una base falsa que, como la real, ordena y corta en 1000.
function base(total: number) {
  const todas = Array.from({ length: total }, (_, i) => ({ id: `c${i}`, creada_en: String(i).padStart(6, '0') }));
  return createClient('https://prueba.invalid', 'clave', {
    auth: { persistSession: false },
    global: {
      fetch: (async (entrada: RequestInfo | URL) => {
        const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
        assert.equal(url.searchParams.get('studio_id'), 'eq.e');
        assert.equal(url.searchParams.get('estado'), 'eq.nueva');
        const filas = url.searchParams.get('order') === 'creada_en.desc' ? [...todas].reverse() : todas;
        const tope = Math.min(1000, Number(url.searchParams.get('limit') ?? 1000));
        const trozo = filas.slice(0, tope);
        return new Response(JSON.stringify(trozo), { headers: { 'content-type': 'application/json', 'content-range': `0-${trozo.length - 1}/${total}` } });
      }) as typeof fetch,
    },
  });
}

test('con más de 1000 sin atender, entran las recién llegadas y el orden sigue siendo de antigua a nueva', async () => {
  const { data, sinCargar } = await filasNuevas(base(1500), 'e', 'id, creada_en');
  assert.equal(sinCargar, 500);
  const ids = (data as { id: string }[]).map((f) => f.id);
  assert.equal(ids.length, NUEVAS_MAX);
  assert.equal(ids[0], 'c500');
  assert.equal(ids.at(-1), 'c1499');
});

test('con pocas, todas y en el orden de siempre', async () => {
  const { data, sinCargar } = await filasNuevas(base(3), 'e', 'id');
  assert.equal(sinCargar, 0);
  assert.deepEqual((data as { id: string }[]).map((f) => f.id), ['c0', 'c1', 'c2']);
});

test('el aviso solo sale cuando algo se ha quedado sin cargar', () => {
  assert.equal(avisoSinCargar(0), null);
  assert.match(avisoSinCargar(1)!, /Queda 1 más antigua sin cargar/);
  assert.match(avisoSinCargar(500)!, /Quedan 500 más antiguas sin cargar/);
});
