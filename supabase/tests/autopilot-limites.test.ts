// Autopilot · límites del piloto automático (migración 20261219105210), contra
// Postgres de verdad (job `calidad-rls`):
//
//  · `aprobar_recomendacion_autonoma(text, text, int, int)` no aprueba un
//    mensaje a una clienta a la que el motor ya escribió en los últimos N días
//    (FRECUENCIA), cuente o no como automático lo de antes, y también si se
//    interrumpió y pudo salir;
//  · pasado el plazo, o a otra clienta, sí aprueba; el tope diario sigue igual;
//  · no toca recomendaciones de otro estudio;
//  · solo la ejecuta `service_role`; ni `anon` ni `authenticated`;
//  · los CHECK de la config acotan los días entre mensajes.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, limpiarFixtures, limpiarInstructora, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

const FIRMA = 'public.aprobar_recomendacion_autonoma(text, text, integer, integer)';

async function sesion(studioId: string): Promise<string> {
  const id = `ds-${crypto.randomUUID()}`;
  await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version)
            values (${id}, ${studioId}, 'CRON', 'test')`;
  return id;
}

async function recomendacion(p: {
  studioId: string; sesionId: string; socioId: string | null; estado?: string;
  resueltoHaceDias?: number | null; resueltoPor?: string | null; tipoAccion?: string;
  resultado?: Record<string, unknown> | null;
}): Promise<string> {
  const id = `rec-${crypto.randomUUID()}`;
  const accion = { tipo: p.tipoAccion ?? 'ENVIAR_EMAIL', plantilla: 'REACTIVACION' };
  const resuelto = p.resueltoHaceDias == null ? null : new Date(Date.now() - p.resueltoHaceDias * 86_400_000).toISOString();
  await sql`
    insert into public.recomendaciones
      (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo,
       confianza, prioridad, accion, socio_id, estado, expira_en, resuelto_en, resuelto_por, resultado)
    values
      (${id}, ${p.studioId}, ${p.sesionId}, 'test', 'RETENCION', 'RECUPERAR_SOCIA', ${id}, 't', 'm',
       ${sql.json({ nivel: 'ALTA', evidencia: [], autonomiaMaxima: 2 })}, 'ALTA', ${sql.json(accion)}, ${p.socioId},
       ${p.estado ?? 'PENDIENTE'}, now() + interval '7 days', ${resuelto}, ${p.resueltoPor ?? null},
       ${p.resultado ? sql.json(p.resultado) : null})`;
  return id;
}

async function aprobar(id: string, studioId: string, dias = 7, tope = 50): Promise<string> {
  const [f] = await sql<{ r: string }[]>`select public.aprobar_recomendacion_autonoma(${id}, ${studioId}, ${tope}, ${dias}) as r`;
  return f.r;
}

test('aprobar_recomendacion_autonoma: un mensaje por clienta cada N días, sin salirse de su estudio', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  const b: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    const ses = await sesion(a.studioId);
    const sesB = await sesion(b.studioId);
    const lucia = await crearSocia(admin, a.studioId);
    const marta = await crearSocia(admin, a.studioId);

    // Hace 3 días la propietaria le aprobó un email a Lucía (no fue automático): cuenta igual.
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: lucia, estado: 'EJECUTADA', resueltoHaceDias: 3, resueltoPor: 'u-1' });
    const otraParaLucia = await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: lucia });
    assert.equal(await aprobar(otraParaLucia, a.studioId, 7), 'FRECUENCIA');
    const [{ estado }] = await sql<{ estado: string }[]>`select estado from public.recomendaciones where id = ${otraParaLucia}`;
    assert.equal(estado, 'PENDIENTE', 'FRECUENCIA no la resuelve: sigue esperando a la propietaria');

    // Con un plazo de 2 días, lo de hace 3 ya no cuenta.
    assert.equal(await aprobar(otraParaLucia, a.studioId, 2), 'APROBADA');

    // A otra clienta, sí; y ya aprobada, no se repite.
    const paraMarta = await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: marta });
    assert.equal(await aprobar(paraMarta, a.studioId), 'APROBADA');
    assert.equal(await aprobar(paraMarta, a.studioId), 'YA_RESUELTA');

    // Lo recién aprobado (APROBADA, aún sin enviar) también frena el siguiente.
    const segundaParaMarta = await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: marta });
    assert.equal(await aprobar(segundaParaMarta, a.studioId), 'FRECUENCIA');

    // Lo que no le escribió (un cobro, una rechazada) no cuenta.
    const sofia = await crearSocia(admin, a.studioId);
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: sofia, estado: 'EJECUTADA', resueltoHaceDias: 1, tipoAccion: 'COBRAR_RECIBOS' });
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: sofia, estado: 'RECHAZADA', resueltoHaceDias: 1 });
    assert.equal(await aprobar(await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: sofia }), a.studioId), 'APROBADA');

    // Una ejecución interrumpida pudo haber enviado: cuenta. Una que falló sin más, no.
    const ana = await crearSocia(admin, a.studioId);
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: ana, estado: 'FALLIDA', resueltoHaceDias: 1, resultado: { detalle: 'x', interrumpida: true } });
    assert.equal(await aprobar(await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: ana }), a.studioId), 'FRECUENCIA');
    // Un WhatsApp incierto (no se reenvió, pero pudo llegar) también cuenta.
    const nuria = await crearSocia(admin, a.studioId);
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: nuria, estado: 'FALLIDA', resueltoHaceDias: 1, resultado: { detalle: 'No se sabe si el WhatsApp ha llegado', incierto: true } });
    assert.equal(await aprobar(await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: nuria }), a.studioId), 'FRECUENCIA');
    const eva = await crearSocia(admin, a.studioId);
    await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: eva, estado: 'FALLIDA', resueltoHaceDias: 1, resultado: { detalle: 'sin email' } });
    assert.equal(await aprobar(await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: eva }), a.studioId), 'APROBADA');

    // El tope diario sigue mandando antes que nada.
    const otra = await crearSocia(admin, a.studioId);
    assert.equal(await aprobar(await recomendacion({ studioId: a.studioId, sesionId: ses, socioId: otra }), a.studioId, 7, 0), 'TOPE');

    // Una recomendación de otro estudio no se aprueba pasando este studio_id.
    const deB = await recomendacion({ studioId: b.studioId, sesionId: sesB, socioId: null });
    assert.equal(await aprobar(deB, a.studioId), 'YA_RESUELTA');
    const [{ estado: estadoB }] = await sql<{ estado: string }[]>`select estado from public.recomendaciones where id = ${deB}`;
    assert.equal(estadoB, 'PENDIENTE');
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('aprobar_recomendacion_autonoma (4 parámetros): solo service_role la ejecuta', async () => {
  const filas = await sql<{ rol: string; puede: boolean }[]>`
    select r as rol, has_function_privilege(r, ${FIRMA}, 'EXECUTE') as puede
      from unnest(array['anon', 'authenticated', 'service_role']) as r`;
  assert.deepEqual(
    Object.fromEntries(filas.map(f => [f.rol, f.puede])),
    { anon: false, authenticated: false, service_role: true },
  );
});

test('decision_autonomia_config: días entre mensajes entre 1 y 30, descuentos con aprobación por defecto', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    await sql`insert into public.decision_autonomia_config (studio_id) values (${a.studioId})`;
    const [fila] = await sql<{ dias: number; descuentos: boolean }[]>`
      select dias_entre_mensajes as dias, descuentos_automaticos as descuentos
        from public.decision_autonomia_config where studio_id = ${a.studioId}`;
    assert.deepEqual(fila, { dias: 7, descuentos: false });
    for (const dias of [0, 31]) {
      await assert.rejects(
        sql`update public.decision_autonomia_config set dias_entre_mensajes = ${dias} where studio_id = ${a.studioId}`,
        /decision_autonomia_dias_entre_mensajes_check/,
      );
    }
  } finally {
    await limpiarFixtures(admin, [a]);
  }
});

// Rendimiento (migración 20261221180000): un modo por categoría, «con su
// aprobación» por defecto y solo los tres valores conocidos. Cobros no tiene
// columna: no hay ningún valor que guardar que lo deje salir solo.
test('decision_autonomia_config: modos por categoría, con aprobación por defecto y solo NO/APROBACION/AUTO', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    await sql`insert into public.decision_autonomia_config (studio_id) values (${a.studioId})`;
    const [fila] = await sql<Record<string, string>[]>`
      select modo_seguimientos, modo_invitar_clases, modo_riesgo, modo_ofertas
        from public.decision_autonomia_config where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...fila }, {
      modo_seguimientos: 'APROBACION', modo_invitar_clases: 'APROBACION', modo_riesgo: 'APROBACION', modo_ofertas: 'APROBACION',
    });
    for (const col of ['modo_seguimientos', 'modo_invitar_clases', 'modo_riesgo', 'modo_ofertas']) {
      await assert.rejects(
        sql`update public.decision_autonomia_config set ${sql(col)} = 'SIEMPRE' where studio_id = ${a.studioId}`,
        new RegExp(`decision_autonomia_${col}_check`),
      );
    }
    const columnas = await sql<{ c: string }[]>`
      select column_name as c from information_schema.columns
       where table_schema = 'public' and table_name = 'decision_autonomia_config' and column_name like 'modo\_%'`;
    assert.equal(columnas.some(c => c.c.includes('cobro')), false);
  } finally {
    await limpiarFixtures(admin, [a]);
  }
});

