import { test } from 'node:test';
import assert from 'node:assert/strict';
import { primeraVezConPlan, liberarCupoMatricula, liberarCupoMatriculaUnaVez, esRespuestaRepetida } from './matricula-online.ts';

type Fila = Record<string, unknown>;

function fakeAdmin(opts: { sociosPorEmail?: Fila[]; countSuscripciones?: number; countPruebas?: number; countSueltas?: number; countCortesias?: number; errorSocios?: boolean; errorSuscripciones?: boolean; ventaSinEntregar?: boolean } = {}) {
  const cadena = (data: unknown) => {
    const c: Record<string, unknown> = { select: () => c, eq: () => c, in: () => c, is: () => c,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok) };
    return c;
  };
  return {
    from(tabla: string) {
      if (tabla === 'ventas_pos') return cadena(opts.ventaSinEntregar ? [{ id: 'v-1' }] : []);
      if (tabla === 'ventas_pos_lineas') return cadena([{ referencia_id: 'p-bono' }]);
      if (tabla === 'planes_tarifa') return cadena([{ id: 'p-bono', tipo: 'BONO', es_prueba: false }]);
      if (tabla === 'socios') {
        return {
          select: () => ({
            eq: () => ({
              ilike: () => ({
                limit: () => ({
                  maybeSingle: () => Promise.resolve(
                    opts.errorSocios ? { data: null, error: { message: 'fallo' } }
                      : { data: opts.sociosPorEmail?.[0] ?? null, error: null },
                  ),
                }),
              }),
            }),
          }),
        };
      }
      // suscripciones: todas, las de prueba, las sueltas o las cortesías (los select con el join).
      return {
        select: (cols: string) => {
          let cortesia = false;
          const sueltasOCortesia = cols.includes('tipo');
          const deprueba = !sueltasOCortesia && cols.includes('es_prueba');
          const resultado = () => Promise.resolve(
            opts.errorSuscripciones ? { count: null, error: { message: 'fallo' } }
              : {
                count: cortesia ? (opts.countCortesias ?? 0)
                  : sueltasOCortesia ? (opts.countSueltas ?? 0) : deprueba ? (opts.countPruebas ?? 0) : (opts.countSuscripciones ?? 0),
                error: null,
              },
          );
          const q = {
            eq: (col: string) => { if (col === 'es_cortesia') cortesia = true; return q; },
            neq: () => q,
            then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => resultado().then(ok, ko),
          };
          return q;
        },
      };
    },
  } as never;
}

test('con socioId conocido: sin suscripciones previas → primera vez', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ countSuscripciones: 0 }), 'studio-1', 'soc-1', null);
  assert.equal(r, true);
});

test('con una venta de la Caja con plan aún sin entregar → no es primera vez (esa venta ya decidió la matrícula)', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ countSuscripciones: 0, ventaSinEntregar: true }), 'studio-1', 'soc-1', null);
  assert.equal(r, false);
});

test('con socioId conocido: YA tiene una suscripción → no es primera vez', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ countSuscripciones: 1 }), 'studio-1', 'soc-1', null);
  assert.equal(r, false);
});

test('sin socioId ni email: no hay ficha que pueda tener planes previos → primera vez', async () => {
  const r = await primeraVezConPlan(fakeAdmin(), 'studio-1', null, null);
  assert.equal(r, true);
});

test('sin socioId, email SIN ficha existente → primera vez', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ sociosPorEmail: [] }), 'studio-1', null, 'nueva@example.com');
  assert.equal(r, true);
});

test('sin socioId, email CON ficha existente y suscripciones previas → no es primera vez', async () => {
  const r = await primeraVezConPlan(
    fakeAdmin({ sociosPorEmail: [{ id: 'soc-2' }], countSuscripciones: 1 }),
    'studio-1', null, 'yaesta@example.com',
  );
  assert.equal(r, false);
});

