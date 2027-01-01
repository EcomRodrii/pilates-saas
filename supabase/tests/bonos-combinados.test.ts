// Bonos combinados (`suscripciones.bolsas`), contra una base de datos real: una compra única con sesiones por actividad.
// Las dos ofertas de referencia: 2 de Reformer + 2 compartidas entre Yoga y Fuerza, y 2 de Yoga + 2 de Fuerza sin compartir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { entregarPlanComprado } from '../../lib/billing/entregar-plan-comprado.ts';
import { leerMovimientosBono } from '../../lib/student/mis-bonos-servidor.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-bc-${process.pid}-${Date.now()}-${contador++}`;

type Tipo = 'reformer' | 'yoga' | 'fuerza' | 'otra';
type Grupo = { id: string; sesiones: number; tipos: Tipo[] };
type Bolsa = { id: string; sesiones: number; tipos: string[]; restantes: number };
const MIX: Grupo[] = [{ id: 'g1', sesiones: 2, tipos: ['reformer'] }, { id: 'g2', sesiones: 2, tipos: ['yoga', 'fuerza'] }];
const FUSION: Grupo[] = [{ id: 'g1', sesiones: 2, tipos: ['yoga'] }, { id: 'g2', sesiones: 2, tipos: ['fuerza'] }];
const madrid = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d);
const sumar = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const HOY = madrid(new Date());
/** De serie nacen con la función encendida, la venta cerrada y OCULTAS. Aquí se fija todo a mano, para no depender de eso. */
const VENTA_ABIERTA = { bonos_combinados_tarifa_cerrada: 'VISIBLES', bonos_combinados_cobro_abierto: 'RESPETAR', bonos_combinados_venta_abierta: true };

interface Ctx {
  studio: StudioFixture;
  studioId: string;
  socio: string;
  tipoId: (t: Tipo) => string;
  meter: (tabla: string, fila: Record<string, unknown>) => Promise<void>;
  tarifa: (grupos: Grupo[], extra?: Record<string, unknown>) => Promise<string>;
  comprar: (plan: string, extra?: Record<string, unknown>) => Promise<string>;
  clase: (t: Tipo, dia: string, o?: { hora?: string; aforo?: number }) => Promise<string>;
  reservar: (sesion: string, o?: { socio?: string; extra?: Record<string, unknown> }) => Promise<{ id: string; error: string | null; estado?: string }>;
  si: (t: Tipo, dia: string) => Promise<string>;
  no: (t: Tipo, dia: string) => Promise<void>;
  cancelar: (reserva: string) => Promise<void>;
  /** Lo que queda en cada bolsa, por orden, y el total. */
  queda: (sus: string) => Promise<{ total: number; bolsas: number[] }>;
}

async function conEstudio(prueba: (c: Ctx) => Promise<void>, o: { activo?: boolean } = {}) {
  const studio = await crearStudioConPropietaria(admin);
  const studioId = studio.studioId;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  try {
    const activo = o.activo ?? true;
    const { error } = await admin.from('studios')
      .update({ bonos_combinados_activo: activo, cancelacion_ventana_horas: 1, ...(activo ? VENTA_ABIERTA : {}) }).eq('id', studioId);
    assert.ok(!error, error?.message);
    const tipos: Record<Tipo, string> = { reformer: idUnico('tc'), yoga: idUnico('tc'), fuerza: idUnico('tc'), otra: idUnico('tc') };
    for (const [nombre, id] of Object.entries(tipos)) await meter('tipos_clase', { id, studio_id: studioId, nombre });
    const socio = await crearSocia(admin, studioId);
    let hora = 6;
    const reservar: Ctx['reservar'] = async (sesion, { socio: quien = socio, extra = {} } = {}) => {
      const id = idUnico('res');
      const elegido = await admin.rpc('elegir_bono_consumible', { p_studio_id: studioId, p_socio_id: quien, p_tipo_clase_id: null });
      assert.ok(!elegido.error, elegido.error?.message);
      const { data, error: e } = await admin.rpc('reservar_plaza', {
        // El servidor manda el bono que él ha elegido; la base lo vuelve a elegir. Aquí basta con que mande alguno.
        p_studio_id: studioId, p_sesion_id: sesion, p_socio_id: quien, p_reserva_id: id, p_suscripcion_id: 'elige-la-base', ...extra,
      });
      return { id, error: e?.message ?? null, estado: (data as { estado: string }[] | null)?.[0]?.estado };
    };
    const clase: Ctx['clase'] = async (t, dia, { hora: h = String(hora++ % 12 + 7).padStart(2, '0'), aforo = 10 } = {}) => {
      const id = idUnico('ses');
      const inicio = new Date(`${dia}T${h.includes(':') ? h : `${h}:00`}:00Z`);
      await meter('sesiones', {
        id, studio_id: studioId, tipo_clase_id: tipos[t], aforo_maximo: aforo,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3000_000).toISOString(),
      });
      return id;
    };
    const c: Ctx = {
      studio, studioId, socio, meter, clase, reservar,
      tipoId: t => tipos[t],
      tarifa: async (grupos, extra = {}) => {
        const id = idUnico('plan');
        await meter('planes_tarifa', {
          id, studio_id: studioId, nombre: 'Bono combinado', precio: 69, tipo: 'BONO', validez_dias: 30,
          sesiones: grupos.reduce((n, g) => n + g.sesiones, 0),
          reparto_sesiones: grupos.map(g => ({ ...g, tipos: g.tipos.map(t => tipos[t]) })), ...extra,
        });
        for (const t of grupos.flatMap(g => g.tipos)) await meter('plan_tipos_clase', { studio_id: studioId, plan_id: id, tipo_clase_id: tipos[t] });
        return id;
      },
      comprar: async (plan, extra = {}) => {
        const id = idUnico('sus');
        await meter('suscripciones', {
          id, studio_id: studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: HOY, ...extra,
        });
        return id;
      },
      si: async (t, dia) => {
        const r = await reservar(await clase(t, dia));
        assert.equal(r.error, null, `${t} el ${dia} tenía que entrar`);
        assert.equal(r.estado, 'CONFIRMADA');
        return r.id;
      },
      no: async (t, dia) => {
        const r = await reservar(await clase(t, dia));
        assert.match(r.error ?? 'entró', /SIN_ENTITLEMENT/, `${t} el ${dia} tenía que rechazarse`);
        const { data } = await admin.from('reservas').select('id').eq('id', r.id);
        assert.deepEqual(data, [], 'un rechazo no deja reserva');
      },
      cancelar: async reserva => {
        const { error: e } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: studioId, p_reserva_id: reserva, p_socio_id: null, p_omitir_penalizacion: false });
        assert.ok(!e, e?.message);
        const d = await admin.rpc('devolver_sesion_bono_por_reserva', { p_studio_id: studioId, p_reserva_id: reserva });
        assert.ok(!d.error, d.error?.message);
      },
      queda: async sus => {
        const { data, error: e } = await admin.from('suscripciones').select('sesiones_restantes, bolsas').eq('id', sus).single();
        assert.ok(!e, e?.message);
        const fila = data as { sesiones_restantes: number; bolsas: Bolsa[] };
        const bolsas = fila.bolsas.map(b => b.restantes);
        assert.equal(fila.sesiones_restantes, bolsas.reduce((a, b) => a + b, 0), 'el total es la suma de las bolsas');
        return { total: fila.sesiones_restantes, bolsas };
      },
    };
    await prueba(c);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

const dia = (n: number) => sumar(HOY, n);

test('apagado: no se puede crear la tarifa, y el panel no puede encenderlo', async () => {
  await conEstudio(async c => {
    const fila = {
      id: idUnico('plan'), studio_id: c.studioId, nombre: 'Combinado', precio: 69, tipo: 'BONO', validez_dias: 30, sesiones: 2,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [c.tipoId('yoga')] }],
    };
    const sinInterruptor = await c.studio.comoPropietaria.from('planes_tarifa').insert(fila);
    assert.match(sinInterruptor.error?.message ?? 'entró', /BONOS_COMBINADOS_NO_ACTIVO/);
    const encender = await c.studio.comoPropietaria.from('studios').update({ bonos_combinados_activo: true }).eq('id', c.studioId);
    assert.ok(encender.error, 'el panel no puede encenderlo');
    // Un bono normal no lo necesita.
    await c.meter('planes_tarifa', { ...fila, reparto_sesiones: null });
  }, { activo: false });
});

