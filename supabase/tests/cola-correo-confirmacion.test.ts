// La cola del correo de confirmación (migración 20261223200000) contra Postgres real: solo el servidor la toca y el
// cron no llama a nadie sin trabajo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();
test.after(() => sql.end());

test('ni anon ni authenticated pueden tocar la cola', async () => {
  const [p] = await sql<{ rls: boolean; anon: boolean; auth: boolean; servidor: boolean }[]>`
    select c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select, insert, update, delete') as anon,
      has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') as auth,
      has_table_privilege('service_role', c.oid, 'select, insert, update, delete') as servidor
    from pg_class c where c.oid = 'public.correo_confirmacion_reserva'::regclass`;
  assert.deepEqual({ ...p }, { rls: true, anon: false, auth: false, servidor: true });
});

test('el barrido está programado y solo llama si hay algo pendiente', async () => {
  const [{ hay }] = await sql<{ hay: boolean }[]>`select to_regclass('cron.job') is not null as hay`;
  if (!hay) return;
  const [job] = await sql<{ command: string }[]>`select command from cron.job where jobname = 'correo-confirmacion-reserva'`;
  assert.match(job.command, /api\/cron\/correo-confirmacion/);
  assert.match(job.command, /where exists \([\s\S]*estado = 'PENDIENTE' and c\.proximo_intento_en <= now\(\)/);
});

const fichero = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('ensayo: la vuelta atrás quita tabla y cron, el preflight da limpio y la migración vuelve a entrar', async () => {
  const deshacer = new Error('solo es un ensayo');
  const ensayar = () => sql.begin(async (tx) => {
    // Otros ficheros usan `studios` a la vez: se cede antes de que salte el interbloqueo y se repite.
    await tx.unsafe(`set local lock_timeout = '250ms'`);
    await tx.unsafe(fichero('verificacion/correo-confirmacion/revertir.sql'));
    const [{ tabla }] = await tx<{ tabla: string | null }[]>`select to_regclass('public.correo_confirmacion_reserva')::text as tabla`;
    assert.equal(tabla, null);
    const comprobado = await tx.unsafe<{ comprobacion: string; ok: boolean }[]>(fichero('verificacion/correo-confirmacion/preflight.sql'));
    // El secreto del cron y el registro de migraciones son de cada entorno: aquí no se exigen.
    const fallan = comprobado.filter((c) => !c.ok && !['secreto del cron', 'migración sin registrar'].includes(c.comprobacion));
    assert.deepEqual(fallan.map((c) => c.comprobacion), []);
    await tx.unsafe(fichero('migrations/20261223200000_cola_correo_confirmacion.sql'));
    const [{ vuelve }] = await tx<{ vuelve: string | null }[]>`select to_regclass('public.correo_confirmacion_reserva')::text as vuelve`;
    assert.equal(vuelve, 'correo_confirmacion_reserva');
    throw deshacer;
  });
  for (let intento = 0; ; intento++) {
    try {
      await ensayar();
    } catch (e) {
      if (e === deshacer) return;
      const codigo = (e as { code?: string }).code;
      if ((codigo !== '55P03' && codigo !== '40P01') || intento >= 60) throw e;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 150));
    }
  }
});
