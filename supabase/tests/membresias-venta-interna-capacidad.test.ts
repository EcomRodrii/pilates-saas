// Venta interna de tarifas no publicadas y capacidad compartida de cuotas normales (migr. 20261226120000).
// Datos ficticios, base local. Fechas de clases calculadas desde hoy: las ventanas de alta parten de la fecha del estudio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, clienteAnonLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-vic-${process.pid}-${Date.now()}-${n++}`;
const meter = async (tabla: string, fila: Record<string, unknown>) => {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
};
// Días contados desde el de Madrid (el de las ventanas de alta), no desde el de UTC: entre las 00:00 y las 02:00 de Madrid
// son distintos y el alta de la prueba quedaba un día antes, contando un trozo de la renovación.
const dia = (mas: number) => new Date(Date.parse(`${hoyEnEstudio()}T00:00:00Z`) + mas * 86_400_000).toISOString().slice(0, 10);

// Último día del primer periodo (hoy + 1 mes − 1, como suma meses la base): el periodo coincide con la primera ventana y
// no depende de cuántos días tenga el mes. ⚠️ El alta real guarda hoy + 1 mes (`cicloInicialDe`), un día más, y por ese
// día la ventana de renovación cuenta una clase más; estas pruebas miran el aforo, no ese redondeo.
const finDelPrimerPeriodo = () => {
  const [a, m, d] = hoyEnEstudio().split('-').map(Number);
  const ultimoDelMesSiguiente = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimoDelMesSiguiente)) - 86_400_000).toISOString().slice(0, 10);
};

async function conEstudio(prueba: (s: StudioFixture) => Promise<void>) {
  const s = await crearStudioConPropietaria(admin);
  try { await prueba(s); } finally {
    for (const t of ['tarifa_altas_plazas', 'plazas_fijas', 'sesiones', 'salas']) await admin.from(t).delete().eq('studio_id', s.studioId);
    await limpiarFixtures(admin, [s]);
  }
}

const cuota = async (studioId: string, extra: Record<string, unknown>) => {
  const plan = id('plan');
  await meter('planes_tarifa', { id: plan, studio_id: studioId, nombre: 'Cuota ficticia', precio: 69, tipo: 'MENSUAL', activo: true, ...extra });
  return plan;
};

const asignar = (s: StudioFixture, socio: string, plan: string, studioId = s.studioId, sus = id('sus')) => admin.rpc('asignar_plan_completo', {
  p_studio_id: studioId, p_socio_id: socio,
  p_suscripcion: { id: sus, studio_id: studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: dia(0), fecha_fin: finDelPrimerPeriodo(), sesiones_restantes: null, es_cortesia: false, baja_al_vencer: false },
  p_recibo_cuota: { id: id('rec'), studio_id: studioId, socio_id: socio, suscripcion_id: sus, concepto: 'Cuota ficticia', importe: 69, estado: 'PENDIENTE', fecha_vencimiento: dia(0), fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0 },
  p_matricula: 'COBRAR_SI_TOCA', p_matricula_recibo_id: id('rec-m'), p_cancelar: [],
  p_auditoria: {
    studio_id: studioId, actor_uid: s.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus,
    operacion: 'INSERT', socio_id: socio, cambios: null, contexto: { accion: 'PLAN_ASIGNADO' }, antes: null, despues: null, motivo: null,
  },
});

test('venta interna: sin marcar o archivada no se asigna; marcada sí; a la venta, como siempre', async () => {
  await conEstudio(async s => {
    const socio = () => crearSocia(admin, s.studioId);
    const desactivada = await cuota(s.studioId, { activo: false });
    const archivada = await cuota(s.studioId, { activo: false, venta_interna: true, archivado_en: new Date().toISOString() });
    const interna = await cuota(s.studioId, { activo: false, venta_interna: true });
    assert.match((await asignar(s, await socio(), desactivada)).error?.message ?? 'entró', /PLAN_NO_VALIDO/);
    assert.match((await asignar(s, await socio(), archivada)).error?.message ?? 'entró', /PLAN_NO_VALIDO/);
    assert.equal((await asignar(s, await socio(), interna)).error, null);
  });
});

