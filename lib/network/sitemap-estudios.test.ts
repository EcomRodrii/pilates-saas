import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { slugsEstudiosNetworkPublicos } from './publico-estudios.ts';

function adminSimulado(total: number, fallaDesde?: number) {
  const rangos: number[] = [];
  const consulta = {
    select(valor: string) { assert.equal(valor, 'slug'); return this; },
    eq(columna: string, valor: boolean) { assert.equal(columna, 'visible_en_network'); assert.equal(valor, true); return this; },
    not(columna: string, operador: string, valor: null) { assert.equal(columna, 'slug'); assert.equal(operador, 'is'); assert.equal(valor, null); return this; },
    order(valor: string) { assert.equal(valor, 'id'); return this; },
    async range(desde: number, hasta: number) {
      rangos.push(desde);
      if (fallaDesde === desde) return { data: null, error: new Error('Temporal') };
      return { data: Array.from({ length: Math.max(0, Math.min(total, hasta + 1) - desde) }, (_, i) => ({ slug: `estudio-${desde + i}` })), error: null };
    },
  };
  return { admin: { from(tabla: string) { assert.equal(tabla, 'studios'); return consulta; } } as unknown as SupabaseClient, rangos };
}

test('el sitemap conserva más de mil estudios y exige consentimiento en cada lote', async () => {
  const { admin, rangos } = adminSimulado(1001);
  const slugs = await slugsEstudiosNetworkPublicos(admin);
  assert.equal(slugs.length, 1001);
  assert.equal(slugs[1000], 'estudio-1000');
  assert.deepEqual(rangos, [0, 500, 1000]);
});

test('un fallo intermedio no devuelve un sitemap aparentemente completo', async () => {
  const { admin } = adminSimulado(1001, 500);
  await assert.rejects(() => slugsEstudiosNetworkPublicos(admin), /No se pudieron leer/);
});
