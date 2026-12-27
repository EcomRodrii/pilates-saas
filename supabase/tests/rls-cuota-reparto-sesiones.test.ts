// Cuotas con las sesiones repartidas por actividad (`planes_tarifa.reparto_sesiones`), contra una base de datos real.
// La cuota de referencia: 2 de Reformer + 2 compartidas entre Yoga y Fuerza. Fechas en 2028 para que sigan en el futuro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { leerRepartoDeSocia } from '../../lib/student/mis-bonos-servidor.ts';
import { COLUMNAS_DESENLACE, desenlaceDeCancelacion, type ReservaCancelada } from '../../lib/reservas/desenlace-cancelacion.ts';
import { desenlacesDeSusCanceladas } from '../../lib/reservas/desenlaces-de-la-socia.ts';

const admin = clienteAdminLocal();

// Desde la migr. 20261220203152 la base no deja ENTRAR en una segunda cuota mensual. Estos casos comprueban que las
// reservas se defienden igual ante un dato HEREDADO de antes (dos cuotas solapadas): se inserta saltándose los
// triggers solo en esta conexión local de pruebas.
async function meterCuotaHeredada(fila: Record<string, unknown>) {
  const sql = sqlLocal();
  try {
    await sql.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into public.suscripciones ${tx(fila)}`;
    });
  } finally {
    await sql.end();
  }
}
async function meterSuscripcion(fila: Record<string, unknown>) {
  const { error } = await admin.from('suscripciones').insert(fila);
  if (error && /CUOTA_YA_ACTIVA/.test(error.message)) return meterCuotaHeredada(fila);
  assert.ok(!error, `suscripciones: ${error?.message}`);
}
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-reparto-${process.pid}-${Date.now()}-${contador++}`;

type Tipo = 'reformer' | 'yoga' | 'fuerza' | 'red';
type Grupo = { id: string; sesiones: number; tipos: Tipo[] };
const MIX4: Grupo[] = [{ id: 'g1', sesiones: 2, tipos: ['reformer'] }, { id: 'g2', sesiones: 2, tipos: ['yoga', 'fuerza'] }];
const A_TIEMPO = 1;
const SIEMPRE_TARDE = 720;

interface Ctx {
  studioId: string;
  socio: string;
  tipoId: (t: Tipo) => string;
  cuota: (o: { grupos: Grupo[] | null; gasta?: boolean; socio?: string }) => Promise<{ sus: string; plan: string }>;
  bono: (saldo: number) => Promise<string>;
  /** `horaUtc`: hora fija ("07", "20"…); por defecto va rotando entre las 06 y las 19. */
  clase: (t: Tipo, dia: string, aforo?: number, horaUtc?: string) => Promise<string>;
  reservar: (sesion: string, socio?: string) => Promise<{ id: string; error: string | null }>;
  si: (t: Tipo, dia: string) => Promise<string>;
  no: (t: Tipo, dia: string) => Promise<void>;
  /** `horasAntes`: a cuántas horas de la clase se cancela (por defecto 48). */
  cancelar: (reservaId: string, horasAntes?: number) => Promise<void>;
}

async function conEstudio(ventanaHoras: number, prueba: (c: Ctx) => Promise<void>) {
  const studio: StudioFixture = await crearStudioConPropietaria(admin);
  const studioId = studio.studioId;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  try {
    const { error: eSt } = await admin.from('studios').update({ cancelacion_ventana_horas: ventanaHoras }).eq('id', studioId);
    assert.ok(!eSt, eSt?.message);
    const tipos: Record<Tipo, string> = { reformer: idUnico('tc'), yoga: idUnico('tc'), fuerza: idUnico('tc'), red: idUnico('tc') };
    for (const [nombre, id] of Object.entries(tipos)) await meter('tipos_clase', { id, studio_id: studioId, nombre });
    const socio = await crearSocia(admin, studioId);
    let hora = 6;

    const reservar = async (sesion: string, quien = socio) => {
      const id = idUnico('res');
      const { error } = await admin.rpc('reservar_plaza', {
        p_studio_id: studioId, p_sesion_id: sesion, p_socio_id: quien, p_reserva_id: id, p_spot_id: null,
      });
      return { id, error: error?.message ?? null };
    };
    const clase = async (t: Tipo, dia: string, aforo = 10, horaUtc?: string) => {
      const id = idUnico('ses');
      const h = horaUtc ?? String(hora++ % 14 + 6).padStart(2, '0');
      await meter('sesiones', {
        id, studio_id: studioId, tipo_clase_id: tipos[t], aforo_maximo: aforo,
        inicio: `${dia}T${h}:00:00Z`, fin: `${dia}T${h}:50:00Z`,
      });
      return id;
    };

    await prueba({
      studioId, socio,
      tipoId: t => tipos[t],
      clase, reservar,
      cuota: async ({ grupos, gasta = false, socio: quien = socio }) => {
        const plan = idUnico('plan');
        const reparto = grupos?.map(g => ({ ...g, tipos: g.tipos.map(t => tipos[t]) })) ?? null;
        await meter('planes_tarifa', {
          id: plan, studio_id: studioId, nombre: 'Cuota', precio: 69, tipo: 'MENSUAL',
          cancelacion_tardia_gasta_clase: gasta, ...(reparto ? { reparto_sesiones: reparto } : {}),
        });
        for (const tipoId of new Set((reparto ?? []).flatMap(g => g.tipos))) {
          await meter('plan_tipos_clase', { studio_id: studioId, plan_id: plan, tipo_clase_id: tipoId });
        }
        const sus = idUnico('sus');
        await meterSuscripcion({
          id: sus, studio_id: studioId, socio_id: quien, plan_id: plan, estado: 'ACTIVA',
          fecha_inicio: '2028-01-18', fecha_fin: '2028-02-18', sesiones_restantes: null,
        });
        return { sus, plan };
      },
      bono: async saldo => {
        const plan = idUnico('plan');
        await meter('planes_tarifa', { id: plan, studio_id: studioId, nombre: 'Bono', precio: 50, tipo: 'BONO', sesiones: saldo });
        const sus = idUnico('sus');
        await meter('suscripciones', { id: sus, studio_id: studioId, socio_id: socio, plan_id: plan, estado: 'ACTIVA', fecha_inicio: '2028-01-18', sesiones_restantes: saldo });
        return sus;
      },
      si: async (t, dia) => {
        const r = await reservar(await clase(t, dia));
        assert.equal(r.error, null, `${t} el ${dia} tenía que entrar`);
        return r.id;
      },
      no: async (t, dia) => {
        const r = await reservar(await clase(t, dia));
        assert.match(r.error ?? 'entró', /LIMITE_MENSUAL/, `${t} el ${dia} tenía que rechazarse`);
      },
      cancelar: async (reservaId, horasAntes = 48) => {
        // La ventana máxima del estudio son 720 h: para cancelar «tarde» la clase se acerca un momento y luego vuelve.
        const { data, error: e0 } = await admin.from('reservas').select('sesion_id, sesiones!inner(inicio, fin)').eq('id', reservaId).single();
        assert.ok(!e0, e0?.message);
        const fila = data as unknown as { sesion_id: string; sesiones: { inicio: string; fin: string } };
        const cerca = new Date(Date.now() + horasAntes * 3600_000);
        const mover = async (inicio: string, fin: string) => {
          const { error } = await admin.from('sesiones').update({ inicio, fin }).eq('id', fila.sesion_id);
          assert.ok(!error, error?.message);
        };
        await mover(cerca.toISOString(), new Date(cerca.getTime() + 3000_000).toISOString());
        const { error } = await admin.rpc('cancelar_reserva_plaza', {
          p_studio_id: studioId, p_reserva_id: reservaId, p_socio_id: null, p_omitir_penalizacion: false,
        });
        await mover(fila.sesiones.inicio, fila.sesiones.fin);
        assert.ok(!error, error?.message);
      },
    });
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

test('una cuota normal sigue igual: sin reparto no hay saldo ni se vincula la reserva', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: null });
    for (let d = 19; d <= 24; d++) {
      const id = await c.si('reformer', `2028-01-${d}`);
      const { data } = await admin.from('reservas').select('cuota_suscripcion_id, cuota_grupo_id').eq('id', id).single();
      assert.deepEqual(data, { cuota_suscripcion_id: null, cuota_grupo_id: null });
    }
  });
});