test('apagarlo no toca lo ya comprado, y la tarifa archivada no se puede volver a poner a la venta', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const sus = await c.comprar(plan);
    assert.ok(!(await admin.from('studios').update({ bonos_combinados_activo: false }).eq('id', c.studioId)).error);
    assert.ok(!(await admin.from('planes_tarifa').update({ activo: false }).eq('id', plan)).error);
    const id = await c.si('reformer', dia(1));
    assert.deepEqual(await c.queda(sus), { total: 3, bolsas: [1, 2] });
    await c.cancelar(id);
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
    const volver = await admin.from('planes_tarifa').update({ activo: true }).eq('id', plan);
    assert.match(volver.error?.message ?? 'entró', /BONOS_COMBINADOS_NO_ACTIVO/);
  });
});

test('restaurar una copia: apagado no la tira entera, y no cambia lo que ya está ni lo que terminó antes de ser combinado', async () => {
  await conEstudio(async c => {
    const mix = await c.tarifa(MIX);
    const viva = await c.comprar(mix);
    await c.si('reformer', dia(1));
    // Un bono normal que terminó con 3 de 10, y cuya tarifa pasa después a repartir por actividad.
    const normal = idUnico('plan');
    await c.meter('planes_tarifa', { id: normal, studio_id: c.studioId, nombre: 'Bono 10', precio: 100, tipo: 'BONO', sesiones: 10 });
    const terminada = await c.comprar(normal, { estado: 'CANCELADA', sesiones_restantes: 3 });
    const reparto = [{ id: 'g1', sesiones: 2, tipos: [c.tipoId('yoga')] }];
    assert.ok(!(await admin.from('planes_tarifa').update({ reparto_sesiones: reparto, sesiones: 2, validez_dias: 30 }).eq('id', normal)).error);

    const leer = async (tabla: string) => (await admin.from(tabla).select('*').eq('studio_id', c.studioId).order('id')).data ?? [];
    const copia = {
      _meta: { studio_id: c.studioId }, planes_tarifa: await leer('planes_tarifa'), suscripciones: await leer('suscripciones'),
    };
    const restaurar = async () => {
      const { error } = await admin.rpc('restaurar_backup', { p_studio_id: c.studioId, p_snapshot: copia });
      assert.ok(!error, error?.message);
      assert.deepEqual(await c.queda(viva), { total: 3, bolsas: [1, 2] });
      const { data } = await admin.from('suscripciones').select('sesiones_restantes, bolsas').eq('id', terminada).single();
      assert.deepEqual(data, { sesiones_restantes: 3, bolsas: null });
    };
    await restaurar();
    assert.ok(!(await admin.from('studios').update({ bonos_combinados_activo: false }).eq('id', c.studioId)).error);
    // Una tarifa sin compras que se borró: vuelve, pero archivada (apagado = no se vende).
    const borrada = idUnico('plan');
    copia.planes_tarifa.push({ ...copia.planes_tarifa.find(p => p.id === mix), id: borrada, activo: true });
    await restaurar();
    const { data } = await admin.from('planes_tarifa').select('activo').eq('id', borrada).single();
    assert.deepEqual(data, { activo: false });
  });
});

test('la base rechaza lo mismo que el formulario: total, caducidad, decimales, ceros y actividades repetidas', async () => {
  await conEstudio(async c => {
    const y = c.tipoId('yoga'), r = c.tipoId('reformer');
    const bien = { studio_id: c.studioId, nombre: 'Combinado', precio: 69, tipo: 'BONO', validez_dias: 30, sesiones: 4 };
    const g = (sesiones: unknown, tipos: string[], id = 'g1') => ({ id, sesiones, tipos });
    const malas: [string, Record<string, unknown>][] = [
      ['el total no es la suma', { sesiones: 5, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['sin total', { sesiones: null, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['sin caducidad', { validez_dias: null, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['caducidad 0', { validez_dias: 0, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['decimales', { reparto_sesiones: [g(1.5, [r]), g(2.5, [y], 'g2')] }],
      ['una bolsa a cero', { reparto_sesiones: [g(4, [r]), g(0, [y], 'g2')] }],
      ['la misma actividad en dos bolsas', { reparto_sesiones: [g(2, [r, y]), g(2, [y], 'g2')] }],
      ['una bolsa sin actividad', { reparto_sesiones: [g(2, [r]), g(2, [], 'g2')] }],
      ['de prueba', { es_prueba: true, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['con tope semanal', { limite_semanal: 1, reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
      ['clase suelta', { tipo: 'PUNTUAL', reparto_sesiones: [g(2, [r]), g(2, [y], 'g2')] }],
    ];
    for (const [caso, extra] of malas) {
      const { error } = await admin.from('planes_tarifa').insert({ id: idUnico('plan'), ...bien, ...extra });
      assert.equal(error?.code, '23514', `${caso}: ${error?.message ?? 'entró'}`);
    }
  });
});

test('Mix: dos de Reformer y la tercera no, sin gastar nada; las de suelo se comparten', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
    await c.si('reformer', dia(1));
    await c.si('reformer', dia(2));
    await c.no('reformer', dia(3));
    assert.deepEqual(await c.queda(sus), { total: 2, bolsas: [0, 2] }, 'el rechazo no gasta ni toma de la otra bolsa');
    await c.si('yoga', dia(4));
    await c.si('fuerza', dia(5));
    await c.no('yoga', dia(6));
    await c.no('fuerza', dia(7));
    await c.no('otra', dia(8));
    assert.deepEqual(await c.queda(sus), { total: 0, bolsas: [0, 0] });
    // El libro dice qué bolsa se movió, una línea por reserva.
    const { data } = await admin.from('movimientos_derecho').select('tipo, delta, contexto').eq('derecho_id', sus).eq('tipo', 'CONSUMO_BONO').order('creado_en');
    assert.deepEqual((data as { delta: number; contexto: { bolsas: Record<string, number> } }[]).map(m => [m.delta, m.contexto.bolsas]),
      [[-1, { g1: -1 }], [-1, { g1: -1 }], [-1, { g2: -1 }], [-1, { g2: -1 }]]);
  });
});

test('Fusión: cada bolsa es solo suya, aunque sobren de la otra', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(FUSION));
    await c.si('yoga', dia(1));
    await c.si('yoga', dia(2));
    await c.no('yoga', dia(3));
    await c.no('reformer', dia(3));
    await c.si('fuerza', dia(4));
    assert.deepEqual(await c.queda(sus), { total: 1, bolsas: [0, 1] });
  });
});

test('una clase sin actividad no la paga ninguna bolsa', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    const derecho = async (diaClase: string | null) => {
      const { data, error } = await admin.rpc('socio_tiene_entitlement_activo', {
        p_studio_id: c.studioId, p_socio_id: c.socio, p_tipo_clase_id: null, p_dia_clase: diaClase,
      });
      assert.ok(!error, error?.message);
      return data;
    };
    assert.equal(await derecho(null), true, '¿tiene algún bono?: sí');
    assert.equal(await derecho(dia(3)), false, '¿le vale para esa clase sin actividad?: no');
    // La base no exige plan en una clase sin actividad, sea cual sea el plan; lo que no puede es salir de una bolsa cualquiera.
    const sesion = await c.clase('otra', dia(3));
    const { error } = await admin.from('sesiones').update({ tipo_clase_id: null }).eq('id', sesion);
    assert.ok(!error, error?.message);
    await c.reservar(sesion);
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
  });
});

test('dos reservas a la vez con una sola sesión en la bolsa: entra una', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    await c.si('reformer', dia(1));
    const clases = [await c.clase('reformer', dia(2)), await c.clase('reformer', dia(3)), await c.clase('reformer', dia(4))];
    const r = await Promise.all(clases.map(s => c.reservar(s)));
    assert.equal(r.filter(x => x.error === null).length, 1, JSON.stringify(r));
    assert.equal(r.filter(x => /SIN_ENTITLEMENT/.test(x.error ?? '')).length, 2);
    assert.deepEqual(await c.queda(sus), { total: 2, bolsas: [0, 2] });
  });
});

