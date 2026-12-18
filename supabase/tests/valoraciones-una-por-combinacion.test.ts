// Valoraciones: UNA por (estudio, cliente, tipo de clase, profesional), contra Postgres de verdad (migración
// 20261218100000). Es la prueba que NO puede hacer el doble en memoria de lib/valoraciones/elegibilidad.test.ts:
//
//  · dos transacciones concurrentes de la MISMA combinación (dos clases distintas): una crea, la otra espera el
//    candado FOR UPDATE y recibe `combinacion_ya_valorada`; queda UNA valoración;
//  · rollback: si la escritura falla (nota fuera de rango) o la transacción se aborta después, no queda valoración
//    ni la combinación marcada: sigue PENDIENTE y se puede reintentar;
//  · «Ahora no»: la combinación pasa a DESCARTADA, no se vuelve a pedir ni se reclama el correo;
//  · app y Resend a la vez por la misma clase: un solo ganador, y el correo solo se reclama una vez y solo si el
//    ganador es el canal CORREO, PENDIENTE.
//
// Solo datos ficticios en la BD local desechable de CI (`supabase start`). No envía correos ni toca producción.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures,
} from '../../lib/db/rls-test-helpers.ts';
import { descartarPeticion, reclamarEnvioCorreo, reclamarPeticion, solicitudDeCombinacion } from '../../lib/valoraciones/solicitud.ts';

const admin = clienteAdminLocal();
// Varias conexiones: `sqlLocal()` es de una sola y dos transacciones concurrentes necesitan dos.
const sql = postgres(process.env.SUPABASE_LOCAL_DB_URL as string, { max: 4 });
const as = admin as never; // el cliente de servicio local, con la forma que esperan las funciones del servidor
after(async () => { await sql.end(); });

const sufijo = `${process.pid}-${Date.now()}`;
let n = 0;
const id = (p: string) => `${p}-val1c-${sufijo}-${++n}`;

async function montar() {
  const f = await crearStudioConPropietaria(admin);
  const socio = await crearSocia(admin, f.studioId);
  const instructor = id('ins');
  const tipo = id('tipo');
  await sql`insert into public.instructores (id, studio_id, nombre, rol, activo) values (${instructor}, ${f.studioId}, 'Ficticia', 'INSTRUCTOR', true)`;
  await sql`insert into public.tipos_clase (id, studio_id, nombre) values (${tipo}, ${f.studioId}, 'Mat ficticio')`;
  let k = 0;
  const sesion = async () => {
    const s = id('ses');
    // Cada clase en su hora: la misma profesional no puede tener dos clases solapadas (`sesiones_instructor_sin_solape`).
    const horas = 2 * (++k) + 2;
    await sql`insert into public.sesiones (id, studio_id, instructor_id, tipo_clase_id, inicio, fin)
      values (${s}, ${f.studioId}, ${instructor}, ${tipo}, now() - make_interval(hours => ${horas}), now() - make_interval(hours => ${horas - 1}))`;
    return s;
  };
  const comb = { studioId: f.studioId, socioId: socio, tipoClaseId: tipo, instructorId: instructor };
  const registrar = (t: typeof sql, ses: string, nota = 5) => t`
    select public.registrar_valoracion(${id('val')}, ${f.studioId}, ${socio}, ${ses}, ${tipo}, ${instructor}, ${nota}, null) as r`;
  const valoraciones = async () => (await sql`select count(*)::int as n from public.valoraciones where studio_id = ${f.studioId} and socio_id = ${socio}`)[0].n as number;
  return { f, socio, instructor, tipo, sesion, comb, registrar, valoraciones };
}

