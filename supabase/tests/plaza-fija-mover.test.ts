// Cambiar la clase fija de una clienta de un horario a otro desde el panel (`guardarPlazaFijaStaff` con `plazaId`),
// contra una base de datos real: suelta lo del horario viejo, reserva el nuevo sin pasar del aforo y no duplica
// reservas, bonos ni recuperaciones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { guardarPlazaFijaStaff } from '../../lib/db/supabase-data-admin.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-pfmover-${process.pid}-${Date.now()}-${n++}`;
const DIA = 86_400_000;

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

test('cambiar de horario: suelta el viejo, reserva el nuevo dentro del aforo y repetirlo no duplica nada', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  try {
    const [tipo, sala, plan, planBono, bono] = ['tc', 'sala', 'plan', 'planb', 'bono'].map(id);
    await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    const socio = await crearSocia(admin, s);
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Cuota', tipo: 'MENSUAL', precio: 60 });
    await meter('planes_tarifa', { id: planBono, studio_id: s, nombre: 'Bono', tipo: 'BONO', sesiones: 10, precio: 90 });
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoyEnEstudio() });
    await meter('suscripciones', { id: bono, studio_id: s, socio_id: socio, plan_id: planBono, estado: 'ACTIVA', fecha_inicio: hoyEnEstudio(), sesiones_restantes: 10 });

    // Tres semanas de dos horarios, lejos del plazo de cancelación. 11:00 UTC no cambia de día en Madrid.
    const base = Math.floor(Date.now() / DIA) * DIA + 11 * 3_600_000;
    const horario = async (primerDia: number, aforo: number) => {
      const ids: string[] = [];
      for (let semana = 0; semana < 3; semana++) {
        const inicio = new Date(base + (primerDia + semana * 7) * DIA);
        const ses = id('ses');
        ids.push(ses);
        await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: aforo,
          inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
      }
      return ids;
    };
    const origen = await horario(14, 10);
    const destino = await horario(16, 1);
    // La primera del destino ya está llena.
    const otra = await crearSocia(admin, s);
    await meter('reservas', { id: id('res'), studio_id: s, sesion_id: destino[0], socio_id: otra, estado: 'CONFIRMADA' });

    const datos = { socioId: socio, spotId: null, vigenciaDesde: hoyEnEstudio(), vigenciaHasta: null, confirmarLimite: false };
    const alta = await guardarPlazaFijaStaff(admin, { studioId: s, datos: { ...datos, sesionId: origen[0] } });
    assert.ok(alta.ok, JSON.stringify(alta));

    const confirmadas = async () => {
      const { data, error } = await admin.from('reservas').select('sesion_id').eq('studio_id', s).eq('socio_id', socio).eq('estado', 'CONFIRMADA');
      assert.ok(!error, error?.message);
      return (data ?? []).map(r => r.sesion_id as string).sort();
    };
    assert.deepEqual(await confirmadas(), [...origen].sort());

    const mover = () => guardarPlazaFijaStaff(admin, { studioId: s, plazaId: alta.plaza.id, datos: { ...datos, sesionId: destino[0] } });
    const cambio = await mover();
    assert.ok(cambio.ok, JSON.stringify(cambio));
    assert.equal(cambio.canceladas?.length, 3);
    // Repetir el guardado (doble clic, reintento) deja exactamente lo mismo.
    const repetido = await mover();
    assert.ok(repetido.ok, JSON.stringify(repetido));

    assert.deepEqual(await confirmadas(), [destino[1], destino[2]].sort());
    const { data: activas } = await admin.from('reservas').select('sesion_id').eq('studio_id', s).eq('socio_id', socio).neq('estado', 'CANCELADA');
    assert.equal(new Set((activas ?? []).map(r => r.sesion_id)).size, (activas ?? []).length, 'una reserva viva por clase');
    for (const ses of destino) {
      const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', ses).eq('estado', 'CONFIRMADA');
      assert.ok((count ?? 0) <= 1, 'no pasa del aforo');
    }
    const { data: plazas } = await admin.from('plazas_fijas').select('id').eq('studio_id', s).eq('socio_id', socio);
    assert.deepEqual((plazas ?? []).map(p => p.id), [alta.plaza.id], 'se mueve la misma plaza, no nace otra');
    const { count: recuperaciones } = await admin.from('recuperaciones').select('id', { count: 'exact', head: true }).eq('studio_id', s).eq('socio_id', socio);
    assert.equal(recuperaciones, 0);
    const { data: saldo } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', bono).single();
    assert.equal(saldo?.sesiones_restantes, 10);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
