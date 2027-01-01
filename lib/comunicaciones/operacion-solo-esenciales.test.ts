import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { operarSoloEsenciales, type Peticion } from './operacion-solo-esenciales.ts';

function admin() {
  const estudios = [
    { id: 'a', owner_auth_user_id: 'u1' }, { id: 'b', owner_auth_user_id: 'u1' }, { id: 'c', owner_auth_user_id: 'u2' },
  ];
  const cuentas: Record<string, { email: string; app_metadata: Record<string, unknown> }> = {
    u1: { email: 'una@correo-ficticio.es', app_metadata: { provider: 'email', role: 'x' } },
    u2: { email: 'dos@correo-ficticio.es', app_metadata: { provider: 'email' } },
  };
  const escrituras: string[] = [];
  const db = {
    from: () => ({ select: () => ({
      in: async (_c: string, ids: string[]) => ({ data: estudios.filter(e => ids.includes(e.id)), error: null }),
      eq: async (_c: string, dueno: string) => ({ data: estudios.filter(e => e.owner_auth_user_id === dueno), error: null }),
    }) }),
    auth: { admin: {
      getUserById: async (id: string) => ({ data: { user: cuentas[id] ? structuredClone(cuentas[id]) : null }, error: null }),
      updateUserById: async (id: string, c: { app_metadata: Record<string, unknown> }) => {
        escrituras.push(id);
        const meta = { ...cuentas[id].app_metadata };
        for (const [k, v] of Object.entries(c.app_metadata)) { if (v === null) delete meta[k]; else meta[k] = v; }
        cuentas[id].app_metadata = meta;
        return { error: null };
      },
    } },
  } as unknown as SupabaseClient;
  return { db, cuentas, escrituras };
}

const p: Peticion = { estudios: ['a', 'b'], correo: 'Una@correo-ficticio.es', quitar: false, aplicar: false };

test('ensayo por defecto, y aplicar y revertir conservan roles y no tocan a otra cuenta', async () => {
  const { db, cuentas, escrituras } = admin();
  assert.equal((await operarSoloEsenciales(db, p)).estado, 'ensayo');
  assert.deepEqual(escrituras, []);
  assert.equal((await operarSoloEsenciales(db, { ...p, aplicar: true })).estado, 'aplicado');
  assert.deepEqual(cuentas.u1.app_metadata, { provider: 'email', role: 'x', sin_correos_no_esenciales: true });
  assert.equal((await operarSoloEsenciales(db, { ...p, aplicar: true })).estado, 'ya_estaba');
  assert.equal((await operarSoloEsenciales(db, { ...p, quitar: true, aplicar: true })).estado, 'aplicado');
  assert.deepEqual(cuentas.u1.app_metadata, { provider: 'email', role: 'x' });
  assert.deepEqual(cuentas.u2.app_metadata, { provider: 'email' });
  assert.deepEqual(escrituras, ['u1', 'u1']);
});

test('no escribe si la identidad o el alcance no cuadran', async () => {
  const { db, escrituras } = admin();
  for (const mal of [
    { correo: 'dos@correo-ficticio.es' }, { correo: ' ' }, { estudios: ['a'] }, { estudios: ['a', 'c'] },
    { estudios: ['a', 'b', 'zz'] }, { estudios: [] },
  ]) {
    await assert.rejects(operarSoloEsenciales(db, { ...p, ...mal, aplicar: true }), undefined, JSON.stringify(mal));
  }
  assert.deepEqual(escrituras, []);
});
