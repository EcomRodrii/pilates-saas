// Lo que el panel manda al crear una tarifa, contra una base real y como la propietaria (con su RLS). Un `null`
// explícito en una columna NOT NULL no toma el default: así se perdían las altas de bono y de clase suelta, y un E2E
// con la base simulada no puede verlo. Datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { formularioAPlan, planVacio, type FormularioPlan } from '../../lib/planes/formulario.ts';
import { planTarifaToDb } from '../../lib/supabase-data.ts';
import type { PlanTarifa } from '../../lib/types.ts';

const admin = clienteAdminLocal();

const CASOS: { nombre: string; formulario: Partial<FormularioPlan> }[] = [
  { nombre: 'bono', formulario: { tipo: 'BONO', sesiones: '10', validezDias: '90' } },
  { nombre: 'clase suelta', formulario: { tipo: 'PUNTUAL', sesiones: '1' } },
  { nombre: 'cuota sin límite', formulario: { tipo: 'MENSUAL' } },
  { nombre: 'cuota con máximo al mes y a la semana', formulario: { tipo: 'MENSUAL', limiteMensual: '8', limiteSemanal: '2' } },
];

test('crear cada tipo de tarifa desde el formulario guarda lo que se ve', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    for (const [i, caso] of CASOS.entries()) {
      const plan = {
        ...formularioAPlan({ ...planVacio(), nombre: caso.nombre, precio: '60', ...caso.formulario }),
        id: `plan-alta-${studio.studioId}-${i}`,
        studioId: studio.studioId,
      } as PlanTarifa;
      const { data, error } = await studio.comoPropietaria.from('planes_tarifa')
        .insert(planTarifaToDb(plan))
        .select('tipo, limite_mensual, limite_semanal, controla_capacidad, es_prueba')
        .single();
      assert.ok(!error, `${caso.nombre}: ${error?.message}`);
      assert.deepEqual(data, {
        tipo: plan.tipo,
        limite_mensual: plan.limiteMensual ?? null,
        limite_semanal: plan.limiteSemanal ?? null,
        controla_capacidad: false,
        es_prueba: false,
      }, caso.nombre);
    }
  } finally {
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
});
