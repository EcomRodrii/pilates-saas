// El SQL PROPUESTO de la cola (docs/sql-propuesto, sin migración) contra la base local desechable de CI:
// una sola tarea por estudio y día y un solo trabajador que la reclama, con solape real forzado, y el cron
// propuesto disparado por pg_cron. Todo vive en un esquema propio que se borra al salir. En el disparo,
// `net.http_post` se cambia por una función que solo apunta la llamada: no sale ninguna petición.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const ESQUEMA = `cola_prueba_${process.pid}`;
const propuesto = (f: string) => readFileSync(new URL(`../../docs/sql-propuesto/${f}`, import.meta.url), 'utf8')
  .replaceAll('public.cola_', `${ESQUEMA}.cola_`);
const TIPO = 'automatizaciones';
// Cerrojo que hace de barrera; propio de este proceso.
const BARRERA = 815_000_000 + process.pid;
const conexiones = Array.from({ length: 8 }, () => sqlLocal());
const puerta = sqlLocal();
const sql = puerta;
const TRABAJOS = [`${ESQUEMA}-valoraciones`, `${ESQUEMA}-automatizaciones`];

before(async () => {
  await sql.unsafe(`create schema ${ESQUEMA}`);
  await sql.unsafe(propuesto('cola-tareas.sql'));
  // Precalentadas: la conexión ya está abierta cuando empieza la carrera.
  await Promise.all(conexiones.map(c => c.unsafe('select 1')));
});
// Cada paso limpia aunque falle el anterior: sin cerrar las conexiones, el job de CI se queda colgado.
after(async () => {
  try {
    await quitarTrabajos();
  } finally {
    try {
      await sql.unsafe(`drop schema if exists ${ESQUEMA} cascade`);
    } finally {
      await Promise.all([...conexiones, puerta].map(c => c.end({ timeout: 5 })));
    }
  }
});

const encolarDia = async (c: typeof sql, clave: string) =>
  (await c.unsafe(`select ${ESQUEMA}.cola_encolar_dia($1, $2, '{}'::jsonb) as ok`, [TIPO, clave]))[0].ok as boolean;
type Tomada = { id: string; ficha: string; intentos: number; pasos: Record<string, unknown> };
const reclamar = async (c: typeof sql) =>
  (await c.unsafe(`select ${ESQUEMA}.cola_reclamar('${TIPO}', 5, 600) as t`))[0].t as Tomada | null;
const filas = async (clave: string) =>
  sql.unsafe(`select estado, intentos from ${ESQUEMA}.cola_tareas where clave = $1`, [clave]);
const vaciar = () => sql.unsafe(`delete from ${ESQUEMA}.cola_tareas`);

async function hasta<T>(que: () => Promise<T | null | false>, ms: number, mensaje: () => Promise<string> | string): Promise<T> {
  const limite = Date.now() + ms;
  for (;;) {
    const v = await que();
    if (v) return v;
    if (Date.now() > limite) assert.fail(await mensaje());
    await new Promise(r => setTimeout(r, 100));
  }
}

test('8 conexiones retenidas en una barrera y soltadas a la vez: una sola tarea para ese estudio y día', async () => {
  await puerta`select pg_advisory_lock(${BARRERA}::bigint)`;
  const carrera = Promise.all(conexiones.map(async c => (await c.unsafe(
    `with barrera as materialized (select pg_advisory_xact_lock_shared(${BARRERA}))
     select pg_backend_pid() as pid, ${ESQUEMA}.cola_encolar_dia($1, $2, '{}'::jsonb) as ok from barrera`,
    [TIPO, 'st-a@2027-01-01']))[0] as unknown as { pid: number; ok: boolean }));
  carrera.catch(() => {});
  try {
    await hasta(async () => (await puerta`select count(*)::int as n from pg_locks
      where locktype = 'advisory' and objid = ${BARRERA} and not granted`)[0].n === 8, 10_000, () => 'no llegaron las 8 a la barrera');
  } finally {
    await puerta`select pg_advisory_unlock(${BARRERA}::bigint)`;
  }
  const resultados = await carrera;
  assert.equal(new Set(resultados.map(r => r.pid)).size, 8);
  assert.equal(resultados.filter(r => r.ok).length, 1);
  assert.equal((await filas('st-a@2027-01-01')).length, 1);
});

test('dos trabajadores por la misma tarea: el segundo espera al primero y se va sin ella', async () => {
  await vaciar();
  await encolarDia(sql, 'st-b@2027-01-01');
  const [uno, dos] = conexiones;
  const [{ pid }] = await dos`select pg_backend_pid() as pid`;
  await uno.unsafe('begin');
  let segundo: Promise<Tomada | null> | undefined;
  try {
    const primera = await reclamar(uno);
    assert.ok(primera, 'el primero la toma');
    segundo = reclamar(dos);
    segundo.catch(() => {});
    await hasta(async () => (await puerta`select count(*)::int as n from pg_locks
      where pid = ${pid} and locktype = 'advisory' and not granted`)[0].n === 1, 10_000, () => 'el segundo no llegó a disputarla');
  } finally {
    await uno.unsafe('commit');
  }
  assert.equal(await segundo, null);
  assert.deepEqual((await filas('st-b@2027-01-01')).map(f => [f.estado, f.intentos]), [['en_curso', 1]]);
});

