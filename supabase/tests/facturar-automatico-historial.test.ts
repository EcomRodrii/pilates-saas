// Historial de «Facturar automáticamente» (migración facturar_automatico_historial),
// contra una base de datos real: lo anota la base, solo en los cambios de verdad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const COLUMNAS = 'facturar_automatico_historial_desde, facturar_automatico_historial';

async function leer(studioId: string) {
  const { data, error } = await admin.from('studios').select(COLUMNAS).eq('id', studioId).single();
  assert.equal(error, null, error?.message);
  return data as { facturar_automatico_historial_desde: string; facturar_automatico_historial: { activo: boolean; en: string }[] };
}

async function poner(studioId: string, activo: boolean) {
  const { error } = await admin.from('studios').update({ facturar_automatico: activo }).eq('id', studioId);
  assert.equal(error, null, error?.message);
}

test('anota cada cambio real en orden y no los que dejan el valor igual', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const alta = await leer(studio.studioId);
    assert.ok(alta.facturar_automatico_historial_desde);
    assert.deepEqual(alta.facturar_automatico_historial, []);

    await poner(studio.studioId, true); // ya estaba encendido
    await poner(studio.studioId, false);
    await poner(studio.studioId, true);
    await poner(studio.studioId, false);

    const { facturar_automatico_historial: cambios } = await leer(studio.studioId);
    assert.deepEqual(cambios.map(c => c.activo), [false, true, false]);
    assert.ok(cambios.every((c, i) => i === 0 || Date.parse(c.en) >= Date.parse(cambios[i - 1].en)));
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});

test('la propietaria no puede reescribir el historial desde el navegador', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const { error } = await studio.comoPropietaria.from('studios')
      .update({ facturar_automatico_historial: [] }).eq('id', studio.studioId);
    assert.ok(error, 'el navegador escribió el historial');
    assert.match(error.message, /permission denied/);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
