// Recurrencia cada N semanas, mensual y excepciones de una fecha (migración
// 20261222200000), contra Postgres de verdad (job `calidad-rls`).
import { filasDeSerieNueva } from '../../lib/series/preparar-serie.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal, crearSocia, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

let contador = 0;
const idUnico = (p: string) => `${p}-frec-${process.pid}-${Date.now()}-${contador++}`;

async function conEstudio(prueba: (studio: StudioFixture, salaId: string) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const salaId = idUnico('sala');
    const { error } = await admin.from('salas').insert({ id: salaId, studio_id: studio.studioId, nombre: 'Sala', capacidad: 8 });
    assert.ok(!error, error?.message);
    await prueba(studio, salaId);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

/** Un día de la semana concreto a partir de `hoy + minimo` (fechas como texto: sin Date de JS). */
async function proximo(dow: number, minimoDias: number): Promise<string> {
  const [r] = await sql<{ d: string }[]>`
    select (public.hoy_estudio() + ${minimoDias}::int
            + ((${dow}::int - extract(dow from public.hoy_estudio() + ${minimoDias}::int)::int + 7) % 7))::text as d`;
  return r.d;
}
async function masDias(d: string, n: number): Promise<string> {
  const [r] = await sql<{ d: string }[]>`select (${d}::date + ${n}::int)::text as d`;
  return r.d;
}

/** Las clases de una serie, creadas en UN insert (así nace la serie, como desde el panel). */
async function crearSerie(studioId: string, salaId: string, fechas: string[], hora = '18:30') {
  const serieId = idUnico('serie');
  await sql`
    insert into public.sesiones (id, studio_id, sala_id, inicio, fin, aforo_maximo, cancelada, serie_id)
    select 'ses-' || gen_random_uuid()::text, ${studioId}, ${salaId},
           (d::date + ${hora}::time) at time zone 'Europe/Madrid',
           (d::date + ${hora}::time) at time zone 'Europe/Madrid' + interval '50 minutes',
           8, false, ${serieId}
      from unnest(${fechas}::text[]) as d`;
  return serieId;
}

async function periodoActual(serieId: string): Promise<number> {
  const [r] = await sql<{ p: number }[]>`select coalesce(max(periodo), 0)::int as p from public.series_periodos where serie_id = ${serieId}`;
  return r.p;
}

async function fechasDeLaSerie(serieId: string): Promise<string[]> {
  const filas = await sql<{ d: string }[]>`
    select ((inicio at time zone 'Europe/Madrid')::date)::text as d from public.sesiones
     where serie_id = ${serieId} and not cancelada order by inicio`;
  return filas.map((f) => f.d);
}

type Res = Record<string, unknown> & { omitidas: { fecha: string; motivo: string }[] };

async function renovar(studioId: string, serieId: string, extra: Record<string, unknown>): Promise<Res> {
  const { data, error } = await admin.rpc('renovar_serie', {
    p_studio_id: studioId, p_serie_id: serieId, p_periodo_visto: await periodoActual(serieId), p_origen: 'manual', ...extra,
  });
  assert.ok(!error, error?.message);
  return data as Res;
}

async function renovarOk(studioId: string, serieId: string, semanas: number) {
  const r = await renovar(studioId, serieId, { p_semanas: semanas, p_simular: false });
  assert.equal(r.estado, 'renovada');
  return r;
}
const dias = async (base: string, ns: number[]) => Promise.all(ns.map((n) => masDias(base, n)));

test('cada dos semanas: renueva de dos en dos y no duplica si se pide otra vez', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 3);
    const serieId = await crearSerie(studioId, salaId, [martes, await masDias(martes, 14)]);
    await sql`update public.series set cada_semanas = 2 where id = ${serieId}`;
    const visto = await periodoActual(serieId);
    await renovarOk(studioId, serieId, 8);
    assert.deepEqual(await fechasDeLaSerie(serieId), await dias(martes, [0, 14, 28, 42, 56, 70]));
    const r = await renovar(studioId, serieId, { p_semanas: 8, p_periodo_visto: visto });
    assert.equal(r.estado, 'ya_renovada');
  });
});

