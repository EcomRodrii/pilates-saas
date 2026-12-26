// El filtro `config->>desconectadoMeta` de `registrarSaludIntegracion` contra PostgREST de verdad: el falso de los tests
// unitarios no demuestra que la base lo entienda así.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registrarSaludIntegracion } from '../../lib/integraciones/registrar-salud.ts';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

test('un envío rezagado no tapa una desconexión; una conexión válida (también las anteriores) sí anota su éxito', async () => {
  const valida = await crearStudioConPropietaria(admin);
  const cortada = await crearStudioConPropietaria(admin);
  try {
    const { error } = await admin.from('integraciones').insert([
      { id: `intg-wa-${valida.studioId}`, studio_id: valida.studioId, tipo: 'WHATSAPP', activo: true, config: { wabaId: '1' } },
      { id: `intg-wa-${cortada.studioId}`, studio_id: cortada.studioId, tipo: 'WHATSAPP', activo: true, config: { wabaId: '1', desconectadoMeta: 'ACCOUNT_DISCONNECTED' } },
    ]);
    assert.ok(!error, error?.message);
    const ahora = '2026-12-26T10:00:00+00:00';
    for (const s of [valida, cortada]) await registrarSaludIntegracion(admin, s.studioId, 'WHATSAPP', { ok: true }, ahora);
    const ok = async (studioId: string) => (await admin.from('integraciones').select('ultimo_ok_en').eq('studio_id', studioId).eq('tipo', 'WHATSAPP').single()).data?.ultimo_ok_en;
    assert.equal(await ok(valida.studioId), ahora);
    assert.equal(await ok(cortada.studioId), null);
  } finally {
    await limpiarFixtures(admin, [valida, cortada]);
  }
});