test('Mix 4: dos de Reformer y la tercera no, aunque le sobren las de suelo', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    await c.no('reformer', '2028-01-21');
    await c.si('yoga', '2028-01-22');
  });
});

test('Mix 4: las dos de suelo se comparten entre Yoga y Fuerza', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('yoga', '2028-01-19');
    await c.si('fuerza', '2028-01-20');
    await c.no('yoga', '2028-01-21');
    await c.no('fuerza', '2028-01-24');
    await c.si('reformer', '2028-01-25');
  });
});

test('otra combinación: 3 de Reformer + 1 de Yoga + 2 de Fuerza', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: [{ id: 'a', sesiones: 3, tipos: ['reformer'] }, { id: 'b', sesiones: 1, tipos: ['yoga'] }, { id: 'c', sesiones: 2, tipos: ['fuerza'] }] });
    for (const d of ['19', '20', '21']) await c.si('reformer', `2028-01-${d}`);
    await c.no('reformer', '2028-01-22');
    await c.si('yoga', '2028-01-23');
    await c.no('yoga', '2028-01-24');
    await c.si('fuerza', '2028-01-25');
    await c.si('fuerza', '2028-01-26');
    await c.no('fuerza', '2028-01-27');
  });
});

test('la reserva queda vinculada a la cuota y al grupo que la paga', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    const id = await c.si('fuerza', '2028-01-19');
    const { data } = await admin.from('reservas').select('cuota_suscripcion_id, cuota_grupo_id').eq('id', id).single();
    assert.deepEqual(data, { cuota_suscripcion_id: sus, cuota_grupo_id: 'g2' });
  });
});

