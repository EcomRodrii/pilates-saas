// La ruta real `POST /api/socios/eliminar` con el SDK real de Stripe: se intercepta solo su capa HTTP (y `fetch` para
// la base de datos y el acceso). Lo que se comprueba es lo que viaja a Stripe: `stripeAccount` va como opción
// (cabecera `Stripe-Account`), nunca como parámetro. Y cuándo se da un cliente por borrado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';
process.env.STRIPE_SECRET_KEY = 'sk_test_prueba';

const USUARIA = '11111111-1111-4111-8111-111111111111';
const ESTUDIO = 'estudio-prueba';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: USUARIA, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: 'sesion-1', email: 'duena@estudio-prueba.es', exp: Math.floor(Date.now() / 1000) + 3600 }), 'firma'].join('.');

type Peticion = { metodo: string; ruta: string; cabeceras: Record<string, unknown> };
const aStripe: Peticion[] = [];
// El cliente `cus_prueba` en cada cuenta: vivo, borrado, o no ha estado nunca.
let enCuenta: Record<string, 'vivo' | 'borrado'> = {};
let fallaLaConsulta = false;
// Pagos de sus recibos (pago -> cliente de Stripe) en la cuenta acct_a.
let pagos: Record<string, string> = {};
// De quién dice Stripe que es cada cliente (por defecto, de la socia).
let titulares: Record<string, Record<string, string>> = {};
let fallaAlGuardar = false;
let sinMigrar = false;
const tocado: string[] = [];
let compraSinFicha = false;
// Lo que la función de base de datos anota dentro de su transacción.
let anotaLaFuncion: Pendiente[] = [];
const rpcs: string[] = [];
const eliminados = new Set<string>();
let alEmpezar: Record<string, 'vivo' | 'borrado'> = {};
const clienteHttp = Object.getPrototypeOf(Stripe.createNodeHttpClient()) as { makeRequest: (...a: unknown[]) => Promise<unknown> };
const respuestaStripe = (status: number, cuerpo: unknown) =>
  ({ getStatusCode: () => status, getHeaders: () => ({}), getRawResponse: () => ({}), toJSON: async () => cuerpo });
clienteHttp.makeRequest = async (_host, _port, ruta, metodo, cabeceras) => {
  const h = cabeceras as Record<string, unknown>;
  aStripe.push({ metodo: String(metodo), ruta: String(ruta), cabeceras: h });
  const cuenta = String(h['Stripe-Account']);
  const idCliente = String(ruta).split('/')[3]?.split('?')[0];
  const estado = eliminados.has(idCliente) ? 'borrado' : alEmpezar[cuenta];
  const noExiste = () => respuestaStripe(404, { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such customer' } });
  const borrado = { id: 'cus_prueba', object: 'customer', deleted: true };
  if (String(ruta).startsWith('/v1/payment_intents/')) {
    const id = String(ruta).split('/')[3].split('?')[0];
    return pagos[id] && cuenta === 'acct_a' ? respuestaStripe(200, { id, object: 'payment_intent', customer: pagos[id] }) : noExiste();
  }
  if (metodo === 'DELETE') {
    if (estado !== 'vivo') return noExiste();
    eliminados.add(idCliente);
    if (idCliente === 'cus_prueba') enCuenta[cuenta] = 'borrado';
    return respuestaStripe(200, borrado);
  }
  if (fallaLaConsulta) return respuestaStripe(400, { error: { type: 'invalid_request_error', message: 'fallo simulado' } });
  if (!estado) return noExiste();
  const cliente = String(ruta).split('/')[3];
  return respuestaStripe(200, estado === 'borrado' ? borrado
    : { id: cliente, object: 'customer', metadata: titulares[cliente] ?? { socioId: 'socia-1', studioId: ESTUDIO } });
};

type Pendiente = { tercero: string; ref: string; cuenta: string | null; motivo: string; en: string };
const anotado = (cuenta: string | null): Pendiente => ({ tercero: 'stripe_customer', ref: 'cus_prueba', cuenta, motivo: 'x', en: '2027-01-01T00:00:00Z' });
let previos: Pendiente[] = [];
let cuentas: { stripe_account_id: string | null; stripe_account_id_anterior: string | null };
let yaSuprimida: boolean;
let guardado: { terceros_pendientes: Pendiente[] } | undefined;
const responder = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } });

function filas(tabla: string, q: URLSearchParams): unknown[] {
  switch (tabla) {
    case 'studios': return q.get('exigir_doble_factor') ? [] : [{ id: ESTUDIO, nombre: 'Estudio de prueba', ...cuentas }];
    case 'documentos_socio': return sinMigrar ? [{ storage_path: 'ficticio/doc.pdf' }] : [];
    case 'recibos': return Object.keys(pagos).map(id => ({ id, stripe_payment_intent_id: id }));
    case 'pagos_clase': case 'compras_plan_abiertas': return compraSinFicha && q.get('socio_id') === 'is.null' ? [{ studio_id: ESTUDIO }] : [];
    // La consulta «¿figura en otra ficha?»: ninguna.
    case 'socios': return q.get('stripe_customer_id') ? [] : [{ id: 'socia-1', studio_id: ESTUDIO, borrado_en: yaSuprimida ? '2027-01-01T00:00:00Z' : null, auth_user_id: null, stripe_customer_id: yaSuprimida ? null : 'cus_prueba' }];
    case 'supresiones': return [{ terceros_pendientes: previos, ejecutada_en: '2027-01-01T00:00:00Z' }];
    default: return [];
  }
}

globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  assert.equal(url.hostname, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname, `petición no prevista a ${url.hostname}`);
  if (url.pathname.startsWith('/auth/v1/user')) return responder({ id: USUARIA, email: 'duena@estudio-prueba.es', role: 'authenticated', aud: 'authenticated', factors: [] });
  if (url.pathname.startsWith('/auth/')) return responder({ keys: [] });
  if (url.pathname.startsWith('/rest/v1/rpc/')) { rpcs.push(url.pathname.split('/').pop()!); previos = [...previos, ...anotaLaFuncion]; }
  if (url.pathname.startsWith('/storage/') || (init.method && init.method !== 'GET' && init.method !== 'HEAD')) tocado.push(url.pathname);
  if (url.pathname.startsWith('/storage/') || url.pathname.startsWith('/rest/v1/rpc/')) return responder([]);
  if (sinMigrar && url.pathname === '/rest/v1/supresiones' && url.searchParams.get('select')?.includes('terceros_verificados_en')) {
    return new Response(JSON.stringify({ code: '42703', message: 'column does not exist' }), { status: 400 });
  }
  const tabla = url.pathname.replace('/rest/v1/', '');
  if (tabla === 'supresiones' && init.method === 'PATCH' && fallaAlGuardar) return new Response(JSON.stringify({ message: 'fallo simulado' }), { status: 500 });
  if (tabla === 'supresiones' && init.method === 'PATCH') { guardado = JSON.parse(String(init.body)); return responder([{ socio_id: 'socia-1' }]); }
  const r = filas(tabla, url.searchParams);
  // `maybeSingle`/`single` piden un objeto, no una lista.
  return responder(new Headers(init.headers).get('accept')?.includes('pgrst.object') ? r[0] : r);
}) as typeof fetch;

type Escenario = {
  suprimida: boolean; actual: string | null; anterior?: string | null;
  cliente: Record<string, 'vivo' | 'borrado'>; pendiente?: Pendiente; fallaLaConsulta?: boolean;
};

async function borrar(escenario: Escenario) {
  cuentas = { stripe_account_id: escenario.actual, stripe_account_id_anterior: escenario.anterior ?? null };
  yaSuprimida = escenario.suprimida;
  previos = [escenario.pendiente ?? anotado('acct_a')];
  enCuenta = { ...escenario.cliente };
  fallaLaConsulta = escenario.fallaLaConsulta ?? false;
  aStripe.length = 0;
  eliminados.clear();
  alEmpezar = { ...escenario.cliente };
  guardado = undefined;
  const { POST } = await import('@/app/api/socios/eliminar/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('https://tentare.test/api/socios/eliminar', {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ socioId: 'socia-1' }),
  }));
  const cuerpo = await res.json() as { completa: boolean; estado?: string; aviso?: string | null };
  assert.equal(res.status, 200, JSON.stringify(cuerpo));
  return { completa: cuerpo.completa, estado: cuerpo.estado, aviso: cuerpo.aviso, pendientes: (guardado as { terceros_pendientes: Pendiente[] } | undefined)?.terceros_pendientes ?? [] };
}

function quedaPendiente(r: { completa: boolean; pendientes: Pendiente[] }, cuenta: string | null) {
  assert.equal(r.completa, false);
  assert.deepEqual(r.pendientes.map((p) => [p.ref, p.cuenta]), [['cus_prueba', cuenta]]);
  assert.equal(enCuenta.acct_a, 'vivo');
}

