// Una solicitud de derechos se cierra solo por el servidor (migr 20261229210000): el UPDATE directo se saltaba la
// comprobación de la supresión.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();
test.after(async () => { await sql.end(); });

test('authenticated no puede escribir las columnas de cierre; service_role sí', async () => {
  for (const columna of ['estado', 'resuelta_en', 'resuelta_por', 'nota']) {
    const [f] = await sql`select
      has_column_privilege('authenticated', 'public.solicitudes_derechos', ${columna}, 'update') as navegador,
      has_column_privilege('service_role', 'public.solicitudes_derechos', ${columna}, 'update') as servidor`;
    assert.deepEqual([f.navegador, f.servidor], [false, true], columna);
  }
});