test('la última plaza para dos clientas a la vez: entra una y solo ella gasta', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const otra = await crearSocia(admin, c.studioId);
    const a = await c.comprar(plan), b = await c.comprar(plan, { socio_id: otra });
    const sesion = await c.clase('yoga', dia(2), { aforo: 1 });
    const r = await Promise.all([c.reservar(sesion, { extra: { p_permite_lista_espera: false } }), c.reservar(sesion, { socio: otra, extra: { p_permite_lista_espera: false } })]);
    assert.deepEqual(r.map(x => x.error).sort(), ['AFORO_LLENO_SIN_ESPERA', null].sort());
    assert.deepEqual([(await c.queda(a)).total, (await c.queda(b)).total].sort(), [3, 4]);
  });
});

test('cancelar devuelve a la bolsa de la que salió, una sola vez', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    const reformer = await c.si('reformer', dia(2));
    const yoga = await c.si('yoga', dia(3));
    await c.cancelar(yoga);
    assert.deepEqual(await c.queda(sus), { total: 3, bolsas: [1, 2] });
    await Promise.all([1, 2, 3].map(() => admin.rpc('devolver_sesion_bono_por_reserva', { p_studio_id: c.studioId, p_reserva_id: yoga })));
    assert.deepEqual(await c.queda(sus), { total: 3, bolsas: [1, 2] }, 'repetir no suma');
    await c.cancelar(reformer);
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
    // Las dos que no saben de qué bolsa salió la sesión no suman nada.
    const ciega = await admin.rpc('devolver_sesion_bono', { p_suscripcion_id: sus, p_studio_id: c.studioId });
    assert.equal(ciega.data, null);
    // Los movimientos, del último al primero, dicen de qué bolsa salió y a cuál volvió cada sesión.
    const { movimientos, cuadra } = await leerMovimientosBono(admin, { studioId: c.studioId, socioId: c.socio, bonoId: sus, limite: 20, antes: null });
    assert.deepEqual(movimientos.map(m => [m.clase, m.delta, m.bolsa]), [
      ['devolucion', 1, 'reformer'], ['devolucion', 1, 'yoga o fuerza'], ['consumo', -1, 'yoga o fuerza'], ['consumo', -1, 'reformer'], ['compra', 4, undefined],
    ]);
    assert.equal(cuadra, true);
  });
});

test('el estudio cancela la clase: vuelve a su bolsa una vez', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    const sesion = await c.clase('fuerza', dia(2));
    const r = await c.reservar(sesion);
    assert.equal(r.error, null);
    assert.ok(!(await admin.from('sesiones').update({ cancelada: true }).eq('id', sesion)).error);
    assert.ok(!(await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', r.id)).error);
    for (let i = 0; i < 2; i++) {
      const { error } = await admin.rpc('liberar_derecho', { p_studio_id: c.studioId, p_reserva_id: r.id, p_motivo: 'estudio_cancela_clase' });
      assert.ok(!error, error?.message);
    }
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
  });
});

test('la clase tiene que caer dentro de la caducidad, medida en días de Madrid', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX), { fecha_fin: dia(10) });
    const fuera = await c.reservar(await c.clase('reformer', dia(11), { hora: '08' }));
    assert.match(fuera.error ?? 'entró', /SIN_ENTITLEMENT/);
    // 21:30 UTC del último día sigue siendo ese día en Madrid (22:30 o 23:30); 22:30 UTC, en verano, ya es el siguiente.
    const dentro = await c.reservar(await c.clase('reformer', dia(10), { hora: '21:30' }));
    assert.equal(dentro.error, null);
    assert.deepEqual(await c.queda(sus), { total: 3, bolsas: [1, 2] });
    // Un bono de los de siempre sigue mirando solo el día de hoy.
    const plan = idUnico('plan');
    await c.meter('planes_tarifa', { id: plan, studio_id: c.studioId, nombre: 'Bono', precio: 40, tipo: 'BONO', sesiones: 4, validez_dias: 30 });
    const simple = await c.comprar(plan, { fecha_fin: dia(10), sesiones_restantes: 4 });
    assert.equal((await c.reservar(await c.clase('reformer', dia(11), { hora: '10' }))).error, null);
    const { data } = await admin.from('suscripciones').select('sesiones_restantes, bolsas').eq('id', simple).single();
    assert.deepEqual(data, { sesiones_restantes: 3, bolsas: null });
  });
});

test('caducado no paga; y cancelar después devuelve la sesión sin alargar la fecha', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    const id = await c.si('yoga', dia(1));
    assert.ok(!(await admin.from('suscripciones').update({ fecha_fin: dia(-1) }).eq('id', sus)).error);
    await c.no('yoga', dia(2));
    await c.cancelar(id);
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
    const { data } = await admin.from('suscripciones').select('fecha_fin').eq('id', sus).single();
    assert.equal((data as { fecha_fin: string }).fecha_fin, dia(-1));
    await c.no('yoga', dia(2));
  });
});

test('sin fecha de fin se calcula en días de calendario: meses de 28 a 31 y cambios de hora', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const casos: [string, string][] = [
      ['2027-02-01', '2027-03-03'], ['2028-02-01', '2028-03-02'], ['2028-04-01', '2028-05-01'], ['2028-01-31', '2028-03-01'],
      ['2028-03-10', '2028-04-09'], ['2028-10-15', '2028-11-14'], ['2028-12-15', '2029-01-14'],
    ];
    for (const [desde, hasta] of casos) {
      const sus = await c.comprar(plan, { fecha_inicio: desde });
      const { data } = await admin.from('suscripciones').select('fecha_fin').eq('id', sus).single();
      assert.equal((data as { fecha_fin: string }).fecha_fin, hasta, desde);
    }
  });
});

test('dos bonos combinados: primero el que caduca antes, y el otro solo si a esa bolsa no le queda', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const tarde = await c.comprar(plan, { fecha_fin: dia(20) });
    const pronto = await c.comprar(plan, { fecha_fin: dia(9) });
    await c.si('reformer', dia(1));
    await c.si('reformer', dia(2));
    assert.deepEqual([(await c.queda(pronto)).bolsas, (await c.queda(tarde)).bolsas], [[0, 2], [2, 2]]);
    await c.si('reformer', dia(3));
    // Una clase después de la caducidad del primero la paga el segundo aunque al primero le queden de esa actividad.
    await c.si('yoga', dia(12));
    assert.deepEqual([(await c.queda(pronto)).bolsas, (await c.queda(tarde)).bolsas], [[0, 2], [1, 1]]);
  });
});

test('una clase suelta y un bono combinado a la vez: se gasta antes lo que caduca antes, y cancelar lo devuelve a donde estaba', async () => {
  for (const [finSuelta, finBono] of [[9, 20], [20, 9]]) await conEstudio(async c => {
    const plan = idUnico('plan'), caduca = `la suelta el día ${finSuelta}, el bono el ${finBono}`;
    await c.meter('planes_tarifa', { id: plan, studio_id: c.studioId, nombre: 'Clase suelta', precio: 25, tipo: 'PUNTUAL', sesiones: 1, validez_dias: 30 });
    await c.meter('plan_tipos_clase', { studio_id: c.studioId, plan_id: plan, tipo_clase_id: c.tipoId('reformer') });
    const suelta = await c.comprar(plan, { fecha_fin: dia(finSuelta), sesiones_restantes: 1 });
    const bono = await c.comprar(await c.tarifa(MIX), { fecha_fin: dia(finBono) });
    /** Lo que queda en la suelta y en cada bolsa del bono. */
    const quedan = async (esperado: number[], cuando: string) => {
      const { data } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', suelta).single();
      assert.deepEqual([data!.sesiones_restantes, ...(await c.queda(bono)).bolsas], esperado, `${caduca}: ${cuando}`);
    };
    await c.si('yoga', dia(1));
    await quedan([1, 2, 1], 'la suelta no cubre yoga');
    const primera = await c.si('reformer', dia(2));
    if (finSuelta < finBono) {
      await quedan([0, 2, 1], 'primero la suelta');
      const segunda = await c.si('reformer', dia(3));
      await quedan([0, 1, 1], 'gastada la suelta, el bono');
      await c.cancelar(primera);
      await quedan([1, 1, 1], 'vuelve la suelta');
      await c.cancelar(segunda);
      await quedan([1, 2, 1], 'vuelve a su bolsa');
      await c.cancelar(await c.si('reformer', dia(4)));
      await quedan([1, 2, 1], 'la devuelta se puede volver a usar y cancelar');
    } else {
      await quedan([1, 1, 1], 'primero el bono');
      await c.si('reformer', dia(3));
      const tercera = await c.si('reformer', dia(4));
      await quedan([0, 0, 1], 'sin nada en su bolsa, la suelta');
      await c.cancelar(tercera);
      await quedan([1, 0, 1], 'vuelve la suelta');
      await c.cancelar(primera);
      await quedan([1, 1, 1], 'vuelve a su bolsa');
      await c.si('reformer', dia(12));
      await quedan([0, 1, 1], 'la clase cae después de caducar el bono: la paga la suelta');
    }
  });
});

