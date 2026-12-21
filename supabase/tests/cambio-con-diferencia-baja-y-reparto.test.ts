// `cambiar_cuota_con_diferencia` (migr 20261220150000): hereda la baja con preaviso y rechaza las cuotas con
// sesiones repartidas (su saldo se reiniciaría). Datos ficticios.
// Se llama con `admin` (service_role), como la ruta /api/suscripciones/cambiar-con-diferencia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-cdbaja-${process.pid}-${Date.now()}-${++n}`;
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

async function cambiarConBaja(baja: { baja_al_vencer: boolean; baja_efectiva_en: string | null }, reparto: unknown = null) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const origen = id('plan-origen');
    const destino = id('plan-destino');
    const { error: ep } = await admin.from('planes_tarifa').insert([
      { id: origen, studio_id: studio.studioId, nombre: 'Esencial', precio: 49, tipo: 'MENSUAL', activo: true, reparto_sesiones: reparto },
      { id: destino, studio_id: studio.studioId, nombre: 'Premium', precio: 69, tipo: 'MENSUAL', activo: true },
    ]);
    assert.ok(!ep, ep?.message);
    const socio = await crearSocia(admin, studio.studioId);
    const actual = id('sus-actual');
    const solicitada = new Date().toISOString();
    const { error } = await admin.from('suscripciones').insert({
      id: actual, studio_id: studio.studioId, socio_id: socio, plan_id: origen, estado: 'ACTIVA',
      fecha_inicio: dia(-10), fecha_fin: dia(20), ...baja, baja_solicitada_en: solicitada,
    });
    assert.ok(!error, error?.message);
    const r = await admin.rpc('cambiar_cuota_con_diferencia', {
      p_studio_id: studio.studioId, p_socio_id: socio, p_sus_actual_id: actual, p_plan_nuevo_id: destino,
      p_importe: 13.33, p_concepto: 'Cambio de cuota', p_hoy: dia(0), p_fecha_fin_esperada: dia(20),
    });
    if (reparto) return { error: r.error, nueva: null, solicitada };
    assert.ok(!r.error, r.error?.message);
    const { data: nueva } = await admin.from('suscripciones')
      .select('baja_al_vencer, baja_efectiva_en, baja_solicitada_en, fecha_fin').eq('id', `sus-camb-${actual}`).single();
    return { error: null, nueva, solicitada };
  } finally {
    await admin.from('recibos').delete().eq('studio_id', studio.studioId);
    await admin.from('suscripciones').delete().eq('studio_id', studio.studioId);
    await admin.from('planes_tarifa').delete().eq('studio_id', studio.studioId);
    await admin.from('socios').delete().eq('studio_id', studio.studioId);
    await limpiarFixtures(admin, [studio]);
  }
}

test('baja FUERA de plazo: la cuota nueva conserva la fecha efectiva (no se renueva para siempre)', async () => {
  const { nueva, solicitada } = await cambiarConBaja({ baja_al_vencer: false, baja_efectiva_en: dia(50) });
  assert.equal(nueva?.baja_al_vencer, false);
  assert.equal(nueva?.baja_efectiva_en, dia(50));
  assert.equal(new Date(nueva?.baja_solicitada_en as string).getTime(), new Date(solicitada).getTime());
});

test('baja en plazo: conserva la baja al vencer y su fecha', async () => {
  const { nueva } = await cambiarConBaja({ baja_al_vencer: true, baja_efectiva_en: dia(20) });
  assert.equal(nueva?.baja_al_vencer, true);
  assert.equal(nueva?.baja_efectiva_en, dia(20));
  assert.equal(nueva?.fecha_fin, dia(20));
});

test('sin baja: nada cambia', async () => {
  const { nueva } = await cambiarConBaja({ baja_al_vencer: false, baja_efectiva_en: null });
  assert.equal(nueva?.baja_al_vencer, false);
  assert.equal(nueva?.baja_efectiva_en, null);
});

test('cuota con sesiones repartidas: se rechaza y no se crea nada', async () => {
  const reparto = [{ id: 'g1', sesiones: 4, tipos: ['tipo-ficticio-reformer'] }];
  const r = await cambiarConBaja({ baja_al_vencer: false, baja_efectiva_en: null }, reparto);
  assert.match(r.error?.message ?? '', /cuota con sesiones repartidas/);
});