test('borrar el cliente de Stripe: la cuenta del estudio viaja como cabecera y no queda nada pendiente', async () => {
  const r = await borrar({ suprimida: true, actual: 'acct_a', cliente: { acct_a: 'vivo' } });
  assert.equal(r.completa, true);
  assert.deepEqual(r.pendientes, []);
  assert.deepEqual(aStripe.map(p => [p.metodo, p.ruta, p.cabeceras['Stripe-Account']]), [
    ['GET', '/v1/customers/cus_prueba', 'acct_a'], ['DELETE', '/v1/customers/cus_prueba', 'acct_a']]);
});

for (const suprimida of [false, true]) {
  const via = suprimida ? 'repetición' : 'borrado nuevo';

  test(`ya borrado en su cuenta: se confirma con una consulta y cuenta como borrado (${via})`, async () => {
    const r = await borrar({ suprimida, actual: 'acct_a', cliente: { acct_a: 'borrado' } });
    assert.equal(r.completa, true);
    assert.deepEqual(aStripe.map((p) => [p.metodo, p.cabeceras['Stripe-Account']]), [['GET', 'acct_a']]);
  });

  for (const [caso, cuentasEstudio] of Object.entries({
    'cambió de cuenta': { actual: 'acct_b', anterior: 'acct_a' },
    'cambió y reconectó la nueva': { actual: 'acct_b', anterior: 'acct_b' },
    'se conectó otra encima': { actual: 'acct_b', anterior: null },
  })) {
    test(`el cliente está en otra cuenta: queda pendiente sin cuenta anotada, ${caso} (${via})`, async () => {
      const pendiente = anotado(suprimida ? 'acct_b' : null);
      quedaPendiente(await borrar({ suprimida, ...cuentasEstudio, pendiente, cliente: { acct_a: 'vivo' } }), null);
    });
  }
}

test('un pendiente sin cuenta se completa cuando el estudio vuelve a la cuenta del cliente', async () => {
  const primero = await borrar({ suprimida: false, actual: 'acct_b', anterior: 'acct_a', cliente: { acct_a: 'vivo' }, pendiente: anotado(null) });
  quedaPendiente(primero, null);
  const despues = await borrar({ suprimida: true, actual: 'acct_a', anterior: 'acct_b', pendiente: primero.pendientes[0], cliente: { acct_a: 'vivo' } });
  assert.equal(despues.completa, true);
  assert.equal(enCuenta.acct_a, 'borrado');
});

test('si la consulta falla, queda pendiente como cualquier fallo', async () => {
  quedaPendiente(await borrar({ suprimida: true, actual: 'acct_b', pendiente: anotado('acct_b'), cliente: { acct_a: 'vivo' }, fallaLaConsulta: true }), 'acct_b');
});

// Con documentos y foto de por medio: sin el freno habría borrados en Storage antes de fallar.
for (const suprimida of [false, true]) {
  test(`base sin la migración: cero borrados, cero escrituras y nada a Stripe (${suprimida ? 'repetición' : 'borrado nuevo'})`, async () => {
    const { POST } = await import('@/app/api/socios/eliminar/route');
    const { NextRequest } = await import('next/server');
    cuentas = { stripe_account_id: 'acct_a', stripe_account_id_anterior: null };
    yaSuprimida = suprimida;
    previos = [anotado('acct_a')];
    sinMigrar = true;
    tocado.length = 0;
    aStripe.length = 0;
    const res = await POST(new NextRequest('https://tentare.test/api/socios/eliminar', {
      method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ socioId: 'socia-1' }),
    }));
    sinMigrar = false;
    assert.equal(res.status, 500);
    assert.deepEqual([tocado, aStripe], [[], []]);
  });
}

test('desconectado: un pendiente anotado con la cuenta anterior no se da por borrado sin confirmarlo', async () => {
  quedaPendiente(await borrar({ suprimida: true, actual: null, anterior: 'acct_b', pendiente: anotado('acct_b'), cliente: { acct_a: 'vivo' } }), null);
});

test('varios clientes de Stripe (uno por compra): se borran todos, no solo el de la ficha', async () => {
  pagos = { pi_1: 'cus_uno', pi_2: 'cus_dos' };
  await borrar({ suprimida: false, actual: 'acct_a', cliente: { acct_a: 'vivo' } });
  const borrados = aStripe.filter(p => p.metodo === 'DELETE').map(p => p.ruta).sort();
  assert.deepEqual(borrados, ['/v1/customers/cus_dos', '/v1/customers/cus_prueba', '/v1/customers/cus_uno']);
  pagos = {};
});

