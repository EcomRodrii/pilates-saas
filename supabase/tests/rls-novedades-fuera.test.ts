// Inicio general de la app (migr 20261208124723): sacar algo fuera y saber quién sigue a quién
// es cosa del servidor. Contra Postgres de verdad (job `calidad-rls`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

test('ni la propietaria saca una publicación fuera desde el navegador, ni la de otro estudio', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const id = `post-${randomUUID()}`;
    await sql`insert into public.posts_comunidad (id, studio_id, autor_id, autor_nombre, texto)
              values (${id}, ${a.studioId}, ${a.authUserId}, 'Estudio', 'Aviso')`;
    const [nace] = await sql<{ visible_fuera: boolean }[]>`select visible_fuera from public.posts_comunidad where id = ${id}`;
    assert.equal(nace.visible_fuera, false, 'una publicación nace sin verse fuera');
    for (const quien of [a, b]) {
      const r = await quien.comoPropietaria.from('posts_comunidad').update({ visible_fuera: true }).eq('id', id);
      assert.equal(r.error?.code, '42501', `UPDATE de visible_fuera: ${r.error?.message}`);
    }
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});

test('con audiencia de un segmento nunca se ve fuera, tampoco si se cambia después', async () => {
  const a = await crearStudioConPropietaria(admin);
  try {
    const id = `post-${randomUUID()}`;
    await sql`insert into public.posts_comunidad (id, studio_id, autor_id, autor_nombre, texto, audiencia, visible_fuera)
              values (${id}, ${a.studioId}, ${a.authUserId}, 'Estudio', 'Solo bonos', 'BONO', true)`;
    const fuera = async () => (await sql<{ v: boolean }[]>`select visible_fuera as v from public.posts_comunidad where id = ${id}`)[0].v;
    assert.equal(await fuera(), false);
    await sql`update public.posts_comunidad set audiencia = 'TODAS', visible_fuera = true where id = ${id}`;
    assert.equal(await fuera(), true);
    const r = await a.comoPropietaria.from('posts_comunidad').update({ audiencia: 'VIP' }).eq('id', id);
    assert.ok(!r.error, `cambiar la audiencia: ${r.error?.message}`);
    assert.equal(await fuera(), false);
  } finally {
    await limpiarFixtures(admin, [a]);
  }
});

test('nadie lee ni escribe a quién se sigue desde el navegador, ni el propio estudio', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    await sql`insert into public.estudios_seguidos (auth_user_id, studio_id) values (${b.authUserId}, ${a.studioId})`;
    for (const quien of [a, b]) {
      const leer = await quien.comoPropietaria.from('estudios_seguidos').select('*');
      assert.equal(leer.error?.code, '42501', `SELECT: ${leer.error?.message}`);
    }
    const escribir = await a.comoPropietaria.from('estudios_seguidos').insert({ auth_user_id: a.authUserId, studio_id: b.studioId });
    assert.equal(escribir.error?.code, '42501', `INSERT: ${escribir.error?.message}`);
  } finally {
    await limpiarFixtures(admin, [a, b]);
  }
});
