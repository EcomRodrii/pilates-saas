import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();
const paralela = sqlLocal();
after(async () => { await Promise.all([sql.end(), paralela.end()]); });

async function conCuenta(fn: (id: string, prefijo: string) => Promise<void>) {
  const id = randomUUID();
  const prefijo = `U${id.replaceAll('-', '').slice(0, 20)}`;
  await sql`insert into auth.users(id, email) values (${id}, ${`${id}@example.test`})`;
  try {
    await sql`insert into public.nombres_usuario(auth_user_id, nombre) values (${id}, ${prefijo})`;
    await fn(id, prefijo);
  } finally { await sql`delete from auth.users where id = ${id}`; }
}

const leer = async (id: string) => (await sql`select nombre, elegido, cambios from public.nombres_usuario where auth_user_id = ${id}`)[0];

test('la elección inicial es gratis, después dos cambios y ningún reinicio del contador', async () => {
  await conCuenta(async (id, p) => {
    assert.deepEqual(await leer(id), { nombre: p, elegido: false, cambios: 0 });
    await sql`update public.nombres_usuario set nombre = ${`${p}A`} where auth_user_id = ${id}`;
    assert.deepEqual(await leer(id), { nombre: `${p}A`, elegido: true, cambios: 0 });
    await sql`update public.nombres_usuario set nombre = ${`${p}B`} where auth_user_id = ${id}`;
    await sql`update public.nombres_usuario set nombre = ${`${p}C`} where auth_user_id = ${id}`;
    await assert.rejects(sql`update public.nombres_usuario set nombre = ${`${p}D`}, elegido = false, cambios = 0 where auth_user_id = ${id}`, { code: 'P0001' });
    assert.deepEqual(await leer(id), { nombre: `${p}C`, elegido: true, cambios: 2 });
    await sql`update public.nombres_usuario set nombre = ${`${p}C`.toLowerCase()}, cambios = 0 where auth_user_id = ${id}`;
    assert.equal((await leer(id)).cambios, 2, 'guardar lo mismo no gasta ni restablece cambios');
  });
});

test('dos peticiones simultáneas no pueden superar el último cambio disponible', async () => {
  await conCuenta(async (id, p) => {
    await sql`update public.nombres_usuario set nombre = ${`${p}A`} where auth_user_id = ${id}`;
    await sql`update public.nombres_usuario set nombre = ${`${p}B`} where auth_user_id = ${id}`;
    const r = await Promise.allSettled([
      sql`update public.nombres_usuario set nombre = ${`${p}C`} where auth_user_id = ${id}`,
      paralela`update public.nombres_usuario set nombre = ${`${p}D`} where auth_user_id = ${id}`,
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await leer(id)).cambios, 2);
  });
});

test('una colisión o un nombre inválido no consumen cambios; no se puede trasladar a otra cuenta', async () => {
  await conCuenta(async (id, p) => conCuenta(async (otra, ocupado) => {
    await sql`update public.nombres_usuario set nombre = ${`${p}A`} where auth_user_id = ${id}`;
    await assert.rejects(sql`update public.nombres_usuario set nombre = ${ocupado.toLowerCase()} where auth_user_id = ${id}`, { code: '23505' });
    await assert.rejects(sql`update public.nombres_usuario set nombre = 'con espacios' where auth_user_id = ${id}`, { code: '23514' });
    await assert.rejects(sql`update public.nombres_usuario set auth_user_id = ${otra} where auth_user_id = ${id}`);
    assert.equal((await leer(id)).cambios, 0);
  }));
});

test('anon y authenticated no pueden listar ni editar el registro global', async () => {
  for (const rol of ['anon', 'authenticated']) {
    const [r] = await sql`select has_table_privilege(${rol}, 'public.nombres_usuario', 'SELECT') as leer,
      has_table_privilege(${rol}, 'public.nombres_usuario', 'UPDATE') as editar`;
    assert.deepEqual(r, { leer: false, editar: false });
  }
});