test('mensual: el mismo n-ésimo día de la semana de cada mes', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    // Primer martes de su mes: empieza el día 1–7.
    let martes = await proximo(2, 3);
    while (Number(martes.slice(8)) > 7) martes = await masDias(martes, 7);
    const serieId = await crearSerie(studioId, salaId, [martes]);
    await sql`update public.series set semana_del_mes = 1 where id = ${serieId}`;
    await renovarOk(studioId, serieId, 13);
    const fechas = await fechasDeLaSerie(serieId);
    assert.equal(fechas.length, 4, '13 semanas son tres meses más');
    for (const f of fechas) {
      const [r] = await sql<{ dow: number; dia: number }[]>`
        select extract(dow from ${f}::date)::int as dow, extract(day from ${f}::date)::int as dia`;
      assert.equal(r.dow, 2);
      assert.ok(r.dia <= 7, f);
    }
    assert.equal(new Set(fechas.map((f) => f.slice(0, 7))).size, 4, 'una por mes');
  });
});

test('una excepción de una sola fecha no es la plantilla ni añade un día a la serie', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 3);
    const serieId = await crearSerie(studioId, salaId, [martes, await masDias(martes, 7), await masDias(martes, 14)]);
    // La última se mueve de hora; la de en medio, al jueves.
    await sql`update public.sesiones set es_excepcion = true,
        inicio = inicio + interval '2 hours', fin = fin + interval '2 hours'
      where serie_id = ${serieId} and (inicio at time zone 'Europe/Madrid')::date = ${await masDias(martes, 14)}::date`;
    await sql`update public.sesiones set es_excepcion = true,
        inicio = inicio + interval '2 days', fin = fin + interval '2 days'
      where serie_id = ${serieId} and (inicio at time zone 'Europe/Madrid')::date = ${await masDias(martes, 7)}::date`;
    await renovarOk(studioId, serieId, 2);
    const filas = await sql<{ d: string; h: string }[]>`
      select ((inicio at time zone 'Europe/Madrid')::date)::text as d,
             to_char(inicio at time zone 'Europe/Madrid', 'HH24:MI') as h
        from public.sesiones where serie_id = ${serieId} and not es_excepcion
         and (inicio at time zone 'Europe/Madrid')::date > ${await masDias(martes, 14)}::date
       order by inicio`;
    assert.deepEqual(filas.map((f) => f.d), await dias(martes, [21, 28]), 'solo martes');
    assert.deepEqual(filas.map((f) => f.h), ['18:30', '18:30'], 'la hora de siempre, no la de la excepción');
  });
});

const clases = (serieId: string) => sql<{ d: string; h: string; e: boolean; o: string | null }[]>`
  select ((inicio at time zone 'Europe/Madrid')::date)::text as d,
         to_char(inicio at time zone 'Europe/Madrid', 'HH24:MI') as h,
         es_excepcion as e, fecha_original::text as o
    from public.sesiones where serie_id = ${serieId} order by inicio`;
const mover = (serieId: string, de: string, dias_: number) => sql`
  update public.sesiones set inicio = inicio + make_interval(days => ${dias_}), fin = fin + make_interval(days => ${dias_})
   where serie_id = ${serieId} and (inicio at time zone 'Europe/Madrid')::date = ${de}::date`;

for (const desplazamiento of [2, 6, -1]) {
  test(`mover la ÚLTIMA clase ${desplazamiento} días: no se recrea la fecha original ni se pierde el día`, async () => {
    await conEstudio(async ({ studioId }, salaId) => {
      const martes = await proximo(2, 10);
      const ultima = await masDias(martes, 7);
      const serieId = await crearSerie(studioId, salaId, [martes, ultima]);
      // Un cambio cualquiera (panel, Manager, sustitución): lo marca la base.
      await mover(serieId, ultima, desplazamiento);
      await renovarOk(studioId, serieId, 2);
      const filas = await clases(serieId);
      assert.deepEqual(filas.map((f) => f.d).sort(),
        [martes, await masDias(ultima, desplazamiento), await masDias(martes, 14), await masDias(martes, 21)].sort());
      const movida = filas.find((f) => f.e);
      assert.equal(movida?.o, ultima, 'recuerda la fecha que ocupaba');
    });
  });
}

test('quincenal: mover la última no cambia la fase', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 10);
    const serieId = await crearSerie(studioId, salaId, [martes, await masDias(martes, 14)]);
    await sql`update public.series set cada_semanas = 2 where id = ${serieId}`;
    await mover(serieId, await masDias(martes, 14), 7);
    await renovarOk(studioId, serieId, 4);
    assert.deepEqual((await clases(serieId)).map((f) => f.d), await dias(martes, [0, 21, 28, 42]));
  });
});