test('dos transacciones concurrentes de la misma combinación: una valora, la otra espera y no duplica', async () => {
  const m = await montar();
  try {
    const [s1, s2] = [await m.sesion(), await m.sesion()];
    const t1 = sql.begin(async (t) => {
      const [{ r }] = await m.registrar(t as never, s1);
      await t`select pg_sleep(1.5)`; // mantiene el candado: la otra tiene que esperar
      return r as { resultado: string };
    });
    await new Promise((res) => setTimeout(res, 300));
    const t2 = sql.begin(async (t) => (await m.registrar(t as never, s2))[0].r as { resultado: string });
    const resultados = (await Promise.all([t1, t2])).map((x) => x.resultado).sort();
    assert.deepEqual(resultados, ['combinacion_ya_valorada', 'creada']);
    assert.equal(await m.valoraciones(), 1);
    const sol = await solicitudDeCombinacion(as, m.comb);
    assert.equal(sol?.estado, 'VALORADA');
    // Reenviar la MISMA clase no es una valoración nueva y tampoco duplica.
    const [{ r }] = await m.registrar(sql, s1);
    assert.equal((r as { resultado: string }).resultado, 'misma_sesion_ya_valorada');
    assert.equal(await m.valoraciones(), 1);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('rollback: una escritura que falla, o una transacción abortada después, no deja nada a medias', async () => {
  const m = await montar();
  try {
    const ses = await m.sesion();
    const r0 = await reclamarPeticion(as, { ...m.comb, sesionId: ses, estadoReserva: 'ASISTIDA', canal: 'CORREO' });
    assert.equal(r0.ganada, true);
    // 1) Nota fuera de rango: el insert falla dentro de la función.
    await assert.rejects(() => sql.begin(async (t) => { await m.registrar(t as never, ses, 9); }));
    assert.equal(await m.valoraciones(), 0);
    assert.equal((await solicitudDeCombinacion(as, m.comb))?.estado, 'PENDIENTE');
    // 2) La función sale bien y la transacción de fuera se aborta: todo vuelve atrás, también el registro.
    await assert.rejects(() => sql.begin(async (t) => { await m.registrar(t as never, ses); throw new Error('fallo forzado'); }), /fallo forzado/);
    assert.equal(await m.valoraciones(), 0);
    assert.equal((await solicitudDeCombinacion(as, m.comb))?.estado, 'PENDIENTE');
    // Y se puede reintentar.
    const [{ r }] = await m.registrar(sql, ses);
    assert.equal((r as { resultado: string }).resultado, 'creada');
    assert.equal(await m.valoraciones(), 1);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('«Ahora no»: la combinación queda DESCARTADA, no se vuelve a pedir y el correo no se reclama', async () => {
  const m = await montar();
  try {
    const ses = await m.sesion();
    const r = await reclamarPeticion(as, { ...m.comb, sesionId: ses, estadoReserva: 'ASISTIDA', canal: 'APP' });
    assert.equal(r.ganada, true);
    assert.equal(await descartarPeticion(as, { studioId: m.f.studioId, socioId: m.socio, sesionId: ses }), true);
    assert.equal((await solicitudDeCombinacion(as, m.comb))?.estado, 'DESCARTADA');
    assert.equal(await descartarPeticion(as, { studioId: m.f.studioId, socioId: m.socio, sesionId: ses }), false); // ya no está pendiente
    const otra = await m.sesion();
    const de_nuevo = await reclamarPeticion(as, { ...m.comb, sesionId: otra, estadoReserva: 'ASISTIDA', canal: 'CORREO' });
    assert.deepEqual(de_nuevo, { ganada: false, motivo: 'descartada' });
    const sol = await solicitudDeCombinacion(as, m.comb);
    assert.equal(await reclamarEnvioCorreo(as, sol!.id), false);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('app y Resend a la vez por la misma clase: un ganador, y el correo se reclama una sola vez y solo si lo ganó el correo', async () => {
  const m = await montar();
  try {
    const ses = await m.sesion();
    const [a, c] = await Promise.all([
      reclamarPeticion(as, { ...m.comb, sesionId: ses, estadoReserva: 'ASISTIDA', canal: 'APP' }),
      reclamarPeticion(as, { ...m.comb, sesionId: ses, estadoReserva: 'ASISTIDA', canal: 'CORREO' }),
    ]);
    assert.equal([a, c].filter((x) => x.ganada).length, 1);
    const sol = await solicitudDeCombinacion(as, m.comb);
    assert.equal(sol?.canal, a.ganada ? 'APP' : 'CORREO');
    const envios = await Promise.all([reclamarEnvioCorreo(as, sol!.id), reclamarEnvioCorreo(as, sol!.id)]);
    assert.equal(envios.filter(Boolean).length, sol?.canal === 'CORREO' ? 1 : 0);
    // Tras valorar, ya no se pide en ningún canal.
    await m.registrar(sql, ses);
    const tras = await reclamarPeticion(as, { ...m.comb, sesionId: await m.sesion(), estadoReserva: 'ASISTIDA', canal: 'CORREO' });
    assert.deepEqual(tras, { ganada: false, motivo: 'ya-valorada' });
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('una petición sin asistencia efectiva no se reclama', async () => {
  const m = await montar();
  try {
    const r = await reclamarPeticion(as, { ...m.comb, sesionId: await m.sesion(), estadoReserva: 'CONFIRMADA', canal: 'CORREO' });
    assert.deepEqual(r, { ganada: false, motivo: 'no-asistio' });
    assert.equal(await solicitudDeCombinacion(as, m.comb), null);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('relleno del histórico: una VALORADA por combinación, con la valoración más antigua, sin tocar las valoraciones', async () => {
  const m = await montar();
  try {
    // El SQL de verdad, leído de la migración (no una copia): el `insert … select distinct on` del final.
    const migracion = readFileSync(new URL('../migrations/20261218100000_valoraciones_una_por_combinacion.sql', import.meta.url), 'utf8');
    const relleno = migracion.match(/insert into public\.valoraciones_solicitudes \([^)]*\)\s*select distinct on[\s\S]*?on conflict do nothing;/)?.[0];
    assert.ok(relleno, 'no encuentro el relleno en la migración');
    // Histórico ficticio anterior a la migración: dos valoraciones de la misma combinación, sin petición registrada.
    const [vieja, nueva] = [id('val'), id('val')];
    const [s1, s2] = [await m.sesion(), await m.sesion()];
    for (const [val, ses, fecha] of [[nueva, s2, '2026-03-01'], [vieja, s1, '2026-01-01']]) {
      await sql`insert into public.valoraciones (id, studio_id, instructor_id, sesion_id, socio_id, puntuacion, comentario, creado_en)
        values (${val}, ${m.f.studioId}, ${m.instructor}, ${ses}, ${m.socio}, 4, 'ficticio', ${fecha})`;
    }
    for (let vuelta = 0; vuelta < 2; vuelta++) await sql.unsafe(relleno); // idempotente
    const filas = await sql`select estado, valoracion_id, sesion_id from public.valoraciones_solicitudes where studio_id = ${m.f.studioId}`;
    assert.equal(filas.length, 1);
    assert.deepEqual({ ...filas[0] }, { estado: 'VALORADA', valoracion_id: vieja, sesion_id: s1 });
    assert.equal(await m.valoraciones(), 2, 'el histórico no se toca');
    const tras = await reclamarPeticion(as, { ...m.comb, sesionId: await m.sesion(), estadoReserva: 'ASISTIDA', canal: 'CORREO' });
    assert.deepEqual(tras, { ganada: false, motivo: 'ya-valorada' });
    const [{ r }] = await m.registrar(sql, await m.sesion());
    assert.equal((r as { resultado: string }).resultado, 'combinacion_ya_valorada');
  } finally { await limpiarFixtures(admin, [m.f]); }
});