test('repetir con la lista anotada vacía vuelve a comprobar sus pagos antes de decir «completa»', async () => {
  pagos = { pi_1: 'cus_uno' };
  cuentas = { stripe_account_id: 'acct_b', stripe_account_id_anterior: null };
  const r = await borrar({ suprimida: true, actual: 'acct_b', cliente: {}, pendiente: { ...anotado(null), tercero: 'ninguno' } });
  assert.equal(r.completa, false);
  pagos = {};
});

const limpio = () => ({ suprimida: false, actual: 'acct_a', cliente: { acct_a: 'vivo' as const } });
const borrados = () => aStripe.filter(p => p.metodo === 'DELETE').map(p => p.ruta);

test('el cliente de quien pagó por ella no se borra: queda pendiente a mano', async () => {
  pagos = { pi_1: 'cus_pagador' };
  titulares = { cus_pagador: { socioId: 'otra-socia', studioId: ESTUDIO }, cus_prueba: {} };
  const r = await borrar(limpio());
  assert.equal(r.completa, false);
  assert.deepEqual(borrados(), []);
  assert.deepEqual(r.pendientes.map(p => p.ref).sort(), ['cus_pagador', 'cus_prueba']);
  pagos = {}; titulares = {};
});

test('si no se puede guardar lo que queda, no se dice completa', async () => {
  fallaAlGuardar = true;
  assert.equal((await borrar(limpio())).completa, false);
  fallaAlGuardar = false;
});

test('una compra ajena sin ficha no bloquea su supresión; la suya identificada sigue pendiente y no se borra', async () => {
  compraSinFicha = true;
  assert.equal((await borrar(limpio())).completa, true);
  compraSinFicha = false;
  const r = await borrar({ ...limpio(), suprimida: true, pendiente: { ...anotado(null), ref: 'compra:pi_invitada' } });
  assert.equal(r.completa, false);
  assert.deepEqual(r.pendientes.map(p => p.ref), ['compra:pi_invitada']);
  assert.deepEqual(borrados(), []);
});

test('supresión y pendientes van en una sola función de base de datos, sin fila previa', async () => {
  rpcs.length = 0;
  await borrar(limpio());
  assert.ok(rpcs.includes('anonimizar_socio_con_pendientes') && !rpcs.includes('anonimizar_socio'));
});

for (const suprimida of [false, true]) {
  test(`lo que anota la función no se pierde al guardar (${suprimida ? 'repetición' : 'borrado nuevo'})`, async () => {
    anotaLaFuncion = [{ ...anotado(null), ref: 'compra:pi_invitada' }];
    const r = await borrar({ ...limpio(), suprimida, pendiente: { ...anotado(null), tercero: 'ninguno' } });
    assert.equal(r.completa, false);
    assert.ok(r.pendientes.some(p => p.ref === 'compra:pi_invitada'));
    anotaLaFuncion = [];
  });
}

test('una compra que no se puede comprobar deja la supresión indeterminada, no verificada, y no borra nada de ella', async () => {
  anotaLaFuncion = [{ ...anotado(null), ref: 'sin-verificar:correo' }];
  const r = await borrar(limpio());
  assert.equal(r.estado, 'INDETERMINADA');
  assert.equal(r.completa, false);
  assert.match(r.aviso ?? '', /no se puede comprobar/);
  assert.ok(aStripe.every(p => !p.ruta.includes('sin-verificar')));
  anotaLaFuncion = [];
});

test('caso inequívoco (todo suyo identificado) queda verificado; una compra ajena sin ficha no lo impide', async () => {
  compraSinFicha = true;
  const r = await borrar(limpio());
  assert.deepEqual([r.estado, r.completa], ['VERIFICADA', true]);
  compraSinFicha = false;
});

test('un plan de invitada anotado y sin entregar deja la supresión indeterminada', async () => {
  anotaLaFuncion = [{ ...anotado(null), ref: 'sin-verificar:cs_invitada' }];
  const r = await borrar(limpio());
  assert.deepEqual([r.estado, r.completa], ['INDETERMINADA', false]);
  assert.deepEqual(borrados(), ['/v1/customers/cus_prueba']);
  anotaLaFuncion = [];
});