test('clase fija: tras mover la última y renovar, ni plaza en la fecha original ni reservas duplicadas', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 10);
    const ultima = await masDias(martes, 7);
    const serieId = await crearSerie(studioId, salaId, [martes, ultima]);
    const meter = async (tabla: string, fila: Record<string, unknown>) => {
      const { error } = await admin.from(tabla).insert(fila);
      assert.ok(!error, `${tabla}: ${error?.message}`);
    };
    const planId = idUnico('plan');
    await meter('planes_tarifa', { id: planId, studio_id: studioId, nombre: 'Plan', precio: 10, tipo: 'MENSUAL' });
    const socios = [await crearSocia(admin, studioId), await crearSocia(admin, studioId)];
    for (const socio of socios) {
      await meter('suscripciones', {
        id: idUnico('sus'), studio_id: studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA',
        fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: null,
      });
      await meter('plazas_fijas', {
        id: idUnico('pf'), studio_id: studioId, socio_id: socio, dia_semana: 2, hora_inicio: '18:30', sala_id: salaId,
        estado: 'ACTIVA', vigencia_desde: martes,
      });
    }
    const materializar = async () => {
      const { error } = await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: 90, p_plaza_id: null, p_sesion_ids: null });
      assert.ok(!error, error?.message);
    };
    await materializar();
    await mover(serieId, ultima, 2);
    await renovarOk(studioId, serieId, 2);
    await materializar();
    const reservas = await sql<{ socio_id: string; d: string; n: number }[]>`
      select r.socio_id, ((s.inicio at time zone 'Europe/Madrid')::date)::text as d, count(*)::int as n
        from public.reservas r join public.sesiones s on s.id = r.sesion_id
       where s.serie_id = ${serieId} and r.estado = 'CONFIRMADA' group by 1, 2`;
    assert.ok(reservas.every((r) => r.n === 1), 'sin duplicados');
    for (const id of socios) {
      // La movida conserva su reserva; la fecha original no vuelve.
      assert.deepEqual(reservas.filter((r) => r.socio_id === id).map((r) => r.d).sort(),
        [martes, await masDias(ultima, 2), await masDias(martes, 14), await masDias(martes, 21)].sort());
    }
  });
});

test('«esta y las siguientes» no convierte las clases en excepciones', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 10);
    const serieId = await crearSerie(studioId, salaId, [martes, await masDias(martes, 7)]);
    const [origen] = await sql<{ id: string }[]>`select id from public.sesiones where serie_id = ${serieId} order by inicio limit 1`;
    const { error } = await admin.rpc('editar_serie_desde', {
      p_studio_id: studioId, p_sesion_origen_id: origen.id, p_tipo_clase_id: null, p_sala_id: salaId,
      p_instructor_id: null, p_aforo_maximo: 6, p_notas: null, p_hora_inicio: '19:00', p_hora_fin: '19:50',
    });
    assert.ok(!error, error?.message);
    assert.deepEqual((await clases(serieId)).map((f) => [f.h, f.e]), [['19:00', false], ['19:00', false]]);
  });
});

test('un lote con solo algunas excepciones se inserta (las demás toman el valor por defecto)', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const base = await proximo(2, 10);
    const fila = (d: string) => ({
      id: idUnico('ses'), studio_id: studioId, sala_id: salaId, inicio: `${d}T17:00:00Z`, fin: `${d}T17:50:00Z`, aforo_maximo: 8, cancelada: false,
    });
    const { error } = await admin.from('sesiones').insert(
      [{ ...fila(base), es_excepcion: true }, fila(await masDias(base, 7))], { defaultToNull: false });
    assert.ok(!error, error?.message);
  });
});

test('cambio de hora: la serie renovada sigue a las 18:30 del estudio', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    // El último martes antes del cambio de marzo del año que viene.
    const [r] = await sql<{ d: string }[]>`
      select d::date::text as d from generate_series(
        make_date(extract(year from now())::int + 1, 3, 15), make_date(extract(year from now())::int + 1, 3, 21), '1 day') as d
       where extract(dow from d) = 2`;
    const serieId = await crearSerie(studioId, salaId, [r.d]);
    await renovarOk(studioId, serieId, 3);
    assert.deepEqual((await clases(serieId)).map((f) => f.h), ['18:30', '18:30', '18:30', '18:30']);
  });
});

