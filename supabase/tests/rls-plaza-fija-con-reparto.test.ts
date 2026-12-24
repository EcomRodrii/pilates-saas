// Clase fija con cuota repartida por actividad (migración 20261224100000). Contra una base de datos real.
// Enero de 2028 tiene cinco lunes: 3, 10, 17, 24 y 31. A las 12:00 UTC son las 13:00 en Madrid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-pfreparto-${process.pid}-${Date.now()}-${n++}`;
const LUNES = [3, 10, 17, 24, 31].map(d => new Date(Date.UTC(2028, 0, d, 12)));

async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

async function escenario(encendido: boolean, aforo: number, prueba: (c: { reservadas: () => Promise<number[]>; bono: () => Promise<number>; cancelar: (i: number) => Promise<void>; materializar: () => Promise<void>; bajaASoltar: (ultimoDia: string) => Promise<number> }) => Promise<void>,
  llena: number[] = []) {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  try {
    const [tipo, sala, plan, planBono, bonoId, pf] = ['tc', 'sala', 'plan', 'planb', 'bono', 'pf'].map(id);
    await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    const socio = await crearSocia(admin, s);
    await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: encendido,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipo] }] });
    await meter('planes_tarifa', { id: planBono, studio_id: s, nombre: 'Bono', tipo: 'BONO', sesiones: 10, precio: 90 });
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    await meter('suscripciones', { id: bonoId, studio_id: s, socio_id: socio, plan_id: planBono, estado: 'ACTIVA', fecha_inicio: '2028-01-01', sesiones_restantes: 10 });
    const sesiones: string[] = [];
    for (const inicio of LUNES) {
      const ses = id('ses');
      sesiones.push(ses);
      await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: aforo,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    }
    for (const i of llena) {
      const otra = await crearSocia(admin, s);
      await meter('reservas', { id: id('res'), studio_id: s, sesion_id: sesiones[i], socio_id: otra, estado: 'CONFIRMADA' });
    }
    await meter('plazas_fijas', { id: pf, studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: tipo, dia_semana: 1, hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
    const materializar = async () => {
      const { error } = await admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: pf });
      assert.ok(!error, error?.message);
    };
    await materializar();
    await materializar(); // la segunda pasada no duplica ni falla
    await prueba({
      materializar,
      // Baja pedida después de crear las fechas: cuántas quedan por soltar según la política del estudio.
      bajaASoltar: async ultimoDia => {
        const politica = await admin.from('studios').update({ plaza_fija_sin_cuota: 'LIBERAR' }).eq('id', s);
        assert.ok(!politica.error, politica.error?.message);
        const baja = await admin.from('suscripciones').update({ baja_al_vencer: true, fecha_fin: ultimoDia }).eq('studio_id', s).eq('plan_id', plan);
        assert.ok(!baja.error, baja.error?.message);
        const { data, error } = await admin.rpc('reservas_plaza_fija_sin_cuota', { p_studio_id: s, p_socio_id: socio });
        assert.ok(!error, error?.message);
        return (data ?? []).length;
      },
      cancelar: async i => {
        const { data } = await admin.from('reservas').select('id').eq('studio_id', s).eq('socio_id', socio).eq('sesion_id', sesiones[i]).single();
        const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: s, p_reserva_id: data!.id, p_socio_id: socio, p_omitir_penalizacion: false });
        assert.ok(!error, error?.message);
      },
      reservadas: async () => {
        const { data } = await admin.from('reservas').select('sesion_id').eq('studio_id', s).eq('socio_id', socio).eq('estado', 'CONFIRMADA');
        return (data ?? []).map(r => sesiones.indexOf(r.sesion_id as string)).sort();
      },
      bono: async () => (await admin.from('suscripciones').select('sesiones_restantes').eq('id', bonoId).single()).data!.sesiones_restantes as number,
    });
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

test('apagado: no reserva ninguna fecha', async () => {
  await escenario(false, 10, async c => assert.deepEqual(await c.reservadas(), []));
});