test('venta interna: la de otro estudio no se asigna, y los canales públicos no la ven como activa', async () => {
  await conEstudio(async a => {
    await conEstudio(async b => {
      const interna = await cuota(b.studioId, { activo: false, venta_interna: true });
      assert.match((await asignar(a, await crearSocia(admin, a.studioId), interna)).error?.message ?? 'entró', /PLAN_NO_VALIDO/);
      const { data } = await clienteAnonLocal().from('planes_tarifa').select('id').eq('id', interna).eq('activo', true);
      assert.equal(data?.length ?? 0, 0, 'ningún lector anónimo la recibe como a la venta');
      const { data: fila } = await admin.from('planes_tarifa').select('activo').eq('id', interna).single();
      assert.equal(fila?.activo, false);
    });
  });
});

/** Fuerza con `plazas` huecos repartidos en clases de 1 plaza dentro del periodo del alta y del siguiente. */
async function estudioConFuerza(s: StudioFixture, plazas: number) {
  const fuerza = id('tc');
  await meter('tipos_clase', { id: fuerza, studio_id: s.studioId, nombre: 'Fuerza' });
  const sala = id('sala');
  await meter('salas', { id: sala, studio_id: s.studioId, nombre: sala, capacidad: 20 });
  for (const base of [2, 36]) {
    for (let i = 0; i < plazas; i++) {
      await meter('sesiones', { id: id('ses'), studio_id: s.studioId, tipo_clase_id: fuerza, sala_id: sala, aforo_maximo: 1, inicio: `${dia(base + i)}T10:00:00Z`, fin: `${dia(base + i)}T10:50:00Z` });
    }
  }
  return fuerza;
}

const cuotaDeFuerza = async (studioId: string, tipo: string, extra: Record<string, unknown>) => {
  const plan = await cuota(studioId, { limite_mensual: 4, ...extra });
  await meter('plan_tipos_clase', { studio_id: studioId, plan_id: plan, tipo_clase_id: tipo });
  return plan;
};

const reservarAlta = (studioId: string, plan: string) => admin.rpc('tarifa_altas_reservar', {
  p_plan_id: plan, p_studio_id: studioId, p_clave: id('clave'), p_expira_en: new Date(Date.now() + 31 * 60_000).toISOString(),
});

test('cuota normal sin marcar: no cuenta (igual que antes)', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 4);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, {});
    for (let i = 0; i < 3; i++) assert.equal((await reservarAlta(s.studioId, plan)).error, null);
  });
});

test('cuota normal marcada: ocupa su tope; la siguiente no cabe (N+1) y a la vez solo entra una', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 8);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { controla_capacidad: true });
    assert.equal((await reservarAlta(s.studioId, plan)).error, null, 'primera: 4 de 8');
    const dos = await Promise.all([reservarAlta(s.studioId, plan), reservarAlta(s.studioId, plan)]);
    assert.equal(dos.filter(r => !r.error).length, 1, 'queda sitio para una sola');
    assert.match(dos.find(r => r.error)?.error?.message ?? '', /CAPACIDAD_LLENA/);
  });
});

test('cuota normal marcada: su clase fija no se cuenta dos veces', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 8);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { controla_capacidad: true });
    const socio = await crearSocia(admin, s.studioId);
    assert.equal((await asignar(s, socio, plan)).error, null);
    const { data: ses } = await admin.from('sesiones').select('sala_id, inicio').eq('studio_id', s.studioId).order('inicio').limit(1).single();
    const local = new Date(new Date(ses!.inicio).toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
    await meter('plazas_fijas', {
      id: id('pf'), studio_id: s.studioId, socio_id: socio, tipo_clase_id: fuerza, sala_id: ses!.sala_id, estado: 'ACTIVA',
      dia_semana: local.getDay(), hora_inicio: `${String(local.getHours()).padStart(2, '0')}:00:00`, vigencia_desde: dia(0),
    });
    assert.equal((await reservarAlta(s.studioId, plan)).error, null, 'quedan 4 sesiones libres para otra alta de 4');
  });
});

test('cuota normal trimestral o sin clases elegidas: no se deja marcar, o no se vende', async () => {
  await conEstudio(async s => {
    await estudioConFuerza(s, 4);
    const trimestral = await admin.from('planes_tarifa').insert({ id: id('plan'), studio_id: s.studioId, nombre: 'Trimestral', precio: 180, tipo: 'MENSUAL', activo: true, periodicidad_meses: 3, limite_mensual: 4, controla_capacidad: true });
    assert.match(trimestral.error?.message ?? 'se guardó', /controla_capacidad_check/);
    const sinClases = await cuota(s.studioId, { limite_mensual: 4, controla_capacidad: true });
    const r = await reservarAlta(s.studioId, sinClases);
    assert.match(r.error?.message ?? 'entró', /CAPACIDAD_LLENA/);
    assert.match(r.error?.details ?? '', /no se puede contar/);
  });
});

