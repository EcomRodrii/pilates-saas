// Migración 20261224130000: quien nunca ha sustituido no «lleva semanas sin sustituir». Contra Postgres de verdad
// (job `calidad-rls`). Ensaya la migración y su marcha atrás: cambian el motivo, nunca la puntuación ni el orden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
const DIA = 86_400_000;
const SIN = 'todavía no ha hecho ninguna sustitución';
const HACE = 'hace semanas que no sustituye';

type Candidata = { instructor_id: string; score: number; motivos: string[] };

test('motivo de sustitución: sin historial, con la última hace mucho y con la última reciente', async () => {
  const s = await crearStudioConPropietaria(admin);
  const sql = sqlLocal();
  const id = (x: string) => `${s.studioId}-${x}`;
  const ok = (r: { error: { message: string } | null }) => assert.ok(!r.error, r.error?.message);
  try {
    const clase = new Date(Date.now() + 3 * DIA);
    clase.setUTCHours(10, 0, 0, 0);
    ok(await admin.from('instructores').insert(['nunca', 'antigua', 'reciente'].map((n) => (
      { id: id(n), studio_id: s.studioId, nombre: n, rol: 'INSTRUCTOR', activo: true }))));
    ok(await admin.from('instructora_disponibilidad').insert(['nunca', 'antigua', 'reciente'].map((n) => (
      { id: id(`disp-${n}`), studio_id: s.studioId, instructor_id: id(n), dia_semana: clase.getUTCDay(), hora_inicio: '00:00', hora_fin: '23:59' }))));
    const sesion = (x: string, inicio: Date) => ({ id: id(x), studio_id: s.studioId, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    ok(await admin.from('sesiones').insert([sesion('clase', clase), sesion('vieja', new Date(Date.now() - 40 * DIA)), sesion('nueva', new Date(Date.now() - 5 * DIA))]));
    ok(await admin.from('sustituciones').insert([['antigua', 'vieja', 40], ['reciente', 'nueva', 5]].map(([n, x, dias]) => (
      { id: id(`sus-${n}`), studio_id: s.studioId, sesion_id: id(String(x)), estado: 'confirmada', sustituta_final_id: id(String(n)), resuelto_en: new Date(Date.now() - Number(dias) * DIA).toISOString() }))));

    const DESHACER = new Error('deshacer el ensayo');
    await sql.begin(async (tx) => {
      await tx`set local lock_timeout = '2s'`;
      const ver = async () => {
        const [r] = await tx`select public.rankear_candidatas(${id('clase')}, 'Europe/Madrid') as c`;
        return new Map((r.c as Candidata[]).map((c) => [c.instructor_id.slice(s.studioId.length + 1), c]));
      };
      const ahora = await ver();
      assert.ok(ahora.get('nunca')!.motivos.includes(SIN));
      assert.ok(!ahora.get('nunca')!.motivos.includes(HACE));
      assert.ok(ahora.get('antigua')!.motivos.includes(HACE));
      assert.ok(!ahora.get('reciente')!.motivos.some((m) => m === HACE || m === SIN));

      await tx.unsafe(leer('../../docs/i022-marcha-atras.sql'));
      const antes = await ver();
      assert.ok(antes.get('nunca')!.motivos.includes(HACE), 'la marcha atrás devuelve el texto anterior');
      assert.deepEqual([...antes.values()].map((c) => [c.instructor_id, c.score]), [...ahora.values()].map((c) => [c.instructor_id, c.score]));

      await tx.unsafe(leer('../migrations/20261224130000_sustitucion_motivo_sin_historial.sql'));
      assert.deepEqual([...await ver()], [...ahora]);
      const [f] = await tx`select position('i.da_clases' in prosrc) > 0 as ok from pg_proc where oid = 'public.rankear_candidatas(text, text)'::regprocedure`;
      assert.equal(f.ok, true);
      throw DESHACER;
    }).catch((e) => { if (e !== DESHACER) throw e; });
  } finally {
    await sql.end();
    await limpiarFixtures(admin, [s]);
  }
});
