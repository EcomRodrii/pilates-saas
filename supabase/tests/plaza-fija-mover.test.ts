// Cambiar la clase fija de una clienta de un horario a otro desde el panel (`guardarPlazaFijaStaff` con `plazaId`),
// contra una base de datos real: suelta lo del horario viejo, reserva el nuevo sin pasar del aforo y no duplica
// reservas, bonos ni recuperaciones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { guardarPlazaFijaStaff } from '../../lib/db/supabase-data-admin.ts';
import { hoyEnEstudio, instanteEnEstudio, masDias } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-pfmover-${process.pid}-${Date.now()}-${n++}`;

// Misma hora de Madrid cada semana: el motor casa por hora local, y sumando 24 h en UTC un cambio de hora la mueve.
const aMediodia = (dias: number) => new Date(instanteEnEstudio(masDias(hoyEnEstudio(), dias), '12:00')!);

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

    // Tres semanas de dos horarios, lejos del plazo de cancelación.
    const horario = async (primerDia: number, aforo: number) => {
      const ids: string[] = [];
      for (let semana = 0; semana < 3; semana++) {
        const inicio = aMediodia(primerDia + semana * 7);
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

// Soporte, 1-ene-2027: una plaza pedida «1 mes» deja de reservar al llegar su fecha. Se arregla desde el panel quitando
// esa fecha; hacerlo no puede duplicar lo que el estudio haya apuntado a mano, ni resucitar cancelaciones, ni pasar del aforo.
test('quitar la fecha de fin: reserva lo que faltaba sin duplicar, sin resucitar cancelaciones y sin tocar otro estudio', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const ajeno = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  try {
    const [tipo, sala, plan] = ['tc', 'sala', 'plan'].map(id);
    await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    const socio = await crearSocia(admin, s);
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Cuota', tipo: 'MENSUAL', precio: 60 });
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: hoyEnEstudio() });

    // Cinco semanas de la misma franja; la cuarta tiene una sola plaza y es de otra persona.
    const clases: string[] = [];
    for (let semana = 0; semana < 5; semana++) {
      const inicio = aMediodia(14 + semana * 7);
      const ses = id('ses');
      clases.push(ses);
      await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: semana === 3 ? 1 : 10,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    }
    const otra = await crearSocia(admin, s);
    await meter('reservas', { id: id('res'), studio_id: s, sesion_id: clases[3], socio_id: otra, estado: 'CONFIRMADA' });

    const finCorto = masDias(hoyEnEstudio(), 14);
    const datos = { socioId: socio, sesionId: clases[0], spotId: null, vigenciaDesde: hoyEnEstudio(), confirmarLimite: false };
    const alta = await guardarPlazaFijaStaff(admin, { studioId: s, datos: { ...datos, vigenciaHasta: finCorto } });
    assert.ok(alta.ok, JSON.stringify(alta));

    const vivas = async () => {
      const { data, error } = await admin.from('reservas').select('sesion_id, estado').eq('studio_id', s).eq('socio_id', socio).neq('estado', 'CANCELADA');
      assert.ok(!error, error?.message);
      return (data ?? []) as { sesion_id: string; estado: string }[];
    };
    const confirmadas = async () => (await vivas()).filter(r => r.estado === 'CONFIRMADA').map(r => r.sesion_id).sort();
    // El fallo tal cual: pasada la fecha, ninguna semana más.
    assert.deepEqual(await confirmadas(), [clases[0]]);

    await meter('reservas', { id: id('res'), studio_id: s, sesion_id: clases[1], socio_id: socio, estado: 'CONFIRMADA' });
    await meter('reservas', { id: id('res'), studio_id: s, sesion_id: clases[2], socio_id: socio, estado: 'CANCELADA' });

    // Otro estudio no puede ampliar una plaza que no es suya.
    const deFuera = await guardarPlazaFijaStaff(admin, { studioId: ajeno.studioId, plazaId: alta.plaza.id, datos: { ...datos, vigenciaHasta: null } });
    assert.equal(deFuera.ok, false);

    const ampliar = () => guardarPlazaFijaStaff(admin, { studioId: s, plazaId: alta.plaza.id, datos: { ...datos, vigenciaHasta: null } });
    const ampliada = await ampliar();
    assert.ok(ampliada.ok, JSON.stringify(ampliada));
    const repetida = await ampliar();
    assert.ok(repetida.ok, JSON.stringify(repetida));

    assert.deepEqual(await confirmadas(), [clases[0], clases[1], clases[4]].sort());
    const todas = await vivas();
    assert.equal(new Set(todas.map(r => r.sesion_id)).size, todas.length, 'una reserva viva por clase');
    const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', clases[3]).eq('estado', 'CONFIRMADA');
    assert.equal(count, 1, 'no pasa del aforo');
    const { data: plazas } = await admin.from('plazas_fijas').select('id, vigencia_hasta').eq('studio_id', s).eq('socio_id', socio);
    assert.deepEqual(plazas, [{ id: alta.plaza.id, vigencia_hasta: null }]);
  } finally {
    await limpiarFixtures(admin, [studio, ajeno]);
  }
});
