import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisoDeListaDeEspera, SIN_PLAZA_POR_BAJA, SIN_PLAZA_POR_CUOTA } from './aviso-lista-espera.ts';

const p = { studioId: 'e', socioId: 's', tipoClaseId: 't', inicioISO: '2026-12-28T09:00:00Z' };

function base(r: { mes?: boolean; semana?: boolean; bono?: string | null; recuperacion?: boolean; falla?: string; baja?: boolean; exige?: boolean }) {
  const admin = {
    rpc: async (nombre: string) => {
      if (nombre === r.falla) return { data: null, error: { message: 'caída' } };
      if (nombre === 'cuota_de_baja_ese_dia') return { data: !!r.baja, error: null };
      if (nombre === 'reserva_exige_plan') return { data: !!r.exige, error: null };
      if (nombre === 'calcular_excede_limite_mensual') return { data: !!r.mes, error: null };
      if (nombre === 'calcular_excede_limite_semanal') return { data: [{ excede_total: false, excede_tipo: !!r.semana }], error: null };
      return { data: r.bono ?? null, error: null };
    },
  } as unknown as SupabaseClient;
  return avisoDeListaDeEspera(admin, p, { tieneRecuperacion: async () => !!r.recuperacion, nombreDePlan: async () => 'Bono 4' });
}

test('dentro de los topes no hay nada que avisar', async () => {
  assert.equal(await base({}), null);
});

test('cuota agotada y sin bono: no promete plaza', async () => {
  assert.equal(await base({ mes: true }), SIN_PLAZA_POR_CUOTA);
  assert.equal(await base({ semana: true }), SIN_PLAZA_POR_CUOTA);
  // Una recuperación no paga lo que supera el máximo del mes (misma regla que la promoción).
  assert.equal(await base({ mes: true, recuperacion: true }), SIN_PLAZA_POR_CUOTA);
});

test('con bono de respaldo se nombra el bono que se gastará', async () => {
  assert.match((await base({ mes: true, bono: 'sus-1' }))!, /se descontará 1 clase de Bono 4/);
  assert.match((await base({ semana: true, bono: 'sus-1' }))!, /Bono 4/);
});

test('tope semanal con recuperación: se gasta la recuperación, no el bono', async () => {
  assert.match((await base({ semana: true, recuperacion: true, bono: 'sus-1' }))!, /recuperaciones/);
});

test('si una comprobación falla no se afirma nada', async () => {
  await assert.rejects(base({ falla: 'calcular_excede_limite_semanal' }));
  await assert.rejects(base({ mes: true, falla: 'bono_de_respaldo' }));
});

test('cuota de baja antes de la clase: nombra el bono que la pagará, o dice que no habrá plaza', async () => {
  assert.match((await base({ baja: true, bono: 'sus-1' }))!, /se descontará 1 clase de Bono 4/);
  assert.equal(await base({ baja: true, exige: true }), SIN_PLAZA_POR_BAJA);
  // La promoción la salta aunque le quede una recuperación.
  assert.equal(await base({ baja: true, exige: true, semana: true, recuperacion: true }), SIN_PLAZA_POR_BAJA);
  // El estudio no exige plan para esa clase: sube igual.
  assert.equal(await base({ baja: true }), null);
});
