import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cogerPlazaDesdeEspera, puedeCogerPlazaAhora } from './coger-plaza.ts';

function base(puede: boolean, suelta = true, estado = 'LISTA_ESPERA') {
  const llamadas: boolean[] = [];
  const de = (tabla: string) => {
    const resultado = tabla === 'suscripciones'
      ? { data: suelta ? [{ sesiones_restantes: 1, fecha_fin: null, planes_tarifa: { tipo: 'PUNTUAL', sesiones: 1 } }] : [], error: null }
      : { data: { sesion_id: 'ses', estado }, error: null };
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, gt: () => q, maybeSingle: async () => resultado,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok),
    };
    return q;
  };
  const rpc = async (_: string, a: { p_simular: boolean }) => {
    llamadas.push(a.p_simular);
    return { data: [{ puede, paga: puede ? 'Clase suelta' : null }], error: null };
  };
  return { admin: { from: de, rpc } as unknown as SupabaseClient, llamadas };
}
const p = { studioId: 'st', socioId: 'so', reservaId: 'r' };

test('mirar solo simula y dice con qué paga', async () => {
  const b = base(true);
  assert.deepEqual(await puedeCogerPlazaAhora(b.admin, p), { puede: true, paga: 'Clase suelta' });
  assert.deepEqual(b.llamadas, [true]);
});

test('coger: confirma y avisa; si la base dice que no, ni aviso', async () => {
  const avisadas: string[] = [];
  assert.deepEqual(await cogerPlazaDesdeEspera(base(true).admin, p, async (s) => { avisadas.push(s); }), { ok: true });
  assert.equal((await cogerPlazaDesdeEspera(base(false).admin, p, async (s) => { avisadas.push(s); })).ok, false);
  assert.deepEqual(avisadas, ['ses']);
});

test('sin una suelta sin usar no hay botón ni se llama a la base', async () => {
  const b = base(true, false);
  assert.equal((await puedeCogerPlazaAhora(b.admin, p)).puede, false);
  assert.equal((await cogerPlazaDesdeEspera(b.admin, p)).ok, false);
  assert.deepEqual(b.llamadas, []);
});

test('si ya está confirmada (segunda pestaña), no se le dice que sigue en la lista', async () => {
  const b = base(false, false, 'CONFIRMADA');
  assert.deepEqual(await cogerPlazaDesdeEspera(b.admin, p), { ok: true });
  assert.deepEqual(b.llamadas, []);
});