test('editar o archivar la tarifa después no cambia lo comprado', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const antes = await c.comprar(plan);
    const { data, error } = await c.studio.comoPropietaria.rpc('guardar_tarifa', {
      p_plan_id: plan,
      p_cambios: { sesiones: 6, reparto_sesiones: [{ id: 'g1', sesiones: 1, tipos: [c.tipoId('reformer')] }, { id: 'g2', sesiones: 5, tipos: [c.tipoId('otra')] }], activo: false },
      p_tipos: ['reformer', 'otra'].map(t => ({ tipo_clase_id: c.tipoId(t as Tipo) })),
    });
    assert.ok(!error, error?.message);
    assert.equal((data as { guardado: boolean }).guardado, true);
    await c.si('reformer', dia(1));
    const segunda = await c.si('reformer', dia(2));
    await c.si('yoga', dia(3));
    await c.no('otra', dia(4));
    assert.deepEqual(await c.queda(antes), { total: 1, bolsas: [0, 1] });
    await c.cancelar(segunda);
    assert.deepEqual(await c.queda(antes), { total: 2, bolsas: [1, 1] });
    // Una compra nueva ya va con lo nuevo.
    assert.deepEqual(await c.queda(await c.comprar(plan)), { total: 6, bolsas: [1, 5] });
    const otroTipo = await admin.from('planes_tarifa').update({ tipo: 'PUNTUAL', reparto_sesiones: null }).eq('id', plan);
    assert.match(otroTipo.error?.message ?? 'entró', /TARIFA_CON_CLIENTES/);
  });
});

test('lista de espera: apuntarse no gasta; al subir se gasta su bolsa, y sin saldo en ella no sube', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const sus = await c.comprar(plan);
    const otra = await crearSocia(admin, c.studioId);
    await c.comprar(plan, { socio_id: otra });
    const llena = async () => {
      const sesion = await c.clase('reformer', dia(3), { aforo: 1 });
      const titular = await c.reservar(sesion, { socio: otra });
      assert.equal(titular.error, null);
      const espera = await c.reservar(sesion);
      assert.equal(espera.estado, 'LISTA_ESPERA');
      return { sesion, titular: titular.id, espera: espera.id };
    };
    const a = await llena(), b = await llena();
    assert.deepEqual((await c.queda(sus)).bolsas, [2, 2]);
    const estado = async (id: string) => ((await admin.from('reservas').select('estado, bono_grupo_id').eq('id', id).single()).data);
    const promover = async (x: { sesion: string; titular: string }) => {
      assert.ok(!(await admin.from('reservas').update({ estado: 'CANCELADA' }).eq('id', x.titular)).error);
      const { error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: c.studioId, p_sesion_id: x.sesion, p_plazo_minutos: 0 });
      assert.ok(!error, error?.message);
    };
    await promover(a);
    assert.deepEqual(await estado(a.espera), { estado: 'CONFIRMADA', bono_grupo_id: 'g1' });
    await c.si('reformer', dia(5));
    assert.deepEqual((await c.queda(sus)).bolsas, [0, 2]);
    await promover(b);
    assert.deepEqual(await estado(b.espera), { estado: 'LISTA_ESPERA', bono_grupo_id: null });
    assert.deepEqual((await c.queda(sus)).bolsas, [0, 2]);
  });
});

test('la entrega repetida del mismo pago no compra dos veces', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const id = idUnico('sus-web');
    const fila = { id, studio_id: c.studioId, socio_id: c.socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: HOY, fecha_fin: dia(30), sesiones_restantes: 4 };
    const r = await Promise.all([1, 2, 3].map(() => admin.from('suscripciones').insert(fila)));
    assert.equal(r.filter(x => !x.error).length, 1);
    assert.ok(r.filter(x => x.error).every(x => x.error?.code === '23505'));
    await c.si('reformer', dia(1));
    assert.ok((await admin.from('suscripciones').insert(fila)).error, 'un aviso tardío tampoco lo rellena');
    assert.deepEqual(await c.queda(id), { total: 3, bolsas: [1, 2] });
  });
});

test('compra online con el aviso de pago repetido: un bono, un recibo y una factura; comprar otro es otro saldo', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const facturas = new Set<string>();
    const entregar = (pago: string) => entregarPlanComprado(admin, {
      sessionId: pago, studioId: c.studioId, planId: plan, socioId: c.socio, email: null, nombre: null,
      importeCobradoCentimos: 6900, paymentIntentId: pago, origenLead: null,
    } as Parameters<typeof entregarPlanComprado>[1], {
      notificar: async () => {}, enviarEmail: async () => {}, apuntarCaja: async () => {}, otorgarCreditos: async () => {},
      renovar: async () => ({}), reevaluarEspera: async () => {},
      // Emitir de verdad dejaría una factura que ya no se puede borrar: se mira qué factura pide.
      sellar: async (_admin, p) => { facturas.add(`${p.reciboId}|${p.facturaId}`); return { ok: true }; },
    });
    // Con el tamaño de los de Stripe: la entrega saca sus ids de los 24 primeros caracteres.
    const [pago, otroPago] = ['a', 'b'].map(x => `pi_${x}${process.pid}${Date.now()}`.padEnd(27, '0'));
    const r = await Promise.all([1, 2, 3].map(() => entregar(pago)));
    assert.ok(r.some(x => x.ok), JSON.stringify(r));
    assert.ok((await entregar(pago)).ok);

    const compras = async () => (await admin.from('suscripciones').select('id, fecha_inicio, fecha_fin, estado')
      .eq('studio_id', c.studioId)).data ?? [];
    const recibos = async () => (await admin.from('recibos').select('suscripcion_id, importe, estado, es_renovacion')
      .eq('studio_id', c.studioId)).data ?? [];
    const [primera, ...demas] = await compras();
    assert.deepEqual([demas, primera.estado, primera.fecha_inicio, primera.fecha_fin], [[], 'ACTIVA', HOY, dia(30)]);
    assert.deepEqual(await recibos(), [{ suscripcion_id: primera.id, importe: 69, estado: 'COBRADO', es_renovacion: false }]);
    assert.equal(facturas.size, 1);

    await c.si('reformer', dia(1));
    assert.deepEqual(await c.queda(primera.id), { total: 3, bolsas: [1, 2] });
    assert.ok((await entregar(pago)).ok, 'un aviso tardío no rellena lo gastado');
    assert.deepEqual(await c.queda(primera.id), { total: 3, bolsas: [1, 2] });

    // Otra compra es otro bono, con su saldo, su recibo y su factura.
    assert.ok((await entregar(otroPago)).ok);
    const otra = (await compras()).find(s => s.id !== primera.id)!;
    assert.deepEqual(await c.queda(otra.id), { total: 4, bolsas: [2, 2] });
    assert.deepEqual(await c.queda(primera.id), { total: 3, bolsas: [1, 2] });
    assert.deepEqual([(await compras()).length, (await recibos()).length, facturas.size], [2, 2, 2]);
  });
});