test('con el grupo agotado, la clase la paga un bono que la cubra (el tope es de la cuota, no del bono)', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    const bono = await c.bono(1);
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    const tercera = await c.si('reformer', '2028-01-21');
    const { data: res } = await admin.from('reservas').select('cuota_suscripcion_id, bono_suscripcion_id').eq('id', tercera).single();
    assert.deepEqual(res, { cuota_suscripcion_id: null, bono_suscripcion_id: bono });
    const { data } = await admin.from('suscripciones').select('sesiones_restantes').eq('id', bono).single();
    assert.equal(data?.sesiones_restantes, 0);
    await c.no('reformer', '2028-01-22');
  });
});

test('cancelar a tiempo devuelve la sesión a su mismo grupo', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4, gasta: true });
    const primera = await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    await c.si('yoga', '2028-01-21');
    await c.si('yoga', '2028-01-22');
    await c.cancelar(primera);
    await c.no('fuerza', '2028-01-24');
    await c.si('reformer', '2028-01-25');
  });
});

test('cancelar tarde con la regla activada: sigue contando en su grupo', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    await c.cuota({ grupos: MIX4, gasta: true });
    await c.cancelar(await c.si('reformer', '2028-01-19'));
    await c.si('reformer', '2028-01-20');
    await c.no('reformer', '2028-01-21');
    await c.si('yoga', '2028-01-22');
    await c.si('fuerza', '2028-01-24');
  });
});

test('cancelar tarde sin la regla: la sesión vuelve', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.cancelar(await c.si('reformer', '2028-01-19'));
    await c.si('reformer', '2028-01-20');
    await c.si('reformer', '2028-01-21');
  });
});

