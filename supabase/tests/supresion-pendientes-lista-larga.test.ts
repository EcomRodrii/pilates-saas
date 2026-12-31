// `escribirPendientes` contra PostgREST de verdad, con listas largas: el filtro no crece con la lista, lo que otro
// escriba entre la lectura y el guardado se conserva y, si no deja de cambiar, no se dice guardado. Todo ficticio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { escribirPendientes } from '../../lib/socios/pendientes-supresion.ts';
import type { TerceroPendiente } from '../../lib/socios/terceros-supresion.ts';

const admin = clienteAdminLocal();
const entrada = (i: number): TerceroPendiente => ({
  tercero: 'stripe_customer', ref: `cus_FICTICIA${i}`, cuenta: 'acct_FICTICIA',
  motivo: 'Sin confirmar que no tenga cobros en marcha', en: '2026-12-31T12:00:00.000Z',
});

/** Mismo PostgREST; `antesDeGuardar` escribe en la fila justo antes de cada guardado, como otra pasada. */
const conCarrera = (antesDeGuardar: () => Promise<void>) => createClient(
  process.env.SUPABASE_LOCAL_URL!, process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    global: {
      fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PATCH') await antesDeGuardar();
        return fetch(url, init);
      },
    },
  });

test('pendientes largos: se escriben, lo ajeno no se pisa y sin poder guardar no se dice guardado', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    // 100 es donde la puerta rechazaba la URL cuando el filtro llevaba la lista; 1000 queda muy por encima.
    for (const n of [1, 100, 1000]) {
      const socio = `ficticia-${n}`;
      const lista = Array.from({ length: n }, (_, i) => entrada(i));
      assert.ifError((await admin.from('supresiones').insert({
        studio_id: studio.studioId, socio_id: socio, origen: 'panel', terceros_pendientes: lista,
        ejecutada_en: new Date().toISOString(),
      })).error);
      const guardada = async () => {
        const r = await admin.from('supresiones').select('terceros_pendientes')
          .eq('studio_id', studio.studioId).eq('socio_id', socio).single();
        assert.ifError(r.error);
        return (r.data!.terceros_pendientes as TerceroPendiente[]).map(p => p.ref);
      };
      const quitaPrimero = (actual: TerceroPendiente[]) => actual.slice(1);

      let colados = 0;
      const unaVez = conCarrera(async () => {
        if (colados++) return;
        assert.ifError((await admin.from('supresiones').update({ terceros_pendientes: [...lista, entrada(n)] })
          .eq('studio_id', studio.studioId).eq('socio_id', socio)).error);
      });
      const escrita = await escribirPendientes(unaVez, studio.studioId, socio, quitaPrimero);
      const esperadas = [...lista, entrada(n)].slice(1).map(p => p.ref);
      assert.deepEqual(escrita?.map(p => p.ref), esperadas, `${n}: relee y conserva lo ajeno`);
      assert.deepEqual(await guardada(), esperadas);

      // Reescribir la fila sin cambiar la lista también cuenta: la versión leída ya no vale.
      let n2 = 0;
      const siempre = conCarrera(async () => {
        assert.ifError((await admin.from('supresiones').update({ terceros_pendientes: [...lista, entrada(n)].slice(1) })
          .eq('studio_id', studio.studioId).eq('socio_id', socio)).error);
        n2++;
      });
      assert.equal(await escribirPendientes(siempre, studio.studioId, socio, quitaPrimero), null, `${n}: no se dice guardado`);
      assert.equal(n2, 5);
      assert.deepEqual(await guardada(), esperadas);
    }
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