test('una tarifa normal con clientes no pasa a repartir por actividad; lo comprado y su renovación siguen igual', async () => {
  await conEstudio(async c => {
    const normal = idUnico('plan');
    await c.meter('planes_tarifa', { id: normal, studio_id: c.studioId, nombre: 'Bono 4', precio: 60, tipo: 'BONO', sesiones: 4, validez_dias: 30 });
    const sus = await c.comprar(normal, { sesiones_restantes: 1 });
    const reparto = MIX.map(g => ({ ...g, tipos: g.tipos.map(c.tipoId) }));
    const { error } = await admin.from('planes_tarifa').update({ reparto_sesiones: reparto }).eq('id', normal);
    assert.match(error?.message ?? 'cambió', /TARIFA_CON_CLIENTES/);
    // Editar lo demás sigue valiendo, y el bono normal se renueva como siempre.
    assert.ok(!(await admin.from('planes_tarifa').update({ precio: 65 }).eq('id', normal)).error);
    const recibo = idUnico('rec');
    await c.meter('recibos', { id: recibo, studio_id: c.studioId, socio_id: c.socio, suscripcion_id: sus, concepto: 'Renovación', importe: 65, estado: 'COBRADO', es_renovacion: true, fecha_vencimiento: HOY });
    assert.equal((await admin.rpc('renovar_bono_idempotente', { p_studio_id: c.studioId, p_recibo_id: recibo, p_sesiones: 4 })).data, 5);
  });
});

test('un saldo que no dice de qué bolsa es se rechaza; vaciarlo o llenarlo entero sí vale', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const parcial = await admin.from('suscripciones').insert({ id: idUnico('sus'), studio_id: c.studioId, socio_id: c.socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: HOY, sesiones_restantes: 3 });
    assert.match(parcial.error?.message ?? 'entró', /BONO_COMBINADO_SALDO_PARCIAL/);
    assert.deepEqual(await c.queda(await c.comprar(plan, { sesiones_restantes: 0 })), { total: 0, bolsas: [0, 0] });
    const sus = await c.comprar(plan, { sesiones_restantes: null });
    await c.si('reformer', dia(1));
    const poner = (n: number) => admin.from('suscripciones').update({ sesiones_restantes: n }).eq('id', sus);
    assert.match((await poner(2)).error?.message ?? 'entró', /BONO_COMBINADO_SIN_BOLSA/);
    assert.ok(!(await poner(0)).error);
    assert.deepEqual(await c.queda(sus), { total: 0, bolsas: [0, 0] });
    assert.ok(!(await poner(4)).error);
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
  });
});

/** «Reactivar» del panel: la misma función de la base, con el caso que se le enseñó a quien confirma. */
const reactivar = (c: Ctx, sus: string, caso: string, importe = 0, ciclo: Record<string, unknown> = {}, confirmar = true) => admin.rpc('reactivar_suscripcion', {
  p_studio_id: c.studioId, p_suscripcion_id: sus, p_hoy: HOY, p_ciclo: { ...ciclo, caso_esperado: caso } as never, p_recibo_id: idUnico('rec'),
  p_cortesia_autorizada: false, p_confirmar: confirmar, p_importe_esperado: importe,
  p_auditoria: { studio_id: c.studioId, actor_uid: c.studio.authUserId, actor_rol: 'PROPIETARIO', origen: 'servidor', tabla: 'suscripciones', fila_id: sus, operacion: 'UPDATE', contexto: { accion: 'SUSCRIPCION_REACTIVADA' } } as never,
});
const pagada = (c: Ctx, sus: string) => c.meter('recibos', { id: idUnico('rec'), studio_id: c.studioId, socio_id: c.socio, suscripcion_id: sus, concepto: 'Compra', importe: 69, estado: 'COBRADO', fecha_vencimiento: HOY, fecha_cobro: HOY });
const compra = async (sus: string) => (await admin.from('suscripciones').select('estado, sesiones_restantes, bolsas').eq('id', sus).single()).data;

test('importada cancelada, pagada y vigente, con saldo que no se sabe de qué actividad es: no vuelve a estar viva por ningún camino', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    for (const [estado, saldo] of [['CANCELADA', 3], ['EXPIRADA', 1], ['CANCELADA', 9]] as const) {
      const sus = await c.comprar(plan, { estado, sesiones_restantes: saldo, fecha_fin: dia(20) });
      await pagada(c, sus);
      const igual = { estado, sesiones_restantes: saldo, bolsas: [] };
      assert.deepEqual(await compra(sus), igual, 'conserva la cifra que traía, sin repartirla');
      // Ni al enseñarle a la recepción qué pasaría, ni al confirmar.
      for (const confirmar of estado === 'CANCELADA' ? [false, true] : []) {
        assert.match((await reactivar(c, sus, 'PERIODO_PAGADO', 0, {}, confirmar)).error?.message ?? 'reactivada', /BONO_COMBINADO_SALDO_PARCIAL/);
      }
      for (const cliente of [admin, c.studio.comoPropietaria]) {
        for (const viva of ['ACTIVA', 'PAUSADA']) {
          await cliente.from('suscripciones').update({ estado: viva }).eq('id', sus);
          await cliente.from('suscripciones').update({ estado: viva, sesiones_restantes: 4 }).eq('id', sus);
          assert.deepEqual(await compra(sus), igual, `${viva} a mano`);
        }
      }
    }
    await c.no('reformer', dia(1));
  });
});

test('importada cancelada y vigente con el saldo entero vuelve con sus bolsas; sin saldo, solo como compra nueva por cobrar', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const entera = await c.comprar(plan, { estado: 'CANCELADA', sesiones_restantes: 4, fecha_fin: dia(20) });
    await pagada(c, entera);
    assert.ok(!(await reactivar(c, entera, 'PERIODO_PAGADO')).error);
    assert.deepEqual(await c.queda(entera), { total: 4, bolsas: [2, 2] });
    for (const n of [1, 2]) await c.si('reformer', dia(n));
    await c.no('reformer', dia(3));

    for (const saldo of [0, null]) {
      const sus = await c.comprar(plan, { estado: 'CANCELADA', sesiones_restantes: saldo, fecha_fin: dia(20) });
      await pagada(c, sus);
      assert.match((await reactivar(c, sus, 'PERIODO_PAGADO')).error?.message ?? 'gratis', /ciclo no válido|REACTIVACION_CAMBIADA/);
      const { error } = await reactivar(c, sus, 'NUEVO_CICLO', 69, { importe: 69, fecha_fin: dia(30), sesiones_restantes: 4 });
      assert.ok(!error, error?.message);
      assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
      const { data } = await admin.from('recibos').select('importe').eq('suscripcion_id', sus).eq('estado', 'PENDIENTE');
      assert.deepEqual(data, [{ importe: 69 }]);
    }
  });
});

test('volver a estar vivo exige la foto entera de la tarifa de hoy: ni borrarla, ni una a medias, ni quitar la marca', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const importada = await c.comprar(plan, { estado: 'CANCELADA', sesiones_restantes: 3, fecha_fin: dia(20) });
    const gastada = await c.comprar(plan);
    await c.si('reformer', dia(1));
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', gastada)).error);
    const grupo = (n: number, restantes: number) => ({ ...MIX[n], tipos: MIX[n].tipos.map(c.tipoId), restantes });
    for (const sus of [importada, gastada]) {
      const antes = await compra(sus);
      for (const cambio of [
        { bolsas: null, estado: 'ACTIVA' }, { bolsas: null, estado: 'PAUSADA' }, { bolsas: null },
        { bolsas: null, estado: 'ACTIVA', sesiones_restantes: 4 },
        { bolsas: [grupo(0, 2), grupo(1, 1)], sesiones_restantes: 3, estado: 'ACTIVA' },
        { bolsas: [{ ...grupo(0, 2), tipos: [c.tipoId('otra')] }, grupo(1, 2)], sesiones_restantes: 4, estado: 'ACTIVA' },
      ]) {
        const { error } = await admin.from('suscripciones').update(cambio).eq('id', sus);
        assert.match(error?.message ?? 'aceptado', /BONO_COMBINADO_FOTO_FIJA/, JSON.stringify(cambio));
        assert.deepEqual(await compra(sus), antes);
      }
    }
    // Con lo que de verdad le quedaba, la que sí tiene bolsas vuelve como estaba.
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'ACTIVA' }).eq('id', gastada)).error);
    assert.deepEqual(await c.queda(gastada), { total: 3, bolsas: [1, 2] });
  });
});

