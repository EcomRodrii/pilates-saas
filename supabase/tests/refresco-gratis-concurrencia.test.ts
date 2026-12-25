// La medición del plan gratis contra Postgres de verdad, con dos pasadas a la vez (el cron y quien
// abre su panel): la reserva por estudio deja medir a una sola. No usa `refrescarGratisCaducados`,
// que recorre todos los gratis de la base y tocaría las filas de otros tests.
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué este fichero vive en `supabase/tests/`.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { leerUsoGratis, refrescarUsoGratis } from '../../lib/billing/uso-gratis-servidor.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

test('dos refrescos a la vez del mismo estudio: mide uno, y la lectura queda al día', async () => {
  const p = await crearStudioConPropietaria(admin);
  const ahora = new Date();
  try {
    const { error } = await admin.from('studios').update({ subscription_status: 'gratis' }).eq('id', p.studioId);
    assert.ok(!error, error?.message);
    const hechos = await Promise.all([
      refrescarUsoGratis(admin, p.studioId, p.authUserId, ahora),
      refrescarUsoGratis(admin, p.studioId, p.authUserId, ahora),
    ]);
    assert.equal(hechos.filter(Boolean).length, 1);
    const lectura = await leerUsoGratis(admin, p.studioId, p.authUserId, ahora);
    assert.equal(lectura.caducado, false);
    assert.equal(lectura.excedidoDesde, null);
  } finally {
    await admin.from('uso_plan_gratis').delete().eq('studio_id', p.studioId);
    await limpiarFixtures(admin, [p]);
  }
});
