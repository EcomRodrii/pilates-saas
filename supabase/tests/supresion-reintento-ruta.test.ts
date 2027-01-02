// El reintento de supresión en Stripe, de extremo a extremo por la ruta REAL (2-ene-2027): sesión de Supabase Auth de
// verdad (con segundo factor), permisos y base del Supabase desechable del job `calidad-rls`, y Stripe sustituido por
// un doble en memoria. Aquí no se puede tocar Stripe ni nada de producción.
// Datos inventados.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clienteAdminLocal, clienteAnonLocal, crearSocia, crearStudioConPropietaria, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const llamadasStripe: string[] = [];
let cliente = { metadata: {} as Record<string, string> };
(globalThis as Record<string, unknown>).__stripeDoble = { llamadas: llamadasStripe, cliente: () => cliente };

// `stripe` → doble en memoria que apunta cada llamada.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === 'stripe' ? { url: 'stripe-doble:virtual', shortCircuit: true } : nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== 'stripe-doble:virtual') return nextLoad(url, context);
    const source = `
      const d = () => globalThis.__stripeDoble;
      const vacia = (n) => ({ list: async () => { d().llamadas.push(n + '.list'); return { data: [], has_more: false }; } });
      export default class Stripe {
        constructor() {
          d().llamadas.push('new');
          this.customers = {
            retrieve: async (id) => { d().llamadas.push('customers.retrieve'); return { id, ...d().cliente() }; },
            del: async () => { d().llamadas.push('customers.del'); throw new Error('el ensayo no borra'); },
          };
          this.subscriptions = vacia('subscriptions');
          this.paymentIntents = vacia('paymentIntents');
          this.subscriptionSchedules = vacia('subscriptionSchedules');
          this.charges = vacia('charges');
          this.invoices = vacia('invoices');
          this.checkout = { sessions: vacia('checkout.sessions') };
        }
      }`;
    return { format: 'module', source, shortCircuit: true };
  },
});

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
process.env.STRIPE_SECRET_KEY = 'sk_test_doble_sin_red';
delete process.env.VERCEL_ENV;
delete process.env.INTERNO_EXIGIR_MFA;
delete process.env.STRIPE_PERMITIR_MODO_CRUZADO;

// Esta prueba escribe: solo contra una base en esta máquina.
for (const v of [process.env.SUPABASE_LOCAL_URL, process.env.SUPABASE_LOCAL_DB_URL]) {
  assert.ok(v && ['127.0.0.1', 'localhost'].includes(new URL(v).hostname), 'solo contra un Supabase local');
}

// Todo lo que sale por `fetch` queda apuntado, y solo puede ir al Supabase local. Stripe no usa `fetch`: a él lo
// aísla el doble de arriba (y la clave inventada).
const peticiones: string[] = [];
const fetchReal = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.host !== new URL(process.env.SUPABASE_LOCAL_URL!).host) throw new Error(`salida no permitida: ${url.host}`);
  peticiones.push(`${(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()} ${url.pathname}`);
  return fetchReal(input, init);
}) as typeof fetch;

const { NextRequest } = await import('next/server');
const { POST } = await import('../../app/api/interno/supresiones/reintentar/route.ts');

/** Escrituras por PostgREST (las funciones `rpc` de comprobación de sesión no cuentan). */
const escrituras = () => peticiones.filter((p) => /^(POST|PATCH|PUT|DELETE) \/rest\/v1\/(?!rpc\/)/.test(p));

