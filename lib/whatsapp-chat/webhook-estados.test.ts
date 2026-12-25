// El webhook de estados de Meta, con la ruta de verdad y un Supabase falso (se intercepta `fetch`): con las reservas por WhatsApp
// apagadas no se llama a su función —puede no existir en la base de datos— y lo del WhatsApp de siempre sigue igual.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';

const SECRETO = 'secreto-de-prueba';
const STUDIO = 'est-a';
const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'WHATSAPP_RESERVAS_ACTIVO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;

let llamadas: { metodo: string; ruta: string; cuerpo: Record<string, unknown> }[] = [];
const avisos: string[] = [];
let POST: (req: never) => Promise<Response>;
let NextRequestCtor: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio', META_APP_SECRET: SECRETO,
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    const ruta = url.pathname.replace('/rest/v1/', '');
    const texto = typeof init?.body === 'string' ? init.body : '';
    llamadas.push({ metodo: init?.method ?? 'GET', ruta, cuerpo: texto ? JSON.parse(texto) : {} });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === 'rpc/conciliar_salida_whatsapp') return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
    if (ruta === 'rpc/reclamar_webhook_event') return json(true);
    if (ruta === 'integraciones' && (init?.method ?? 'GET') === 'GET') return json([{ studio_id: STUDIO }]);
    return json([]);
  }) as typeof fetch;
  Sentry.init({
    dsn: 'https://clave@prueba.invalid/1', defaultIntegrations: false,
    beforeSend: (e) => { avisos.push(e.message ?? ''); return null; },
  });
  NextRequestCtor = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => { llamadas = []; avisos.length = 0; });
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

async function estado(interruptor: string | undefined, status = 'delivered') {
  if (interruptor === undefined) delete process.env.WHATSAPP_RESERVAS_ACTIVO; else process.env.WHATSAPP_RESERVAS_ACTIVO = interruptor;
  const cuerpo = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { metadata: { phone_number_id: 'tel-1' }, statuses: [{ id: 'wamid.1', status, timestamp: '1790000000', recipient_id: '34600000001' }] } }] }],
  });
  const firma = `sha256=${createHmac('sha256', SECRETO).update(cuerpo).digest('hex')}`;
  const res = await POST(new NextRequestCtor('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': firma } }) as never);
  await Sentry.flush(500);
  return { status: res.status, rutas: llamadas.map((l) => `${l.metodo} ${l.ruta}`) };
}

/** Lo que el WhatsApp de siempre hace con cada estado. */
function loDeSiempre(rutas: string[]) {
  assert.ok(rutas.includes('POST rpc/reclamar_webhook_event'), rutas.join('\n'));
  assert.ok(rutas.includes('POST rpc/conciliar_envio_campana_whatsapp'), 'la conciliación de campañas');
  assert.ok(rutas.includes('PATCH integraciones'), 'la salud del canal');
  assert.ok(rutas.includes('POST rpc/completar_webhook_event'), 'el evento queda procesado');
}

for (const interruptor of [undefined, 'estudios:otro']) {
  for (const status of ['sent', 'delivered', 'read', 'failed']) {
    test(`⚠️ sin autorizar (${interruptor ?? 'sin variable'}), «${status}»: ni una llamada a las reservas, ni un aviso, y lo demás igual`, async () => {
      const r = await estado(interruptor, status);
      assert.equal(r.status, 200);
      assert.ok(!r.rutas.some((x) => x.includes('conciliar_salida_whatsapp')));
      assert.deepEqual(avisos, []);
      loDeSiempre(r.rutas);
    });
  }
}

for (const interruptor of ['1', `estudios:${STUDIO}`]) {
  test(`⚠️ autorizado (${interruptor}) y sin la función en la base de datos: avisa, contesta 200 y no pierde lo demás`, async () => {
    const r = await estado(interruptor);
    assert.equal(r.status, 200);
    assert.ok(r.rutas.includes('POST rpc/conciliar_salida_whatsapp'));
    assert.deepEqual(avisos, ['[whatsapp webhook] no se pudo conciliar un envío del chat']);
    loDeSiempre(r.rutas);
  });
}

test('conversaciones en espera: sin sesión, 401 aunque esté apagado', async () => {
  delete process.env.WHATSAPP_RESERVAS_ACTIVO;
  const ruta = (await import('../../app/api/whatsapp/conversaciones/route.ts')) as unknown as Record<'GET' | 'POST', (r: never) => Promise<Response>>;
  for (const method of ['GET', 'POST'] as const) {
    const res = await ruta[method](new NextRequestCtor('https://prueba.invalid/api/whatsapp/conversaciones', { method }) as never);
    assert.equal(res.status, 401);
  }
});

test('firma que no casa: se rechaza y no se toca la base de datos', async () => {
  const res = await POST(new NextRequestCtor('https://prueba.invalid/api/webhooks/whatsapp', {
    method: 'POST', body: '{"object":"whatsapp_business_account","entry":[]}', headers: { 'x-hub-signature-256': 'sha256=00' },
  }) as never);
  assert.ok(res.status === 401 || res.status === 403, String(res.status));
  assert.deepEqual(llamadas, []);
});

for (const autorizado of [true, false]) {
  test(`aviso de cambio de usuario firmado: ${autorizado ? 'borra la confirmación y no contesta nada' : 'apagado, no toca la tabla'}`, async () => {
    if (autorizado) process.env.WHATSAPP_RESERVAS_ACTIVO = `estudios:${STUDIO}`; else delete process.env.WHATSAPP_RESERVAS_ACTIVO;
    const cuerpo = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ value: { metadata: { phone_number_id: 'tel-1' }, messages: [{ id: 'wamid.s', type: 'system', system: { type: 'user_changed_user_id', previous_user_id: 'ES.antes', user_id: 'ES.ahora' } }] } }] }],
    });
    const firma = `sha256=${createHmac('sha256', SECRETO).update(cuerpo).digest('hex')}`;
    const res = await POST(new NextRequestCtor('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: cuerpo, headers: { 'x-hub-signature-256': firma } }) as never);
    assert.equal(res.status, 200);
    const rutas = llamadas.map((l) => `${l.metodo} ${l.ruta}`);
    assert.equal(rutas.includes('DELETE whatsapp_identidades'), autorizado, rutas.join('\n'));
    assert.ok(!rutas.includes('POST rpc/reservar_salida_whatsapp'));
  });
}
