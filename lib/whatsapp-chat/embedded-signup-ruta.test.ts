// «Conectar WhatsApp» con la ruta de verdad y `fetch` interceptado (Meta y Supabase falsos): una conexión nueva que Meta no
// confirma no pisa la que ya funciona, y si no se puede saber si hay una, tampoco se guarda nada.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec !== '@/lib/auth-server') return next(spec, ctx);
    const codigo = "export const verificarSesionStaff = async () => ({ studioId: 'est-a', rol: 'PROPIETARIO' });";
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_ID', 'META_APP_SECRET', 'NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS', 'INTEGRACIONES_CLAVE_CIFRADO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
let actual: 'activa' | 'ilegible' = 'activa';
let escrituras: string[] = [];
let lecturas = 0;
const filaInicial = () => ({ activo: true, id: 'intg-1', actualizado_en: 'v0', config: { token: 'token-ficticio' } });
let fila = filaInicial();
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    META_APP_ID: 'app-1', META_APP_SECRET: 'secreto-de-prueba', NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS: 'estudios:est-a',
    INTEGRACIONES_CLAVE_CIFRADO: Buffer.alloc(32, 7).toString('base64'),
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const metodo = init?.method ?? 'GET';
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.hostname === 'graph.facebook.com') {
      if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'token-ficticio' });
      // La cuenta no tiene nuestra app suscrita: la conexión nueva queda sin verificar.
      if (url.pathname.endsWith('/subscribed_apps')) return metodo === 'GET' ? json({ data: [] }) : json({ success: false }, 400);
      if (url.pathname.endsWith('/phone_numbers')) return json({ data: [{ id: '222' }] });
      return json({ id: 'x', verified_name: 'Estudio ficticio' });
    }
    assert.equal(url.hostname, 'prueba.invalid', 'esta prueba no sale a la red');
    if (metodo !== 'GET') escrituras.push(`${metodo} ${url.pathname}`);
    else lecturas++;
    // La fila guarda lo que se escribe: el registro del número la vuelve a leer.
    if (metodo === 'PATCH') Object.assign(fila, JSON.parse(String(init?.body)));
    return actual === 'ilegible' ? json({ message: 'caída' }, 500) : json([structuredClone(fila)]);
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/integrations/whatsapp/embedded-signup/route.ts')) as never);
});
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

for (const [caso, estado] of [['conexión actual activa', 'activa'], ['no se puede leer la conexión actual', 'ilegible']] as const) {
  test(`nueva sin verificar y ${caso}: 409 y no se escribe nada`, async () => {
    actual = estado; escrituras = []; lecturas = 0;
    const res = await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/embedded-signup', {
      method: 'POST', body: JSON.stringify({ code: 'codigo', wabaId: '111', phoneNumberId: '222' }),
    }) as never);
    assert.equal(res.status, 409);
    assert.match(((await res.json()) as { error: string }).error, /No hemos cambiado tu conexión actual/);
    assert.ok(lecturas >= 1);
    assert.deepEqual(escrituras, []);
  });
}

test('estudio fuera de la lista (o lista sin poner): 403 sin llamar a Meta ni escribir', async () => {
  for (const valor of ['estudios:est-b', '']) {
    process.env.NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS = valor; escrituras = []; lecturas = 0;
    const res = await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/embedded-signup', {
      method: 'POST', body: JSON.stringify({ code: 'codigo', wabaId: '111', phoneNumberId: '222' }),
    }) as never);
    assert.equal(res.status, 403);
    assert.equal(lecturas, 0);
    assert.deepEqual(escrituras, []);
  }
});

// Al conectar, el número se registra solo — salvo que siga en la app del móvil, donde registrarlo se la quitaría.
for (const [caso, enLaApp, esperados] of [['número solo de la API', false, 1], ['número que sigue en la app Business', true, 0]] as const) {
  test(`${caso}: ${esperados} registro(s) del número`, async () => {
    process.env.NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS = 'estudios:est-a';
    // El cliente de Supabase se queda con el `fetch` de la primera vez que se crea: lo que conteste la base depende de `actual`.
    actual = 'activa';
    fila = filaInicial();
    const antes = globalThis.fetch;
    const registros: { pin?: string }[] = [];
    globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.hostname !== 'graph.facebook.com') {
        return json([structuredClone(fila)]);
      }
      if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'token-ficticio' });
      if (url.pathname.endsWith('/register')) { registros.push(JSON.parse(String(init?.body))); return json({ success: true }); }
      if (url.pathname.endsWith('/subscribed_apps')) return json({ data: [{ whatsapp_business_api_data: { id: 'app-1' } }], success: true });
      if (url.pathname.endsWith('/phone_numbers')) return json({ data: [{ id: '222' }] });
      // El número nace PENDING y pasa a CONNECTED al registrarlo.
      return json({ id: 'x', verified_name: 'Estudio ficticio', is_on_biz_app: enLaApp, status: registros.length ? 'CONNECTED' : 'PENDING' });
    }) as typeof fetch;
    try {
      await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/embedded-signup', {
        method: 'POST', body: JSON.stringify({ code: 'codigo', wabaId: '111', phoneNumberId: '222' }),
      }) as never);
    } finally { globalThis.fetch = antes; }
    assert.equal(registros.length, esperados);
    if (esperados) assert.match(registros[0].pin ?? '', /^\d{6}$/);
  });
}

test('un número que no es de esa cuenta no se conecta ni se escribe', async () => {
  process.env.NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS = 'estudios:est-a'; actual = 'activa'; escrituras = [];
  const res = await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/embedded-signup', {
    method: 'POST', body: JSON.stringify({ code: 'codigo', wabaId: '111', phoneNumberId: '999' }),
  }) as never);
  assert.equal(res.status, 400);
  assert.deepEqual(escrituras, []);
});

for (const [caso, status, conectado] of [['desconectado', 'DISCONNECTED', false], ['sin estado conocido', 'UNKNOWN', false], ['conectado', 'CONNECTED', true]] as const) {
  test(`I109: número en la app Business ${caso}: el alta ${conectado ? 'lo da por conectado' : 'no dice conectado'}`, async () => {
    process.env.NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS = 'estudios:est-a';
    actual = 'activa';
    fila = filaInicial();
    const antes = globalThis.fetch;
    globalThis.fetch = (async (entrada: RequestInfo | URL) => {
      const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.hostname !== 'graph.facebook.com') return json([structuredClone(fila)]);
      if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'token-ficticio' });
      if (url.pathname.endsWith('/subscribed_apps')) return json({ data: [{ whatsapp_business_api_data: { id: 'app-1' } }], success: true });
      if (url.pathname.endsWith('/phone_numbers')) return json({ data: [{ id: '222' }] });
      return json({ id: 'x', verified_name: 'Estudio ficticio', is_on_biz_app: true, status });
    }) as typeof fetch;
    try {
      const res = await POST(new Peticion('https://prueba.invalid/api/integrations/whatsapp/embedded-signup', {
        method: 'POST', body: JSON.stringify({ code: 'codigo', wabaId: '111', phoneNumberId: '222' }),
      }) as never);
      const cuerpo = await res.json() as { connected: boolean; aviso: string | null };
      // El aviso de sincronización (apagada) puede impedir «connected»; lo que este caso fija es el del estado.
      if (conectado) assert.doesNotMatch(cuerpo.aviso ?? '', /comprobar el número|no está conectado/i);
      else { assert.equal(cuerpo.connected, false); assert.match(cuerpo.aviso ?? '', /comprobar el número|conectar/i); }
    } finally { globalThis.fetch = antes; }
  });
}