test('si la tarifa ya no reparte, el ciclo nuevo de una combinada es un bono normal entero', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const sus = await c.comprar(plan, { estado: 'CANCELADA', sesiones_restantes: 3, fecha_fin: dia(-2), fecha_inicio: dia(-30) });
    const { error } = await admin.from('planes_tarifa').update({ reparto_sesiones: null, sesiones: 5 }).eq('id', plan);
    assert.ok(!error, error?.message);
    assert.ok((await admin.from('suscripciones').update({ estado: 'ACTIVA', bolsas: null }).eq('id', sus)).error, 'con lo que traía, no');
    const r = await reactivar(c, sus, 'NUEVO_CICLO', 69, { importe: 69, fecha_fin: dia(30), sesiones_restantes: 5 });
    assert.ok(!r.error, r.error?.message);
    assert.deepEqual(await compra(sus), { estado: 'ACTIVA', sesiones_restantes: 5, bolsas: null });
  });
});

test('si la tarifa pasó a cuota o a clase suelta, el ciclo nuevo es el de esa tarifa; con lo que traía, no', async () => {
  await conEstudio(async c => {
    for (const [tipo, sesiones, extra] of [['MENSUAL', null, { validez_dias: null, periodicidad_meses: 1 }], ['PUNTUAL', 1, {}]] as const) {
      const plan = await c.tarifa(MIX);
      const vencida = { estado: 'CANCELADA', fecha_inicio: dia(-40), fecha_fin: dia(-10) };
      const suyas = [await c.comprar(plan, { ...vencida, sesiones_restantes: 3 }), await c.comprar(plan, { ...vencida, sesiones_restantes: 4 })];
      const { error } = await admin.from('planes_tarifa').update({ tipo, reparto_sesiones: null, sesiones, ...extra }).eq('id', plan);
      assert.ok(!error, error?.message);
      for (const sus of suyas) {
        assert.match((await admin.from('suscripciones').update({ estado: 'ACTIVA', bolsas: null }).eq('id', sus)).error?.message ?? 'viva', /BONO_COMBINADO_FOTO_FIJA/);
        const r = await reactivar(c, sus, 'NUEVO_CICLO', 69, { importe: 69, fecha_fin: dia(30), sesiones_restantes: sesiones });
        assert.ok(!r.error, `${tipo}: ${r.error?.message}`);
        assert.deepEqual(await compra(sus), { estado: 'ACTIVA', sesiones_restantes: sesiones, bolsas: null });
        await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', sus);
      }
    }
  });
});

test('un bono normal cancelado se reactiva como siempre, también si su tarifa pasó después a repartir', async () => {
  await conEstudio(async c => {
    const normal = idUnico('plan');
    await c.meter('planes_tarifa', { id: normal, studio_id: c.studioId, nombre: 'Bono 10', precio: 100, tipo: 'BONO', sesiones: 10, validez_dias: 60 });
    const [antes, despues] = [await c.comprar(normal, { estado: 'CANCELADA', sesiones_restantes: 3, fecha_fin: dia(20) }), await c.comprar(normal, { estado: 'CANCELADA', sesiones_restantes: 2, fecha_fin: dia(20) })];
    for (const s of [antes, despues]) await pagada(c, s);
    const esperado = (n: number) => ({ estado: 'ACTIVA', sesiones_restantes: n, bolsas: null });
    assert.ok(!(await reactivar(c, antes, 'PERIODO_PAGADO')).error);
    assert.deepEqual(await compra(antes), esperado(3));
    // Lo que se compró sin repartir sigue sin repartir: son las sesiones que pagó.
    await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', antes);
    const reparto = MIX.map(g => ({ ...g, tipos: g.tipos.map(c.tipoId) }));
    const { error } = await admin.from('planes_tarifa').update({ reparto_sesiones: reparto, sesiones: 4 }).eq('id', normal);
    assert.ok(!error, error?.message);
    assert.ok(!(await reactivar(c, despues, 'PERIODO_PAGADO')).error);
    assert.deepEqual(await compra(despues), esperado(2));
  });
});

test('una compra ya terminada que entra sin saldo no se inventa ninguno', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    for (const estado of ['CANCELADA', 'EXPIRADA']) {
      const sus = await c.comprar(plan, { estado, sesiones_restantes: null, fecha_fin: dia(10) });
      const { data } = await admin.from('suscripciones').select('sesiones_restantes, bolsas').eq('id', sus).single();
      assert.deepEqual(data, { sesiones_restantes: null, bolsas: [] });
    }
  });
});

test('desde el panel no se pueden tocar las bolsas, y otro estudio ni las ve', async () => {
  const ajeno = await crearStudioConPropietaria(admin);
  try {
    await conEstudio(async c => {
      const sus = await c.comprar(await c.tarifa(MIX));
      const reserva = await c.si('reformer', dia(1));
      const p = c.studio.comoPropietaria;
      const { data: fila } = await p.from('suscripciones').select('bolsas').eq('id', sus).single();
      const bolsas = (fila as { bolsas: Bolsa[] }).bolsas;
      await p.from('suscripciones').update({ bolsas: bolsas.map(b => ({ ...b, restantes: b.sesiones })), sesiones_restantes: 4 }).eq('id', sus);
      const tras = await c.queda(sus);
      assert.deepEqual(tras, { total: 3, bolsas: [1, 2] }, 'ni volver a llenarlo');
      const inventadas = await p.from('suscripciones').update({ bolsas: [{ ...bolsas[0], sesiones: 50, restantes: 50 }], sesiones_restantes: 50 }).eq('id', sus);
      assert.ok(inventadas.error);
      await p.from('reservas').update({ bono_grupo_id: 'g2' }).eq('id', reserva);
      const { data: r } = await admin.from('reservas').select('bono_grupo_id').eq('id', reserva).single();
      assert.deepEqual(r, { bono_grupo_id: 'g1' });
      const { data: visto } = await ajeno.comoPropietaria.from('suscripciones').select('id, bolsas').eq('id', sus);
      assert.deepEqual(visto, []);
      for (const [fn, args] of [
        ['elegir_bono_consumible', { p_studio_id: c.studioId, p_socio_id: c.socio, p_tipo_clase_id: c.tipoId('yoga') }],
        ['bono_de_respaldo', { p_studio_id: c.studioId, p_socio_id: c.socio, p_tipo_clase_id: c.tipoId('yoga') }],
        ['socio_tiene_entitlement_activo', { p_studio_id: c.studioId, p_socio_id: c.socio, p_tipo_clase_id: c.tipoId('yoga') }],
        ['bolsas_mover', { p_bolsas: bolsas, p_bolsa_id: 'g1', p_delta: 1 }],
      ] as const) assert.ok((await p.rpc(fn, args)).error, `${fn} no es para el navegador`);
    });
  } finally {
    await limpiarFixtures(admin, [ajeno]);
  }
});

test('no se renueva: ni a mano ni por el camino de los bonos', async () => {
  await conEstudio(async c => {
    const sus = await c.comprar(await c.tarifa(MIX));
    await c.si('reformer', dia(1));
    const recibo = idUnico('rec');
    await c.meter('recibos', { id: recibo, studio_id: c.studioId, socio_id: c.socio, suscripcion_id: sus, concepto: 'Renovación', importe: 69, estado: 'COBRADO', es_renovacion: true, fecha_vencimiento: HOY });
    const { data } = await admin.rpc('renovar_bono_idempotente', { p_studio_id: c.studioId, p_recibo_id: recibo, p_sesiones: 4 });
    assert.ok(data == null || (Array.isArray(data) && data.length === 0), JSON.stringify(data));
    assert.deepEqual(await c.queda(sus), { total: 3, bolsas: [1, 2] });

    // Una compra importada ya terminada no sabe de qué actividad es su saldo: renovarla la devolvería a la vida con sesiones que valen para todo.
    const vieja = await c.comprar(await c.tarifa(MIX), { estado: 'EXPIRADA', sesiones_restantes: 1, fecha_fin: dia(-5) });
    const suyo = idUnico('rec');
    await c.meter('recibos', { id: suyo, studio_id: c.studioId, socio_id: c.socio, suscripcion_id: vieja, concepto: 'Renovación', importe: 69, estado: 'COBRADO', es_renovacion: true, fecha_vencimiento: HOY });
    assert.equal((await admin.rpc('renovar_bono_idempotente', { p_studio_id: c.studioId, p_recibo_id: suyo, p_sesiones: 4 })).data, null);
    const { data: igual } = await admin.from('suscripciones').select('estado, sesiones_restantes, bolsas').eq('id', vieja).single();
    assert.deepEqual(igual, { estado: 'EXPIRADA', sesiones_restantes: 1, bolsas: [] });
  });
});