// ── Aforo ───────────────────────────────────────────────────────────────────

/** Serie de dos martes con `aforo` plazas y `n` socias con clase fija en ese hueco. */
async function serieConFijas(studioId: string, salaId: string, aforo: number, n: number) {
  const martes = await proximo(2, 10);
  const serieId = await crearSerie(studioId, salaId, [martes, await masDias(martes, 7)]);
  await sql`update public.sesiones set aforo_maximo = ${aforo} where serie_id = ${serieId}`;
  // Poner el aforo de salida no es una excepción: es la serie.
  await sql`update public.sesiones set es_excepcion = false where serie_id = ${serieId}`;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  const planId = idUnico('plan');
  await meter('planes_tarifa', { id: planId, studio_id: studioId, nombre: 'Plan', precio: 10, tipo: 'MENSUAL' });
  for (let i = 0; i < n; i++) {
    const socio = await crearSocia(admin, studioId);
    await meter('suscripciones', {
      id: idUnico('sus'), studio_id: studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA',
      fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: null,
    });
    await meter('plazas_fijas', {
      id: idUnico('pf'), studio_id: studioId, socio_id: socio, dia_semana: 2, hora_inicio: '18:30', sala_id: salaId,
      estado: 'ACTIVA', vigencia_desde: martes,
    });
  }
  const materializar = async () => {
    const { error } = await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: 90, p_plaza_id: null, p_sesion_ids: null });
    assert.ok(!error, error?.message);
  };
  const ocupacion = () => sql<{ d: string; aforo: number; confirmadas: number }[]>`
    select ((s.inicio at time zone 'Europe/Madrid')::date)::text as d, s.aforo_maximo as aforo,
           count(r.id) filter (where r.estado = 'CONFIRMADA')::int as confirmadas
      from public.sesiones s left join public.reservas r on r.sesion_id = s.id
     where s.serie_id = ${serieId} group by s.id, s.inicio, s.aforo_maximo order by s.inicio`;
  return { martes, serieId, materializar, ocupacion };
}

test('aforo: las clases renovadas copian el de la serie, no el de una fecha cambiada sola', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const { martes, serieId, ocupacion } = await serieConFijas(studioId, salaId, 8, 0);
    await sql`update public.sesiones set aforo_maximo = 3
      where serie_id = ${serieId} and (inicio at time zone 'Europe/Madrid')::date = ${await masDias(martes, 7)}::date`;
    await renovarOk(studioId, serieId, 2);
    assert.deepEqual((await ocupacion()).map((f) => f.aforo), [8, 3, 8, 8]);
  });
});

test('aforo: las clases fijas no lo superan en las clases renovadas, con una sola plaza para dos', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const { serieId, materializar, ocupacion } = await serieConFijas(studioId, salaId, 1, 2);
    await materializar();
    await renovarOk(studioId, serieId, 2);
    await materializar();
    const filas = await ocupacion();
    assert.deepEqual(filas.map((f) => [f.aforo, f.confirmadas]), [[1, 1], [1, 1], [1, 1], [1, 1]]);
  });
});

test('aforo: bajar el de toda la serie no cancela reservas ya hechas (queda por encima y se avisa en pantalla)', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const { serieId, materializar, ocupacion } = await serieConFijas(studioId, salaId, 2, 2);
    await materializar();
    const [origen] = await sql<{ id: string }[]>`select id from public.sesiones where serie_id = ${serieId} order by inicio limit 1`;
    const { error } = await admin.rpc('editar_serie_desde', {
      p_studio_id: studioId, p_sesion_origen_id: origen.id, p_tipo_clase_id: null, p_sala_id: salaId,
      p_instructor_id: null, p_aforo_maximo: 1, p_notas: null, p_hora_inicio: '18:30', p_hora_fin: '19:20',
    });
    assert.ok(!error, error?.message);
    assert.deepEqual((await ocupacion()).map((f) => [f.aforo, f.confirmadas]), [[1, 2], [1, 2]]);
  });
});

// ── Qué clase manda ─────────────────────────────────────────────────────────