test('sin socioId, email CON ficha existente pero SIN ninguna suscripción → sí es primera vez', async () => {
  // Ficha existente (p.ej. un lead nunca convertido) sin ningún plan real.
  const r = await primeraVezConPlan(
    fakeAdmin({ sociosPorEmail: [{ id: 'soc-3' }], countSuscripciones: 0 }),
    'studio-1', null, 'lead@example.com',
  );
  assert.equal(r, true);
});

test('⚠️ fail-safe: un fallo leyendo socios NO cobra matrícula (ante la duda, no se cobra)', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ errorSocios: true }), 'studio-1', null, 'x@example.com');
  assert.equal(r, false);
});

test('⚠️ fail-safe: un fallo leyendo suscripciones NO cobra matrícula', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ errorSuscripciones: true }), 'studio-1', 'soc-1', null);
  assert.equal(r, false);
});

test('un email con comodín "*" no se deja resolver (fail-closed)', async () => {
  const r = await primeraVezConPlan(fakeAdmin({ sociosPorEmail: [] }), 'studio-1', null, 'x*@example.com');
  assert.equal(r, false);
});

// liberarCupoMatriculaUnaVez — una devolución por CLAVE, y anotar + devolver
// en UNA transacción (RPC `liberar_cupo_matricula_una_vez`). Antes eran dos
// llamadas: si la segunda fallaba, la fila de «ya devuelta» quedaba escrita y
// la plaza no volvía nunca.
function fakeAdminLiberacion(respuesta: { data?: unknown; error?: { message: string } | null }) {
  const rpcs: { nombre: string; args: Record<string, unknown> }[] = [];
  const tablas: string[] = [];
  return {
    admin: {
      from: (t: string) => { tablas.push(t); throw new Error('no debería escribir tablas a mano'); },
      rpc: (nombre: string, args: Record<string, unknown>) => {
        rpcs.push({ nombre, args });
        return Promise.resolve({ data: respuesta.data ?? null, error: respuesta.error ?? null });
      },
    } as never,
    rpcs,
    tablas,
  };
}

test('primera devolución de una clave: UNA llamada a la RPC atómica, y devuelve true', async () => {
  const { admin, rpcs, tablas } = fakeAdminLiberacion({ data: true });
  assert.equal(await liberarCupoMatriculaUnaVez(admin, 'cs_1', 'plan-1', 'studio-1'), true);
  assert.deepEqual(rpcs, [{ nombre: 'liberar_cupo_matricula_una_vez', args: { p_clave: 'cs_1', p_plan_id: 'plan-1', p_studio_id: 'studio-1' } }]);
  assert.deepEqual(tablas, [], 'anotar y devolver no pueden ir en dos llamadas separadas');
});

test('clave ya devuelta: la RPC dice false y no pasa nada más', async () => {
  const { admin } = fakeAdminLiberacion({ data: false });
  assert.equal(await liberarCupoMatriculaUnaVez(admin, 'pi_1', 'plan-1', 'studio-1'), false);
});

test('⚠️ un error SE LANZA: no ha quedado nada anotado y quien llama debe poder reintentar', async () => {
  const { admin } = fakeAdminLiberacion({ error: { message: 'timeout' } });
  await assert.rejects(liberarCupoMatriculaUnaVez(admin, 'pi_1', 'plan-1', 'studio-1'), /timeout/);
});

// esRespuestaRepetida — Stripe marca con `idempotent-replayed: true` la
// respuesta que repite una creación anterior (probado en Stripe test). Si los
// checkouts no lo miran, dos peticiones del mismo intento gastan dos plazas
// para un solo cobro.
test('respuesta repetida por idempotencia → true; primera creación → false', () => {
  const conCabeceras = (h: Record<string, unknown>) => {
    const o = { id: 'pi_1' };
    Object.defineProperty(o, 'lastResponse', { value: { headers: h }, enumerable: false });
    return o;
  };
  assert.equal(esRespuestaRepetida(conCabeceras({ 'idempotent-replayed': 'true' })), true);
  assert.equal(esRespuestaRepetida(conCabeceras({ 'request-id': 'req_1' })), false);
  assert.equal(esRespuestaRepetida(conCabeceras({ 'idempotent-replayed': 'false' })), false);
  assert.equal(esRespuestaRepetida({ id: 'pi_1' }), false);
  assert.equal(esRespuestaRepetida(null), false);
});