// Denegación (Rendimiento F0): los modos de Autopilot solo los cambia la
// propietaria de SU estudio. Gerencia, recepción e instructora, con sesión de
// verdad en el navegador, ni leen ni escriben la fila; la propietaria de otro
// estudio, tampoco. La propietaria de este sí (control positivo).
test('decision_autonomia_config: un rol sin permiso no puede poner nada en automático', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  const otra: StudioFixture = await crearStudioConPropietaria(admin);
  const equipo: InstructoraFixture[] = [];
  try {
    await sql`insert into public.decision_autonomia_config (studio_id) values (${a.studioId})`;
    for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) equipo.push(await crearInstructora(admin, a.studioId, rol));

    const intentos: [string, typeof a.comoPropietaria][] = [
      ...equipo.map((e, i) => [['MANAGER', 'RECEPCION', 'INSTRUCTOR'][i], e.comoInstructora] as [string, typeof a.comoPropietaria]),
      ['propietaria de otro estudio', otra.comoPropietaria],
    ];
    for (const [quien, cliente] of intentos) {
      const upd = await cliente.from('decision_autonomia_config')
        .update({ modo_riesgo: 'AUTO', modo_ofertas: 'AUTO', activa: true }).eq('studio_id', a.studioId).select('studio_id');
      assert.deepEqual(upd.data ?? [], [], `${quien} pudo cambiar los modos`);
      const leer = await cliente.from('decision_autonomia_config').select('studio_id').eq('studio_id', a.studioId);
      assert.deepEqual(leer.data ?? [], [], `${quien} pudo leer la config`);
    }
    const [tras] = await sql<{ modo_riesgo: string; modo_ofertas: string; activa: boolean }[]>`
      select modo_riesgo, modo_ofertas, activa from public.decision_autonomia_config where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...tras }, { modo_riesgo: 'APROBACION', modo_ofertas: 'APROBACION', activa: false });

    // Control positivo: la propietaria de este estudio sí puede.
    const suya = await a.comoPropietaria.from('decision_autonomia_config')
      .update({ modo_riesgo: 'AUTO' }).eq('studio_id', a.studioId).select('modo_riesgo');
    assert.deepEqual(suya.data, [{ modo_riesgo: 'AUTO' }]);
  } finally {
    for (const e of equipo) await limpiarInstructora(admin, e);
    await limpiarFixtures(admin, [a, otra]);
  }
});

// Orden de despliegue (revisión de #3229): base de datos YA migrada con el
// código anterior todavía en Vercel, que solo escribe `descuentos_automaticos`.
// El trigger lo convierte en reflejo de `modo_ofertas` y un valor heredado solo
// puede restringir, nunca abrir.
test('decision_autonomia_config: el interruptor heredado de descuentos solo restringe', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  try {
    const leer = async () => (await sql<{ modo_ofertas: string; descuentos: boolean }[]>`
      select modo_ofertas, descuentos_automaticos as descuentos from public.decision_autonomia_config where studio_id = ${a.studioId}`)[0];

    // Código viejo crea la fila con descuentos en automático: no se abre nada.
    await sql`insert into public.decision_autonomia_config (studio_id, activa, descuentos_automaticos) values (${a.studioId}, true, true)`;
    assert.deepEqual({ ...(await leer()) }, { modo_ofertas: 'APROBACION', descuentos: false });

    // Ofertas en «No permitido»; código viejo reenvía «descuentos: sí» al guardar otra cosa.
    await sql`update public.decision_autonomia_config set modo_ofertas = 'NO' where studio_id = ${a.studioId}`;
    await sql`update public.decision_autonomia_config set descuentos_automaticos = true, max_diario = 9 where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...(await leer()) }, { modo_ofertas: 'NO', descuentos: false });

    // En automático, el código viejo apagando los descuentos sí restringe.
    await sql`update public.decision_autonomia_config set modo_ofertas = 'AUTO' where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...(await leer()) }, { modo_ofertas: 'AUTO', descuentos: true });
    await sql`update public.decision_autonomia_config set descuentos_automaticos = false where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...(await leer()) }, { modo_ofertas: 'APROBACION', descuentos: false });
  } finally {
    await limpiarFixtures(admin, [a]);
  }
});

