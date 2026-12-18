// Salir de un grupo antiguo SIN tipo de clase no puede cancelar reservas de otra actividad (BD efímera, datos ficticios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia } from '../../lib/db/rls-test-helpers.ts';
import { cambiarEstadoPlazaFijaStaff } from '../../lib/db/supabase-data-admin.ts';

const admin = clienteAdminLocal();

for (const [nombre, segundaActividad, canceladas, sinAtribuir] of [
  ['con dos actividades en el hueco no se cancela ninguna reserva y se cuenta cuántas quedan', 'yoga', 0, 2],
  ['con una sola actividad en el hueco se cancelan como siempre', 'reformer', 2, 0],
] as const) {
  test(nombre, async () => {
    const st = await crearStudioConPropietaria(admin);
    const studioId = st.studioId, t = `${segundaActividad}-${Date.now()}`;
    const meter = async (tabla: string, fila: Record<string, unknown>) => {
      const { error } = await admin.from(tabla).insert(fila);
      assert.ok(!error, `${tabla}: ${error?.message}`);
    };
    await meter('salas', { id: `sala-${t}`, studio_id: studioId, nombre: 'Sala', capacidad: 8 });
    for (const tipo of ['reformer', 'yoga']) await meter('tipos_clase', { id: `${tipo}-${t}`, studio_id: studioId, nombre: tipo });
    const socio = await crearSocia(admin, studioId);
    const primera = new Date(Date.now() + 8 * 86_400_000); primera.setUTCHours(10, 0, 0, 0);
    // Semanas alternas a la misma hora (las dos caen en la misma franja local salvo en la semana del cambio de hora).
    const inicios = [primera, new Date(primera.getTime() + 7 * 86_400_000)];
    const tipos = ['reformer', segundaActividad];
    for (let i = 0; i < 2; i++) {
      await meter('sesiones', { id: `s${i}-${t}`, studio_id: studioId, sala_id: `sala-${t}`, tipo_clase_id: `${tipos[i]}-${t}`, inicio: inicios[i].toISOString(), fin: new Date(inicios[i].getTime() + 3_000_000).toISOString(), aforo_maximo: 8 });
      await meter('reservas', { id: `r${i}-${t}`, studio_id: studioId, sesion_id: `s${i}-${t}`, socio_id: socio, estado: 'CONFIRMADA' });
    }
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(primera);
    await meter('plazas_fijas', {
      id: `pf-${t}`, studio_id: studioId, socio_id: socio, dia_semana: new Date(primera).getUTCDay(), hora_inicio: `${local}:00`,
      sala_id: `sala-${t}`, tipo_clase_id: null, vigencia_desde: new Date().toISOString().slice(0, 10), estado: 'ACTIVA',
    });

    const r = await cambiarEstadoPlazaFijaStaff(admin, { studioId, plazaId: `pf-${t}`, estado: 'BAJA' });
    assert.ok('ok' in r, JSON.stringify(r));
    assert.equal(r.canceladas.length, canceladas);
    assert.equal(r.sinAtribuir ?? 0, sinAtribuir);
    const { data } = await admin.from('reservas').select('estado').eq('studio_id', studioId).eq('socio_id', socio);
    assert.equal(data?.filter((x) => x.estado === 'CONFIRMADA').length, 2 - canceladas);
  });
}