test('encendido: las dos primeras fechas gastan la bolsa, el resto queda sin reservar y el bono no se toca', async () => {
  await escenario(true, 10, async c => {
    assert.deepEqual(await c.reservadas(), [0, 1]);
    assert.equal(await c.bono(), 10);
  });
});

test('cancelar a tiempo devuelve la clase a la bolsa y la gasta la siguiente fecha, sin reservar otra vez la cancelada', async () => {
  await escenario(true, 10, async c => {
    await c.cancelar(0);
    await c.materializar();
    assert.deepEqual(await c.reservadas(), [1, 2]);
    assert.equal(await c.bono(), 10);
  });
});

test('con la primera clase llena, la bolsa va a las dos siguientes', async () => {
  await escenario(true, 1, async c => assert.deepEqual(await c.reservadas(), [1, 2]), [0]);
});

test('baja pedida después: la fecha posterior al último día queda para soltar y la anterior no', async () => {
  await escenario(true, 10, async c => assert.equal(await c.bajaASoltar('2028-01-07'), 1));
});

// Varias clientas y fechas a mano: reparto entre clientas, cupo, baja efectiva, cambio de mes, espera y concurrencia.
async function montar(aforo: number, sesionesBolsa: number) {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  const [tipo, sala, plan] = ['tc', 'sala', 'plan'].map(id);
  await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
  await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
  await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: true,
    reparto_sesiones: [{ id: 'g1', sesiones: sesionesBolsa, tipos: [tipo] }] });
  const sesiones: string[] = [];
  const sesion = async (inicio: Date) => {
    const ses = id('ses');
    sesiones.push(ses);
    await meter('sesiones', { id: ses, studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: aforo,
      inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    return ses;
  };
  const clienta = async () => {
    const socio = await crearSocia(admin, s);
    const sus = id('sus');
    await meter('suscripciones', { id: sus, studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    return { socio, sus };
  };
  const plazaFija = async (socio: string) => {
    const pf = id('pf');
    await meter('plazas_fijas', { id: pf, studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: tipo, dia_semana: 1,
      hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
    return pf;
  };
  const materializar = async () => {
    // Todas las plazas a la vez, como la pasada de cada noche, pero solo sobre las clases de este estudio.
    const { error } = await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: 3000, p_plaza_id: null, p_sesion_ids: sesiones });
    assert.ok(!error, error?.message);
  };
  const reservasDe = async (socio: string) => {
    const { data } = await admin.from('reservas').select('sesion_id').eq('studio_id', s).eq('socio_id', socio).eq('estado', 'CONFIRMADA');
    return (data ?? []).map(r => r.sesion_id as string);
  };
  return { studio, s, tipo, sala, sesion, clienta, plazaFija, materializar, reservasDe, fin: () => limpiarFixtures(admin, [studio]) };
}

test('sin saldo no ocupa el turno: la clase de un sitio se la queda la siguiente clienta con clase fija', async () => {
  const c = await montar(1, 1);
  try {
    const primera = await c.sesion(LUNES[0]);
    const segunda = await c.sesion(LUNES[1]);
    const a = await c.clienta();
    const b = await c.clienta();
    await c.plazaFija(a.socio);
    await c.materializar(); // A gasta su única sesión en la primera fecha
    await c.plazaFija(b.socio);
    await c.materializar();
    assert.deepEqual(await c.reservasDe(a.socio), [primera]);
    assert.deepEqual(await c.reservasDe(b.socio), [segunda]);
  } finally { await c.fin(); }
});

test('cada mes tiene su bolsa', async () => {
  const c = await montar(10, 1);
  try {
    const enero = await c.sesion(LUNES[4]);
    const febrero = await c.sesion(new Date(Date.UTC(2028, 1, 7, 12)));
    await c.sesion(new Date(Date.UTC(2028, 1, 14, 12)));
    const a = await c.clienta();
    await c.plazaFija(a.socio);
    await c.materializar();
    assert.deepEqual((await c.reservasDe(a.socio)).sort(), [enero, febrero].sort());
  } finally { await c.fin(); }
});

test('el saldo por fecha de la vista previa dice lo que queda en cada periodo', async () => {
  const c = await montar(10, 2);
  try {
    await c.sesion(LUNES[0]);
    const a = await c.clienta();
    await c.plazaFija(a.socio);
    await c.materializar();
    const { data, error } = await admin.rpc('plaza_fija_saldo_fechas', { p_studio_id: c.s, p_socio_id: a.socio, p_tipo_clase_id: c.tipo,
      p_inicios: [LUNES[1].toISOString(), new Date(Date.UTC(2028, 1, 7, 12)).toISOString()] });
    assert.ok(!error, error?.message);
    assert.deepEqual((data as { libres: number }[]).map(f => f.libres), [1, 2]);
  } finally { await c.fin(); }
});

test('la baja efectiva termina la clase fija y libera el cupo; revocada antes, no toca nada', async () => {
  const c = await montar(10, 4);
  try {
    await c.sesion(LUNES[0]);
    const a = await c.clienta();
    const pf = await c.plazaFija(a.socio);
    const hasta = async () => (await admin.from('plazas_fijas').select('vigencia_hasta').eq('id', pf).single()).data!.vigencia_hasta;
    const cambiar = async (cambios: Record<string, unknown>) => {
      const { error } = await admin.from('suscripciones').update(cambios).eq('id', a.sus);
      assert.ok(!error, error?.message);
    };
    await cambiar({ baja_al_vencer: true, fecha_fin: '2028-01-20' });
    await cambiar({ baja_al_vencer: false });
    assert.equal(await hasta(), null);
    await cambiar({ baja_al_vencer: true });
    await cambiar({ estado: 'CANCELADA' });
    assert.equal(await hasta(), '2028-01-20');
  } finally { await c.fin(); }
});

test('cancelar con gente en espera da el sitio a la lista de espera, no a la clase fija', async () => {
  const c = await montar(1, 4);
  try {
    const ses = await c.sesion(LUNES[0]);
    const primera = await c.clienta();
    const espera = await c.clienta();
    const fija = await c.clienta();
    await meter('reservas', { id: id('res'), studio_id: c.s, sesion_id: ses, socio_id: primera.socio, estado: 'CONFIRMADA' });
    await meter('reservas', { id: id('res'), studio_id: c.s, sesion_id: ses, socio_id: espera.socio, estado: 'LISTA_ESPERA', posicion_espera: 1 });
    await c.plazaFija(fija.socio);
    await c.materializar();
    const { data } = await admin.from('reservas').select('id').eq('studio_id', c.s).eq('socio_id', primera.socio).single();
    const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: c.s, p_reserva_id: data!.id, p_socio_id: primera.socio, p_omitir_penalizacion: true });
    assert.ok(!error, error?.message);
    await c.materializar();
    assert.deepEqual(await c.reservasDe(espera.socio), [ses]);
    assert.deepEqual(await c.reservasDe(fija.socio), []);
  } finally { await c.fin(); }
});

test('materializar a la vez que ella reserva no pasa de la bolsa', async () => {
  const c = await montar(10, 2);
  try {
    const sesiones: string[] = [];
    for (const l of LUNES) sesiones.push(await c.sesion(l));
    const a = await c.clienta();
    await c.plazaFija(a.socio);
    const reservar = (ses: string) => admin.rpc('reservar_plaza', { p_studio_id: c.s, p_sesion_id: ses, p_socio_id: a.socio, p_reserva_id: id('res'), p_spot_id: null });
    await Promise.all([c.materializar(), reservar(sesiones[3]), c.materializar(), reservar(sesiones[4])]);
    assert.equal((await c.reservasDe(a.socio)).length, 2);
  } finally { await c.fin(); }
});

test('cambiar de plan con la baja programada no termina la clase fija', async () => {
  const c = await montar(10, 4);
  try {
    const a = await c.clienta();
    const pf = await c.plazaFija(a.socio);
    const libre = id('plan');
    await meter('planes_tarifa', { id: libre, studio_id: c.s, nombre: 'Libre', tipo: 'MENSUAL', precio: 80 });
    const baja = await admin.from('suscripciones').update({ baja_al_vencer: true, fecha_fin: '2028-01-20' }).eq('id', a.sus);
    assert.ok(!baja.error, baja.error?.message);
    // La misma RPC que usa el panel: cancela la antigua y da de alta la nueva en una transacción.
    const nueva = id('sus');
    const { error } = await admin.rpc('asignar_plan_completo', {
      p_studio_id: c.s, p_socio_id: a.socio, p_recibo_cuota: null, p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: id('rec'), p_cancelar: [a.sus],
      p_suscripcion: { id: nueva, studio_id: c.s, socio_id: a.socio, plan_id: libre, estado: 'ACTIVA', fecha_inicio: '2028-01-01',
        fecha_fin: null, sesiones_restantes: null, es_cortesia: false, baja_al_vencer: false },
      p_auditoria: { studio_id: c.s, actor_uid: c.studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones',
        fila_id: nueva, operacion: 'INSERT', socio_id: a.socio, cambios: null, contexto: { accion: 'PLAN_ASIGNADO' }, antes: null, despues: null, motivo: null },
    });
    assert.ok(!error, error?.message);
    const { data } = await admin.from('plazas_fijas').select('estado, vigencia_hasta').eq('id', pf).single();
    assert.deepEqual(data, { estado: 'ACTIVA', vigencia_hasta: null });
  } finally { await c.fin(); }
});

test('una fecha sin saldo no se avisa como clase fija «sin cuota»', async () => {
  const c = await montar(10, 1);
  try {
    // Los dos primeros lunes del mes que viene, a las 13:00 de Madrid: comparten bolsa y caen dentro del horizonte.
    const hoy = new Date();
    const lunes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1, 12));
    lunes.setUTCDate(1 + (8 - lunes.getUTCDay()) % 7);
    await c.sesion(lunes);
    await c.sesion(new Date(lunes.getTime() + 7 * 86_400_000));
    const a = await c.clienta();
    await admin.from('suscripciones').update({ fecha_inicio: '2026-01-01' }).eq('id', a.sus);
    const pf = await c.plazaFija(a.socio);
    await admin.from('plazas_fijas').update({ vigencia_desde: '2026-01-01' }).eq('id', pf);
    await c.materializar();
    assert.equal((await c.reservasDe(a.socio)).length, 1, 'una de las dos fechas queda sin saldo');
    const { data, error } = await admin.rpc('plazas_fijas_sin_materializar', { p_horizonte_dias: 90 });
    assert.ok(!error, error?.message);
    assert.deepEqual((data as { studio_id: string; motivo: string }[]).filter(f => f.studio_id === c.s && f.motivo === 'sin_plan_vigente'), []);
  } finally { await c.fin(); }
});