test('ventana por tipo de clase (Reformer 8 h, el resto 2 h del estudio): decide qué cancelación devuelve el crédito a su grupo', async () => {
  await conEstudio(2, async c => {
    const { error } = await admin.from('tipos_clase').update({ ventana_cancelacion_horas: 8 }).eq('id', c.tipoId('reformer'));
    assert.ok(!error, error?.message);
    await c.cuota({ grupos: MIX4, gasta: true });
    // Reformer: a 5 h es tarde (ventana 8) y gasta el crédito de su grupo; a 9 h es a tiempo y lo devuelve.
    const r1 = await c.si('reformer', '2028-01-19');
    const r2 = await c.si('reformer', '2028-01-20');
    await c.cancelar(r1, 5);
    await c.no('reformer', '2028-01-21');
    await c.cancelar(r2, 9);
    await c.si('reformer', '2028-01-22');
    await c.no('reformer', '2028-01-23');
    // Yoga y Fuerza (ventana del estudio, 2 h): a 5 h es a tiempo y devuelve; a 1 h es tarde y gasta.
    const y = await c.si('yoga', '2028-01-24');
    const f = await c.si('fuerza', '2028-01-25');
    await c.cancelar(y, 5);
    await c.si('yoga', '2028-01-26');
    await c.cancelar(f, 1);
    await c.no('yoga', '2028-01-27');
  });
});

test('ventana por tipo de clase también en Red Pilates (8 h): a 5 h gasta el crédito de su grupo, a 9 h lo devuelve', async () => {
  await conEstudio(2, async c => {
    const { error } = await admin.from('tipos_clase').update({ ventana_cancelacion_horas: 8 }).eq('id', c.tipoId('red'));
    assert.ok(!error, error?.message);
    await c.cuota({ grupos: [{ id: 'g1', sesiones: 2, tipos: ['red'] }, { id: 'g2', sesiones: 2, tipos: ['yoga'] }], gasta: true });
    const r1 = await c.si('red', '2028-01-19');
    const r2 = await c.si('red', '2028-01-20');
    await c.cancelar(r1, 5);
    await c.no('red', '2028-01-21');
    await c.cancelar(r2, 9);
    await c.si('red', '2028-01-22');
    await c.no('red', '2028-01-23');
    // El otro grupo (Yoga, ventana del estudio de 2 h) no se mezcla: a 5 h es a tiempo y devuelve.
    const y = await c.si('yoga', '2028-01-24');
    await c.si('yoga', '2028-01-25');
    await c.cancelar(y, 5);
    await c.si('yoga', '2028-01-26');
  });
});

test('elegibilidad por tarifa: una cuota de solo Reformer no reserva Yoga ni Fuerza; Mix 4 sí reserva Yoga y Fuerza', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: [{ id: 'g1', sesiones: 4, tipos: ['reformer'] }] });
    const r = await c.reservar(await c.clase('yoga', '2028-01-19'));
    assert.ok(r.error, 'Yoga no está en ningún grupo de la tarifa: no tenía que entrar');
    const f = await c.reservar(await c.clase('fuerza', '2028-01-20'));
    assert.ok(f.error, 'Fuerza tampoco');
    await c.si('reformer', '2028-01-21');
  });
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('yoga', '2028-01-19');
    await c.si('fuerza', '2028-01-20');
  });
});

test('elegibilidad de Yoga: la decide el tipo de clase de cada grupo de la tarifa, no la hora del día; cada grupo con su cupo', async () => {
  // Tarifa de solo Yoga: entra a primera hora y a última, y no entran Reformer ni Fuerza.
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: [{ id: 'g1', sesiones: 4, tipos: ['yoga'] }] });
    assert.equal((await c.reservar(await c.clase('yoga', '2028-01-19', 10, '07'))).error, null, 'Yoga de mañana');
    assert.equal((await c.reservar(await c.clase('yoga', '2028-01-20', 10, '20'))).error, null, 'Yoga de tarde');
    assert.ok((await c.reservar(await c.clase('reformer', '2028-01-21', 10, '07'))).error, 'Reformer no está en la tarifa');
    assert.ok((await c.reservar(await c.clase('fuerza', '2028-01-22', 10, '20'))).error, 'Fuerza no está en la tarifa');
  });
  // Fusión 4 (2 Yoga + 2 Fuerza): agotado el grupo de Yoga, otro Yoga no entra aunque sobren las de Fuerza.
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: [{ id: 'g1', sesiones: 2, tipos: ['yoga'] }, { id: 'g2', sesiones: 2, tipos: ['fuerza'] }] });
    await c.si('yoga', '2028-01-19');
    await c.si('yoga', '2028-01-20');
    await c.no('yoga', '2028-01-21');
    await c.si('fuerza', '2028-01-22');
  });
});

