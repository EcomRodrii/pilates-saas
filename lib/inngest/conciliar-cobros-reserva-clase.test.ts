import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as modulo from 'node:module';

// Webhook perdido: el conciliador es el único que entrega. Stripe y la base son de mentira; la detección y la
// entrega del conciliador son las reales. Solo se sustituyen las dos puertas que escriben: entregar y reservar.
const llamadas = { entregas: [] as string[], reservas: [] as Record<string, unknown>[] };
const recibos = new Set<string>();
(globalThis as Record<string, unknown>).__conciliador = { llamadas, recibos };

const SUSTITUTOS: Record<string, string> = {
  '/lib/billing/entregar-plan-comprado.ts': `
    export async function entregarPlanComprado(_admin, c) {
      const t = globalThis.__conciliador;
      t.llamadas.entregas.push(c.sessionId);
      t.recibos.add('rec-web-' + c.sessionId);
      return { ok: true, reciboId: 'rec-web-' + c.sessionId, socioId: 'socia-1', suscripcionId: 'sus-web-' + c.sessionId, fichaCreada: false };
    }
    export const idsDe = (id) => ({ reciboId: 'rec-web-' + id });`,
  '/lib/billing/reservar-clase-pagada.ts': `
    export async function reservarClasePagada(_admin, p) { globalThis.__conciliador.llamadas.reservas.push(p); return null; }`,
};

// `registerHooks` existe en Node, pero los tipos instalados aún no lo declaran.
type Resuelto = { url: string; shortCircuit?: boolean };
type Ganchos = {
  resolve(specifier: string, context: { parentURL?: string }, next: (s: string, c: unknown) => Resuelto): Resuelto;
  load(url: string, context: unknown, next: (u: string, c: unknown) => unknown): unknown;
};
(modulo as unknown as { registerHooks(g: Ganchos): void }).registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context);
    if (r.url.endsWith('?real') || context.parentURL?.startsWith('sustituto:')) return r;
    const clave = Object.keys(SUSTITUTOS).find(k => r.url.endsWith(k));
    return clave ? { url: `sustituto:${clave}|${r.url}`, shortCircuit: true } : r;
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('sustituto:')) return nextLoad(url, context);
    const [clave, real] = url.slice('sustituto:'.length).split('|');
    // Los nombres propios ganan al `export *`: el resto del módulo sigue siendo el de verdad.
    return { format: 'module', shortCircuit: true, source: `export * from '${real}?real';\n${SUSTITUTOS[clave]}` };
  },
});

/** Cualquier consulta contesta vacío, salvo los recibos: los que la entrega de mentira haya creado. */
function baseDeMentira() {
  const consulta = (tabla: string): unknown => {
    let ids: string[] = [];
    const p: unknown = new Proxy(function () {}, {
      get(_t, k) {
        if (k === 'then') {
          const data = tabla === 'recibos' ? ids.filter(i => recibos.has(i)).map(id => ({ id })) : [];
          return (ok: (v: unknown) => void) => ok({ data, error: null, count: 0 });
        }
        return (...a: unknown[]) => { if (k === 'in' && a[0] === 'id') ids = a[1] as string[]; return p; };
      },
    });
    return p;
  };
  return { from: consulta, rpc: () => consulta('rpc') };
}

/** Sesión pagada con Bizum desde un enlace de WhatsApp para una clase concreta. */
const sesion = (id: string, metadata: Record<string, string>) => ({
  id, status: 'complete', payment_status: 'paid', created: Math.floor(Date.now() / 1000) - 600,
  amount_total: 1500, payment_intent: `pi_de_${id}`, customer: null,
  customer_details: { email: 'socia@example.test', name: 'Socia de prueba' },
  metadata: { studioId: 'studio-t', planId: 'plan-t', socioId: 'socia-1', ...metadata },
});

function stripeDeMentira(sesiones: unknown[]) {
  const lista = (items: unknown[]) => () => (async function* () { yield* items; })();
  return {
    checkout: { sessions: { list: lista(sesiones), retrieve: async () => { throw new Error('sin red'); } } },
    paymentIntents: {
      list: lista([]),
      retrieve: async () => ({ payment_method: { type: 'bizum' }, latest_charge: null }),
      update: async () => ({}),
    },
  };
}

async function conciliar(sesiones: unknown[]) {
  const { conciliarEstudio } = await import('./conciliar-cobros.ts');
  await conciliarEstudio(baseDeMentira() as never, stripeDeMentira(sesiones) as never,
    { id: 'studio-t', stripe_account_id: 'acct_test' });
}

test('webhook perdido (Bizum o enlace de WhatsApp): el conciliador entrega Y reserva la clase, una sola vez', async () => {
  const s = sesion('cs_test_clase', { sesionId: 'ses-9', spotId: 'camilla-3', whatsappPagoId: 'wa-1' });
  await conciliar([s]);
  await conciliar([s]); // segundo barrido: ya está entregado, no se repite nada

  assert.deepEqual(llamadas.entregas, ['cs_test_clase']);
  assert.equal(llamadas.reservas.length, 1, 'se entregó el crédito sin reservar la clase pagada');
  assert.deepEqual(llamadas.reservas[0], {
    studioId: 'studio-t', sesionId: 'ses-9', socioId: 'socia-1',
    // El mismo pago que usa el webhook: la reserva es `res-web-<pi>` en los dos, así que si llega tarde no duplica.
    paymentIntentId: 'pi_de_cs_test_clase', spotId: 'camilla-3', via: 'conciliador',
    referencia: { sessionId: 'cs_test_clase' }, suscripcionEntregadaId: 'sus-web-cs_test_clase', whatsappPagoId: 'wa-1',
  });
});

test('compra sin clase: se entrega y no se reserva nada', async () => {
  llamadas.entregas.length = 0; llamadas.reservas.length = 0;
  await conciliar([sesion('cs_test_bono', {})]);
  assert.deepEqual(llamadas.entregas, ['cs_test_bono']);
  assert.equal(llamadas.reservas.length, 0);
});
