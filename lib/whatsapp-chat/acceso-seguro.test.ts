// Acceso desde el chat: quién puede unir un WhatsApp con una ficha, y que el webhook pida el reintento cuando no puede leer o
// reclamar un aviso. Rutas de verdad, firma válida, Supabase y Meta falsos en memoria; datos ficticios.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import { pedidoDesde, TOKEN_VINCULACION_VALIDO, tokenVinculacion } from './enlaces.ts';

const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'WHATSAPP_RESERVAS_ACTIVO', 'WHATSAPP_VINCULACION_FICHAS'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
const pendientes: Promise<unknown>[] = [];
Object.assign(globalThis, { pendientesDelAcceso: pendientes });

registerHooks({
  resolve(especificador, contexto, siguiente) {
    const r = siguiente(especificador, contexto);
    if (especificador !== 'next/server' || !/\/(webhooks\/whatsapp|whatsapp\/vincular)\/route\.ts$/.test(contexto.parentURL ?? '')) return r;
    const codigo = `import * as n from ${JSON.stringify(r.url)}; export const NextRequest = n.NextRequest ?? n.default.NextRequest;`
      + 'export const NextResponse = n.NextResponse ?? n.default.NextResponse; export const after = (f) => { globalThis.pendientesDelAcceso.push(f()); };';
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

let telefonoFicha: string | null = '600000001';
let referencia = 'bsuid:ES.ana';
let falla: string | null = null;
let llamadas: string[] = [];
let enviados = 0;
let webhook: (req: never) => Promise<Response>;
let vincular: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio', META_APP_SECRET: 'secreto-de-prueba',
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'content-range': '0-0/0' } });
    if (url.hostname === 'graph.facebook.com') { enviados += 1; return json({ messages: [{ id: 'wamid.x' }] }); }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (url.pathname.startsWith('/auth/')) return json({ id: 'u-1', email: 'alumna@ejemplo.invalid', aud: 'authenticated', factors: [] });
    const ruta = url.pathname.replace('/rest/v1/', '');
    llamadas.push(ruta);
    if (ruta === falla) return json({ message: 'caída simulada' }, 500);
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const filas = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    if (ruta === 'rpc/consumir_vinculacion_whatsapp') return json('OK');
    if (ruta === 'rpc/rate_limit_hit') return json([{ allowed: true, remaining: 9, reset_at: '2030-01-01T00:00:00Z' }]);
    if (ruta.startsWith('rpc/')) return json(true);
    if (ruta === 'whatsapp_vinculaciones') return filas([{ id: 'wv-1', studio_id: 'est-a', contacto_ref: referencia }]);
    if (ruta === 'socios') return filas([{ id: 'soc-1', telefono: telefonoFicha }]);
    if (ruta === 'integraciones') return filas([{ studio_id: 'est-a', activo: true, config: { token: 'ficticio', phoneId: 'tel-1', chatReservas: 'true' } }]);
    if (ruta === 'studios') return filas([{ nombre: 'Estudio', slug: 'estudio' }]);
    return filas([]);
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST: webhook } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
  ({ POST: vincular } = (await import('../../app/api/public/whatsapp/vincular/route.ts')) as never);
});
beforeEach(() => { referencia = 'bsuid:ES.ana'; process.env.WHATSAPP_VINCULACION_FICHAS = 'soc-1'; telefonoFicha = '600000001'; falla = null; llamadas = []; enviados = 0; pendientes.length = 0; delete process.env.WHATSAPP_RESERVAS_ACTIVO; });
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

async function confirma(token: string, acepto: unknown = true) {
  const res = await vincular(new Peticion('https://prueba.invalid/api/public/whatsapp/vincular', {
    method: 'POST', body: JSON.stringify({ token, acepto }), headers: { authorization: 'Bearer ficticio', 'content-type': 'application/json' },
  }) as never);
  await Promise.all(pendientes);
  return res.status;
}
const consumido = () => llamadas.includes('rpc/consumir_vinculacion_whatsapp');

