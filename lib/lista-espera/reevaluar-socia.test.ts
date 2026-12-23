import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reevaluarEsperaDeSocia } from './reevaluar-socia.ts';

type Estado = { cola: string[]; ofertas: string[] };
/** Admin de mentira: la consulta de «mis colas» filtra por socio_id; la de ofertas, por lista de sesiones. */
function admin(e: Estado): SupabaseClient {
  const consulta = () => {
    let mias = false; let ids: string[] = [];
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => void) => ok({ data: (mias ? e.cola : e.ofertas.filter(s => ids.includes(s))).map(sesion_id => ({ sesion_id })), error: null }),
    };
    for (const m of ['select', 'is', 'gt', 'limit']) q[m] = () => q;
    q.eq = (col: string) => { if (col === 'socio_id') mias = true; return q; };
    q.in = (_c: string, v: string[]) => { ids = v; return q; };
    return q;
  };
  return { from: consulta } as unknown as SupabaseClient;
}
const P = { studioId: 'st', socioId: 'so' };

test('recorre cada clase en la que espera', async () => {
  const e: Estado = { cola: ['a', 'b'], ofertas: [] };
  const vistas: string[] = [];
  const r = await reevaluarEsperaDeSocia(admin(e), P, async (_a, { sesionId }) => {
    vistas.push(sesionId); e.cola = e.cola.filter(s => s !== sesionId); return true;
  });
  assert.deepEqual(vistas, ['a', 'b']);
  assert.deepEqual(r, { promovidas: 2, fallos: 0 });
});

test('con una oferta viva en la clase no ofrece otra, ni antes ni después de ofrecer', async () => {
  let llamadas = 0;
  await reevaluarEsperaDeSocia(admin({ cola: ['a'], ofertas: ['a'] }), P, async () => { llamadas++; return true; });
  assert.equal(llamadas, 0);
  const e: Estado = { cola: ['a'], ofertas: [] };
  await reevaluarEsperaDeSocia(admin(e), P, async () => { llamadas++; e.ofertas = ['a']; return true; });
  assert.equal(llamadas, 1);
});

test('si sube alguien que iba delante y queda hueco, sigue; sin hueco, para; un fallo no corta las demás', async () => {
  const e: Estado = { cola: ['a'], ofertas: [] };
  let n = 0;
  await reevaluarEsperaDeSocia(admin(e), P, async () => ++n < 2);
  assert.equal(n, 2);
  const r = await reevaluarEsperaDeSocia(admin({ cola: ['a', 'b'], ofertas: [] }), P, async (_x, { sesionId }) => {
    if (sesionId === 'a') throw new Error('x'); return false;
  });
  assert.deepEqual(r, { promovidas: 0, fallos: 1 });
});

test('la disparan el cobro confirmado, la venta en caja, la asignación y la reactivación', () => {
  for (const f of ['billing/confirmar-cobro.ts', 'pos/venta-servidor.ts', 'billing/cortesia-deps.ts', 'billing/entregas-pendientes.ts']) {
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /reevaluar(Espera|SinRomper|PorRecibo)\(/, f);
  }
  const deps = readFileSync(new URL('../billing/cortesia-deps.ts', import.meta.url), 'utf8');
  assert.equal(deps.match(/await reevaluarSinRomper\(/g)?.length, 2);
});
