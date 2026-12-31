// El guardado condicional del reintento contra PostgREST de verdad, con listas largas: el filtro no crece con la lista y
// sigue sin pisar lo que otro haya escrito entretanto. Todo ficticio, en un estudio propio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { depsReintento } from '../../lib/socios/reintento-stripe-deps.ts';
import type { TerceroPendiente } from '../../lib/socios/terceros-supresion.ts';

const admin = clienteAdminLocal();
const entrada = (i: number): TerceroPendiente => ({
  tercero: 'stripe_customer', ref: `cus_FICTICIA${i}`, cuenta: 'acct_FICTICIA',
  motivo: 'Sin confirmar que no tenga cobros en marcha', en: '2026-12-31T12:00:00.000Z',
});

test('guardar una lista larga: entra entera y una lectura vieja no la pisa', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    // 100 es donde la puerta rechazaba la URL cuando el filtro llevaba la lista; 1000 queda muy por encima.
    for (const n of [1, 100, 1000]) {
      const lista = Array.from({ length: n }, (_, i) => entrada(i));
      const { data, error } = await admin.from('supresiones').insert({
        studio_id: studio.studioId, socio_id: `ficticia-${n}`, origen: 'panel', terceros_pendientes: lista,
        ejecutada_en: new Date().toISOString(),
      }).select('id').single();
      assert.ifError(error);
      const deps = depsReintento(admin, {} as Stripe, data!.id as string);
      const guardada = async () => {
        const r = await admin.from('supresiones').select('terceros_pendientes').eq('id', data!.id).single();
        assert.ifError(r.error);
        return r.data!.terceros_pendientes as TerceroPendiente[];
      };

      const leida = await deps.leer();
      assert.equal(leida?.pendientes.length, n);
      // Otra escritura se cuela entre la lectura y el guardado.
      const ajena = await admin.from('supresiones').update({ terceros_pendientes: [...lista, entrada(n)] }).eq('id', data!.id);
      assert.ifError(ajena.error);
      assert.equal(await deps.guardar(leida!.version, []), false, `${n}: la lectura vieja no escribe`);
      assert.equal((await guardada()).length, n + 1);

      const fresca = await deps.leer();
      const resto = fresca!.pendientes.slice(1);
      assert.equal(await deps.guardar(fresca!.version, resto), true, `${n}: con la versión al día se guarda`);
      assert.deepEqual((await guardada()).map(p => p.ref), resto.map(p => p.ref));
    }
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
