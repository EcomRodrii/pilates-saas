// El SQL PROPUESTO de la cola (docs/sql-propuesto, sin migración) contra la base local desechable de CI:
// una sola tarea por estudio y día aunque se pida a la vez, y el cron propuesto con pg_cron/pg_net de
// verdad. Las tablas y funciones se crean en un esquema propio que se borra al salir; el cron se aplica en
// una transacción que se deshace, así que ninguna petición llega a salir.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const ESQUEMA = `cola_prueba_${process.pid}`;
const propuesto = (f: string) => readFileSync(new URL(`../../docs/sql-propuesto/${f}`, import.meta.url), 'utf8')
  .replaceAll('public.cola_', `${ESQUEMA}.cola_`);
const TIPO = 'automatizaciones';
const conexiones = Array.from({ length: 8 }, () => sqlLocal());
const sql = conexiones[0];

before(async () => {
  await sql.unsafe(`create schema ${ESQUEMA}`);
  await sql.unsafe(propuesto('cola-tareas.sql'));
});
after(async () => {
  await sql.unsafe(`drop schema if exists ${ESQUEMA} cascade`);
  await Promise.all(conexiones.map(c => c.end()));
});

const encolarDia = async (c: typeof sql, clave: string) =>
  (await c.unsafe(`select ${ESQUEMA}.cola_encolar_dia($1, $2, '{}'::jsonb) as ok`, [TIPO, clave]))[0].ok as boolean;
const reclamar = async () =>
  (await sql.unsafe(`select ${ESQUEMA}.cola_reclamar('${TIPO}', 5, 600) as t`))[0].t as { id: string; ficha: string; pasos: Record<string, unknown> } | null;
const filas = async (clave: string) =>
  sql.unsafe(`select estado from ${ESQUEMA}.cola_tareas where clave = $1`, [clave]);

test('pedida a la vez desde 8 conexiones: una sola tarea para ese estudio y día', async () => {
  const resultados = await Promise.all(conexiones.map(c => encolarDia(c, 'st-a@2027-01-01')));
  assert.equal(resultados.filter(Boolean).length, 1);
  assert.equal((await filas('st-a@2027-01-01')).length, 1);
});

test('hecha no se vuelve a crear; otro día y otro estudio sí', async () => {
  const t = (await reclamar())!;
  await sql.unsafe(`select ${ESQUEMA}.cola_completar($1, $2)`, [t.id, t.ficha]);
  assert.equal(await encolarDia(sql, 'st-a@2027-01-01'), false);
  assert.deepEqual((await filas('st-a@2027-01-01')).map(f => f.estado), ['hecha']);
  assert.equal(await encolarDia(sql, 'st-a@2027-01-02'), true);
  assert.equal(await encolarDia(sql, 'st-b@2027-01-01'), true);
  await sql.unsafe(`delete from ${ESQUEMA}.cola_tareas where clave <> 'st-a@2027-01-01'`);
});

test('muerta: se reabre pasada una hora, con sus pasos; caducada, nunca', async () => {
  const clave = 'st-c@2027-01-01';
  await encolarDia(sql, clave);
  const t = (await reclamar())!;
  await sql.unsafe(`select ${ESQUEMA}.cola_guardar_paso($1, $2, 'uno', '{"v":1}'::jsonb, 600)`, [t.id, t.ficha]);
  await sql.unsafe(`select ${ESQUEMA}.cola_soltar($1, $2, 0, true, true, 'paso_fallido')`, [t.id, t.ficha]);
  assert.equal(await encolarDia(sql, clave), false, 'antes de la hora');
  await sql.unsafe(`update ${ESQUEMA}.cola_tareas set disponible_en = now() - interval '2 hours' where id = $1`, [t.id]);
  assert.equal(await encolarDia(sql, clave), true);
  assert.deepEqual((await reclamar())!.pasos, { uno: { v: 1 } });
  await sql.unsafe(`update ${ESQUEMA}.cola_tareas set estado = 'muerta', caducada_en = now(), disponible_en = now() - interval '2 hours' where id = $1`, [t.id]);
  assert.equal(await encolarDia(sql, clave), false);
});

test('cron propuesto: un disparo por pasada y, con la cola vacía, valoraciones se comporta como hoy', async () => {
  await sql.unsafe(`delete from ${ESQUEMA}.cola_tareas`);
  await sql.unsafe('begin isolation level repeatable read');
  try {
    const orden = async (nombre: string) =>
      (await sql`select command, schedule from cron.job where jobname = ${nombre}`)[0] as { command: string; schedule: string } | undefined;
    const peticiones = async (ruta: string) =>
      Number((await sql`select count(*) as n from net.http_request_queue where url like ${`%${ruta}`}`)[0].n);
    const dispara = async (command: string, ruta: string) => {
      const antes = await peticiones(ruta);
      await sql.unsafe(command);
      return await peticiones(ruta) - antes;
    };
    const hoy = (await orden('valoraciones-pedir'))!;
    await sql.unsafe(propuesto('cola-tareas-cron.sql'));
    const nuevo = (await orden('valoraciones-pedir'))!;
    assert.equal(nuevo.schedule, hoy.schedule);
    assert.equal(await dispara(nuevo.command, '/api/cron/valoraciones'), await dispara(hoy.command, '/api/cron/valoraciones'));

    const cola = (await orden('cola-automatizaciones'))!;
    assert.equal(cola.schedule, '3-53/10 7-18 * * *');
    assert.equal(await dispara(cola.command, '/api/cron/cola-automatizaciones'), 1);
  } finally {
    await sql.unsafe('rollback');
  }
});