test('«vender solo si caben»: la clase fija de quien ya cuenta como demanda no se resta además de la oferta', async () => {
  for (const [encendido] of [[true], [false]] as const) {
    const studio = await crearStudioConPropietaria(admin);
    const s = studio.studioId;
    try {
      const [tipo, sala, plan] = ['tc', 'sala', 'plan'].map(id);
      await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
      await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
      const socio = await crearSocia(admin, s);
      await meter('planes_tarifa', { id: plan, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: encendido,
        reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipo] }] });
      await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-01', fecha_fin: '2028-01-31' });
      await meter('sesiones', { id: id('ses'), studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: 10,
        inicio: LUNES[0].toISOString(), fin: new Date(LUNES[0].getTime() + 50 * 60_000).toISOString() });
      await meter('plazas_fijas', { id: id('pf'), studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: tipo, dia_semana: 1,
        hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
      const { data, error } = await admin.rpc('capacidad_sesiones', { p_studio_id: s, p_desde: '2028-01-01', p_hasta: '2028-01-31' });
      assert.ok(!error, error?.message);
      assert.deepEqual((data as { fijas: number }[]).map(f => f.fijas), [0]);
    } finally {
      await limpiarFixtures(admin, [studio]);
    }
  }
});

// Enero de 2028: lunes 3, miércoles 5, jueves 6 y los siguientes. Dos actividades, cada una con su bolsa.
test('reservar una clase fija reparte la bolsa por fecha entre todas las de la clienta, sin mezclar actividades ni repetir', async () => {
  const c = await montar(10, 2);
  try {
    const [tipo2, plan] = ['tc', 'plan'].map(id);
    await meter('tipos_clase', { id: tipo2, studio_id: c.s, nombre: 'Barre' });
    await meter('planes_tarifa', { id: plan, studio_id: c.s, nombre: 'Dos grupos', tipo: 'MENSUAL', precio: 90, plaza_fija_con_reparto: true,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [c.tipo] }, { id: 'g2', sesiones: 1, tipos: [tipo2] }] });
    const a = await c.clienta();
    const cambio = await admin.from('suscripciones').update({ plan_id: plan }).eq('id', a.sus);
    assert.ok(!cambio.error, cambio.error?.message);
    const clase = async (dia: number, tipo: string) => {
      const ses = id('ses');
      const inicio = new Date(Date.UTC(2028, 0, dia, 12));
      await meter('sesiones', { id: ses, studio_id: c.s, tipo_clase_id: tipo, sala_id: c.sala, aforo_maximo: 10,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
      return ses;
    };
    const lun3 = await clase(3, c.tipo);
    const mie5 = await clase(5, tipo2);
    const jue6 = await clase(6, c.tipo);
    await clase(10, c.tipo);
    await clase(12, tipo2);
    await clase(13, c.tipo);
    const fija = async (dia: number, tipo: string) => {
      const pf = id('pf');
      await meter('plazas_fijas', { id: pf, studio_id: c.s, socio_id: a.socio, sala_id: c.sala, tipo_clase_id: tipo, dia_semana: dia,
        hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
      return pf;
    };
    const plazas = [await fija(1, c.tipo), await fija(3, tipo2), await fija(4, c.tipo)];
    const reservar = async (pf: string) => {
      const { error } = await admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: pf });
      assert.ok(!error, error?.message);
    };
    // Primero la del jueves, que es la que antes se quedaba toda la bolsa (6 y 13).
    await reservar(plazas[2]);
    assert.deepEqual((await c.reservasDe(a.socio)).sort(), [lun3, mie5, jue6].sort());
    // A la vez, como al dar una clase fija de grupo: nada se gasta dos veces.
    await Promise.all(plazas.map(reservar));
    assert.deepEqual((await c.reservasDe(a.socio)).sort(), [lun3, mie5, jue6].sort());
  } finally { await c.fin(); }
});