test('con una cuota que reparte igual: paga la cuota, y el bono solo cuando a ella se le acaba esa actividad', async () => {
  await conEstudio(async c => {
    const cuota = idUnico('plan');
    await c.meter('planes_tarifa', {
      id: cuota, studio_id: c.studioId, nombre: 'Cuota', precio: 69, tipo: 'MENSUAL',
      reparto_sesiones: [{ id: 'g1', sesiones: 1, tipos: [c.tipoId('reformer')] }, { id: 'g2', sesiones: 1, tipos: [c.tipoId('yoga')] }],
    });
    for (const t of ['reformer', 'yoga'] as const) await c.meter('plan_tipos_clase', { studio_id: c.studioId, plan_id: cuota, tipo_clase_id: c.tipoId(t) });
    await c.comprar(cuota, { fecha_fin: dia(27), sesiones_restantes: null });
    const bono = await c.comprar(await c.tarifa(MIX));
    await c.si('reformer', dia(1));
    assert.deepEqual((await c.queda(bono)).bolsas, [2, 2]);
    const segunda = await c.si('reformer', dia(2));
    assert.deepEqual((await c.queda(bono)).bolsas, [1, 2]);
    await c.cancelar(segunda);
    assert.deepEqual((await c.queda(bono)).bolsas, [2, 2]);
    // Aforo de clases fijas: la de quien paga con cuota repartida no ocupa por sí sola (gasta de su cupo); la de quien solo tiene
    // un bono combinado sí, como con cualquier otro bono.
    const sala = idUnico('sala');
    await c.meter('salas', { id: sala, studio_id: c.studioId, nombre: 'Sala', capacidad: 10 });
    const sesion = await c.clase('reformer', dia(9));
    assert.ok(!(await admin.from('sesiones').update({ sala_id: sala }).eq('id', sesion)).error);
    const { data: s } = await admin.from('sesiones').select('inicio').eq('id', sesion).single();
    const [h, m] = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s!.inicio)).split(':');
    const fijas = async () => {
      const { data, error } = await admin.rpc('capacidad_sesiones', { p_studio_id: c.studioId, p_desde: HOY, p_hasta: dia(20) });
      assert.ok(!error, error?.message);
      return (data as { sesion_id: string; fijas: number }[]).find(x => x.sesion_id === sesion)?.fijas;
    };
    const fija = (socio_id: string) => c.meter('plazas_fijas', {
      id: idUnico('pf'), studio_id: c.studioId, socio_id, dia_semana: new Date(`${dia(9)}T12:00:00Z`).getUTCDay(), hora_inicio: `${h}:${m}`, sala_id: sala, vigencia_desde: HOY,
    });
    await fija(c.socio);
    assert.equal(await fijas(), 0);
    const otra = await crearSocia(admin, c.studioId);
    await c.comprar(await c.tarifa(MIX), { socio_id: otra });
    await fija(otra);
    assert.equal(await fijas(), 1);
  });
});

test('reactivar con ciclo nuevo hace una foto nueva; la reserva pagada con otro bono no la cubre gratis', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const sus = await c.comprar(plan);
    const anterior = await c.si('reformer', dia(1));
    assert.ok(!(await admin.from('suscripciones').update({ estado: 'CANCELADA', sesiones_restantes: 0 }).eq('id', sus)).error);
    const sql = sqlLocal();
    try {
      const [{ f }] = await sql<{ f: string }[]>`select public.bolsas_desde(p.reparto_sesiones, true)::text as f from public.planes_tarifa p where p.id = ${plan}`;
      const { error } = await admin.from('suscripciones').update({ estado: 'ACTIVA', sesiones_restantes: 4, bolsas: JSON.parse(f) }).eq('id', sus);
      assert.ok(!error, error?.message);
    } finally {
      await sql.end();
    }
    assert.deepEqual(await c.queda(sus), { total: 4, bolsas: [2, 2] });
    // Nombrar un bono que no paga esa actividad no deja la clase confirmada sin cobrar.
    const r = await c.reservar(await c.clase('otra', dia(4)), { extra: { p_exigir_entitlement: false, p_consumir_suscripcion_id: sus } });
    assert.match(r.error ?? 'entró', /SIN_ENTITLEMENT/);
    // Ni una actividad cuya bolsa está vacía, aunque quede saldo en la otra.
    for (const n of [2, 3]) await c.si('reformer', dia(n));
    const vacia = await c.reservar(await c.clase('reformer', dia(5)), { extra: { p_exigir_entitlement: false, p_consumir_suscripcion_id: sus } });
    assert.match(vacia.error ?? 'entró', /SIN_ENTITLEMENT/);
    // Cancelar lo que se reservó con la compra anterior no devuelve a esta.
    await c.cancelar(anterior);
    assert.deepEqual(await c.queda(sus), { total: 2, bolsas: [0, 2] });
  });
});

test('una renovación por cobrar o por entregar impide que su tarifa pase a repartir: se cobraría sin poder darla', async () => {
  await conEstudio(async c => {
    const reparto = MIX.map(g => ({ ...g, tipos: g.tipos.map(c.tipoId) }));
    const probar = async (recibo: Record<string, unknown>) => {
      const plan = idUnico('plan');
      await c.meter('planes_tarifa', { id: plan, studio_id: c.studioId, nombre: 'Bono 4', precio: 60, tipo: 'BONO', sesiones: 4, validez_dias: 30 });
      const sus = await c.comprar(plan, { estado: 'EXPIRADA', sesiones_restantes: 0, fecha_fin: dia(-3) });
      const id = idUnico('rec');
      await c.meter('recibos', { id, studio_id: c.studioId, socio_id: c.socio, suscripcion_id: sus, concepto: 'Renovación', importe: 60, es_renovacion: true, fecha_vencimiento: HOY, ...recibo });
      const { error } = await admin.from('planes_tarifa').update({ reparto_sesiones: reparto }).eq('id', plan);
      return { id, sus, error: error?.message ?? null };
    };
    const cobrado = { estado: 'COBRADO', fecha_cobro: HOY };
    // Cobrada hace un momento y sin decir aún qué entregó: el cobro y la entrega son dos pasos.
    for (const recibo of [{ estado: 'PENDIENTE' }, { estado: 'EN_CURSO' }, { estado: 'FALLIDO' }, { estado: 'DEVUELTO' }, { ...cobrado, entrega_pendiente_desde: new Date().toISOString() }, cobrado,
      { ...cobrado, metodo_cobro: 'SEPA' }, { ...cobrado, conciliado_por: 'conciliador' }]) {
      const r = await probar(recibo);
      assert.match(r.error ?? 'cambió', /TARIFA_CON_CLIENTES/, JSON.stringify(recibo));
      // Sigue siendo la renovación de siempre: al cobrarla, se entrega.
      await admin.from('recibos').update(cobrado).eq('id', r.id);
      assert.equal((await admin.rpc('renovar_bono_idempotente', { p_studio_id: c.studioId, p_recibo_id: r.id, p_sesiones: 4 })).data, 4);
      assert.deepEqual(await compra(r.sus), { estado: 'ACTIVA', sesiones_restantes: 4, bolsas: null });
      await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', r.sus);
    }
    // Lo ya cerrado, lo que no renueva y la deuda de una cuota cancelada (que no entrega nada) no estorban.
    for (const recibo of [{ ...cobrado, entrega_tipo: 'BONO' }, { ...cobrado, fecha_cobro: dia(-40) }, { estado: 'ANULADO', anulado_en: new Date().toISOString() }, { estado: 'PENDIENTE', es_renovacion: false },
      { estado: 'PENDIENTE', tras_cancelar_cuota: 'SIN_REINTENTOS' }, { estado: 'DEVUELTO', importe_devuelto: 60 }]) {
      assert.equal((await probar(recibo)).error, null, JSON.stringify(recibo));
    }
  });
});