test('el enlace va atado al número que lo pidió y no se puede cambiar de número', () => {
  const token = tokenVinculacion('+34600000001');
  assert.match(token, TOKEN_VINCULACION_VALIDO);
  assert.ok(pedidoDesde(token, '+34600000001'));
  assert.ok(!pedidoDesde(token, '+34600000002'));
  assert.ok(!pedidoDesde(token, null));
  assert.ok(!pedidoDesde(tokenVinculacion(null), '+34600000001'), 'sin teléfono no casa con nadie');
});

test('confirma quien tiene ese número en su ficha', async () => {
  assert.equal(await confirma(tokenVinculacion('+34600000001')), 200);
  assert.ok(consumido());
});

for (const [caso, telefono, pedido] of [
  ['enlace reenviado desde otro número', '600000001', '+34600000002'],
  ['ficha sin teléfono', null, '+34600000001'],
  ['enlace pedido sin teléfono', '600000001', null],
] as const) {
  test(`${caso}: 403 y el enlace no se gasta`, async () => {
    telefonoFicha = telefono;
    assert.equal(await confirma(tokenVinculacion(pedido)), 403);
    assert.ok(!consumido());
  });
}

for (const [caso, prepara, acepto, esperado] of [
  ['sin aceptar expresamente', () => {}, undefined, 400],
  ['ficha que el estudio no ha verificado', () => { process.env.WHATSAPP_VINCULACION_FICHAS = 'soc-2'; }, true, 403],
  ['lista de fichas sin configurar', () => { delete process.env.WHATSAPP_VINCULACION_FICHAS; }, true, 403],
  ['sin identificador estable de Meta', () => { referencia = 'tel:+34600000001'; }, true, 403],
] as const) {
  test(`${caso}: no se une y el enlace no se gasta`, async () => {
    prepara();
    assert.equal(await confirma(tokenVinculacion('+34600000001'), acepto ?? false), esperado);
    assert.ok(!consumido());
  });
}

test('no se puede leer la ficha: error y el enlace no se gasta', async () => {
  falla = 'socios';
  assert.notEqual(await confirma(tokenVinculacion('+34600000001')), 200);
  assert.ok(!consumido());
});

async function llega() {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'tel-1' }, messages: [{ id: 'wamid.1', from: '34600000001', type: 'interactive', interactive: { button_reply: { id: 'w:res' } } }],
  } }] }] });
  const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
  const res = await webhook(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never);
  await Promise.all(pendientes);
  return res.status;
}

for (const [caso, ruta] of [['leer de quién es el número', 'integraciones'], ['reclamar el mensaje', 'rpc/reclamar_webhook_event']]) {
  test(`si no se puede ${caso}: 503 para que Meta repita, y no se contesta`, async () => {
    falla = ruta;
    assert.equal(await llega(), 503);
    assert.equal(enviados, 0);
  });
}

test('si no se puede anular una vinculación tras un cambio de número: 503 para que Meta repita', async () => {
  process.env.WHATSAPP_RESERVAS_ACTIVO = 'estudios:est-a';
  falla = 'whatsapp_identidades';
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'tel-1' }, messages: [{ id: 'wamid.2', from: '34600000001', type: 'system', system: { type: 'user_changed_number', wa_id: '34600000002' } }],
  } }] }] });
  const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
  const res = await webhook(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never);
  assert.equal(res.status, 503);
});

for (const [caso, ruta, value] of [
  ['anotar un mensaje entregado', 'whatsapp_servicio_entregados', { statuses: [{ id: 'wamid.s', status: 'delivered', timestamp: '1790000000', pricing: { category: 'service', billable: true } }] }],
  ['aplicar una baja', 'whatsapp_identidades', { messages: [{ id: 'wamid.baja', from: '34600000001', type: 'text', text: { body: 'baja' } }] }],
] as const) {
  test(`si no se puede ${caso}: 503 para que Meta repita`, async () => {
    if (ruta !== 'whatsapp_identidades') process.env.WHATSAPP_RESERVAS_ACTIVO = 'estudios:est-a'; // la baja, también apagado
    falla = ruta;
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'tel-1' }, ...value } }] }] });
    const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
    const res = await webhook(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never);
    assert.equal(res.status, 503);
  });
}
