// Guardado condicional, pasadas a la vez, revalidación y ruta apagada. Todo sintético: la base es un doble que
// compara el jsonb del filtro como lo haría PostgREST (no es PostgREST).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { NextRequest } from 'next/server';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reintentarSupresionStripe, type DepsReintento } from './reintento-stripe.ts';
import { depsReintento } from './reintento-stripe-deps.ts';
import type { TerceroPendiente } from './terceros-supresion.ts';
import { POST } from '../../app/api/interno/supresiones/reintentar/route.ts';

const p = (ref: string): TerceroPendiente => ({ tercero: 'stripe_customer', ref, cuenta: 'acct_a', motivo: 'Stripe: red', en: '2027-01-01T00:00:00Z' });

/** La fila de `supresiones` compartida: `update` solo escribe si el filtro jsonb coincide con lo que hay. */
function fila(inicial: TerceroPendiente[]) {
  const estado = { pendientes: inicial, escrituras: 0, filtros: [] as string[] };
  const admin = { from: (tabla: string) => ({ update: (cambio: { terceros_pendientes: TerceroPendiente[] }) => {
    assert.equal(tabla, 'supresiones');
    assert.deepEqual(Object.keys(cambio), ['terceros_pendientes']);
    const filtros: Record<string, string> = {};
    const q = {
      eq: (col: string, valor: string) => { filtros[col] = valor; return q; },
      select: async () => {
        estado.filtros = Object.keys(filtros);
        if (!isDeepStrictEqual(JSON.parse(filtros.terceros_pendientes), estado.pendientes)) return { data: [], error: null };
        estado.pendientes = cambio.terceros_pendientes;
        estado.escrituras++;
        return { data: [{ id: 'x' }], error: null };
      },
    };
    return q;
  } }) } as unknown as SupabaseClient;
  return { estado, guardar: depsReintento(admin, {} as Stripe, 'x').guardar };
}

function mundo(base: ReturnType<typeof fila>, cambios: Partial<DepsReintento> = {}, borrados = new Set<string>()) {
  const llamadas = { borrar: 0 };
  const deps: DepsReintento = {
    leer: async () => ({ studioId: 's', socioId: 'u', ejecutadaEn: '2027-01-01', fichaBorrada: true, pendientes: base.estado.pendientes, cuentas: ['acct_a'] }),
    tieneCobrosVivos: async () => false,
    enOtraFicha: async () => false,
    cliente: async (id) => (borrados.has(id) ? { borrado: true, socioId: null, studioId: null } : { borrado: false, socioId: 'u', studioId: 's' }),
    clienteConCobrosVivos: async () => false,
    anotarIntento: async () => true,
    anotarConfirmacion: async () => true,
    borrar: async (id) => {
      llamadas.borrar++;
      if (borrados.has(id)) throw Object.assign(new Error('no'), { code: 'resource_missing' });
      borrados.add(id);
    },
    guardar: base.guardar,
    ...cambios,
  };
  return { deps, llamadas };
}

test('el guardado real filtra por la fila y por la lista leída', async () => {
  const base = fila([p('cus_1')]);
  assert.equal(await base.guardar([p('cus_1')], []), true);
  assert.deepEqual(base.estado.filtros.sort(), ['id', 'terceros_pendientes']);
  assert.equal(await base.guardar([p('cus_1')], [p('cus_1')]), false, 'la lectura vieja no vuelve a escribir');
  assert.deepEqual(base.estado.pendientes, []);
});

test('si la lista cambia entre leer y guardar, no se pisa', async () => {
  const base = fila([p('cus_1')]);
  const nuevo = p('cus_2');
  const { deps } = mundo(base, { anotarConfirmacion: async () => { base.estado.pendientes = [p('cus_1'), nuevo]; return true; } });
  const r = await reintentarSupresionStripe(deps, true);
  assert.ok(r.valida && !r.guardado && r.lineas[0].resultado === 'borrado');
  assert.deepEqual(base.estado.pendientes, [p('cus_1'), nuevo]);
  assert.equal(base.estado.escrituras, 0);
});

test('dos pasadas a la vez: una sola escritura y ninguna da por bueno lo que no confirmó', async () => {
  const base = fila([p('cus_1')]);
  const borrados = new Set<string>();
  const a = mundo(base, {}, borrados);
  const b = mundo(base, {}, borrados);
  const rs = await Promise.all([reintentarSupresionStripe(a.deps, true), reintentarSupresionStripe(b.deps, true)]);
  const resultados = rs.map((r) => (r.valida ? r.lineas[0].resultado : r.motivo));
  assert.ok(resultados.includes('borrado'), resultados.join());
  assert.ok(resultados.every((x) => ['borrado', 'ya_borrado', 'incierto'].includes(x)), resultados.join());
  assert.equal(base.estado.escrituras, 1);
  assert.deepEqual(base.estado.pendientes, []);
});

test('la ficha, la cuenta o la fila cambian antes de borrar: no se borra', async () => {
  const buena = { studioId: 's', socioId: 'u', ejecutadaEn: '2027-01-01', fichaBorrada: true, pendientes: [p('cus_1')], cuentas: ['acct_a'] };
  for (const despues of [{ ...buena, fichaBorrada: false }, { ...buena, cuentas: ['acct_nueva'] }, { ...buena, cuentas: [] }, null]) {
    const base = fila([p('cus_1')]);
    let lecturas = 0;
    const { deps, llamadas } = mundo(base, { leer: async () => (lecturas++ ? despues : buena) });
    const r = await reintentarSupresionStripe(deps, true);
    assert.ok(r.valida && r.lineas[0].resultado === 'revision_manual');
    assert.equal(lecturas, 2);
    assert.equal(llamadas.borrar + base.estado.escrituras, 0);
  }
});

test('apagada, la ruta contesta 404 a cualquier petición y no toca nada', async () => {
  const original = globalThis.fetch;
  let salidas = 0;
  globalThis.fetch = (async () => { salidas++; throw new Error('sin red'); }) as typeof fetch;
  try {
    for (const cabeceras of [{}, { authorization: 'Bearer cualquiera' }]) {
      const r = await POST(new NextRequest('http://localhost/api/interno/supresiones/reintentar', {
        method: 'POST', headers: cabeceras as Record<string, string>,
        body: JSON.stringify({ supresionId: '00000000-0000-0000-0000-000000000000', ejecutar: true }),
      }));
      assert.equal(r.status, 404);
    }
    assert.equal(salidas, 0);
  } finally {
    globalThis.fetch = original;
  }
});