test('dos clases fijas que se solapan no se reservan las dos, ni a la vez ni en la pasada de cada noche', async () => {
  const c = await montar(10, 2);
  try {
    const [tipo2, sala2, plan] = ['tc', 'sala', 'plan'].map(id);
    await meter('tipos_clase', { id: tipo2, studio_id: c.s, nombre: 'Fuerza' });
    await meter('salas', { id: sala2, studio_id: c.s, nombre: 'Sala 2', capacidad: 10 });
    await meter('planes_tarifa', { id: plan, studio_id: c.s, nombre: 'Dos grupos', tipo: 'MENSUAL', precio: 90, plaza_fija_con_reparto: true,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [c.tipo] }, { id: 'g2', sesiones: 2, tipos: [tipo2] }] });
    const a = await c.clienta();
    const cambio = await admin.from('suscripciones').update({ plan_id: plan }).eq('id', a.sus);
    assert.ok(!cambio.error, cambio.error?.message);
    const una: string[] = [];
    const otra: string[] = [];
    for (const inicio of LUNES.slice(0, 4)) {
      una.push(await c.sesion(inicio));
      const ses = id('ses');
      otra.push(ses);
      const media = new Date(inicio.getTime() + 30 * 60_000);
      await meter('sesiones', { id: ses, studio_id: c.s, tipo_clase_id: tipo2, sala_id: sala2, aforo_maximo: 10,
        inicio: media.toISOString(), fin: new Date(media.getTime() + 50 * 60_000).toISOString() });
    }
    const primera = await c.plazaFija(a.socio);
    await meter('plazas_fijas', { id: id('pf'), studio_id: c.s, socio_id: a.socio, sala_id: sala2, tipo_clase_id: tipo2, dia_semana: 1,
      hora_inicio: '13:30', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
    const esperadas = [una[0], una[1], otra[2], otra[3]].sort();
    const { error } = await admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: primera });
    assert.ok(!error, error?.message);
    assert.deepEqual((await c.reservasDe(a.socio)).sort(), esperadas);
    const pasada = await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: 3000, p_plaza_id: null, p_sesion_ids: [...una, ...otra] });
    assert.ok(!pasada.error, pasada.error?.message);
    assert.deepEqual((await c.reservasDe(a.socio)).sort(), esperadas);
  } finally { await c.fin(); }
});

