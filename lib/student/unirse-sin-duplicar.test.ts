// «Seguir» da de alta y después sigue. Si el segundo paso falla y se reintenta, el alta se vuelve a pedir:
// no puede salir una segunda ficha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarPostgrest } from '../test/postgrest-en-memoria.ts';

const tablas = montarPostgrest({ studios: [{ id: 'st-ficticio' }], socios: [] });

test('pedir el alta dos veces con la misma cuenta deja UNA ficha', async () => {
  const { registrarSociaPublica } = await import('../db/supabase-data-admin.ts');
  const alta = (id: string) => registrarSociaPublica({
    studioId: 'st-ficticio', id, nombre: 'Lucía Prueba', email: 'lucia@ejemplo.invalid', authUserId: 'auth-ficticio',
  });
  assert.deepEqual(await alta('socio-1'), { ok: true });
  assert.deepEqual(await alta('socio-2'), { ok: true, socioId: 'socio-1' });
  assert.equal(tablas.socios.length, 1);
});
