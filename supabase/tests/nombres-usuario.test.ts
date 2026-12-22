import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sqlLocal } from '../../lib/db/rls-test-helpers.ts';

const sql = sqlLocal();
const paralela = sqlLocal();
after(async () => { await Promise.all([sql.end(), paralela.end()]); });

async function conCuenta(fn: (id: string, prefijo: string) => Promise<void>) {
  const id = randomUUID();
  const prefijo = `u${id.replaceAll('-', '').slice(0, 12)}`;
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
    await sql`update public.nombres_usuario set nombre = ${`${p}a`} where auth_user_id = ${id}`;
    assert.deepEqual(await leer(id), { nombre: `${p}a`, elegido: true, cambios: 0 });
    await sql`update public.nombres_usuario set nombre = ${`${p}b`} where auth_user_id = ${id}`;
    await sql`update public.nombres_usuario set nombre = ${`${p}c`} where auth_user_id = ${id}`;
    await assert.rejects(sql`update public.nombres_usuario set nombre = ${`${p}d`}, elegido = false, cambios = 0 where auth_user_id = ${id}`, { code: 'P0001' });
    assert.deepEqual(await leer(id), { nombre: `${p}c`, elegido: true, cambios: 2 });
    await sql`update public.nombres_usuario set nombre = ${`${p}c`.toLowerCase()}, cambios = 0 where auth_user_id = ${id}`;
    assert.equal((await leer(id)).cambios, 2, 'guardar lo mismo no gasta ni restablece cambios');
  });
});

test('dos peticiones simultáneas no pueden superar el último cambio disponible', async () => {
  await conCuenta(async (id, p) => {
    await sql`update public.nombres_usuario set nombre = ${`${p}a`} where auth_user_id = ${id}`;
    await sql`update public.nombres_usuario set nombre = ${`${p}b`} where auth_user_id = ${id}`;
    const r = await Promise.allSettled([
      sql`update public.nombres_usuario set nombre = ${`${p}c`} where auth_user_id = ${id}`,
      paralela`update public.nombres_usuario set nombre = ${`${p}d`} where auth_user_id = ${id}`,
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await leer(id)).cambios, 2);
  });
});