test('más de 12 actividades: no se deja de comprobar, se cierra y se explica', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 8);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { controla_capacidad: true });
    for (let i = 0; i < 12; i++) {
      const tipo = id('tc');
      await meter('tipos_clase', { id: tipo, studio_id: s.studioId, nombre: `Actividad ${i}` });
      await meter('plan_tipos_clase', { studio_id: s.studioId, plan_id: plan, tipo_clase_id: tipo });
    }
    const r = await reservarAlta(s.studioId, plan);
    assert.match(r.error?.message ?? 'entró', /CAPACIDAD_LLENA/);
    assert.match(r.error?.details ?? '', /hasta 12/);
  });
});

test('asignar desde el panel no se salta el aforo ni el máximo de altas', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 4);
    const aforo = await cuotaDeFuerza(s.studioId, fuerza, { activo: false, venta_interna: true, controla_capacidad: true });
    assert.equal((await asignar(s, await crearSocia(admin, s.studioId), aforo)).error, null);
    assert.match((await asignar(s, await crearSocia(admin, s.studioId), aforo)).error?.message ?? 'entró', /CAPACIDAD_LLENA/);
    const cupo = await cuota(s.studioId, { activo: false, venta_interna: true, max_altas_activas: 1 });
    assert.equal((await asignar(s, await crearSocia(admin, s.studioId), cupo)).error, null);
    assert.match((await asignar(s, await crearSocia(admin, s.studioId), cupo)).error?.message ?? 'entró', /CUPO_ALTAS_LLENO/);
  });
});

test('alta a mitad de mes: su primer periodo cuenta el cupo entero, y los siguientes igual que antes', async () => {
  await conEstudio(async s => {
    const fuerza = id('tc');
    await meter('tipos_clase', { id: fuerza, studio_id: s.studioId, nombre: 'Fuerza' });
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { controla_capacidad: true });
    await meter('suscripciones', { id: id('sus'), studio_id: s.studioId, socio_id: await crearSocia(admin, s.studioId), plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2030-01-18', fecha_fin: '2030-01-31' });
    const demanda = async (desde: string, hasta: string) => {
      const { data, error } = await admin.rpc('capacidad_ventana', { p_studio_id: s.studioId, p_desde: desde, p_hasta: hasta });
      assert.equal(error, null);
      return (data as { demanda_solo_aqui: number }[])[0].demanda_solo_aqui;
    };
    assert.equal(await demanda('2030-01-18', '2030-01-31'), 4, 'desde el alta');
    assert.equal(await demanda('2030-01-01', '2030-01-31'), 4, 'el mes natural');
    assert.equal(await demanda('2030-02-01', '2030-02-28'), 4, 'la renovación');
  });
});

test('tope semanal: cuenta seis semanas', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 8);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { limite_mensual: null, limite_semanal: 1, controla_capacidad: true });
    assert.equal((await reservarAlta(s.studioId, plan)).error, null, '6 de 8');
    assert.match((await reservarAlta(s.studioId, plan)).error?.message ?? 'entró', /CAPACIDAD_LLENA/);
  });
});

// I-116 (migr. 20261227101000).
test('las actividades de una cuota archivada sin nadie no cuentan para el límite; con alguien dentro, sí', async () => {
  await conEstudio(async s => {
    const fuerza = await estudioConFuerza(s, 8);
    const plan = await cuotaDeFuerza(s.studioId, fuerza, { controla_capacidad: true });
    const vieja = await cuota(s.studioId, { activo: false, archivado_en: new Date().toISOString(), limite_mensual: 4, controla_capacidad: true });
    for (let i = 0; i < 12; i++) {
      const tipo = id('tc');
      await meter('tipos_clase', { id: tipo, studio_id: s.studioId, nombre: `Actividad vieja ${i}` });
      await meter('plan_tipos_clase', { studio_id: s.studioId, plan_id: vieja, tipo_clase_id: tipo });
    }
    assert.equal((await reservarAlta(s.studioId, plan)).error, null, 'la archivada no suma actividades');
    const socio = await crearSocia(admin, s.studioId);
    await meter('suscripciones', { id: id('sus'), studio_id: s.studioId, socio_id: socio, plan_id: vieja, estado: 'ACTIVA', fecha_inicio: dia(0), fecha_fin: dia(30) });
    assert.match((await reservarAlta(s.studioId, plan)).error?.details ?? 'entró', /hasta 12/);
  });
});
