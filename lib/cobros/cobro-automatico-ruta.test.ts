import { before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// GET /api/cobros/cobro-automatico de verdad. Lo simulado: la sesión, la base (en memoria) y lo que contesta Stripe.
type Arnes = typeof import('../billing/stripe-mock-arnes.ts');
let arnes: Arnes;
let GET: (r: unknown) => Promise<Response>;
let respuesta: () => Promise<{ charges_enabled: boolean }>;
let consultadas: string[] = [];

before(async () => {
  arnes = await import('../billing/stripe-mock-arnes.ts');
  await arnes.arrancarArnes();
  GET = (await import('../../app/api/cobros/cobro-automatico/route.ts')).GET as never;
  const Stripe = (await import('stripe')).default;
  mock.method(Object.getPrototypeOf(new Stripe('sk_test_x').accounts), 'retrieve', (id: string) => { consultadas.push(id); return respuesta(); });
});

let base: ReturnType<Arnes['baseEnMemoria']>;
const estudio = (o: Record<string, unknown> = {}) => {
  base = arnes.baseEnMemoria({ studios: [
    { id: 'propio', stripe_account_id: 'acct_propio', ...o },
    { id: 'ajeno', stripe_account_id: 'acct_ajeno' },
    { id: 'studio-1', stripe_account_id: 'acct_payments', pagos_modo_prueba: true },
  ] });
  arnes.usarBase(base);
};
const pedir = async (rol: string | null, studioId = 'propio') => {
  if (rol) arnes.comoEstudio({ userId: 'u', studioId, rol }); else arnes.comoAlumna(null);
  const r = await GET(new Request('http://localhost/api/cobros/cobro-automatico?studioId=ajeno'));
  return [r.status, await r.json()] as [number, { estado?: string; error?: string }];
};
beforeEach(() => { arnes.reiniciar(); consultadas = []; respuesta = async () => ({ charges_enabled: true }); estudio(); });

test('sin sesión 401, y a quien no ve finanzas 403: ni se lee el estudio ni se pregunta a Stripe', async () => {
  assert.equal((await pedir(null))[0], 401);
  for (const rol of ['INSTRUCTOR', 'MANAGER']) assert.equal((await pedir(rol))[0], 403, rol);
  assert.deepEqual([base.consultas, consultadas], [[], []]);
});

test('propietaria y recepción: una sola palabra, y siempre de su estudio', async () => {
  for (const rol of ['PROPIETARIO', 'RECEPCION']) assert.deepEqual(await pedir(rol), [200, { estado: 'PUEDE' }], rol);
  respuesta = async () => ({ charges_enabled: false, requirements: { currently_due: ['dato.privado'] } } as never);
  assert.deepEqual(await pedir('PROPIETARIO'), [200, { estado: 'NO_PUEDE' }]);
  assert.deepEqual([...new Set(consultadas)], ['acct_propio']);
});

test('que Stripe falle, o no haber cuenta, no es un «no»', async () => {
  respuesta = async () => { throw new Error('caído'); };
  assert.deepEqual(await pedir('PROPIETARIO'), [200, { estado: 'SIN_RESPUESTA' }]);
  estudio({ stripe_account_id: null });
  assert.deepEqual(await pedir('PROPIETARIO'), [200, { estado: 'SIN_RESPUESTA' }]);
});

test('que Stripe nos niegue la cuenta (403) no es un corte: se dice aparte; cualquier otro error, no', async () => {
  const Stripe = (await import('stripe')).default;
  const falla = (statusCode: number, code?: string) => { respuesta = async () => { throw Stripe.errors.StripeError.generate({ type: 'invalid_request_error', statusCode, code } as never); }; };
  falla(403, 'account_invalid');
  assert.deepEqual(await pedir('PROPIETARIO'), [200, { estado: 'SIN_ACCESO' }]);
  assert.deepEqual(await pedir('RECEPCION'), [200, { estado: 'SIN_ACCESO' }]);
  for (const otro of [401, 404, 429, 500, 503]) { falla(otro); assert.deepEqual(await pedir('PROPIETARIO'), [200, { estado: 'SIN_RESPUESTA' }], String(otro)); }
});

test('en modo de prueba no se cobra nada: se dice, sin preguntar a Stripe', async () => {
  assert.deepEqual(await pedir('PROPIETARIO', 'studio-1'), [200, { estado: 'EN_PRUEBA' }]);
  assert.deepEqual(consultadas, []);
});

test('si no se puede leer el modo de prueba, no se dice que está en prueba', async () => {
  const from = (base.cliente as { from: (t: string) => unknown }).from;
  arnes.falsear('lib/db/supabase-admin.ts', { getSupabaseAdmin: () => ({ from: (t: string) => {
    const q = from(t) as { select: (c: string) => unknown };
    return { select: (c: string) => (c === 'pagos_modo_prueba'
      ? { eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '57014', message: 'tiempo agotado' } }) }) }
      : q.select(c)) };
  } }) });
  assert.deepEqual(await pedir('PROPIETARIO', 'studio-1'), [200, { estado: 'SIN_RESPUESTA' }]);
});

test('la pantalla de Cobros usa esa respuesta en las etiquetas, en el botón de cobrar y en las próximas cuotas', () => {
  const hook = readFileSync('components/cobros/use-datos-cobros.ts', 'utf8');
  assert.match(hook, /fetch\('\/api\/cobros\/cobro-automatico'/);
  assert.match(hook, /estudioNoCobra: estudioNoPuedeCobrar\(cobroDelEstudio\)/);
  assert.match(hook, /reintentoAutomatico\(\{[\s\S]*?cobroDelEstudio, clienta/);
  assert.match(readFileSync('components/cobros/proximas-cuotas.tsx', 'utf8'), /cobroDelEstudio: datos\.cobroDelEstudio/);
});

test('cada estado de la cuenta tiene su aviso arriba; el del 403 lleva a donde se comprueba y no habla de impago ni culpa a nadie', () => {
  const pagina = readFileSync('app/(dashboard)/cobros/page.tsx', 'utf8');
  // La página tiene dos formas, la del teléfono y la del ordenador: las dos tienen que decir lo mismo.
  const avisos = (estado: string) => [...pagina.matchAll(new RegExp(`^( *)\\{datos\\.cobroDelEstudio === '${estado}' && \\(\\n([\\s\\S]*?)\\n\\1\\)\\}`, 'gm'))].map((m) => m[2]);
  assert.equal(avisos('NO_PUEDE').length, 2);
  for (const aviso of avisos('NO_PUEDE')) assert.match(aviso, /Stripe no deja cobrar a la cuenta/);
  assert.equal(avisos('SIN_ACCESO').length, 2);
  for (const aviso of avisos('SIN_ACCESO')) {
    assert.match(aviso, /Ahora no podemos acceder a la cuenta de Stripe del estudio/);
    // Payments le pregunta a Stripe; Conexiones dice «Conectado» con solo tener cuenta guardada.
    assert.match(aviso, /href(="|: ')\/configuracion\/payments["']/);
    assert.match(aviso, /apúntalo para que no se cobre otra vez/);
    assert.doesNotMatch(aviso, /impag|deuda|suspend|bloquea|desconectad|has retirado/i);
  }
  assert.doesNotMatch(pagina, /cobroDelEstudio === 'SIN_RESPUESTA'/, 'un corte pasajero no enseña nada');
});
