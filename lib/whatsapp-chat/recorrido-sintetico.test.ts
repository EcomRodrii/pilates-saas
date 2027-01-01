// I118, recorrido del motor con dos estudios ficticios: ruta de verdad con firma válida, Supabase y Meta falsos. NO prueba la
// recepción desde Meta. Identidad, teléfono reciclado y reserva viven en `identidad.test.ts` y `motor.test.ts`.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';

const VARIABLES = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'META_APP_SECRET', 'WHATSAPP_RESERVAS_ACTIVO'];
const previas = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
const fetchReal = globalThis.fetch;
const pendientes: Promise<unknown>[] = [];
Object.assign(globalThis, { pendientesDelRecorrido: pendientes });

// `after()` necesita una petición de Next: aquí se ejecuta y se guarda para esperarlo.
registerHooks({
  resolve(especificador, contexto, siguiente) {
    const r = siguiente(especificador, contexto);
    if (especificador !== 'next/server' || !contexto.parentURL?.endsWith('/webhooks/whatsapp/route.ts')) return r;
    const codigo = `import * as n from ${JSON.stringify(r.url)}; export const NextRequest = n.NextRequest ?? n.default.NextRequest;`
      + 'export const NextResponse = n.NextResponse ?? n.default.NextResponse; export const after = (f) => { globalThis.pendientesDelRecorrido.push(f()); };';
    return { url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true };
  },
});

type Fila = { studio_id: string; tipo: string; activo: boolean; phone_number_id: string; config: Record<string, string>; ultimo_ok_en?: string };
let filas: Fila[] = [];
let reclamados = new Set<string>();
let consultas: { ruta: string; metodo: string; estudio: string | null }[] = [];
let enviados: { por: string; cuerpo: string }[] = [];
let sinBase = false;
let POST: (req: never) => Promise<Response>;
let Peticion: new (url: string, init: RequestInit) => unknown;

const estudio = (id: string, config: Record<string, string> = {}): Fila =>
  ({ studio_id: `est-${id}`, tipo: 'WHATSAPP', activo: true, phone_number_id: `tel-${id}`, config: { token: `ficticio-${id}`, phoneId: `tel-${id}`, ...config } });
const valor = (f: Fila, columna: string): unknown =>
  columna.startsWith('config->>') ? f.config[columna.slice(9)] ?? null : (f as unknown as Record<string, unknown>)[columna];

before(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: 'https://prueba.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio', META_APP_SECRET: 'secreto-de-prueba',
  });
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'content-range': '0-0/0' } });
    if (url.hostname !== 'prueba.invalid') {
      assert.equal(url.hostname, 'graph.facebook.com', 'esta prueba no sale a la red');
      enviados.push({ por: url.pathname.split('/')[2], cuerpo: String(init?.body) });
      return json({ messages: [{ id: 'wamid.salida' }] });
    }
    const ruta = url.pathname.replace('/rest/v1/', '');
    const metodo = init?.method ?? 'GET';
    const cuerpo = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    const uno = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object');
    const lista = (f: unknown[]) => json(uno ? f[0] ?? null : f);
    consultas.push({ ruta, metodo, estudio: url.searchParams.get('studio_id')?.slice(3) ?? (cuerpo.p_studio_id as string | undefined) ?? null });
    if (ruta === 'rpc/reclamar_webhook_event') {
      const id = cuerpo.p_event_id as string;
      const libre = !reclamados.has(id);
      reclamados.add(id);
      return json(libre);
    }
    if (ruta === 'rpc/reservar_salida_whatsapp') return json('RESERVADO');
    if (ruta.startsWith('rpc/')) return json(true);
    if (ruta === 'studios') return lista([{ nombre: 'Estudio ficticio', slug: 'ficticio', plan: 'ESTUDIO', subscription_status: 'active' }]);
    if (ruta !== 'integraciones') return lista([]);
    if (sinBase) return json({ message: 'caída simulada' }, 500);
    const casan = filas.filter((f) => [...url.searchParams].every(([k, v]) => {
      if (k === 'select') return true;
      if (v === 'is.null') return valor(f, k) === null;
      return v === `eq.${String(valor(f, k))}`;
    }));
    if (metodo === 'PATCH') for (const f of casan) Object.assign(f, cuerpo);
    return lista(structuredClone(casan));
  }) as typeof fetch;
  Peticion = (await import('next/server.js')).NextRequest as never;
  ({ POST } = (await import('../../app/api/webhooks/whatsapp/route.ts')) as never);
});
beforeEach(() => { filas = []; reclamados = new Set(); consultas = []; enviados = []; pendientes.length = 0; sinBase = false; delete process.env.WHATSAPP_RESERVAS_ACTIVO; });
after(() => {
  globalThis.fetch = fetchReal;
  for (const v of VARIABLES) if (previas[v] === undefined) delete process.env[v]; else process.env[v] = previas[v];
});