test('dos cuotas solapadas: la regla de perder la clase de la otra no se le aplica', async () => {
  await conEstudio(SIEMPRE_TARDE, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.cuota({ grupos: null, gasta: true });
    const id = await c.si('reformer', '2028-01-19');
    await c.cancelar(id);
    const { data } = await admin.from('reservas').select('gasta_clase_cuota').eq('id', id).single();
    assert.equal(data?.gasta_clase_cuota, false);
  });
});

test('dos cuotas solapadas: con el grupo agotado no se gasta en silencio la otra cuota', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.cuota({ grupos: null });
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    await c.no('reformer', '2028-01-21');
  });
});

test('dos reservas a la vez para la última sesión de Reformer: entra una', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    const clases = [];
    for (let d = 20; d <= 25; d++) clases.push(await c.clase('reformer', `2028-01-${d}`));
    const res = await Promise.all(clases.map(s => c.reservar(s)));
    assert.equal(res.filter(r => r.error === null).length, 1);
    assert.ok(res.filter(r => r.error !== null).every(r => /LIMITE_MENSUAL/.test(r.error!)));
  });
});

test('dos confirmaciones directas a la vez, sin pasar por reservar_plaza: entra una', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    const clases = [];
    for (let d = 20; d <= 25; d++) clases.push(await c.clase('reformer', `2028-01-${d}`));
    const res = await Promise.all(clases.map(s => admin.from('reservas')
      .insert({ id: idUnico('res'), studio_id: c.studioId, sesion_id: s, socio_id: c.socio, estado: 'CONFIRMADA' })));
    assert.equal(res.filter(r => !r.error).length, 1);
  });
});

test('el periodo es el de cobro, no el mes natural: del 18 de enero al 18 de febrero son 2 de Reformer', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-18');
    await c.si('reformer', '2028-02-10');
    await c.no('reformer', '2028-02-16');
    await c.no('reformer', '2028-02-18');
  });
});

test('renovación sin arrastre: el periodo siguiente tiene 2, ni 3 aunque sobrara una', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    const { error } = await admin.from('suscripciones').update({ fecha_fin: '2028-03-18' }).eq('id', sus);
    assert.ok(!error, error?.message);
    await c.si('reformer', '2028-02-21');
    await c.si('reformer', '2028-02-23');
    await c.no('reformer', '2028-02-25');
  });
});

test('cuota alineada al día 1: los periodos son meses enteros, también tras febrero', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    const { error } = await admin.from('suscripciones').update({ fecha_fin: '2028-02-29' }).eq('id', sus);
    assert.ok(!error, error?.message);
    await c.si('reformer', '2028-02-02');
    await c.si('reformer', '2028-02-28');
    await c.no('reformer', '2028-02-29');
    await c.si('reformer', '2028-03-30');
    await c.si('reformer', '2028-03-31');
    await c.no('reformer', '2028-03-29');
  });
});

test('la lista de espera no le confirma una plaza de un grupo agotado', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    const otra = await crearSocia(admin, c.studioId);
    await c.cuota({ grupos: null, socio: otra });
    const llena = await c.clase('reformer', '2028-01-26', 1);
    const deOtra = await c.reservar(llena, otra);
    assert.equal(deOtra.error, null);
    const espera = await c.reservar(llena);
    assert.equal(espera.error, null);
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    await c.cancelar(deOtra.id);
    const { error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: c.studioId, p_sesion_id: llena, p_plazo_minutos: 0 });
    assert.ok(!error, error?.message);
    const { data } = await admin.from('reservas').select('estado').eq('id', espera.id).single();
    assert.equal(data?.estado, 'LISTA_ESPERA');
  });
});

