// I114: el webhook de Meta con un mensaje entrante sintético. Ruta de verdad, clave ficticia, y base de datos y Meta falsos en
// memoria (no sale a la red). Sin clave o con firma mala no se toca nada; una entrega repetida no contesta dos veces.
// No demuestra que Meta entregue: eso solo lo prueba un aviso real.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import { ids } from './dialogo.ts';

const SECRETO = 'secreto-de-prueba';
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'WHATSAPP_RESERVAS_ACTIVO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
const pendientes: Promise<unknown>[] = [];
Object.assign(globalThis, { pendientesDelWebhook: pendientes });

// `after()` necesita una petición de Next: aquí se ejecuta y se guarda para esperarlo.
registerHooks({
  resolve(especificador, contexto, siguiente) {
    const r = siguiente(especificador, contexto);
    if (especificador !== 'next/server' || !contexto.parentURL?.endsWith('/webhooks/whatsapp/route.ts')) return r;
    const codigo = `import * as n from ${JSON.stringify(r.url)}; export const NextRequest = n.NextRequest ?? n.default.NextRequest;`
      + 'export const NextResponse = n.NextResponse ?? n.default.NextResponse; export const after = (f) => { globalThis.pendientesDelWebhook.push(f()); };';
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

/** La tabla `webhook_events` de mentira: reclama una vez, como la función de la base de datos (esa la prueba `supabase/tests`). */
const eventos = new Map<string, 'procesando' | 'completado'>();
let llamadas: string[] = [];
let enviados = 0;
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/0' } });
    if (url.hostname === 'graph.facebook.com') { enviados += 1; return json({ messages: [{ id: 'wamid.respuesta' }] }); }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    const ruta = url.pathname.replace('/rest/v1/', '');
    llamadas.push(`${init?.method ?? 'GET'} ${ruta}`);
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const filas = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    if (ruta === 'rpc/reclamar_webhook_event') {
      const id = JSON.parse(String(init?.body)).p_event_id as string;
      if (eventos.has(id)) return json(false);
      eventos.set(id, 'procesando');
      return json(true);
    }
    if (ruta === 'rpc/completar_webhook_event') { eventos.set(JSON.parse(String(init?.body)).p_event_id, 'completado'); return json(null); }
    if (ruta.startsWith('rpc/')) return json(true);
    if (ruta === 'integraciones') return filas([{ studio_id: 'est-a', activo: true, config: { token: 'ficticio', phoneId: 'tel-1', chatReservas: 'true' } }]);
    if (ruta === 'studios') return filas([{ nombre: 'Estudio', slug: 'estudio' }]);
    return filas([]);
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => {
  eventos.clear(); llamadas = []; enviados = 0; pendientes.length = 0;
  process.env.META_APP_SECRET = SECRETO;
  delete process.env.WHATSAPP_RESERVAS_ACTIVO;
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

const sintetico = (value: Record<string, unknown>) => JSON.stringify({
  object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'tel-1' }, ...value } }] }],
});
const ENTRANTE = sintetico({ messages: [{ id: 'wamid.sintetico', from: '34600000001', type: 'interactive', interactive: { button_reply: { id: ids.listarCancelables } } }] });
const firmar = (cuerpo: string, clave = SECRETO) => `sha256=${createHmac('sha256', clave).update(cuerpo).digest('hex')}`;

async function entrega(cuerpo: string, firma: string | null) {
  const res = await POST(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', {
    method: 'POST', body: cuerpo, headers: firma ? { 'x-hub-signature-256': firma } : {},
  }) as never);
  await Promise.all(pendientes);
  return res.status;
}

test('sin la clave de la app: 503 y no se toca nada, aunque la firma venga bien', async () => {
  delete process.env.META_APP_SECRET;
  assert.equal(await entrega(ENTRANTE, firmar(ENTRANTE)), 503);
  assert.deepEqual(llamadas, []);
  assert.equal(enviados, 0);
});

for (const [nombre, cuerpo, firma] of [
  ['sin cabecera', ENTRANTE, null],
  ['firmado con otra clave', ENTRANTE, firmar(ENTRANTE, 'otra-clave')],
  ['cuerpo cambiado después de firmar', ENTRANTE.replace('34600000001', '34600000002'), firmar(ENTRANTE)],
] as const) {
  test(`firma ${nombre}: 403 y no se toca nada`, async () => {
    assert.equal(await entrega(cuerpo, firma), 403);
    assert.deepEqual(llamadas, []);
    assert.equal(enviados, 0);
  });
}

test('mensaje entrante firmado y repetido: queda un evento completado y una sola respuesta', async () => {
  assert.equal(await entrega(ENTRANTE, firmar(ENTRANTE)), 200);
  assert.deepEqual([...eventos], [['whatsapp:msg:wamid.sintetico', 'completado']]);
  assert.equal(enviados, 1);
  assert.equal(await entrega(ENTRANTE, firmar(ENTRANTE)), 200);
  assert.equal(eventos.size, 1);
  assert.equal(enviados, 1);
});

test('estado de entrega repetido: se aplica una sola vez', async () => {
  const cuerpo = sintetico({ statuses: [{ id: 'wamid.salida', status: 'delivered', timestamp: '1790000000', recipient_id: '34600000001' }] });
  const escrituras = () => llamadas.filter((l) => l === 'PATCH integraciones').length;
  assert.equal(await entrega(cuerpo, firmar(cuerpo)), 200);
  const primera = escrituras();
  assert.ok(primera > 0);
  assert.equal(await entrega(cuerpo, firmar(cuerpo)), 200);
  assert.equal(llamadas.filter((l) => l === 'POST rpc/conciliar_envio_campana_whatsapp').length, 1);
  assert.equal(escrituras(), primera, 'la repetición no vuelve a anotar la salud');
});
