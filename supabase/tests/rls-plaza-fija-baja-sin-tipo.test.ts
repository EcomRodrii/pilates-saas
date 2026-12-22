// Salir de un grupo, pausarlo o cambiarlo no cancela reservas que no creó la clase fija, tenga o no tipo (BD efímera, datos ficticios).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, crearSocia } from '../../lib/db/rls-test-helpers.ts';
import { retirarReservasDePlaza } from '../../lib/db/plazas-fijas-retirada-servidor.ts';
import { PREFIJO_RESERVA_PLAZA_FIJA } from '../../lib/reservas/plaza-fija-id.ts';

const admin = clienteAdminLocal();

// `deLaFija`: cuáles de las dos reservas creó el motor (`res-pf-`); el resto son sueltas. `falla`: tabla cuya lectura falla.
for (const [nombre, segundaActividad, deLaFija, canceladas, sinAtribuir, falla, conTipo, pausa] of [
  ['con dos actividades en el hueco no se cancela ninguna reserva y se cuenta cuántas quedan', 'yoga', [true, true], 0, 2, null, false, false],
  ['con una sola actividad se cancelan las que creó la clase fija', 'reformer', [true, true], 2, 0, null, false, false],
  ['una reserva suelta de la misma actividad en ese horario queda intacta', 'reformer', [true, false], 1, 1, null, false, false],
  ['si no se pueden leer sus reservas, no se cancela nada y la retirada se dice incompleta', 'reformer', [true, true], 0, 0, 'reservas', false, false],
  ['si no se pueden leer las clases, lo mismo', 'reformer', [true, true], 0, 0, 'sesiones', false, false],
  ['en un grupo CON tipo, la suelta de la misma actividad y horario queda intacta al salir o cambiar', 'reformer', [true, false], 1, 1, null, true, false],
  ['en un grupo CON tipo, pausar unas fechas tampoco cancela la suelta', 'reformer', [true, false], 1, 1, null, true, true],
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
    const idReserva = (i: number) => `${deLaFija[i] ? PREFIJO_RESERVA_PLAZA_FIJA : 'res-'}${i}-${t}`;
    const primera = new Date(Date.now() + 8 * 86_400_000); primera.setUTCHours(10, 0, 0, 0);
    // Semanas alternas a la misma hora (las dos caen en la misma franja local salvo en la semana del cambio de hora).
    const inicios = [primera, new Date(primera.getTime() + 7 * 86_400_000)];
    const tipos = ['reformer', segundaActividad];
    for (let i = 0; i < 2; i++) {
      await meter('sesiones', { id: `s${i}-${t}`, studio_id: studioId, sala_id: `sala-${t}`, tipo_clase_id: `${tipos[i]}-${t}`, inicio: inicios[i].toISOString(), fin: new Date(inicios[i].getTime() + 3_000_000).toISOString(), aforo_maximo: 8 });
      await meter('reservas', { id: idReserva(i), studio_id: studioId, sesion_id: `s${i}-${t}`, socio_id: socio, estado: 'CONFIRMADA' });
    }
    const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(primera);
    await meter('plazas_fijas', {
      id: `pf-${t}`, studio_id: studioId, socio_id: socio, dia_semana: new Date(primera).getUTCDay(), hora_inicio: `${local}:00`,
      sala_id: `sala-${t}`, tipo_clase_id: conTipo ? `reformer-${t}` : null, vigencia_desde: new Date().toISOString().slice(0, 10), estado: 'ACTIVA',
    });

    // El mismo cliente, con la lectura de una tabla rota (las escrituras siguen).
    const roto = () => { const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'fallo' } }).then(ok) };
      for (const m of ['select', 'eq', 'in', 'gt', 'gte', 'order', 'range']) q[m] = () => q;
      return q; };
    const cliente = !falla ? admin : new Proxy(admin, {
      get: (o, k) => k === 'from' ? (tabla: string) => (tabla === falla ? roto() : o.from(tabla)) : Reflect.get(o, k).bind?.(o) ?? Reflect.get(o, k),
    });

    const plaza = {
      id: `pf-${t}`, studioId, socioId: socio, diaSemana: primera.getUTCDay(), horaInicio: `${local}:00`, salaId: `sala-${t}`,
      tipoClaseId: conTipo ? `reformer-${t}` : null, spotId: null, vigenciaDesde: new Date().toISOString().slice(0, 10), vigenciaHasta: null,
      estado: 'BAJA' as const, creadaEn: new Date().toISOString(),
    };
    const r = await retirarReservasDePlaza(cliente, studioId, plaza, {
      ventanas: async () => () => 0,
      // La cancelación real promociona y avisa; aquí basta con que escriba el estado en la base.
      cancelar: async (id) => (await admin.from('reservas').update({ estado: 'CANCELADA', cancelada_motivo: 'plaza_fija_retirada' }).eq('id', id)).error?.message ?? null,
      error: () => {},
    }, pausa ? { desde: new Date().toISOString().slice(0, 10), hasta: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10) } : undefined);
    assert.equal(r.canceladas.length, canceladas);
    assert.equal(r.sinAtribuir ?? 0, sinAtribuir);
    assert.equal(!!r.sinComprobar, !!falla);
    const { data } = await admin.from('reservas').select('estado').eq('studio_id', studioId).eq('socio_id', socio);
    assert.equal(data?.filter((x) => x.estado === 'CONFIRMADA').length, 2 - canceladas);
    if (!deLaFija[1]) {
      const { data: suelta } = await admin.from('reservas').select('estado, cancelada_motivo').eq('id', idReserva(1)).single();
      assert.deepEqual(suelta, { estado: 'CONFIRMADA', cancelada_motivo: null });
    }
  });
}