test('plazas fijas: una cuota repartida no cubre clase fija (todavía no es compatible)', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    const { data, error } = await admin.rpc('cuota_cubre_plaza_fija', {
      p_studio_id: c.studioId, p_socio_id: c.socio, p_tipo_clase_id: c.tipoId('reformer'), p_fecha: '2028-01-19',
    });
    assert.ok(!error, error?.message);
    assert.equal(data, false);
  });
});

test('la base de datos rechaza un reparto mal formado: actividad en dos filas, o cero sesiones', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const malos = [
      [{ id: 'a', sesiones: 2, tipos: ['x'] }, { id: 'b', sesiones: 2, tipos: ['x'] }],
      [{ id: 'a', sesiones: 0, tipos: ['x'] }],
      [{ id: 'a', sesiones: 2, tipos: [] }],
      [{ id: 'a', sesiones: 2, tipos: ['x'] }, { id: 'a', sesiones: 2, tipos: ['y'] }],
      [],
    ];
    for (const reparto of malos) {
      const { error } = await admin.from('planes_tarifa')
        .insert({ id: idUnico('plan'), studio_id: c.studioId, nombre: 'Mala', precio: 1, tipo: 'MENSUAL', reparto_sesiones: reparto });
      assert.ok(error, `tenía que rechazar ${JSON.stringify(reparto)}`);
    }
  });
});

test('una pausa alarga el periodo abierto, no regala otras dos', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    const poner = async (cambio: Record<string, unknown>) => {
      const { error } = await admin.from('suscripciones').update(cambio).eq('id', sus);
      assert.ok(!error, error?.message);
    };
    await poner({ estado: 'PAUSADA' });
    await poner({ estado: 'ACTIVA', fecha_fin: '2028-02-28' });
    await c.no('reformer', '2028-02-05');
    await c.no('reformer', '2028-02-27');
    await c.si('reformer', '2028-03-02');
    await c.si('reformer', '2028-03-05');
    await c.no('reformer', '2028-03-08');
  });
});

test('una tarifa que ya tienen clientes no se puede pasar a repartida', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { plan } = await c.cuota({ grupos: null });
    const { error } = await admin.from('planes_tarifa')
      .update({ reparto_sesiones: [{ id: 'a', sesiones: 2, tipos: [c.tipoId('reformer')] }] }).eq('id', plan);
    assert.match(error?.message ?? 'se guardó', /TARIFA_CON_CLIENTES/);
  });
});

test('el historial de antes del alta no gasta sesiones ni corta una importación', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    const hoy = new Date();
    const { error: e0 } = await admin.from('suscripciones')
      .update({ fecha_inicio: hoy.toISOString().slice(0, 10) }).eq('id', sus);
    assert.ok(!e0, e0?.message);
    for (const d of ['10', '11', '12']) {
      const id = idUnico('res');
      const { error } = await admin.from('reservas')
        .insert({ id, studio_id: c.studioId, sesion_id: await c.clase('reformer', `2025-06-${d}`), socio_id: c.socio, estado: 'ASISTIDA' });
      assert.equal(error, null);
      const { data } = await admin.from('reservas').select('cuota_suscripcion_id').eq('id', id).single();
      assert.equal(data?.cuota_suscripcion_id, null);
    }
  });
});

test('dos cuotas repartidas: agotada la primera, la segunda no paga en silencio', async () => {
  await conEstudio(A_TIEMPO, async c => {
    await c.cuota({ grupos: MIX4 });
    await c.cuota({ grupos: MIX4 });
    await c.si('reformer', '2028-01-19');
    await c.si('reformer', '2028-01-20');
    await c.no('reformer', '2028-01-21');
  });
});

test('una tarifa repartida que se queda sin actividades no pasa a ser ilimitada', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { plan } = await c.cuota({ grupos: [{ id: 'g1', sesiones: 2, tipos: ['reformer'] }] });
    const { error } = await admin.from('plan_tipos_clase').delete().eq('plan_id', plan);
    assert.ok(!error, error?.message);
    await c.no('yoga', '2028-01-19');
    await c.si('reformer', '2028-01-20');
  });
});