test('un cambio en TODAS las clases por dar no se deshace con las ya dadas', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const [r] = await sql<{ d: string }[]>`
      select (public.hoy_estudio() - 21 - ((extract(dow from public.hoy_estudio() - 21)::int - 2 + 7) % 7))::text as d`;
    const fechas = await dias(r.d, [0, 7, 14, 28, 35]);
    const serieId = await crearSerie(studioId, salaId, fechas);
    // Como el ajuste de aforo al bajar una sala: solo las futuras, y las marca la base.
    await sql`update public.sesiones set aforo_maximo = 6 where serie_id = ${serieId} and inicio > now()`;
    await renovarOk(studioId, serieId, 2);
    const filas = await sql<{ a: number }[]>`
      select aforo_maximo as a from public.sesiones where serie_id = ${serieId} order by inicio desc limit 2`;
    assert.deepEqual(filas.map((f) => f.a), [6, 6]);
  });
});

test('dos quincenales que se alternan en el mismo hueco siguen saliendo para renovar', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 3);
    const a = await crearSerie(studioId, salaId, await dias(martes, [0, 14]));
    const b = await crearSerie(studioId, salaId, await dias(martes, [7, 21]));
    await sql`update public.series set cada_semanas = 2 where id in (${a}, ${b})`;
    const { data, error } = await admin.rpc('series_por_renovar', { p_studio_id: studioId, p_dias: 60 });
    assert.ok(!error, error?.message);
    assert.deepEqual((data as { serie_id: string }[]).map((f) => f.serie_id).sort(), [a, b].sort());
  });
});

test('una nota puesta en una sola clase no se copia a las renovadas', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 3);
    const serieId = await crearSerie(studioId, salaId, await dias(martes, [0, 7]));
    await sql`update public.sesiones set notas = 'Especial'
      where serie_id = ${serieId} and (inicio at time zone 'Europe/Madrid')::date = ${await masDias(martes, 7)}::date`;
    await renovarOk(studioId, serieId, 2);
    const filas = await sql<{ n: string | null }[]>`select notas as n from public.sesiones where serie_id = ${serieId} order by inicio`;
    assert.deepEqual(filas.map((f) => f.n), [null, 'Especial', null, null]);
  });
});

test('reducir la sala con una sola clase futura: la renovación respeta el aforo nuevo y la hora de siempre', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const [r] = await sql<{ d: string }[]>`
      select (public.hoy_estudio() - 14 - ((extract(dow from public.hoy_estudio() - 14)::int - 2 + 7) % 7))::text as d`;
    const serieId = await crearSerie(studioId, salaId, await dias(r.d, [0, 7, 28]));
    await sql`update public.salas set capacidad = 6 where id = ${salaId}`;
    await sql`update public.sesiones set aforo_maximo = 6 where serie_id = ${serieId} and inicio > now()`;
    await renovarOk(studioId, serieId, 1);
    const [ultima] = await sql<{ a: number; e: boolean }[]>`
      select aforo_maximo as a, es_excepcion as e from public.sesiones where serie_id = ${serieId} order by inicio desc limit 1`;
    assert.deepEqual([ultima.a, ultima.e], [6, false]);
  });
});

test('la fecha omitida al final del alta no reaparece al renovar, y el patrón registrado se respeta', async () => {
  await conEstudio(async ({ studioId }, salaId) => {
    const martes = await proximo(2, 3);
    const serieId = `serie-prueba-${studioId}`;
    const fechas = await dias(martes, [0, 14]);
    const omitida = await masDias(martes, 28);
    const filas = filasDeSerieNueva(
      { serieId, cadaSemanas: 2, semanaDelMes: null, sinFin: false, fechas, omitidas: [omitida] }, studioId, null);
    assert.ok(!(await admin.from('series').insert(filas.serie)).error);
    assert.ok(!(await admin.from('series_periodos').insert(filas.periodo)).error);
    for (const f of fechas) {
      await sql`insert into public.sesiones (id, studio_id, sala_id, inicio, fin, aforo_maximo, serie_id)
        values (${`${serieId}-${f}`}, ${studioId}, ${salaId}, (${f}::date + time '10:00') at time zone 'Europe/Madrid',
                (${f}::date + time '11:00') at time zone 'Europe/Madrid', 8, ${serieId})`;
    }
    await renovarOk(studioId, serieId, 4);
    const creadas = await sql<{ d: string }[]>`
      select (inicio at time zone 'Europe/Madrid')::date::text as d from public.sesiones where serie_id = ${serieId} order by inicio`;
    assert.deepEqual(creadas.map((c) => c.d), [...fechas, await masDias(martes, 42), await masDias(martes, 56)]);
  });
});