test('hecha no se vuelve a crear; otro día sí', async () => {
  await vaciar();
  await encolarDia(sql, 'st-c@2027-01-01');
  const t = (await reclamar(sql))!;
  await sql.unsafe(`select ${ESQUEMA}.cola_completar($1, $2)`, [t.id, t.ficha]);
  assert.equal(await encolarDia(sql, 'st-c@2027-01-01'), false);
  assert.deepEqual((await filas('st-c@2027-01-01')).map(f => f.estado), ['hecha']);
  assert.equal(await encolarDia(sql, 'st-c@2027-01-02'), true);
});

/** Deja una tarea muerta por intentos hace dos horas, con un paso guardado. */
async function muerta(clave: string): Promise<string> {
  await vaciar();
  await encolarDia(sql, clave);
  const t = (await reclamar(sql))!;
  await sql.unsafe(`select ${ESQUEMA}.cola_guardar_paso($1, $2, 'uno', '{"v":1}'::jsonb, 600)`, [t.id, t.ficha]);
  await sql.unsafe(`select ${ESQUEMA}.cola_soltar($1, $2, 0, true, true, 'sin_intentos')`, [t.id, t.ficha]);
  assert.equal(await encolarDia(sql, clave), false, 'antes de la hora');
  await sql.unsafe(`update ${ESQUEMA}.cola_tareas set disponible_en = now() - interval '2 hours' where id = $1`, [t.id]);
  return t.id;
}

test('muerta: se reabre pasada una hora, con sus pasos', async () => {
  await muerta('st-d@2027-01-01');
  assert.equal(await encolarDia(sql, 'st-d@2027-01-01'), true);
  assert.deepEqual((await reclamar(sql))!.pasos, { uno: { v: 1 } });
});

// Igual que la anterior salvo `caducada_en`, con su código de fallo intacto.
test('caducada: la misma tarea muerta no se reabre', async () => {
  const id = await muerta('st-e@2027-01-01');
  await sql.unsafe(`update ${ESQUEMA}.cola_tareas set caducada_en = now() where id = $1`, [id]);
  assert.equal(await encolarDia(sql, 'st-e@2027-01-01'), false);
  const [f] = await sql.unsafe(`select estado, codigo_error from ${ESQUEMA}.cola_tareas where id = $1`, [id]);
  assert.deepEqual([f.estado, f.codigo_error], ['muerta', 'sin_intentos']);
});

async function quitarTrabajos() {
  const ids = (await sql`select jobid from cron.job where jobname in ${sql(TRABAJOS)}`).map(f => f.jobid);
  if (!ids.length) return;
  await sql`select cron.unschedule(jobid) from cron.job where jobid in ${sql(ids)}`;
  // Su historial guarda la orden y el resultado: tampoco se queda.
  await sql`delete from cron.job_run_details where jobid in ${sql(ids)}`;
}

test('cron propuesto: pg_cron ejecuta sus dos órdenes y cada una llama a su ruta (sin red)', async () => {
  await vaciar();
  // Solo la dirección: ni cabeceras (llevan el secreto del cron) ni cuerpo.
  await sql.unsafe(`create table ${ESQUEMA}.llamadas (url text)`);
  await sql.unsafe(`create function ${ESQUEMA}.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
    returns bigint language sql as $$ insert into ${ESQUEMA}.llamadas values (url); select 1::bigint $$`);
  // Con una tarea lista, valoraciones llama aunque no haya clases elegibles.
  await sql.unsafe(`select ${ESQUEMA}.cola_encolar('valoraciones-estudio', 'st-f', '{}')`);

  const texto = propuesto('cola-tareas-cron.sql');
  const [vigente] = await sql`select schedule from cron.job where jobname = 'valoraciones-pedir'`;
  assert.ok(texto.includes(`'${vigente.schedule}'`), 'mismo horario que hoy');
  assert.ok(texto.includes("'3-53/10 7-18 * * *'"));
  const prueba = texto
    .replaceAll("'valoraciones-pedir'", `'${TRABAJOS[0]}'`).replaceAll("'cola-automatizaciones'", `'${TRABAJOS[1]}'`)
    .replace(`'${vigente.schedule}'`, "'1 seconds'").replace("'3-53/10 7-18 * * *'", "'1 seconds'")
    .replaceAll('net.http_post', `${ESQUEMA}.http_post`);
  assert.ok(!prueba.includes('net.http') && !prueba.includes("'valoraciones-pedir'"), 'no toca el cron real ni la red');
  try {
    await sql.unsafe(prueba);
    const rutas = ['/api/cron/valoraciones', '/api/cron/cola-automatizaciones'];
    await hasta(async () => {
      const urls = (await sql.unsafe(`select distinct url from ${ESQUEMA}.llamadas`)).map(f => f.url as string);
      return rutas.every(r => urls.some(u => u.endsWith(r)));
    }, 30_000, async () => `pg_cron no llamó: ${JSON.stringify(await sql`select d.status, d.return_message from cron.job_run_details d
      join cron.job j using (jobid) where j.jobname in ${sql(TRABAJOS)} order by d.start_time desc limit 4`)}`);
  } finally {
    await quitarTrabajos();
  }
});