async function llega(telefono: string, value: Record<string, unknown>) {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: telefono }, ...value } }] }] });
  const firma = `sha256=${createHmac('sha256', 'secreto-de-prueba').update(raw).digest('hex')}`;
  const res = await POST(new Peticion('https://prueba.invalid/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': firma } }) as never);
  await Promise.all(pendientes);
  return res.status;
}
const entregado = (id: string) => ({ statuses: [{ id, status: 'delivered' }] });
const toca = (boton: string, id: string) => ({ contacts: [{ wa_id: '34600000001', user_id: 'ES.ficticia' }], messages: [{ id, from: '34600000001', type: 'interactive', interactive: { button_reply: { id: boton } } }] });
const salud = () => filas.map((f) => !!f.ultimo_ok_en);
const PERSONALES = ['socios', 'reservas', 'suscripciones'];

for (const [caso, config] of [['sin marca', {}], ['con la marca vacía', { desconectadoMeta: '' }]] as [string, Record<string, string>][]) {
  test(`entrega en una conexión ${caso}: anota el envío bueno solo de su estudio, y repetirla no escribe otra vez`, async () => {
    filas = [estudio('a', config), estudio('b', config)];
    assert.equal(await llega('tel-a', entregado('wamid.1')), 200);
    assert.deepEqual(salud(), [true, false]);
    delete filas[0].ultimo_ok_en;
    assert.equal(await llega('tel-a', entregado('wamid.1')), 200);
    assert.deepEqual(salud(), [false, false]);
  });
}

test('desconectada: la entrega rezagada no anota nada y no se contesta', async () => {
  filas = [estudio('a', { desconectadoMeta: 'PARTNER_REMOVED', chatReservas: 'true' })];
  await llega('tel-a', entregado('wamid.2'));
  await llega('tel-a', toca('w:res', 'wamid.3'));
  assert.deepEqual(salud(), [false]);
  assert.equal(enviados.length, 0);
});

test('menú en un estudio y chat de botones en el otro: cada uno contesta por su número, sin leer reservas ni cuotas', async () => {
  process.env.WHATSAPP_RESERVAS_ACTIVO = 'estudios:est-a';
  filas = [estudio('a', { chatReservas: 'true', reservasMenu: 'true' }), estudio('b', { chatReservas: 'true', reservasMenu: 'true' })];
  for (const letra of ['a', 'b']) {
    consultas = []; enviados = [];
    await llega(`tel-${letra}`, toca('w:res', `wamid.${letra}`));
    assert.deepEqual([...new Set(enviados.map((e) => e.por))], [`tel-${letra}`]);
    assert.deepEqual([...new Set(consultas.map((c) => c.estudio).filter(Boolean))], [`est-${letra}`]);
    assert.deepEqual(consultas.filter((c) => ['reservas', 'suscripciones'].includes(c.ruta)), []);
    assert.equal(consultas.some((c) => c.ruta === 'whatsapp_vinculaciones'), letra === 'a', 'solo el autorizado pide confirmar identidad');
    if (letra === 'b') assert.deepEqual(consultas.filter((c) => PERSONALES.includes(c.ruta)), []);
  }
});

test('el mismo mensaje entregado dos veces por Meta se contesta una', async () => {
  filas = [estudio('a', { chatReservas: 'true' })];
  await llega('tel-a', toca('w:res', 'wamid.4'));
  const primera = enviados.length;
  assert.ok(primera > 0);
  await llega('tel-a', toca('w:res', 'wamid.4'));
  assert.equal(enviados.length, primera);
});

test('apagado y fallo cerrado: sin casilla, número desconocido o sin poder leer la conexión no se contesta', async () => {
  process.env.WHATSAPP_RESERVAS_ACTIVO = '1';
  filas = [estudio('a')];
  await llega('tel-a', toca('w:res', 'wamid.5'));
  filas = [estudio('a', { chatReservas: 'true', reservasMenu: 'true' })];
  await llega('tel-otro', toca('w:res', 'wamid.6'));
  sinBase = true;
  await llega('tel-a', toca('w:res', 'wamid.7'));
  assert.equal(enviados.length, 0);
  assert.deepEqual(consultas.filter((c) => c.metodo === 'PATCH' || PERSONALES.includes(c.ruta) || c.ruta === 'consultas_contacto'), []);
});
