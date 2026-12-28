import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { avisarRespaldoUnaVez } from './respaldo.ts';

// webhook_events en memoria, con la misma regla que la RPC: solo se reclama lo nuevo o lo fallido.
function base(rota = false) {
  const estados = new Map<string, string>();
  const admin = {
    rpc: async (nombre: string, a: { p_event_id: string }) => {
      if (rota) return { data: null, error: { message: 'caída' } };
      if (nombre === 'reclamar_webhook_event') {
        const libre = !estados.has(a.p_event_id) || estados.get(a.p_event_id) === 'fallido';
        if (libre) estados.set(a.p_event_id, 'procesando');
        return { data: libre, error: null };
      }
      estados.set(a.p_event_id, nombre === 'fallar_webhook_event' ? 'fallido' : 'completado');
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  return admin;
}

test('nueve intentos de la misma factura: un solo correo, y otro motivo cuenta aparte', async () => {
  const admin = base();
  let enviados = 0;
  const enviar = async () => { enviados++; return { ok: true }; };
  for (let i = 0; i < 9; i++) await avisarRespaldoUnaVez(admin, 'in_1', 'fallo', enviar);
  assert.equal(enviados, 1);
  await avisarRespaldoUnaVez(admin, 'in_1', 'ultimo-intento', enviar);
  await avisarRespaldoUnaVez(admin, 'in_2', 'fallo', enviar);
  assert.equal(enviados, 3);
});

test('si el correo no sale o revienta, el siguiente evento lo reintenta', async () => {
  const admin = base();
  let intentos = 0;
  await avisarRespaldoUnaVez(admin, 'in_1', 'fallo', async () => { intentos++; return { ok: false }; });
  await assert.rejects(avisarRespaldoUnaVez(admin, 'in_1', 'fallo', async () => { intentos++; throw new Error('red'); }));
  await avisarRespaldoUnaVez(admin, 'in_1', 'fallo', async () => { intentos++; return { ok: true }; });
  await avisarRespaldoUnaVez(admin, 'in_1', 'fallo', async () => { intentos++; return { ok: true }; });
  assert.equal(intentos, 3);
});

test('sin base para reclamar se envía: antes repetido que perdido', async () => {
  let enviados = 0;
  await avisarRespaldoUnaVez(base(true), 'in_1', 'fallo', async () => { enviados++; return { ok: true }; });
  assert.equal(enviados, 1);
});
