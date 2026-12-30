// La poda de copias solo borra el registro de lo que R2 confirma borrado. R2 y la base son ficticios: `fetch` está
// sustituido y no sale nada a la red.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET = 'bucket-viejo';
process.env.R2_BUCKET_UE = 'bucket-ue';

const { podarBackupsAntiguos } = await import('../engines/backup-engine.ts');
const fetchReal = globalThis.fetch;
after(() => { globalThis.fetch = fetchReal; });

const CADUCADA = '2020-01-01T00:00:00Z';
const fila = (id: string) => ({ id, creado_en: CADUCADA, storage_key: `backups/estudio-x/${id}.json` });

/** `responde` decide por objeto y bucket; `null` = la red falla. */
function r2Ficticio(responde: (url: string) => Response | null): string[] {
  const borrados: string[] = [];
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    assert.equal(entrada instanceof Request ? entrada.method : init?.method, 'DELETE');
    borrados.push(url);
    const r = responde(url);
    if (!r) throw new Error('red');
    return r;
  }) as typeof fetch;
  return borrados;
}

function baseFicticia(ids: string[], falloAlBorrar = false) {
  const filas = new Map(ids.map((id) => [id, fila(id)]));
  const admin = { from: () => ({
    // Primera consulta, las copias confirmadas; la segunda (subidas a medias), aquí siempre vacía.
    select: () => ({ eq: () => ({
      eq: () => ({ or: () => ({ order: async () => ({ data: [...filas.values()] }) }) }),
      not: () => ({ not: () => ({ lt: async () => ({ data: [] }) }) }),
    }) }),
    delete: () => ({ in: async (_: string, v: string[]) => {
      if (falloAlBorrar) return { error: { message: 'x' } };
      for (const id of v) filas.delete(id);
      return { error: null };
    } }),
  }) } as unknown as SupabaseClient;
  return { admin, quedan: () => [...filas.keys()] };
}

async function podar(admin: SupabaseClient) {
  const avisos: { motivo: string; cuantas: number }[] = [];
  await podarBackupsAntiguos(admin, 'estudio-x', 'MANUAL', (a) => avisos.push(a));
  return avisos;
}

const ok = () => new Response(null, { status: 204 });
const denegado = () => new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });

test('éxito: se borra el objeto en los dos buckets y después el registro, sin aviso', async () => {
  const pedidos = r2Ficticio(ok);
  const base = baseFicticia(['a', 'b']);
  assert.deepEqual(await podar(base.admin), []);
  assert.deepEqual(base.quedan(), []);
  assert.equal(pedidos.length, 4);
});

test('fallo: el registro queda pendiente, el aviso no lleva datos y repetir lo termina', async () => {
  // «b» falla solo en el bucket viejo; «c» no llega a R2.
  r2Ficticio((url) => (url.includes('bucket-viejo/backups/estudio-x/b') ? denegado() : url.includes('/c.json') ? null : ok()));
  const base = baseFicticia(['a', 'b', 'c']);
  const avisos = await podar(base.admin);
  assert.deepEqual(base.quedan(), ['b', 'c']);
  assert.deepEqual(avisos, [{ motivo: 'r2', cuantas: 2 }]);

  r2Ficticio(ok);
  assert.deepEqual(await podar(base.admin), []);
  assert.deepEqual(base.quedan(), []);
});

test('ausente: solo NoSuchKey explícito; un 404 cualquiera o un 200 no prueban nada', async () => {
  const ausente = () => new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
  r2Ficticio(ausente);
  const base = baseFicticia(['a']);
  assert.deepEqual(await podar(base.admin), []);
  assert.deepEqual(base.quedan(), []);

  for (const respuesta of [
    () => new Response('<Error><Code>NoSuchBucket</Code></Error>', { status: 404 }),
    () => new Response(null, { status: 404 }),
    () => new Response('Not Found', { status: 404 }),
    () => new Response('', { status: 200 }),
  ]) {
    r2Ficticio(respuesta);
    const otra = baseFicticia(['a']);
    assert.deepEqual(await podar(otra.admin), [{ motivo: 'r2', cuantas: 1 }]);
    assert.deepEqual(otra.quedan(), ['a']);
  }
});

test('si falla borrar el registro se avisa y la siguiente pasada lo encuentra ya ausente', async () => {
  r2Ficticio(ok);
  const base = baseFicticia(['a'], true);
  assert.deepEqual(await podar(base.admin), [{ motivo: 'fila', cuantas: 1 }]);
  assert.deepEqual(base.quedan(), ['a']);
});
