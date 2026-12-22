// Paginación de `listarTodasLasClaves` (conciliador de copias): una lista parcial no puede pasar por completa.
// Respuestas de R2 ficticias: `fetch` está sustituido, no sale nada a la red.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.R2_ACCOUNT_ID = 'cuenta-ficticia';
process.env.R2_ACCESS_KEY_ID = 'clave-ficticia';
process.env.R2_SECRET_ACCESS_KEY = 'secreto-ficticio';
process.env.R2_BUCKET = 'bucket-ficticio';
delete process.env.R2_BUCKET_UE;

const { listarTodasLasClaves } = await import('./r2.ts');
const fetchReal = globalThis.fetch;
after(() => { globalThis.fetch = fetchReal; });

const pagina = (clave: string, truncada: boolean, token?: string) =>
  `<ListBucketResult><Contents><Key>${clave}</Key></Contents><IsTruncated>${truncada}</IsTruncated>${token === undefined ? '' : `<NextContinuationToken>${token}</NextContinuationToken>`}</ListBucketResult>`;

/** Contesta las páginas en orden; una petición de más hace fallar la prueba en vez de colgarla. */
function r2Ficticio(paginas: string[]): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (entrada: RequestInfo | URL) => {
    urls.push(entrada instanceof Request ? entrada.url : String(entrada));
    const xml = paginas[urls.length - 1];
    assert.ok(xml, 'se ha pedido una página de más');
    return new Response(xml, { status: 200 });
  }) as typeof fetch;
  return urls;
}

test('sigue el token hasta la última página', async () => {
  const urls = r2Ficticio([pagina('backups/a', true, 't1'), pagina('backups/b', false)]);
  assert.deepEqual(await listarTodasLasClaves('backups/'), ['backups/a', 'backups/b']);
  assert.match(urls[1], /continuation-token=t1/);
});

for (const [caso, token] of [['sin token', undefined], ['con el token vacío', ''], ['con el token en blanco', '  ']] as const) {
  test(`truncada ${caso}: aborta, no devuelve la lista parcial`, async () => {
    r2Ficticio([pagina('backups/a', true, token)]);
    await assert.rejects(listarTodasLasClaves('backups/'), /sin token de continuación/);
  });
}

test('token repetido (seguido o en ciclo): aborta en vez de dar vueltas', async () => {
  r2Ficticio([pagina('backups/a', true, 't1'), pagina('backups/b', true, 't1')]);
  await assert.rejects(listarTodasLasClaves('backups/'), /token de continuación repetido/);
  r2Ficticio([pagina('backups/a', true, 't1'), pagina('backups/b', true, 't2'), pagina('backups/c', true, 't1')]);
  await assert.rejects(listarTodasLasClaves('backups/'), /token de continuación repetido/);
});