test('una colisión o un nombre inválido no consumen cambios; no se puede trasladar a otra cuenta', async () => {
  await conCuenta(async (id, p) => conCuenta(async (otra, ocupado) => {
    await sql`update public.nombres_usuario set nombre = ${`${p}a`} where auth_user_id = ${id}`;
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

test('ASCII, roles, leetspeak, odio y falsos positivos se validan en PostgreSQL', async () => {
  await conCuenta(async (id) => {
    for (const n of ['admin', 'ADMIN123', '4dm1n', 'soport3', 'supp0rt', 'tentare2026', 'staff',
      'mod123', 'api', 'bot777', 'owner', 'jefe', 'naz1', 'n4z1', 'h1j0put4', 'p0rn0', 'fuc7kfuck', 'b1tch', '5h1t', 'put4m4dr3', 'n30n4z1', 'xxx']) {
      await assert.rejects(sql`update public.nombres_usuario set nombre=${n} where auth_user_id=${id}`,
        { code: 'P0001', message: 'USERNAME_POLICY_DENIED' }, n);
    }
    for (const n of ['niño', 'ana😀', 'аna', 'αna', '中文名字', 'ana\u200b', 'ana\u202e',
      'ana\n', 'ana ', ' ana', 'a'.repeat(21), 'ana;', 'ana<script>', '@ana']) {
      await assert.rejects(sql`update public.nombres_usuario set nombre=${n} where auth_user_id=${id}`, { code: '23514' }, n);
    }
    for (const n of ['ana', 'analucia', 'analista', 'canal', 'computo', 'computacion', 'disputa',
      'botanica', 'moderna', 'capitan', 'scunthorpe', 'scunthorpe123', 'isabel', 'marisol']) {
      const [r] = await sql`select public.nombre_usuario_permitido(${n}) as permitido`;
      assert.equal(r.permitido, true, n);
    }
    assert.equal((await leer(id)).cambios, 0);
    assert.equal((await leer(id)).elegido, false);
    await sql`update public.nombres_usuario set nombre='AnA123' where auth_user_id=${id}`;
    assert.equal((await leer(id)).nombre, 'ana123');
  });
});

async function conModerador(fn: (actor: string) => Promise<void>) {
  const actor = randomUUID();
  await sql`insert into auth.users(id,email) values(${actor},${`${actor}@example.test`})`;
  try {
    await sql`insert into public.plataforma_admin(auth_user_id,nombre) values(${actor},'Moderador de prueba')`;
    await sql`insert into public.plataforma_permiso(auth_user_id,permiso) values(${actor},'app.moderate')`;
    await fn(actor);
  } finally { await sql`delete from auth.users where id=${actor}`; }
}
const moderar = (actor: string, accion: string, cuenta: string, nombre: string | null = null) =>
  sql`select public.moderar_nombre_usuario(${actor},${accion},'Motivo de prueba documentado',${cuenta},${nombre})`;

test('la revisión no renombra y permite exactamente una sustitución gratuita incluso con dos cambios', async () => {
  await conModerador(actor => conCuenta(async (id, p) => {
    for (const sufijo of ['a','b','c']) await sql`update public.nombres_usuario set nombre=${p+sufijo} where auth_user_id=${id}`;
    await moderar(actor,'revisar',id);
    assert.equal((await leer(id)).nombre,p+'c');
    const [estado] = await sql`select estado from public.nombres_usuario where auth_user_id=${id}`;
    assert.equal(estado.estado,'pending_review');
    await assert.rejects(sql`update public.nombres_usuario set nombre='admin' where auth_user_id=${id}`);
    await sql`update public.nombres_usuario set nombre=${p+'d'} where auth_user_id=${id}`;
    assert.equal((await leer(id)).cambios,2);
    await assert.rejects(sql`update public.nombres_usuario set nombre=${p+'e'} where auth_user_id=${id}`,{ message: 'USERNAME_CHANGE_LIMIT' });
    const [audit] = await sql`select count(*)::int as n from public.plataforma_auditoria where actor_auth_user_id=${actor} and accion='usuario.revisar'`;
    assert.equal(audit.n,1);
  }));
});

test('excepciones acotadas, auditadas y revocables; una propietaria no puede moderar', async () => {
  await conModerador(actor => conCuenta(async (id) => {
    await assert.rejects(moderar(id,'excepcion',id,'admin'),{code:'42501'});
    await assert.rejects(moderar(actor,'excepcion',id,'niño'),{code:'23514'});
    await moderar(actor,'revisar',id);
    await moderar(actor,'excepcion',id,'admin123');
    await sql`update public.nombres_usuario set nombre='admin123' where auth_user_id=${id}`;
    const [r] = await sql`select estado,cambios from public.nombres_usuario where auth_user_id=${id}`;
    assert.deepEqual(r,{estado:'exception',cambios:0});
    await assert.rejects(sql`update public.nombres_usuario set nombre='admin456' where auth_user_id=${id}`,{message:'USERNAME_POLICY_DENIED'});
    await moderar(actor,'revocar',id);
    const [revocado] = await sql`select estado from public.nombres_usuario where auth_user_id=${id}`;
    assert.equal(revocado.estado,'pending_review');
    const [audit] = await sql`select count(*)::int as n from public.plataforma_auditoria where actor_auth_user_id=${actor} and accion='usuario.excepcion'`;
    assert.equal(audit.n,1);
  }));
});

test('las reglas señalan cuentas existentes sin renombrarlas y la allowlist no suplanta reservas', async () => {
  await conModerador(actor => conCuenta(async (id,p) => {
    await sql`select public.moderar_nombre_usuario(${actor},'regla','Reserva comprobada por moderación',null,${p},'reservado')`;
    try {
      const [r] = await sql`select nombre,estado,cambios from public.nombres_usuario where auth_user_id=${id}`;
      assert.deepEqual(r,{nombre:p,estado:'pending_review',cambios:0});
      await sql`select public.moderar_nombre_usuario(${actor},'regla','Excepción léxica comprobada',null,${p},'permitido')`;
      assert.equal((await sql`select public.nombre_usuario_permitido(${p}) as ok`)[0].ok,false);
    } finally { await sql`delete from public.nombres_usuario_reglas where valor=${p}`; }
  }));
});

test('catálogo, decisiones y RPC solo son accesibles desde el servidor', async () => {
  for (const rol of ['anon','authenticated']) {
    for (const tabla of ['nombres_usuario_reglas','nombres_usuario_revision']) {
      const [r] = await sql`select has_table_privilege(${rol},${'public.'+tabla},'SELECT') as leer,
        has_table_privilege(${rol},${'public.'+tabla},'UPDATE') as editar`;
      assert.deepEqual(r,{leer:false,editar:false});
    }
    const [r] = await sql`select has_function_privilege(${rol},'public.cambiar_nombre_usuario(uuid,text)','EXECUTE') as cambiar,
      has_function_privilege(${rol},'public.moderar_nombre_usuario(uuid,text,text,uuid,text,text,text,text,boolean)','EXECUTE') as moderar`;
    assert.deepEqual(r,{cambiar:false,moderar:false});
  }
});

test('un legado Unicode se conserva, puede exceptuarse y su sustitución válida es gratuita', async () => {
  await conModerador(async actor => {
    await sql.begin(async t => {
      const id = randomUUID();
      await t`insert into auth.users(id,email) values(${id},${`${id}@example.test`})`;
      // Simula un registro previo a la migración. El bloqueo DDL dura solo esta transacción.
      await t`alter table public.nombres_usuario disable trigger nombres_usuario_limitar_cambios`;
      await t`insert into public.nombres_usuario(auth_user_id,nombre,elegido,cambios) values(${id},'FénixSerena482',true,2)`;
      await t`alter table public.nombres_usuario enable trigger nombres_usuario_limitar_cambios`;
      await t`update public.nombres_usuario set nombre=nombre where auth_user_id=${id}`;
      assert.deepEqual((await t`select nombre,estado,cambios from public.nombres_usuario where auth_user_id=${id}`)[0],
        {nombre:'FénixSerena482',estado:'pending_review',cambios:2});
      await t`select public.moderar_nombre_usuario(${actor},'excepcion','Legado confirmado y revisado',${id},'FénixSerena482')`;
      assert.equal((await t`select estado from public.nombres_usuario where auth_user_id=${id}`)[0].estado,'exception');
      await t`update public.nombres_usuario set nombre=${'fenix'+id.replaceAll('-','').slice(0,10)} where auth_user_id=${id}`;
      assert.equal((await t`select cambios from public.nombres_usuario where auth_user_id=${id}`)[0].cambios,2);
      await t`delete from auth.users where id=${id}`;
    });
  });
});

test('las altas también rechazan Unicode y reservas; la RPC funciona como service_role', async () => {
  await conCuenta(async (id,p) => {
    await sql.begin(async t => {
      await t`set local role service_role`;
      const [r] = await t`select * from public.cambiar_nombre_usuario(${id},${p+'a'})`;
      assert.deepEqual(r,{nombre:p+'a',elegido:true,cambios:0,estado:'active'});
    });
  });
  const id = randomUUID();
  await sql`insert into auth.users(id,email) values(${id},${`${id}@example.test`})`;
  try {
    for (const n of ['niño','admin','p0rn0']) {
      await assert.rejects(sql`insert into public.nombres_usuario(auth_user_id,nombre) values(${id},${n})`);
    }
  } finally { await sql`delete from auth.users where id=${id}`; }
});

test('admin.full conserva el permiso de moderación del backoffice', async () => {
  await conModerador(async actor => {
    await sql`update public.plataforma_permiso set permiso='admin.full' where auth_user_id=${actor}`;
    await conCuenta(async id => { await moderar(actor,'revisar',id); });
  });
});

test('la migración unifica a minúsculas los ASCII antiguos sin gastar cambios y deja los Unicode en revisión', async () => {
  // La sentencia REAL de la migración, no una copia: si alguien la cambia, este test la ejercita igual.
  const migracion = readFileSync(new URL('../migrations/20261213231414_politica_nombres_usuario.sql', import.meta.url), 'utf8');
  const minusculas = migracion.match(/update public\.nombres_usuario set nombre = lower\(nombre\)[^;]*;/)?.[0];
  assert.ok(minusculas, 'la migración pasa a minúsculas');
  const DESHACER = new Error('deshacer');
  await assert.rejects(sql.begin(async t => {
    const [ascii, elegida, unicode] = [randomUUID(), randomUUID(), randomUUID()];
    const n = ascii.replaceAll('-', '').slice(0, 10);
    // Como en la migración: sin trigger. Todo se deshace al final.
    await t`alter table public.nombres_usuario disable trigger nombres_usuario_limitar_cambios`;
    for (const [id, nombre, elegido, cambios] of [
      [ascii, `LunaV${n}`, false, 0], [elegida, `SolA${n}`, true, 1], [unicode, `FénixV${n}`, false, 0],
    ] as const) {
      await t`insert into auth.users(id,email) values(${id},${`${id}@example.test`})`;
      await t`insert into public.nombres_usuario(auth_user_id,nombre,elegido,cambios) values(${id},${nombre},${elegido},${cambios})`;
    }
    await t.unsafe(minusculas);
    await t`alter table public.nombres_usuario enable trigger nombres_usuario_limitar_cambios`;
    await t`update public.nombres_usuario set nombre=nombre where auth_user_id in ${t([ascii, elegida, unicode])}`;
    const fila = async (id: string) => (await t`select nombre,elegido,cambios,estado from public.nombres_usuario where auth_user_id=${id}`)[0];
    assert.deepEqual(await fila(ascii), { nombre: `lunav${n}`, elegido: false, cambios: 0, estado: 'active' });
    assert.deepEqual(await fila(elegida), { nombre: `sola${n}`, elegido: true, cambios: 1, estado: 'active' });
    assert.deepEqual(await fila(unicode), { nombre: `FénixV${n}`, elegido: false, cambios: 0, estado: 'pending_review' });
    throw DESHACER;
  }), DESHACER);
});