// liberarCupoMatricula (compensación síncrona de los checkouts): antes se
// tragaba todo, incluido el `{ error }` que supabase-js devuelve SIN rechazar.
function fakeAdminCompensacion(respuestas: Array<'ok' | 'error' | 'lanza'>) {
  let n = 0;
  return {
    admin: {
      rpc: () => {
        const r = respuestas[Math.min(n++, respuestas.length - 1)];
        if (r === 'lanza') return Promise.reject(new Error('red caída'));
        return Promise.resolve({ data: null, error: r === 'error' ? { message: 'timeout' } : null });
      },
    } as never,
    llamadas: () => n,
  };
}

test('compensación: a la primera → true y sin aviso', async () => {
  const { admin, llamadas } = fakeAdminCompensacion(['ok']);
  const avisos: unknown[] = [];
  assert.equal(await liberarCupoMatricula(admin, 'plan-1', 'studio-1', { esperaMs: 0, avisar: e => avisos.push(e) }), true);
  assert.equal(llamadas(), 1);
  assert.equal(avisos.length, 0);
});

test('⚠️ compensación: un `{ error }` ya NO cuenta como devuelta — reintenta', async () => {
  const { admin, llamadas } = fakeAdminCompensacion(['error', 'lanza', 'ok']);
  const avisos: unknown[] = [];
  assert.equal(await liberarCupoMatricula(admin, 'plan-1', 'studio-1', { esperaMs: 0, avisar: e => avisos.push(e) }), true);
  assert.equal(llamadas(), 3);
  assert.equal(avisos.length, 0);
});

test('⚠️ compensación: si nunca lo consigue, AVISA con plan y estudio (no se calla)', async () => {
  const { admin, llamadas } = fakeAdminCompensacion(['error']);
  const avisos: Array<{ planId: string; studioId: string }> = [];
  assert.equal(await liberarCupoMatricula(admin, 'plan-1', 'studio-1', { esperaMs: 0, avisar: e => avisos.push(e as never) }), false);
  assert.equal(llamadas(), 3);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].planId, 'plan-1');
  assert.equal(avisos[0].studioId, 'studio-1');
});

test('⚠️ la clase de prueba NO cuenta como plan: la matrícula se cobra en el primero de verdad', async () => {
  // Solo tiene la suscripción de prueba → sigue siendo su primera vez.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 1, countPruebas: 1 }), 'studio-1', 'soc-1', null), true);
  // La prueba y un bono de verdad → ya no.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 2, countPruebas: 1 }), 'studio-1', 'soc-1', null), false);
});

test('⚠️ una clase suelta tampoco cuenta como plan (decisión del fundador, 2-oct-2026): la matrícula va con su primer bono o cuota', async () => {
  // Solo ha venido a sueltas → sigue siendo su primera vez.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 3, countSueltas: 3 }), 'studio-1', 'soc-1', null), true);
  // Una prueba, dos sueltas y un bono → ya no.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 4, countPruebas: 1, countSueltas: 2 }), 'studio-1', 'soc-1', null), false);
});

test('⚠️ una cortesía tampoco cuenta como plan (decisión del fundador, 19-dic-2026): la matrícula va con el primer plan de pago', async () => {
  // Solo tiene una cortesía → su siguiente plan es el primero de pago.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 1, countCortesias: 1 }), 'studio-1', 'soc-1', null), true);
  // Cortesía + un bono pagado → ya no es primera vez.
  assert.equal(await primeraVezConPlan(fakeAdmin({ countSuscripciones: 2, countCortesias: 1 }), 'studio-1', 'soc-1', null), false);
});
