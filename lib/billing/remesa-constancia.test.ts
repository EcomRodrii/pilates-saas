import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { avisoFicheroDescargado } from './remesa-sepa-reglas.ts';

// El fichero ya está descargado cuando se guarda la constancia. Si no hay respuesta que lo confirme, la pantalla no
// puede mandar a repetir, a devolver recibos ni a buscar sin más una remesa que quizá no esté.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy';

const json = (c: unknown, status: number) => new Response(JSON.stringify(c), { status });
for (const [nombre, respuesta] of [
  ['error del servidor', () => json({ error: 'x' }, 500)],
  ['respuesta sin identificador', () => json({}, 200)],
  ['respuesta perdida', () => { throw new TypeError('fetch failed'); }],
] as const) {
  test(`constancia sin confirmar (${nombre}): no lanza, devuelve null`, async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => respuesta()) as typeof fetch;
    try {
      const { dbRegistrarRemesa } = await import('@/lib/supabase-data');
      assert.equal(await dbRegistrarRemesa({ reciboIds: ['r1'], mensajeId: 'M1', xmlSha256: null, fechaCargo: '2027-01-10' }), null);
    } finally { globalThis.fetch = real; }
  });
}

test('sin constancia confirmada: conservar el fichero, sin repetir ni devolver, y conciliar', () => {
  const a = avisoFicheroDescargado('Fichero descargado: 2 recibo(s).', false);
  assert.match(a, /^Fichero descargado: 2 recibo\(s\)\./);
  assert.match(a, /Conserva el fichero, no generes otro ni devuelvas esos recibos a pendientes/);
  assert.match(a, /si aparece.*si no aparece.*con tu banco/);
  assert.doesNotMatch(a, /inténtalo|No llegó a ir al banco|no se podrá conciliar/i);
});

test('con constancia: se sube al banco y se registra, como antes', () => {
  assert.match(avisoFicheroDescargado('R.', true), /súbelo a su web y después regístralo en «Remesas y banco»/);
  const f = readFileSync(join(process.cwd(), 'components/cobros/boton-remesa-sepa.tsx'), 'utf8');
  assert.match(f, /avisoFicheroDescargado\(resumenRemesa, !!remesaId\)/);
});