test('dos guardados a la vez de una clienta con cuota normal no dejan clases solapadas', async () => {
  const c = await montar(10, 1);
  try {
    const [tipo2, sala2, plan] = ['tc', 'sala', 'plan'].map(id);
    await meter('tipos_clase', { id: tipo2, studio_id: c.s, nombre: 'Fuerza' });
    await meter('salas', { id: sala2, studio_id: c.s, nombre: 'Sala 2', capacidad: 10 });
    await meter('planes_tarifa', { id: plan, studio_id: c.s, nombre: 'Libre', tipo: 'MENSUAL', precio: 90 });
    const sesiones: { uno: string; otro: string }[] = [];
    for (const inicio of LUNES) {
      const uno = await c.sesion(inicio);
      const otro = id('ses');
      const media = new Date(inicio.getTime() + 30 * 60_000);
      await meter('sesiones', { id: otro, studio_id: c.s, tipo_clase_id: tipo2, sala_id: sala2, aforo_maximo: 10,
        inicio: media.toISOString(), fin: new Date(media.getTime() + 50 * 60_000).toISOString() });
      sesiones.push({ uno, otro });
    }
    for (let intento = 0; intento < 5; intento++) {
      const a = await c.clienta();
      const cambio = await admin.from('suscripciones').update({ plan_id: plan }).eq('id', a.sus);
      assert.ok(!cambio.error, cambio.error?.message);
      const primera = await c.plazaFija(a.socio);
      const segunda = id('pf');
      await meter('plazas_fijas', { id: segunda, studio_id: c.s, socio_id: a.socio, sala_id: sala2, tipo_clase_id: tipo2, dia_semana: 1,
        hora_inicio: '13:30', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
      const resultados = await Promise.all([primera, segunda].map(pf =>
        admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: pf })));
      for (const r of resultados) assert.ok(!r.error, r.error?.message);
      const suyas = await c.reservasDe(a.socio);
      for (const s of sesiones) assert.equal(suyas.filter(x => x === s.uno || x === s.otro).length, 1);
    }
  } finally { await c.fin(); }
});

test('entre el vencimiento y la renovación no se avisa de cuota caída; pasados unos días, sí', async () => {
  const c = await montar(10, 2);
  try {
    await c.sesion(LUNES[0]);
    const a = await c.clienta();
    await c.plazaFija(a.socio);
    const avisos = async (haceDias: number) => {
      const fin = new Date(Date.now() - haceDias * 86_400_000).toISOString().slice(0, 10);
      const cambio = await admin.from('suscripciones').update({ fecha_inicio: '2026-01-01', fecha_fin: fin }).eq('id', a.sus);
      assert.ok(!cambio.error, cambio.error?.message);
      const { data, error } = await admin.rpc('plazas_fijas_sin_materializar', { p_horizonte_dias: 3000 });
      assert.ok(!error, error?.message);
      return (data as { socio_id: string; motivo: string }[]).filter(f => f.socio_id === a.socio).map(f => f.motivo);
    };
    assert.deepEqual(await avisos(2), []);
    assert.deepEqual(await avisos(10), ['sin_plan_vigente']);
  } finally { await c.fin(); }
});