function totp(base32: string): string {
  const bits = [...base32.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const clave = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', clave).update(contador).digest();
  const i = h[h.length - 1] & 0x0f;
  return String((h.readUInt32BE(i) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

let admin: SupabaseClient;
const sql = sqlLocal();
const cuentas: string[] = [];
let studioId = '';
let socioId = '';
let supresionId = '';
const ref = `cus_doble${randomUUID().replaceAll('-', '')}`;
const cuenta = `acct_doble${randomUUID().replaceAll('-', '')}`;
const tokens = { sinPermiso: '', completoAal1: '', completo: '', ajena: '' };

/** Una cuenta con sesión real; con `permisos`, además es del equipo interno. Devuelve el token antes y después del 2FA. */
async function sesion(permisos: string[] | null) {
  const email = `reintento-${randomUUID()}@example.com`;
  const password = `Aa1!${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!error, error?.message);
  const id = data.user!.id;
  cuentas.push(id);
  if (permisos) {
    await sql`insert into public.plataforma_admin (auth_user_id, nombre) values (${id}::uuid, 'Equipo sintético')`;
    for (const p of permisos) await sql`insert into public.plataforma_permiso (auth_user_id, permiso) values (${id}::uuid, ${p})`;
  }
  const c = clienteAnonLocal();
  const entrada = await c.auth.signInWithPassword({ email, password });
  assert.ok(!entrada.error, entrada.error?.message);
  const aal1 = entrada.data.session!.access_token;
  const factor = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Tentare' });
  assert.ok(!factor.error, factor.error?.message);
  const paso = await c.auth.mfa.challengeAndVerify({ factorId: factor.data!.id, code: totp(factor.data!.totp.secret) });
  assert.equal(paso.error, null, paso.error?.message);
  return { aal1, aal2: (await c.auth.getSession()).data.session!.access_token };
}

async function llamar(token: string | null, cuerpo: Record<string, unknown>) {
  const r = await POST(new NextRequest('http://localhost/api/interno/supresiones/reintentar', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(cuerpo),
  }));
  return { status: r.status, json: await r.json() as Record<string, unknown> };
}

const foto = async () => JSON.stringify(await sql`
  select (select row(xmin::text, s.*)::text from public.supresiones s where id = ${supresionId}::uuid) as supresion,
         (select row(xmin::text, c.*)::text from public.socios c where id = ${socioId}) as ficha`);
const auditoria = () => sql`select * from public.plataforma_auditoria where objetivo_id = ${supresionId}`;

before(async () => {
  admin = clienteAdminLocal();
  const estudio = await crearStudioConPropietaria(admin);
  studioId = estudio.studioId;
  cuentas.push(estudio.authUserId);
  socioId = await crearSocia(admin, studioId);
  cliente = { metadata: { socioId, studioId } };
  await sql`update public.studios set stripe_account_id = ${cuenta} where id = ${studioId}`;
  await sql`update public.socios set borrado_en = now() where id = ${socioId}`;
  const pendientes = [{ tercero: 'stripe_customer', ref, cuenta, motivo: 'Stripe no respondió' }];
  const [fila] = await sql`
    insert into public.supresiones (studio_id, socio_id, ejecutada_en, terceros_pendientes)
    values (${studioId}, ${socioId}, now(), ${sql.json(pendientes)}) returning id`;
  supresionId = fila.id as string;

  tokens.sinPermiso = (await sesion(['studios.read'])).aal2;
  const completo = await sesion(['admin.full']);
  tokens.completoAal1 = completo.aal1;
  tokens.completo = completo.aal2;
  tokens.ajena = (await sesion(null)).aal2;
});

after(async () => {
  await sql`delete from public.supresiones where studio_id = ${studioId}`.catch(() => {});
  await sql`delete from public.studios where id = ${studioId}`.catch(() => {});
  for (const id of cuentas) await admin.auth.admin.deleteUser(id).catch(() => {});
  await sql.end();
});

beforeEach(() => { peticiones.length = 0; llamadasStripe.length = 0; });

test('1. sin sesión, sesión ajena al equipo o sin segundo factor: 401, sin Stripe ni escrituras', async () => {
  const antes = await foto();
  for (const token of [null, 'no-es-un-token', tokens.ajena, tokens.completoAal1]) {
    const r = await llamar(token, { supresionId });
    assert.equal(r.status, 401);
    // Cada 401 por su motivo: a quien es del equipo sin segundo factor se le pide, al resto no.
    assert.equal(r.json.codigo, token === tokens.completoAal1 ? 'MFA_REQUERIDO' : undefined);
  }
  assert.deepEqual(llamadasStripe, []);
  assert.deepEqual(escrituras(), []);
  assert.ok(!peticiones.some((p) => p.includes('/supresiones')), peticiones.join('\n'));
  assert.equal(await foto(), antes);
  assert.equal((await auditoria()).length, 0);
});

test('2. del equipo pero sin admin.full: 403, sin leer la supresión, sin Stripe ni escrituras', async () => {
  const antes = await foto();
  assert.equal((await llamar(tokens.sinPermiso, { supresionId })).status, 403);
  assert.deepEqual(llamadasStripe, []);
  assert.deepEqual(escrituras(), []);
  assert.ok(!peticiones.some((p) => p.includes('/supresiones')), peticiones.join('\n'));
  assert.equal(await foto(), antes);
  assert.equal((await auditoria()).length, 0);
});

test('3. ejecutar:true: 403 sin una sola petición a la sesión, la base o Stripe, tenga el permiso que tenga', async () => {
  const antes = await foto();
  for (const token of [tokens.completo, tokens.sinPermiso, null]) {
    const r = await llamar(token, { supresionId, ejecutar: true });
    assert.equal(r.status, 403);
    assert.deepEqual(r.json, { error: 'El borrado está apagado' });
  }
  assert.deepEqual(peticiones, []);
  assert.deepEqual(llamadasStripe, []);
  assert.equal(await foto(), antes);
  assert.equal((await auditoria()).length, 0);
});

test('4. ensayo con admin.full: dice que borraría, solo lee Stripe y no cambia la supresión ni la ficha', async () => {
  const antes = await foto();
  const r = await llamar(tokens.completo, { supresionId });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(
    { valida: r.json.valida, ejecutado: r.json.ejecutado, guardado: r.json.guardado, resultados: (r.json.lineas as { resultado: string }[]).map((l) => l.resultado) },
    { valida: true, ejecutado: false, guardado: false, resultados: ['borraria'] },
  );
  assert.ok(llamadasStripe.includes('customers.retrieve'));
  assert.ok(llamadasStripe.every((l) => l === 'new' || l.endsWith('.retrieve') || l.endsWith('.list')), llamadasStripe.join(', '));
  assert.deepEqual(escrituras(), ['POST /rest/v1/plataforma_auditoria']);
  assert.equal(await foto(), antes);
});

test('5. la auditoría del ensayo: una sola línea, sin cliente, cuenta, estudio ni ficha', async () => {
  const filas = await auditoria();
  assert.equal(filas.length, 1);
  assert.equal(filas[0].accion, 'supresion.stripe.ensayada');
  assert.equal(filas[0].resumen, 'borraria');
  const texto = JSON.stringify(filas[0]);
  for (const identificador of [ref, cuenta, studioId, socioId, 'cus_', 'acct_', '@rls-test.invalid']) {
    assert.ok(!texto.includes(identificador), identificador);
  }
});
