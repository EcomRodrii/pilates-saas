// Cierre de solicitudes de derechos (migr 20261229200000): solo el servidor escribe; el personal sigue leyendo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

test('propietaria, manager, recepción e instructora no cierran por la tabla; el servidor sí', async () => {
  let estudio: StudioFixture | undefined;
  const equipo: InstructoraFixture[] = [];
  try {
    estudio = await crearStudioConPropietaria(admin);
    const socioId = await crearSocia(admin, estudio.studioId);
    const { data: solicitud, error } = await admin.from('solicitudes_derechos')
      .insert({ studio_id: estudio.studioId, socio_id: socioId, tipo: 'oposicion' }).select('id').single();
    assert.equal(error, null);
    for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) equipo.push(await crearInstructora(admin, estudio.studioId, rol));

    for (const cliente of [estudio.comoPropietaria, ...equipo.map((e) => e.comoInstructora)]) {
      const r: { error: { code?: string } | null } = await cliente.from('solicitudes_derechos').update({ estado: 'resuelta' }).eq('id', solicitud!.id).select('id');
      assert.equal(r.error?.code, '42501');
    }
    const leida = await estudio.comoPropietaria.from('solicitudes_derechos').select('estado').eq('id', solicitud!.id);
    assert.deepEqual(leida.data, [{ estado: 'pendiente' }]);

    const cierre = await admin.from('solicitudes_derechos')
      .update({ estado: 'resuelta', resuelta_en: new Date().toISOString(), resuelta_por: estudio.authUserId })
      .eq('id', solicitud!.id).eq('estado', 'pendiente').select('estado, resuelta_por');
    assert.deepEqual(cierre.data, [{ estado: 'resuelta', resuelta_por: estudio.authUserId }]);
  } finally {
    for (const e of equipo) await limpiarInstructora(admin, e);
    if (estudio) await limpiarFixtures(admin, [estudio]);
  }
});