test('cancelar lo reservado con la compra anterior: vuelve a su bolsa si es la misma compra, y nunca a un ciclo nuevo', async () => {
  await conEstudio(async c => {
    const plan = await c.tarifa(MIX);
    const reparto = MIX.map(g => ({ ...g, tipos: g.tipos.map(c.tipoId) }));
    const poner = async (tabla: string, id: string, cambio: Record<string, unknown>) => {
      const { error } = await admin.from(tabla).update(cambio).eq('id', id);
      assert.ok(!error, error?.message);
    };
    const vencer = (sus: string, extra: Record<string, unknown> = {}) => poner('suscripciones', sus, { estado: 'CANCELADA', fecha_inicio: dia(-31), fecha_fin: dia(-1), ...extra });
    const cicloNuevo = async (sus: string, sesiones: number) => {
      const { error } = await reactivar(c, sus, 'NUEVO_CICLO', 69, { importe: 69, fecha_fin: dia(30), sesiones_restantes: sesiones });
      assert.ok(!error, error?.message);
    };

    // La misma compra, que vuelve con lo que le quedaba: lo suyo es suyo, una sola vez.
    const misma = await c.comprar(plan);
    await pagada(c, misma);
    const suya = await c.si('reformer', dia(1));
    await poner('suscripciones', misma, { estado: 'CANCELADA' });
    assert.ok(!(await reactivar(c, misma, 'PERIODO_PAGADO')).error);
    assert.deepEqual((await c.queda(misma)).bolsas, [1, 2]);
    for (let n = 0; n < 2; n++) await c.cancelar(suya);
    assert.deepEqual((await c.queda(misma)).bolsas, [2, 2]);

    // Caducada y con otra compra aparte: vuelve a la caducada (que no revive), no a la nueva.
    const vieja = await c.si('yoga', dia(2));
    await poner('suscripciones', misma, { estado: 'EXPIRADA', fecha_fin: dia(-1) });
    const nueva = await c.comprar(plan);
    await c.si('yoga', dia(3));
    await c.cancelar(vieja);
    assert.deepEqual([(await c.queda(misma)).bolsas, (await c.queda(nueva)).bolsas], [[2, 2], [2, 1]]);
    assert.equal((await compra(misma))?.estado, 'EXPIRADA');
    await vencer(nueva);

    // Ciclo nuevo con las bolsas igual de llenas que estaban (el estudio las había rellenado a mano).
    const rellenada = await c.comprar(plan);
    const [deAntes, deDosAntes] = [await c.si('reformer', dia(4)), await c.si('yoga', dia(10))];
    await poner('suscripciones', rellenada, { sesiones_restantes: 4 });
    await vencer(rellenada);
    await cicloNuevo(rellenada, 4);
    await c.si('reformer', dia(5));
    await c.cancelar(deAntes);
    assert.deepEqual((await c.queda(rellenada)).bolsas, [1, 2]);
    const marca = async (id: string) => (await admin.from('reservas').select('bono_grupo_id').eq('id', id).single()).data?.bono_grupo_id;
    assert.equal(await marca(deDosAntes), 'ciclo-anterior');

    // La tarifa deja de repartir: el ciclo nuevo es un bono normal, y lo de la bolsa de antes tampoco se le suma.
    const deBolsa = await c.si('yoga', dia(6));
    await vencer(rellenada);
    await poner('planes_tarifa', plan, { reparto_sesiones: null, sesiones: 4 });
    await cicloNuevo(rellenada, 4);
    const deNormal = await c.si('yoga', dia(7));
    // Ni la del ciclo anterior ni la de dos ciclos antes.
    for (const id of [deBolsa, deDosAntes]) await c.cancelar(id);
    assert.deepEqual(await compra(rellenada), { estado: 'ACTIVA', sesiones_restantes: 3, bolsas: null });
    // Lo reservado con el bono normal sí vuelve, como siempre.
    await c.cancelar(deNormal);
    assert.equal((await compra(rellenada))?.sesiones_restantes, 4);

    // Y vuelve a repartir: lo reservado sin bolsa no entra en ninguna.
    const sinBolsa = await c.si('fuerza', dia(8));
    await vencer(rellenada);
    await poner('planes_tarifa', plan, { reparto_sesiones: reparto, sesiones: 4 });
    await cicloNuevo(rellenada, 4);
    await c.si('fuerza', dia(9));
    await c.cancelar(sinBolsa);
    assert.deepEqual((await c.queda(rellenada)).bolsas, [2, 1]);
    await vencer(rellenada);

    // Todo el mismo día, devuelto el primer pago, con las bolsas llenas y la misma fecha: tampoco.
    const deHoy = await c.comprar(plan);
    await c.meter('recibos', { id: idUnico('rec'), studio_id: c.studioId, socio_id: c.socio, suscripcion_id: deHoy, concepto: 'Compra', importe: 69, importe_devuelto: 69, estado: 'DEVUELTO', fecha_vencimiento: HOY });
    const primera = await c.si('reformer', dia(11));
    await poner('suscripciones', deHoy, { sesiones_restantes: 4 });
    await poner('suscripciones', deHoy, { estado: 'CANCELADA' });
    await cicloNuevo(deHoy, 4);
    await c.si('reformer', dia(12));
    await c.cancelar(primera);
    assert.deepEqual((await c.queda(deHoy)).bolsas, [1, 2]);
  });
});

test('al cambiar de mes la cuota vuelve a 2 + 2 sin arrastrar; el bono no se rellena y vale hasta su día, sean los que sean los de su tarifa', async () => {
  await conEstudio(async c => {
    // Dos meses enteros por delante: así da igual qué día se ejecute.
    const mes = (n: number, d: number) => { const [a, m] = HOY.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, d, 12)).toISOString().slice(0, 10); };
    const cuota = idUnico('plan');
    await c.meter('planes_tarifa', {
      id: cuota, studio_id: c.studioId, nombre: 'Cuota', precio: 69, tipo: 'MENSUAL', periodicidad_meses: 1,
      reparto_sesiones: MIX.map(g => ({ ...g, tipos: g.tipos.map(c.tipoId) })),
    });
    for (const t of ['reformer', 'yoga', 'fuerza'] as const) await c.meter('plan_tipos_clase', { studio_id: c.studioId, plan_id: cuota, tipo_clase_id: c.tipoId(t) });
    // La misma cuota ya renovada: pagada hasta fin del segundo mes.
    const conCuota = await crearSocia(admin, c.studioId);
    await c.meter('suscripciones', { id: idUnico('sus'), studio_id: c.studioId, socio_id: conCuota, plan_id: cuota, estado: 'ACTIVA', fecha_inicio: HOY, fecha_fin: mes(3, 0) });
    const pide = async (t: Tipo, d: string) => {
      const r = await c.reservar(await c.clase(t, d), { socio: conCuota });
      return r.error === null ? r.estado : /[A-Z_]{6,}/.exec(r.error)?.[0];
    };
    const deLaCuota: unknown[] = [];
    for (const [t, d] of [['reformer', mes(1, 5)], ['yoga', mes(1, 6)]] as const) deLaCuota.push(await pide(t, d));
    for (const [t, d] of [['reformer', mes(2, 5)], ['reformer', mes(2, 6)], ['reformer', mes(2, 7)], ['yoga', mes(2, 8)], ['fuerza', mes(2, 9)], ['yoga', mes(2, 10)]] as const) deLaCuota.push(await pide(t, d));
    const [SI, NO] = ['CONFIRMADA', 'LIMITE_MENSUAL'];
    assert.deepEqual(deLaCuota, [SI, SI, SI, SI, NO, SI, SI, NO], 'cada mes 2 + 2, sin sumar lo que sobró');

    // El bono, con una caducidad que llega al segundo mes: la que diga su tarifa, contada desde la compra.
    const dias = Math.round((Date.parse(mes(2, 10)) - Date.parse(HOY)) / 86_400_000);
    const bono = await c.comprar(await c.tarifa(MIX, { validez_dias: dias }));
    assert.equal((await admin.from('suscripciones').select('fecha_fin').eq('id', bono).single()).data?.fecha_fin, mes(2, 10));
    await c.si('reformer', mes(1, 5));
    await c.si('yoga', mes(1, 6));
    assert.deepEqual((await c.queda(bono)).bolsas, [1, 1]);
    await c.si('reformer', mes(2, 5));
    await c.no('reformer', mes(2, 6));
    // Lo que queda en la otra bolsa entra el último día y ni uno después.
    await c.no('fuerza', mes(2, 11));
    await c.si('fuerza', mes(2, 10));
    assert.deepEqual(await c.queda(bono), { total: 0, bolsas: [0, 0] });
    const { data } = await admin.from('recibos').select('id').eq('studio_id', c.studioId);
    assert.deepEqual(data, [], 'ni la base crea recibos por su cuenta');
  });
});