test('el saldo que ve la alumna es la misma cuenta que decide si reserva', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    const hoy = new Date();
    const dia = (n: number) => new Date(hoy.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    const { error: e0 } = await admin.from('suscripciones').update({ fecha_inicio: dia(-2), fecha_fin: dia(26) }).eq('id', sus);
    assert.ok(!e0, e0?.message);
    await c.si('reformer', dia(3));
    const cancelada = await c.si('yoga', dia(4));
    await c.si('fuerza', dia(5));
    const saldo = async () => {
      const { data, error } = await admin.rpc('saldo_cuota_reparto', { p_studio_id: c.studioId, p_suscripcion_id: sus });
      assert.ok(!error, error?.message);
      return (data as { grupo_id: string; sesiones: number; usadas: number }[]).map(f => `${f.grupo_id}:${f.usadas}/${f.sesiones}`);
    };
    assert.deepEqual(await saldo(), ['g1:1/2', 'g2:2/2']);
    await c.cancelar(cancelada);
    assert.deepEqual(await saldo(), ['g1:1/2', 'g2:1/2']);
  });
});

test('saldo de «Mi cuenta» y de la ficha: reservar lo gasta, cancelar a tiempo lo devuelve, y otro estudio no ve nada', async () => {
  const ajeno = await crearStudioConPropietaria(admin);
  try {
    await conEstudio(A_TIEMPO, async c => {
      const { sus } = await c.cuota({ grupos: MIX4 });
      const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      const { error: e0 } = await admin.from('suscripciones').update({ fecha_inicio: dia(-2), fecha_fin: dia(26) }).eq('id', sus);
      assert.ok(!e0, e0?.message);
      const ficha = async (studioId: string) =>
        (await leerRepartoDeSocia(admin, { studioId, socioId: c.socio }))
          .map(x => ({ sus: x.suscripcionId, filas: x.filas.map(f => `${f.usadas}/${f.sesiones}`) }));

      assert.deepEqual(await ficha(c.studioId), [{ sus, filas: ['0/2', '0/2'] }]);
      const reserva = await c.si('reformer', dia(3));
      assert.deepEqual(await ficha(c.studioId), [{ sus, filas: ['1/2', '0/2'] }]);
      await c.cancelar(reserva);
      assert.deepEqual(await ficha(c.studioId), [{ sus, filas: ['0/2', '0/2'] }]);

      // Lo que el historial dice de cada cancelada sale de la fila real que deja la base, y cuadra con el saldo.
      const desenlace = async (id: string) => {
        const { data, error } = await admin.from('reservas').select(COLUMNAS_DESENLACE).eq('id', id).single();
        assert.ok(!error, error?.message);
        const r = data as unknown as ReservaCancelada & { sesiones: { cancelada: boolean | null } };
        return desenlaceDeCancelacion(r, { claseCancelada: r.sesiones.cancelada === true, recuperacionSinDevolver: false, teniaPlaza: true });
      };
      assert.equal(await desenlace(reserva), 'Sesión devuelta a su cuota · a tiempo');
      const { error: e1 } = await admin.from('planes_tarifa').update({ cancelacion_tardia_gasta_clase: true }).eq('studio_id', c.studioId);
      assert.ok(!e1, e1?.message);
      const tarde = await c.si('reformer', dia(4));
      await c.cancelar(tarde, 0.5);
      assert.deepEqual(await ficha(c.studioId), [{ sus, filas: ['1/2', '0/2'] }]);
      assert.equal(await desenlace(tarde), 'Sesión no devuelta: cuenta en su cuota · fuera de plazo');

      // Con el estudio de otra sesión no hay ni suscripción ni saldo, tampoco preguntando a la función directamente.
      assert.deepEqual(await ficha(ajeno.studioId), []);
      const { data, error } = await admin.rpc('saldo_cuota_reparto', { p_studio_id: ajeno.studioId, p_suscripcion_id: sus });
      assert.ok(!error, error?.message);
      assert.deepEqual(data, []);
    });
  } finally {
    await limpiarFixtures(admin, [ajeno]);
  }
});

