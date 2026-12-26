import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cogerPlazaDesdeEspera, sesionDondeCogerPlaza } from './coger-plaza.ts';

const manana = new Date(Date.now() + 86_400_000).toISOString();
interface Caso { plazo?: number; aforo?: number; sueltas?: string[]; otras?: Record<string, unknown>[]; inicio?: string; estado?: string; oferta?: string | null }

function base(c: Caso = {}) {
  const mia = {
    id: 'r', socio_id: 'so', estado: c.estado ?? 'LISTA_ESPERA', sesion_id: 'ses', creado_en: '2030-01-02',
    oferta_expira_en: c.oferta ?? null, sesiones: { inicio: c.inicio ?? manana, cancelada: false, aforo_maximo: c.aforo ?? 1 },
  };
  const de = (tabla: string) => {
    const f: Record<string, unknown> = {};
    const resultado = (una: boolean) => {
      if (tabla === 'reservas') return { data: una ? mia : [mia, ...(c.otras ?? [])], error: null };
      if (tabla === 'studios') return { data: { lista_espera_plazo_aceptacion_minutos: c.plazo ?? 0 }, error: null };
      if (tabla === 'sesiones') return { data: [{ id: 'ses', tipos_clase: null }], error: null };
      if (tabla === 'suscripciones') {
        const tiene = (c.sueltas ?? ['so']).includes(f.socio_id as string);
        return { data: tiene ? [{ sesiones_restantes: 1, fecha_fin: null, planes_tarifa: { tipo: 'PUNTUAL', sesiones: 1 } }] : [], error: null };
      }
      return { data: [], error: null };
    };
    const q: Record<string, unknown> = {
      select: () => q, in: () => q, gt: () => q, not: () => q, maybeSingle: async () => resultado(true),
      eq: (col: string, v: unknown) => { f[col] = v; return q; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado(false)).then(ok),
    };
    return q;
  };
  return { admin: { from: de } as unknown as SupabaseClient, mia };
}
const p = { studioId: 'st', socioId: 'so', reservaId: 'r' };
const otra = (extra: Record<string, unknown> = {}) => ({ id: 'r2', socio_id: 'b', estado: 'LISTA_ESPERA', creado_en: '2030-01-01', oferta_expira_en: null, ...extra });

test('con su suelta y sitio libre puede; confirma solo si quien sube es ella', async () => {
  const { admin, mia } = base();
  assert.equal(await sesionDondeCogerPlaza(admin, p), 'ses');
  assert.deepEqual(await cogerPlazaDesdeEspera(admin, p, async () => { mia.estado = 'CONFIRMADA'; return true; }), { ok: true });
  assert.equal((await cogerPlazaDesdeEspera(base().admin, p, async () => true)).ok, false);
});

test('no sale el botón: sin suelta, pendiente de aprobar, con plazo, llena, empezada u oferta viva', async () => {
  for (const c of [
    { sueltas: [] }, { estado: 'PENDIENTE_APROBACION' }, { plazo: 60 }, { inicio: '2020-01-01T10:00:00Z' }, { oferta: manana },
    { otras: [otra({ estado: 'CONFIRMADA' })] }, { otras: [otra({ oferta_expira_en: manana })] },
  ] as Caso[]) assert.equal(await sesionDondeCogerPlaza(base(c).admin, p), null, JSON.stringify(c));
});

test('si delante hay alguien con su suelta sin usar, no se sube la cola: se la gastaría sin pedirlo', async () => {
  const noLlamar = async () => { throw new Error('no debía promover'); };
  assert.equal((await cogerPlazaDesdeEspera(base({ sueltas: ['so', 'b'], otras: [otra()] }).admin, p, noLlamar)).ok, false);
  assert.equal(await sesionDondeCogerPlaza(base({ sueltas: ['so'], otras: [otra()] }).admin, p), 'ses');
  assert.equal(await sesionDondeCogerPlaza(base({ sueltas: ['so', 'b'], otras: [otra({ creado_en: '2030-01-03' })] }).admin, p), 'ses');
});
