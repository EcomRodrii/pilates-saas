// I114: un aviso de cuenta de Meta que no se aplica deja rastro, y ese rastro (Sentry y consola) no lleva datos de nadie.
// Ruta de verdad con Supabase y Meta simulados. Sentry se sustituye aquí para ver exactamente lo que recibe.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import { inspect } from 'node:util';

const salidas: { via: string; args: unknown[] }[] = [];
(globalThis as Record<string, unknown>).__salidas = salidas;
const doble = ['captureMessage', 'captureException', 'captureEvent', 'addBreadcrumb', 'setUser', 'setContext', 'setExtra', 'setTag']
  .map((n) => `export function ${n}(...args){globalThis.__salidas.push({via:'${n}',args})}`).join(';')
  + ';export function init(){};export async function flush(){return true};export function withScope(f){f({setTag(){},setExtra(){},setContext(){},setLevel(){}})}';
registerHooks({
  resolve: (spec, ctx, next) => spec === '@sentry/nextjs' ? { url: `data:text/javascript,${encodeURIComponent(doble)}`, shortCircuit: true } : next(spec, ctx),
});

const WABA = '102030405060708';
const PERSONALES = ['34600111222', '+34 600 111 222', 'Nombre Ficticio', 'persona@example.invalid', 'Estudio Ficticio', 'token-ficticio-secreto', WABA];
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'INTEGRACIONES_CLAVE_CIFRADO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
const consolaReal = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
let escrituras = 0;
let intentos = 0;
let falla: 'no' | 'lectura' | 'escritura' = 'no';
let filas: { studio_id: string; tipo: string; activo: boolean; actualizado_en: string; config: Record<string, string> }[] = [];
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    META_APP_SECRET: 'secreto-de-prueba', INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
  });
  for (const n of Object.keys(consolaReal) as (keyof typeof consolaReal)[]) console[n] = (...args: unknown[]) => { salidas.push({ via: n, args }); };
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? 'GET';
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.hostname === 'graph.facebook.com') return json({ error: { code: 100, error_subcode: 33 } }, 400);
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (!url.pathname.endsWith('/integraciones')) return json([]);
    if (metodo === 'GET' && falla === 'lectura') return json({ message: 'caída simulada' }, 500);
    if (metodo === 'PATCH') {
      intentos++;
      if (falla === 'escritura') return json({ message: 'caída simulada' }, 500);
      escrituras++;
    }
    return json(structuredClone(filas));
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => {
  salidas.length = 0; escrituras = 0; intentos = 0; falla = 'no';
  filas = [{ studio_id: 'est-a', tipo: 'WHATSAPP', activo: true, actualizado_en: 'v0', config: { token: 'token-ficticio-secreto', phoneId: '99111', wabaId: WABA, conectadoEn: '1' } }];
});
after(() => {
  globalThis.fetch = fetchReal;
  Object.assign(console, consolaReal);
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

/** Un aviso de cuenta con datos personales metidos en todos los huecos donde podrían venir. */
async function avisar(value: Record<string, unknown>, entry: Record<string, unknown> = { id: WABA, time: Math.floor(Date.now() / 1000) }) {
  const sucio = {
    phone_number: '+34 600 111 222', business_name: 'Estudio Ficticio', contact: { full_name: 'Nombre Ficticio', email: 'persona@example.invalid', wa_id: '34600111222' }, ...value,
  };
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ ...entry, changes: [{ field: 'account_update', value: sucio }] }] });
  const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
  return (await POST(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never)).status;
}
const rastro = () => salidas.filter((s) => s.via === 'captureMessage').map((s) => [s.args[0], (s.args[1] as { extra?: unknown }).extra]);
function sinDatosDeNadie() {
  const todo = inspect(salidas, { depth: 12, breakLength: Infinity, maxStringLength: Infinity });
  for (const dato of PERSONALES) assert.ok(!todo.includes(dato), `se ha filtrado «${dato}»: ${todo}`);
}
const SIN_APLICAR = '[whatsapp webhook] aviso de cuenta sin aplicar';

for (const [caso, value, entry, evento] of [
  ['incompleto: retirada sin la cuenta', { event: 'PARTNER_REMOVED' }, undefined, 'PARTNER_REMOVED'],
  ['incompleto: retirada sin hora', { event: 'PARTNER_REMOVED', waba_info: { waba_id: WABA } }, { id: WABA }, 'PARTNER_REMOVED'],
  ['de otro tipo: cuenta borrada', { event: 'ACCOUNT_DELETED', waba_info: { waba_id: WABA } }, undefined, 'ACCOUNT_DELETED'],
  ['sin nombre de evento', {}, undefined, 'DESCONOCIDO'],
  ['evento que no es un código', { event: 'Nombre Ficticio 34600111222' }, undefined, 'DESCONOCIDO'],
  ['evento que no es un texto', { event: { nombre: 'Nombre Ficticio' } }, undefined, 'DESCONOCIDO'],
] as const) {
  test(`aviso ${caso}: 200, no toca nada y deja solo el nombre del evento`, async () => {
    assert.equal(await avisar(value, entry), 200);
    assert.equal(escrituras, 0);
    assert.deepEqual(rastro(), [[SIN_APLICAR, { evento }]]);
    sinDatosDeNadie();
  });
}

test('aviso completo de una cuenta que no está conectada: 200 y rastro sin la cuenta ni datos', async () => {
  filas = [];
  assert.equal(await avisar({ event: 'PARTNER_REMOVED', waba_info: { waba_id: WABA } }), 200);
  assert.deepEqual(rastro(), [['[whatsapp] aviso de cuenta sin conexión afectada', { evento: 'PARTNER_REMOVED' }]]);
  sinDatosDeNadie();
});

for (const donde of ['lectura', 'escritura'] as const) {
  test(`falla la ${donde} al aplicar el aviso: 503 para que Meta lo repita, sin darlo por atendido ni filtrar datos`, async () => {
    falla = donde;
    assert.equal(await avisar({ event: 'PARTNER_REMOVED', waba_info: { waba_id: WABA } }), 503);
    assert.equal(intentos > 0, donde === 'escritura', 'el fallo simulado es el que se prueba');
    assert.equal(escrituras, 0);
    assert.deepEqual(rastro(), []);
    sinDatosDeNadie();
  });
}
