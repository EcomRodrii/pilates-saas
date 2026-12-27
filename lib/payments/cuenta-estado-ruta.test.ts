import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// GET /api/integrations/stripe/cuenta-estado de verdad, con su sesión y sus permisos de verdad. Lo simulado es la
// red de Supabase, el SDK de Stripe y el límite de peticiones: nada sale de aquí.
const falso = (codigo: string) => `data:text/javascript,${encodeURIComponent(codigo)}`;
const DOBLES: Record<string, string> = {
  stripe: falso(`export default class { accounts = { retrieve: (id) => globalThis.cuentaStripe(id) }; }`),
  '@/lib/rate-limit': falso(`export const enforceRateLimit = async () => null;`),
};
registerHooks({ resolve: (e, c, sig) => (DOBLES[e] ? { url: DOBLES[e], shortCircuit: true } : sig(e, c)) });

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.prueba',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba',
  SUPABASE_SERVICE_ROLE_KEY: 'servicio-de-prueba',
  STRIPE_SECRET_KEY: 'sk_test_ficticia',
});

const base64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
const token = (sub: string) =>
  `${base64({ alg: 'HS256', typ: 'JWT' })}.${base64({ sub, role: 'authenticated', aal: 'aal1', email: `${sub}@prueba.test`, exp: 4102444800 })}.${base64('firma')}`;

const CUENTAS: Record<string, string> = { propio: 'acct_propio', ajeno: 'acct_ajeno' };
let quien = '';
let ficha: string | null = null; // rol en su estudio; null = propietaria
let sedeGuardada: string | null = null;
let sinEstudio = false;
let estudio = 'propio';
let factores: { factor_type: string; status: string }[] = [];
let cuentaGuardada: string | null = 'acct_propio';
let fallaBase = false;
let estudiosLeidos: string[] = [];
let consultadas: string[] = [];

mock.method(globalThis, 'fetch', async (entrada: string | URL | Request) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  const exige = url.searchParams.has('exigir_doble_factor') || url.searchParams.has('studios.exigir_doble_factor');
  switch (url.pathname) {
    case '/auth/v1/user': return Response.json({ id: quien, email: `${quien}@prueba.test`, aud: 'authenticated', factors: factores });
    case '/rest/v1/rpc/factores_mfa_de': return Response.json(factores);
    case '/rest/v1/sesion_activa': return Response.json(sedeGuardada ? [{ studio_id: sedeGuardada }] : []);
    case '/rest/v1/instructores':
      return Response.json(!exige && ficha ? [{ studio_id: estudio, rol: ficha, nombre: 'Marta', activo: true }] : []);
    case '/rest/v1/studios': {
      if (url.searchParams.get('select') !== 'stripe_account_id')
        return Response.json(!exige && !ficha && !sinEstudio ? [{ id: estudio, nombre: 'Estudio' }] : []);
      const id = url.searchParams.get('id')!.replace('eq.', '');
      estudiosLeidos.push(id);
      if (fallaBase) return Response.json({ message: 'no' }, { status: 400 });
      return Response.json([{ stripe_account_id: id === estudio ? cuentaGuardada : CUENTAS[id] }]);
    }
    default: throw new Error(`Petición inesperada: ${url}`);
  }
});

type Cuenta = { charges_enabled: boolean; capabilities?: unknown; requirements?: unknown };
const ACTIVA: Cuenta = { charges_enabled: true, capabilities: { card_payments: 'active' } };
let respuestaStripe: Cuenta | Error = ACTIVA;
Object.assign(globalThis, {
  cuentaStripe: async (id: string) => {
    consultadas.push(id);
    if (respuestaStripe instanceof Error) throw respuestaStripe;
    return respuestaStripe;
  },
});

const { GET } = await import('../../app/api/integrations/stripe/cuenta-estado/route.ts');
const { NextRequest } = await import('next/server');

async function pedir({ ruta = '', cabeceras = {}, sinToken = false } = {}) {
  const r = await GET(new NextRequest(`http://tentare.prueba/api/integrations/stripe/cuenta-estado${ruta}`, {
    headers: { ...(sinToken ? {} : { authorization: `Bearer ${token(quien)}` }), ...cabeceras },
  }));
  return { estado: r.status, cuerpo: await r.json() as Record<string, unknown>, cache: r.headers.get('cache-control') };
}

let n = 0;
beforeEach(() => {
  quien = `cuenta-${++n}`; // la caché de equipo va por usuario
  ficha = null; sedeGuardada = null; sinEstudio = false; estudio = 'propio'; factores = []; cuentaGuardada = 'acct_propio'; fallaBase = false;
  estudiosLeidos = []; consultadas = []; respuestaStripe = ACTIVA;
});