test('lo que ella lee de sus canceladas sale de lo que deja el motor, y nadie más lo recibe', async () => {
  const ajeno = await crearStudioConPropietaria(admin);
  try {
    await conEstudio(A_TIEMPO, async c => {
      const mix = await c.cuota({ grupos: MIX4 });
      const otra = await crearSocia(admin, c.studioId);
      await c.cuota({ grupos: null, socio: otra });
      const aTiempo = await c.si('reformer', '2028-01-19');
      await c.cancelar(aTiempo);
      const { error } = await admin.from('planes_tarifa').update({ cancelacion_tardia_gasta_clase: true }).eq('studio_id', c.studioId);
      assert.ok(!error, error?.message);
      const tarde = await c.si('reformer', '2028-01-20');
      await c.cancelar(tarde, 0.5);
      const llena = await c.clase('reformer', '2028-01-26', 1);
      assert.equal((await c.reservar(llena, otra)).error, null);
      const espera = await c.reservar(llena);
      assert.equal(espera.error, null);
      await c.cancelar(espera.id);

      const leer = async (studioId: string, socioId: string) => Object.fromEntries(await desenlacesDeSusCanceladas(admin, {
        studioId, socioId, reservaIds: [aTiempo, tarde, espera.id], conRecuperacionSinDevolver: new Set(),
      }));
      assert.deepEqual(await leer(c.studioId, c.socio), {
        [aTiempo]: 'Sesión devuelta a tu cuota · a tiempo',
        [tarde]: 'Sesión no devuelta: cuenta en tu cuota · fuera de plazo',
        [espera.id]: 'No tenías plaza: no gastaste ninguna sesión',
      });
      // Otra clienta del mismo estudio, o la misma con otro estudio, no recibe nada de estas reservas.
      assert.deepEqual(await leer(c.studioId, otra), {});
      assert.deepEqual(await leer(ajeno.studioId, c.socio), {});

      // Vuelve a apuntarse a la clase que soltó tarde: la cuenta la reserva nueva, y de la vieja ya no se dice.
      const { data: suelta, error: e1 } = await admin.from('reservas').select('sesion_id').eq('id', tarde).single();
      assert.ok(!e1, e1?.message);
      assert.equal((await c.reservar(suelta!.sesion_id as string)).error, null);
      assert.equal((await leer(c.studioId, c.socio))[tarde], 'Cancelada · fuera de plazo');
      // Y con la cuota dada de baja ya no hay a qué devolver.
      const { error: e2 } = await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', mix.sus);
      assert.ok(!e2, e2?.message);
      assert.equal((await leer(c.studioId, c.socio))[aTiempo], 'Cancelada · a tiempo');
    });
  } finally {
    await limpiarFixtures(admin, [ajeno]);
  }
});

test('con dos cuotas repartidas, solo se enseña el saldo de la que paga', async () => {
  await conEstudio(A_TIEMPO, async c => {
    const { sus } = await c.cuota({ grupos: MIX4 });
    const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const { error: e0 } = await admin.from('suscripciones').update({ fecha_inicio: dia(-2), fecha_fin: dia(20) }).eq('id', sus);
    assert.ok(!e0, e0?.message);
    const { data: fila, error: e1 } = await admin.from('suscripciones').select('*').eq('id', sus).single();
    assert.ok(!e1, e1?.message);
    const otra = `${sus}-b`;
    await meterSuscripcion({ ...fila, id: otra, fecha_fin: dia(27) });
    const filas = async (id: string) => {
      const { data, error } = await admin.rpc('saldo_cuota_reparto', { p_studio_id: c.studioId, p_suscripcion_id: id });
      assert.ok(!error, error?.message);
      return (data as unknown[]).length;
    };
    assert.equal(await filas(sus), 2);
    assert.equal(await filas(otra), 0);
  });
});
