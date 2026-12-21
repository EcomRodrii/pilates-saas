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
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture,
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