const nadaLeido = () => assert.deepEqual([estudiosLeidos, consultadas], [[], []]);

test('sin sesión, o sin ningún estudio: 401 y no se lee nada', async () => {
  assert.equal((await pedir({ sinToken: true })).estado, 401);
  sinEstudio = true;
  assert.equal((await pedir()).estado, 401);
  nadaLeido();
});

for (const rol of ['INSTRUCTOR', 'MANAGER'])
  test(`rol ${rol}: 403 y no se lee nada`, async () => {
    ficha = rol;
    assert.equal((await pedir()).estado, 403);
    nadaLeido();
  });

test('con segundo factor activado y sin pasarlo: 401 y no se lee nada', async () => {
  factores = [{ factor_type: 'totp', status: 'verified' }];
  assert.equal((await pedir()).estado, 401);
  nadaLeido();
});

test('un estudio con Payments no usa esta lectura, que no conoce su modo de prueba', async () => {
  estudio = 'studio-1';
  const { estado, cuerpo } = await pedir();
  assert.equal(estado, 409);
  assert.deepEqual(Object.keys(cuerpo), ['error']);
  nadaLeido();
});

for (const [nombre, rol] of [['propietaria', null], ['recepción', 'RECEPCION']] as const)
  test(`${nombre}: el estado de su estudio, sin ningún dato de Stripe`, async () => {
    ficha = rol;
    const { estado, cuerpo, cache } = await pedir();
    assert.equal(estado, 200);
    assert.deepEqual(Object.keys(cuerpo).sort(), ['accion', 'detalle', 'titulo', 'tono']);
    assert.equal(cuerpo.titulo, 'Stripe conectado · Aceptas pagos');
    assert.doesNotMatch(JSON.stringify(cuerpo), /acct_/);
    assert.equal(cache, 'private, no-store');
    assert.deepEqual([estudiosLeidos, consultadas], [['propio'], ['acct_propio']]);
  });

test('pedir otro estudio por la dirección, las cabeceras o la sede guardada no lo cambia', async () => {
  sedeGuardada = 'ajeno';
  const { estado } = await pedir({
    ruta: '?studioId=ajeno&studio_id=ajeno&account=acct_ajeno',
    cabeceras: { 'x-studio-id': 'ajeno', 'stripe-account': 'acct_ajeno' },
  });
  assert.equal(estado, 200);
  assert.deepEqual([estudiosLeidos, consultadas], [['propio'], ['acct_propio']]);
});

const SIN_COBRAR = 'Stripe conectado, pero todavía no aceptas pagos';
const RESTRINGIDA = 'Stripe conectado, pero los pagos están restringidos';
for (const [nombre, cuenta, titulo] of [
  ['pendiente', { charges_enabled: false, requirements: { currently_due: ['individual.id_number'] } }, SIN_COBRAR],
  ['cargos sí pero tarjeta inactiva', { charges_enabled: true, capabilities: { card_payments: 'inactive' } }, RESTRINGIDA],
  ['sin saber nada de la tarjeta', { charges_enabled: true }, RESTRINGIDA],
  ['rechazada', { charges_enabled: true, capabilities: { card_payments: 'active' }, requirements: { disabled_reason: 'rejected.other' } }, 'Stripe ha rechazado la cuenta: no aceptas pagos'],
] as const)
  test(`${nombre}: no dice que aceptas pagos`, async () => {
    respuestaStripe = cuenta;
    const { estado, cuerpo } = await pedir();
    assert.equal(estado, 200);
    assert.equal(cuerpo.titulo, titulo);
    assert.notEqual(cuerpo.tono, 'ok');
    assert.doesNotMatch(JSON.stringify(cuerpo), /id_number|rejected/);
  });

test('estado indeterminado: error sin frase de estado ni detalles del fallo', async () => {
  const casos = [
    { preparar: () => { respuestaStripe = new Error('acct_propio: clave no válida'); }, estado: 502 },
    { preparar: () => { fallaBase = true; }, estado: 503 },
    { preparar: () => { cuentaGuardada = null; }, estado: 409 },
  ];
  for (const caso of casos) {
    respuestaStripe = ACTIVA; fallaBase = false; cuentaGuardada = 'acct_propio';
    caso.preparar();
    const { estado, cuerpo } = await pedir();
    assert.equal(estado, caso.estado);
    assert.deepEqual(Object.keys(cuerpo), ['error']);
    assert.doesNotMatch(JSON.stringify(cuerpo), /Aceptas pagos|acct_|clave/);
  }
});
