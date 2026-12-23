import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reevaluarEsperaDeSocia } from './reevaluar-socia.ts';

type Estado = { cola: string[]; ofertas: string[]; sueltas?: unknown[]; plazoEstudio?: number; plazoClase?: Record<string, number> };
/** Admin de mentira: en `reservas`, filtrar por socio_id son «mis colas»; si no, las ofertas de esas sesiones. */
function admin(e: Estado): SupabaseClient {
  const consulta = (tabla: string) => {
    let mias = false; let ids: string[] = [];
    const datos = (): unknown => {
      if (tabla === 'suscripciones') return e.sueltas ?? [];
      if (tabla === 'studios') return { lista_espera_plazo_aceptacion_minutos: e.plazoEstudio ?? 0 };
      if (tabla === 'sesiones') return ids.map(id => ({ id, tipos_clase: { lista_espera_plazo_aceptacion_minutos: e.plazoClase?.[id] ?? null } }));
      return (mias ? e.cola : e.ofertas.filter(s => ids.includes(s))).map(sesion_id => ({ sesion_id }));
    };
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: datos(), error: null }) };
    for (const m of ['select', 'is', 'gt', 'not', 'limit', 'maybeSingle']) q[m] = () => q;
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

test('con una clase suelta sin usar no se toca nada: se la gastaría en otra clase', async () => {
  for (const plan of [{ tipo: 'PUNTUAL', sesiones: 1 }, { tipo: 'BONO', sesiones: 1 }]) {
    let llamadas = 0;
    await reevaluarEsperaDeSocia(admin({ cola: ['a'], ofertas: [], sueltas: [{ sesiones_restantes: 1, planes_tarifa: plan }] }), P, async () => { llamadas++; return true; });
    assert.equal(llamadas, 0, plan.tipo);
  }
});

test('una suelta caducada no bloquea el repaso', async () => {
  let llamadas = 0;
  const sueltas = [{ sesiones_restantes: 1, fecha_fin: '2000-01-01', planes_tarifa: { tipo: 'PUNTUAL', sesiones: 1 } }];
  await reevaluarEsperaDeSocia(admin({ cola: ['a'], ofertas: [], sueltas }), P, async () => { llamadas++; return false; });
  assert.equal(llamadas, 1);
});

test('una compra hecha para una clase no repasa las colas: le quitaría el hueco antes de reservarla', () => {
  const compra = readFileSync(new URL('../billing/entregar-plan-comprado.ts', import.meta.url), 'utf8');
  assert.equal(compra.match(/repasarEspera: !compra\.sesionClaseId/g)?.length, 2);
  assert.match(readFileSync(new URL('../billing/confirmar-cobro.ts', import.meta.url), 'utf8'), /if \(p\.repasarEspera !== false\) await d\.reevaluarEspera\(/);
});

test('las clases que ofrecen la plaza con plazo se quedan como estaban', async () => {
  const vistas: string[] = [];
  const e: Estado = { cola: ['a', 'b'], ofertas: [], plazoEstudio: 30, plazoClase: { b: 0 } };
  await reevaluarEsperaDeSocia(admin(e), P, async (_a, { sesionId }) => { vistas.push(sesionId); return false; });
  assert.deepEqual(vistas, ['b']);
});

test('la disparan el cobro confirmado, la venta en caja, la asignación y la reactivación', () => {
  for (const f of ['billing/confirmar-cobro.ts', 'pos/venta-servidor.ts', 'billing/cortesia-deps.ts', 'billing/entregas-pendientes.ts']) {
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /reevaluar(Espera|SinRomper|PorRecibo)\(/, f);
  }
  const deps = readFileSync(new URL('../billing/cortesia-deps.ts', import.meta.url), 'utf8');
  assert.equal(deps.match(/await reevaluarSinRomper\(/g)?.length, 2);
});
