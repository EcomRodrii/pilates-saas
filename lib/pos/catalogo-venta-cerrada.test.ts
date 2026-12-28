import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

// GET /api/pos/catalogo de verdad, con su sesión y sus permisos. Lo simulado es la red de Supabase: nada sale de aquí.
// Un bono combinado con la venta cerrada no sale en la Caja; lo demás de la respuesta, idéntico.
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
  SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
});

const base64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const TOKEN = `${base64({ alg: 'HS256', typ: 'JWT' })}.${base64({ sub: 'duena', role: 'authenticated', aal: 'aal1', email: 'duena@prueba.test', exp: 4102444800 })}.${base64('firma')}`;

const REPARTO = [{ id: 'g1', sesiones: 2, tipos: ['t1'] }, { id: 'g2', sesiones: 2, tipos: ['t2'] }];
const fila = (id: string, extra: object = {}) => ({
  id, nombre: id, descripcion: null, precio: '40.00', tipo: 'BONO', sesiones: 4, validez_dias: 60, activo: true, reparto_sesiones: null, ...extra,
});
const PLANES = [
  fila('bono'), fila('combinado', { reparto_sesiones: REPARTO }),
  // Una cuota repartida también tiene reparto: no se toca.
  fila('cuota-repartida', { tipo: 'MENSUAL', sesiones: null, reparto_sesiones: REPARTO }),
  fila('suelta', { tipo: 'PUNTUAL', sesiones: 1 }),
];
// Una venta de hoy del combinado, de antes de cerrarlo.
const VENTA = { id: 'v1', numero: 7, total: '40.00', metodo_pago: 'EFECTIVO', realizada_en: '2026-12-29T10:00:00Z', socio_id: 's1', estado: 'PAGADA' };

let abierta: boolean | null = false;
let sinEstudio = false;
const escrituras: string[] = [];

mock.method(globalThis, 'fetch', async (entrada: string | URL | Request, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  const metodo = (entrada instanceof Request ? entrada.method : init.method) ?? 'GET';
  if (metodo !== 'GET' && !url.pathname.startsWith('/rest/v1/rpc/')) escrituras.push(`${metodo} ${url.pathname}`);
  const exige = url.searchParams.has('exigir_doble_factor') || url.searchParams.has('studios.exigir_doble_factor');
  switch (url.pathname) {
    case '/auth/v1/user': return Response.json({ id: 'duena', email: 'duena@prueba.test', aud: 'authenticated', factors: [] });
    case '/rest/v1/studios':
      if (!url.searchParams.get('select')?.includes('iva_por_defecto')) return Response.json(exige ? [] : [{ id: 'e1', nombre: 'Prueba' }]);
      return Response.json(sinEstudio ? [] : [{ iva_por_defecto: 21, stripe_account_id: null, stripe_terminal_reader_id: null, sumup_reader_id: null, bonos_combinados_venta_abierta: abierta }]);
    case '/rest/v1/planes_tarifa': return Response.json(PLANES);
    case '/rest/v1/ventas_pos': return Response.json([VENTA]);
    default: return Response.json([]);
  }
});

const { GET } = await import('../../app/api/pos/catalogo/route.ts');
const { NextRequest } = await import('next/server');

async function pedir(venta: boolean | null) {
  abierta = venta;
  const r = await GET(new NextRequest('http://tentare.prueba/api/pos/catalogo', { headers: { authorization: `Bearer ${TOKEN}` } }));
  assert.equal(r.status, 200);
  return await r.json() as { planes: { id: string }[]; hoy: { ventas: number; total: number; ultimas: { id: string }[] } } & Record<string, unknown>;
}

test('con la venta cerrada, o sin poder saberlo, la Caja no enseña el combinado; con ella abierta, sí', async () => {
  const con = await pedir(true);
  assert.deepEqual(con.planes.map((p) => p.id), ['bono', 'combinado', 'cuota-repartida', 'suelta']);
  for (const venta of [false, null]) {
    assert.deepEqual((await pedir(venta)).planes, con.planes.filter((p) => p.id !== 'combinado'), `venta=${venta}: las demás, idénticas y en su orden`);
  }
  sinEstudio = true;
  assert.ok(!(await pedir(true)).planes.some((p) => p.id === 'combinado'), 'sin la fila del estudio cuenta como cerrada');
  sinEstudio = false;
});

test('lo ya vendido y el resto de la respuesta no cambian, y ni el reparto ni el interruptor viajan a la Caja', async () => {
  const { planes: _a, ...con } = await pedir(true);
  const { planes, ...sin } = await pedir(false);
  assert.deepEqual(sin, con);
  assert.deepEqual([sin.hoy.ventas, sin.hoy.total, sin.hoy.ultimas.map((v) => v.id)], [1, 40, ['v1']]);
  assert.deepEqual(Object.keys(planes[0]).sort(), ['descripcion', 'id', 'ivaPct', 'nombre', 'precio', 'sesiones', 'tipo', 'validezDias']);
  assert.doesNotMatch(JSON.stringify([planes, sin]), /reparto_|combinados/);
  assert.deepEqual(escrituras, [], 'solo lee');
});