// Cambio concurrente con dos conexiones de verdad: la propietaria pone ofertas
// en «No permitido» mientras una pestaña antigua guarda el tope diario con su
// «descuentos: sí» de antes. La segunda espera el bloqueo de fila de la primera
// y, al seguir, ve la fila ya cambiada: ofertas siguen en «No permitido».
test('decision_autonomia_config: un guardado heredado concurrente no reabre ofertas', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  // Una conexión aparte (sqlLocal tiene una sola): la de la pestaña antigua.
  const otra = sqlLocal();
  try {
    await sql`insert into public.decision_autonomia_config (studio_id, activa) values (${a.studioId}, true)`;
    await sql`update public.decision_autonomia_config set modo_ofertas = 'AUTO' where studio_id = ${a.studioId}`;

    let heredado: Promise<unknown> | null = null;
    await sql.begin(async tx => {
      await tx`update public.decision_autonomia_config set modo_ofertas = 'NO' where studio_id = ${a.studioId}`;
      // La otra conexión queda esperando el bloqueo de fila de esta transacción.
      // (postgres.js no ejecuta una consulta hasta que alguien la espera: el `then` la arranca ya.)
      heredado = Promise.resolve().then(() =>
        otra`update public.decision_autonomia_config set descuentos_automaticos = true, max_diario = 9 where studio_id = ${a.studioId}`);
      await new Promise(r => setTimeout(r, 300));
    });
    await heredado;

    const [f] = await sql<{ modo_ofertas: string; descuentos: boolean; max_diario: number }[]>`
      select modo_ofertas, descuentos_automaticos as descuentos, max_diario
        from public.decision_autonomia_config where studio_id = ${a.studioId}`;
    assert.deepEqual({ ...f }, { modo_ofertas: 'NO', descuentos: false, max_diario: 9 });
  } finally {
    await otra.end();
    await limpiarFixtures(admin, [a]);
  }
});
