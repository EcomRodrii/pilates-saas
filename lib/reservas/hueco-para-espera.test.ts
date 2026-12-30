import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { huecoParaEspera } from '../db/supabase-data-admin.ts';

// «Ofrecer plaza» no puede dar dos veces la misma: a quien aceptara la segunda oferta se le cancelaría por clase llena. La
// garantía es de la base (`supabase/tests/aprobar-a-mano-lista-de-espera.test.ts`); esto decide si se enseña el botón y qué dice.
type Clase = { aforo: number | null; dentro: number; ofrecidas: number; apartadas?: number; fallaOfertas?: boolean };

function falso(c: Clase) {
  return {
    rpc: async (fn: string) => ({ data: fn === 'aforo_efectivo' ? c.aforo : c.apartadas ?? 0, error: null }),
    from: () => {
      const filtros: string[] = [];
      const q: Record<string, unknown> = {
        then: (si: (r: unknown) => unknown) => {
          const deOfertas = filtros.includes('eq:estado:LISTA_ESPERA') && filtros.some((f) => f.startsWith('gt:oferta_expira_en:'));
          const r = !deOfertas ? { count: c.dentro, error: null }
            : c.fallaOfertas ? { count: null, error: { message: 'caída' } } : { count: c.ofrecidas, error: null };
          return Promise.resolve(r).then(si);
        },
      };
      for (const m of ['select', 'eq', 'in', 'gt']) q[m] = (...a: unknown[]) => { filtros.push([m, ...a].join(':')); return q; };
      return q;
    },
  } as unknown as SupabaseClient;
}
const hay = async (c: Clase) => 'hay' in await huecoParaEspera(falso(c), 'ses-1');

test('una plaza ya ofrecida no se ofrece otra vez, y se dice por qué', async () => {
  const r = await huecoParaEspera(falso({ aforo: 6, dentro: 5, ofrecidas: 1 }), 'ses-1');
  assert.match('error' in r ? r.error : '', /ya está ofrecida/);
  assert.equal(await hay({ aforo: 6, dentro: 4, ofrecidas: 1, apartadas: 1 }), false);
});

test('si queda otra plaza además de la ofrecida, se puede dar', async () => {
  assert.equal(await hay({ aforo: 6, dentro: 4, ofrecidas: 1 }), true);
  assert.equal(await hay({ aforo: 6, dentro: 5, ofrecidas: 0 }), true);
  assert.equal(await hay({ aforo: null, dentro: 40, ofrecidas: 3 }), true, 'sin aforo no hay límite');
});

test('clase llena, o sin poder contar las ofertas: no se ofrece', async () => {
  assert.equal(await hay({ aforo: 6, dentro: 6, ofrecidas: 0 }), false);
  assert.equal(await hay({ aforo: 6, dentro: 1, ofrecidas: 0, fallaOfertas: true }), false);
});
