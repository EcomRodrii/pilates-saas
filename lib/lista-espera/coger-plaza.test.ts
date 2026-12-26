import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cogerPlazaDesdeEspera } from './coger-plaza.ts';

const manana = new Date(Date.now() + 86_400_000).toISOString();
function base(fila: Record<string, unknown> | null, plazo = 0) {
  const filtros: Record<string, unknown> = {};
  const de = (tabla: string) => {
    const resultado = tabla === 'reservas' ? { data: fila, error: null }
      : tabla === 'studios' ? { data: { lista_espera_plazo_aceptacion_minutos: plazo }, error: null }
        : { data: [{ id: 'ses', tipos_clase: null }], error: null };
    const c: Record<string, unknown> = {
      select: () => c, in: () => c, maybeSingle: async () => resultado,
      eq: (col: string, v: unknown) => { filtros[`${tabla}.${col}`] = v; return c; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok),
    };
    return c;
  };
  return { admin: { from: de } as unknown as SupabaseClient, filtros };
}
const p = { studioId: 'st', socioId: 'so', reservaId: 'r' };
const esperando = () => ({ estado: 'LISTA_ESPERA', sesion_id: 'ses', oferta_expira_en: null, sesiones: { inicio: manana, cancelada: false } });

test('pide subir la cola y confirma solo si quien sube es ella', async () => {
  const fila = esperando();
  const { admin, filtros } = base(fila);
  assert.deepEqual(await cogerPlazaDesdeEspera(admin, p, async () => { fila.estado = 'CONFIRMADA'; return true; }), { ok: true });
  assert.equal(filtros['reservas.socio_id'], 'so');
  assert.equal(filtros['reservas.studio_id'], 'st');
});

test('si sube otra persona (iba delante), sigue en la lista', async () => {
  const r = await cogerPlazaDesdeEspera(base(esperando()).admin, p, async () => true);
  assert.equal(r.ok, false);
});

test('con plazo para aceptar, apunte ajeno o clase empezada: no se toca la cola', async () => {
  const noLlamar = async () => { throw new Error('no debía promover'); };
  assert.equal((await cogerPlazaDesdeEspera(base(esperando(), 60).admin, p, noLlamar)).ok, false);
  assert.equal((await cogerPlazaDesdeEspera(base(null).admin, p, noLlamar)).ok, false);
  const pasada = { ...esperando(), sesiones: { inicio: '2020-01-01T10:00:00Z', cancelada: false } };
  assert.equal((await cogerPlazaDesdeEspera(base(pasada).admin, p, noLlamar)).ok, false);
});
