// Purga de las copias de un estudio con R2 ficticio: o consta que no queda nada, o lanza. No sale nada a la red.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET = 'bucket-viejo';
process.env.R2_BUCKET_UE = 'bucket-ue';

const { borrarCopiasDelEstudio } = await import('./purga-r2.ts');
const fetchReal = globalThis.fetch;
after(() => { globalThis.fetch = fetchReal; });

const lista = (claves: string[], token?: string) => new Response(
  `<ListBucketResult>${claves.map((k) => `<Key>${k}</Key>`).join('')}<IsTruncated>${!!token}</IsTruncated>${token ? `<NextContinuationToken>${token}</NextContinuationToken>` : ''}</ListBucketResult>`,
  { status: 200 });
const sinBase = {} as SupabaseClient;

/** `alListar` / `alBorrar` deciden por URL; por defecto, una clave por bucket y borrado correcto. */
function r2Ficticio(o: { alListar?: (url: string) => Response; alBorrar?: (url: string) => Response } = {}): string[] {
  const borrados: string[] = [];
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if ((entrada instanceof Request ? entrada.method : init?.method) === 'DELETE') {
      borrados.push(url);
      return o.alBorrar?.(url) ?? new Response(null, { status: 204 });
    }
    return o.alListar?.(url) ?? lista(['backups/estudio-x/a.json']);
  }) as typeof fetch;
  return borrados;
}

test('todo confirmado: recorre todas las páginas de los dos buckets', async () => {
  const borrados = r2Ficticio({
    alListar: (url) => (url.includes('continuation-token') ? lista(['backups/estudio-x/b.json']) : lista(['backups/estudio-x/a.json'], 'sigue')),
  });
  assert.equal(await borrarCopiasDelEstudio(sinBase, 'estudio-x'), true);
  assert.equal(borrados.length, 4);
});

test('si no se puede listar o borrar en cualquiera de los buckets, lanza', async () => {
  for (const o of [
    { alListar: (url: string) => (url.includes('bucket-viejo') ? new Response('', { status: 403 }) : lista([])) },
    { alListar: () => new Response('', { status: 200 }) },
    { alBorrar: (url: string) => new Response(null, { status: url.includes('bucket-viejo') ? 403 : 204 }) },
    { alBorrar: () => new Response('Not Found', { status: 404 }) },
  ]) {
    r2Ficticio(o);
    await assert.rejects(borrarCopiasDelEstudio(sinBase, 'estudio-x'));
  }
});

test('la purga llama antes a las copias que al borrado de las filas, y sigue apagada por defecto', () => {
  const codigo = readFileSync(new URL('../retencion/avanzar-ciclo-estudios-vencidos.ts', import.meta.url), 'utf8');
  const copias = codigo.indexOf('await borrarCopiasDelEstudio(admin, s.id)');
  assert.ok(copias > 0 && copias < codigo.indexOf('await purgaEnBd(admin, s.id, true)'));
  assert.match(codigo, /if \(!activa\) \{/);
  // Y vuelve a vaciar R2 con las filas ya borradas (subida en marcha), sin tragarse el fallo y antes de dar la purga.
  const bd = codigo.indexOf('await purgaEnBd(admin, s.id, true)');
  const otra = codigo.indexOf('await borrarCopiasDelEstudio(admin, s.id);', bd);
  assert.ok(otra > bd && otra < codigo.indexOf("modo: 'activa', recuentos: hecho"));
});
