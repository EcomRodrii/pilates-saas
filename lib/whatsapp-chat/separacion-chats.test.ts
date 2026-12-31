// Qué chat contesta según las casillas y el interruptor de plataforma. Ruta de verdad, firma válida, Supabase y Meta falsos.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import { ids } from './dialogo.ts';

const SECRETO = 'secreto-de-prueba';
const STUDIO = 'est-a';
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'WHATSAPP_RESERVAS_ACTIVO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
const pendientes: Promise<unknown>[] = [];
Object.assign(globalThis, { pendientesDelChat: pendientes });

// `after()` necesita una petición de Next: aquí se ejecuta y se guarda para esperarlo.
registerHooks({
  resolve(especificador, contexto, siguiente) {
    const r = siguiente(especificador, contexto);
    if (especificador !== 'next/server' || !contexto.parentURL?.endsWith('/webhooks/whatsapp/route.ts')) return r;
    const codigo = `import * as n from ${JSON.stringify(r.url)}; export const NextRequest = n.NextRequest ?? n.default.NextRequest;`
      + 'export const NextResponse = n.NextResponse ?? n.default.NextResponse; export const after = (f) => { globalThis.pendientesDelChat.push(f()); };';
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

let casillas: Record<string, string> = {};
let plan = 'ESTUDIO';
let tablas: string[] = [];
let enviados: string[] = [];
let POST: (req: never) => Promise<Response>;
let NextRequestCtor: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio', META_APP_SECRET: SECRETO,
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json', 'content-range': '0-0/0' } });
    if (url.hostname !== 'prueba.invalid') { enviados.push(String(init?.body)); return json({ messages: [{ id: 'wamid.x' }] }); }
    const ruta = url.pathname.replace('/rest/v1/', '');
    tablas.push(ruta);
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const filas = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    if (ruta.startsWith('rpc/')) return json(true);
    if (ruta === 'integraciones') return filas([{ studio_id: STUDIO, activo: true, config: { token: 'ficticio', phoneId: 'tel-1', ...casillas } }]);
    if (ruta === 'studios') return filas([{ nombre: 'Estudio', slug: 'estudio', plan, subscription_status: 'active' }]);
    return filas([]);
  }) as typeof fetch;
  NextRequestCtor = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => { tablas = []; enviados = []; pendientes.length = 0; plan = 'ESTUDIO'; });
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

let n = 0;
async function pide(conf: Record<string, string>, interruptor: string | undefined, boton: string = ids.listarCancelables) {
  casillas = conf;
  if (interruptor === undefined) delete process.env.WHATSAPP_RESERVAS_ACTIVO; else process.env.WHATSAPP_RESERVAS_ACTIVO = interruptor;
  const cuerpo = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { metadata: { phone_number_id: 'tel-1' }, contacts: [{ wa_id: '34600000001', user_id: 'ES.ficticia' }], messages: [{ id: `wamid.${n += 1}`, from: '34600000001', type: 'interactive', interactive: { button_reply: { id: boton } } }] } }] }],
  });
  const firma = `sha256=${createHmac('sha256', SECRETO).update(cuerpo).digest('hex')}`;
  const res = await POST(new NextRequestCtor('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': firma } }) as never);
  await Promise.all(pendientes);
  assert.equal(res.status, 200);
  return { nuevas: tablas.filter((t) => t.includes('whatsapp_') && !t.includes('campana')), personales: tablas.filter((t) => ['socios', 'reservas', 'suscripciones'].includes(t)), enviado: enviados.join('\n') };
}

test('sin la casilla del chat no contesta nada, aunque lo demás esté encendido', async () => {
  const r = await pide({ reservasMenu: 'true' }, '1');
  assert.equal(r.enviado, '');
  assert.deepEqual(r.personales, []);
});

for (const [nombre, conf, interruptor] of [
  ['solo la casilla del chat', { chatReservas: 'true' }, undefined],
  ['casilla del menú sin la plataforma', { chatReservas: 'true', reservasMenu: 'true' }, undefined],
  ['plataforma de otro estudio', { chatReservas: 'true', reservasMenu: 'true' }, 'estudios:otro'],
  ['plataforma sin la casilla del menú', { chatReservas: 'true' }, `estudios:${STUDIO}`],
] as const) {
  test(`${nombre}: chat de botones, sin datos personales y con el enlace a la app`, async () => {
    const r = await pide({ ...conf }, interruptor);
    assert.deepEqual(r.personales, []);
    assert.match(r.enviado, /portal\/estudio/);
    if (interruptor !== `estudios:${STUDIO}`) assert.deepEqual(r.nuevas, [], 'sin autorizar no toca las tablas nuevas');
  });
}

test('las tres condiciones: menú nuevo, que sin identidad confirmada no lee reservas', async () => {
  const r = await pide({ chatReservas: 'true', reservasMenu: 'true' }, `estudios:${STUDIO}`, 'w:res');
  assert.ok(r.nuevas.includes('whatsapp_vinculaciones'), 'pide confirmar antes: ' + r.nuevas.join(' '));
  assert.ok(!r.personales.includes('reservas') && !r.personales.includes('suscripciones'), r.personales.join(' '));
});

test('con un plan sin reservas por WhatsApp, chat de botones aunque esté todo encendido', async () => {
  plan = 'BASE';
  const r = await pide({ chatReservas: 'true', reservasMenu: 'true' }, `estudios:${STUDIO}`);
  assert.deepEqual(r.personales, []);
  assert.match(r.enviado, /portal\/estudio/);
});
