// Usuarios y permisos (migración 20261222190000): quitar/devolver acceso, la ficha de la cuenta propietaria
// y la transferencia de la propiedad. Con DOS estudios: nada de uno alcanza al otro.
//
// Contra Postgres de verdad (job `calidad-rls`), como el resto de supabase/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clienteAdminLocal, crearInstructora, crearStudioConPropietaria, ddlSinBloquear, limpiarFixtures, limpiarInstructora, sqlLocal,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();

async function conDosEstudios(fn: (a: StudioFixture, b: StudioFixture, equipo: InstructoraFixture[]) => Promise<void>) {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  const equipo: InstructoraFixture[] = [];
  try {
    await fn(a, b, equipo);
  } finally {
    for (const p of equipo) await limpiarInstructora(admin, p);
    await limpiarFixtures(admin, [a, b]);
  }
}

async function alta(equipo: InstructoraFixture[], studioId: string, rol: 'INSTRUCTOR' | 'RECEPCION' | 'MANAGER') {
  const p = await crearInstructora(admin, studioId, rol);
  equipo.push(p);
  return p;
}

async function ficha(id: string) {
  const { data, error } = await admin.from('instructores')
    .select('rol, activo, auth_user_id, acceso_bloqueado, cuenta_bloqueada, da_clases').eq('id', id).single();
  assert.ok(!error, error?.message);
  return data as { rol: string; activo: boolean; auth_user_id: string | null; acceso_bloqueado: boolean; cuenta_bloqueada: string | null; da_clases: boolean };
}

const acceso = (studioId: string, instructorId: string, actorUid: string, actorRol: string, quitar: boolean) =>
  admin.rpc('usuarios_cambiar_acceso', { p_studio_id: studioId, p_instructor_id: instructorId, p_actor_uid: actorUid, p_actor_rol: actorRol, p_quitar: quitar });

const transferir = (studioId: string, instructorId: string, actorUid: string) =>
  admin.rpc('usuarios_transferir_propiedad', { p_studio_id: studioId, p_instructor_id: instructorId, p_actor_uid: actorUid });

// Ensayo sobre datos existentes, en una transacción que se deshace. La base de partida se obtiene con la
// propia marcha atrás y sin líneas de comentario en las funciones parcheadas, como están en producción.
test('ensayo de la migración y de su marcha atrás con un equipo representativo', () => conDosEstudios(async (a, b, equipo) => {
  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  const recepcion = await alta(equipo, a.studioId, 'RECEPCION');
  await alta(equipo, a.studioId, 'INSTRUCTOR');
  const baja = await alta(equipo, a.studioId, 'INSTRUCTOR');
  await alta(equipo, b.studioId, 'MANAGER');
  await admin.from('instructores').update({ activo: false }).eq('id', baja.instructorId);
  const extras = await admin.from('instructores').insert([
    { id: `${a.studioId}-sincuenta`, studio_id: a.studioId, nombre: 'Sin cuenta', email: 'sin-cuenta@ensayo.test', rol: 'INSTRUCTOR' },
    { id: `${a.studioId}-duena`, studio_id: a.studioId, nombre: 'Titular', rol: 'PROPIETARIO', auth_user_id: a.authUserId },
    // La misma cuenta trabaja en las dos sedes.
    { id: `${b.studioId}-doble`, studio_id: b.studioId, nombre: 'En dos sedes', rol: 'INSTRUCTOR', auth_user_id: recepcion.authUserId },
  ]);
  assert.ok(!extras.error, extras.error?.message);

  const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
  const migracion = leer('../migrations/20261222190000_usuarios_y_permisos.sql');
  const marchaAtras = leer('../../docs/usuarios-permisos-marcha-atras.sql');
  const sql = sqlLocal();
  const DESHACER = new Error('deshacer el ensayo');
  const FUNCIONES = [
    'public.rankear_candidatas(text, text)', 'public.anonimizar_instructor(text, text, uuid)',
    'public.purgar_estudio_vencido(text, boolean)',
  ];
  const ensayo = () => sql.begin(async tx => {
    // DDL sobre tablas que otros ficheros usan a la vez: se cede pronto y se reintenta.
    await tx`set local lock_timeout = '250ms'`;
    const accesos = async () => [...await tx`
      select i.id, i.studio_id, i.rol::text as rol, i.activo, i.auth_user_id, s.owner_auth_user_id
        from public.instructores i join public.studios s on s.id = i.studio_id
       where i.studio_id in (${a.studioId}, ${b.studioId}) order by i.id`].map(f => ({ ...f }));
    const funciones = async () => {
      const salida: { huella: string; usa: boolean }[] = [];
      for (const f of FUNCIONES) {
        const [r] = await tx`
          select md5(prosrc) as huella, prosrc ~ 'cuenta_bloqueada|da_clases' as usa
            from pg_proc where oid = ${f}::regprocedure`;
        salida.push({ huella: r.huella as string, usa: r.usa as boolean });
      }
      return salida;
    };
    const columnas = async () => (await tx`
      select 1 from information_schema.columns where table_schema = 'public' and table_name = 'instructores'
         and column_name in ('da_clases', 'acceso_bloqueado', 'cuenta_bloqueada', 'enlace_caducado')`).length;
    const anotada = async (id: string) => (await tx`
      select cuenta_bloqueada from public.usuarios_permisos_marcha_atras where instructor_id = ${id}`)[0]?.cuenta_bloqueada;
    const quitar = (id: string) =>
      tx`select public.usuarios_cambiar_acceso(${a.studioId}, ${id}, ${a.authUserId}, 'PROPIETARIO', true)`;

    await tx.unsafe(marchaAtras);
    for (const f of FUNCIONES) {
      const [{ def }] = await tx`select pg_get_functiondef(${f}::regprocedure) as def`;
      await tx.unsafe((def as string).split('\n').filter(l => !/^\s*--/.test(l)).join('\n'));
    }
    assert.equal(await columnas(), 0);
    const antes = await accesos();
    const previas = await funciones();
    assert.ok(antes.length >= 8);
    assert.deepEqual(previas.map(f => f.usa), [false, false, false]);

    await tx.unsafe(migracion);
    assert.deepEqual(await accesos(), antes, 'aplicar no cambia el acceso de nadie');
    assert.deepEqual((await funciones()).map(f => f.usa), [true, true, true], 'los tres parches entran');
    const nuevas = await tx`
      select distinct da_clases, acceso_bloqueado, cuenta_bloqueada from public.instructores
       where studio_id in (${a.studioId}, ${b.studioId})`;
    assert.deepEqual(nuevas.map(f => ({ ...f })), [{ da_clases: true, acceso_bloqueado: false, cuenta_bloqueada: null }]);

    // Uso real antes de volver atrás: un acceso quitado, otra ficha pendiente con su correo y alguien sin clases.
    await quitar(recepcion.instructorId);
    const pendiente = `${a.studioId}-pendiente`;
    await tx`
      insert into public.instructores (id, studio_id, nombre, rol, email)
      select ${pendiente}, ${a.studioId}, 'Pendiente', 'INSTRUCTOR', email from auth.users where id = ${recepcion.authUserId}`;
    await tx`update public.instructores set da_clases = false where id = ${gerencia.instructorId}`;

    await tx.unsafe(marchaAtras);
    await tx.unsafe(marchaAtras); // se puede repetir
    assert.equal(await columnas(), 0);
    assert.deepEqual(await funciones(), previas, 'las funciones vuelven a ser las de antes');
    assert.deepEqual((await accesos()).filter(f => f.id !== pendiente), antes.map(f => f.id === recepcion.instructorId
      ? { ...f, auth_user_id: null, activo: false } : f), 'nadie gana acceso; a quien se le quitó queda de baja');
    const [suelta] = await tx`select activo from public.instructores where id = ${pendiente}`;
    assert.equal(suelta?.activo, false, 'su otra ficha pendiente tampoco sirve para volver');
    assert.equal(await anotada(recepcion.instructorId), recepcion.authUserId);

    await tx.unsafe(migracion);
    assert.equal(await columnas(), 4, 'se puede volver a aplicar');
    // Entre medias se le devolvió el acceso: la vuelta siguiente no puede volver a darle de baja.
    // (Dentro de una transacción `now()` no avanza: lo anotado antes se envejece a mano.)
    await tx`update public.usuarios_permisos_marcha_atras set guardado_en = now() - interval '1 day'`;
    await tx`update public.instructores set activo = true, auth_user_id = ${recepcion.authUserId} where id = ${recepcion.instructorId}`;
    await quitar(gerencia.instructorId);
    await tx.unsafe(marchaAtras);
    const [devuelta] = await tx`select activo, auth_user_id from public.instructores where id = ${recepcion.instructorId}`;
    assert.deepEqual({ ...devuelta }, { activo: true, auth_user_id: recepcion.authUserId });
    assert.equal(await anotada(gerencia.instructorId), gerencia.authUserId, 'la segunda vuelta anota lo nuevo');
    throw DESHACER;
  });
  try {
    for (let intento = 0; ; intento++) {
      try {
        await ensayo();
      } catch (e) {
        if (e === DESHACER) break;
        const code = (e as { code?: string }).code;
        if ((code !== '55P03' && code !== '40P01') || intento >= 60) throw e;
        await new Promise(r => setTimeout(r, 50 + Math.random() * 150));
      }
    }
  } finally {
    await sql.end();
  }
}));

test('las fichas que ya existen siguen igual: dan clases y no están bloqueadas', () => conDosEstudios(async (a, _b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  const f = await ficha(p.instructorId);
  assert.equal(f.da_clases, true);
  assert.equal(f.acceso_bloqueado, false);
  assert.equal(f.auth_user_id, p.authUserId);
}));

test('las dos funciones solo las ejecuta el servidor', () => conDosEstudios(async (a, _b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  const r1 = await a.comoPropietaria.rpc('usuarios_cambiar_acceso', { p_studio_id: a.studioId, p_instructor_id: p.instructorId, p_actor_uid: a.authUserId, p_actor_rol: 'PROPIETARIO', p_quitar: true });
  assert.equal(r1.error?.code, '42501');
  const r2 = await a.comoPropietaria.rpc('usuarios_transferir_propiedad', { p_studio_id: a.studioId, p_instructor_id: p.instructorId, p_actor_uid: a.authUserId });
  assert.equal(r2.error?.code, '42501');
  assert.equal((await ficha(p.instructorId)).auth_user_id, p.authUserId);
}));

test('quitar el acceso: la cuenta se queda fuera y no vuelve ni por otra ficha', () => conDosEstudios(async (a, b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');

  const ajeno = await acceso(b.studioId, p.instructorId, b.authUserId, 'PROPIETARIO', true);
  assert.match(ajeno.error?.message ?? '', /FICHA_NO_ENCONTRADA/);

  const r = await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', true);
  assert.ok(!r.error, r.error?.message);
  const f = await ficha(p.instructorId);
  assert.equal(f.auth_user_id, null);
  assert.equal(f.acceso_bloqueado, true);
  assert.equal(f.cuenta_bloqueada, p.authUserId);
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);

  const relink = await admin.from('instructores').update({ auth_user_id: p.authUserId }).eq('id', p.instructorId);
  assert.equal(relink.error?.code, '23514', 'ni el servidor vincula una ficha bloqueada');
  const otra = await admin.from('instructores').insert({ id: `${p.instructorId}-2`, studio_id: a.studioId, nombre: 'Otra', rol: 'RECEPCION', auth_user_id: p.authUserId });
  assert.equal(otra.error?.code, '23514');

  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', true);
  const deshacer = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.match(deshacer.error?.message ?? '', /SIN_PERMISO/, 'lo que quita la propietaria lo devuelve ella');

  const vuelta = await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', false);
  assert.ok(!vuelta.error, vuelta.error?.message);
  const devuelta = await ficha(p.instructorId);
  assert.equal(devuelta.cuenta_bloqueada, null);
  assert.equal(devuelta.auth_user_id, p.authUserId, 'vuelve la misma cuenta, sin tener que invitarla');
  assert.equal(devuelta.rol, 'RECEPCION', 'con el mismo rol');
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, a.studioId);
  assert.equal((await p.comoInstructora.rpc('current_rol')).data, 'RECEPCION');
}));

test('si mientras está fuera se cambia el correo de la ficha, devolver no enlaza la cuenta antigua', () => conDosEstudios(async (a, _b, equipo) => {
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', true);
  const cambio = await admin.from('instructores').update({ email: 'otra-persona@ensayo.test' }).eq('id', p.instructorId);
  assert.ok(!cambio.error, cambio.error?.message);
  // Devolverle el correo de antes no borra la marca, y nadie la quita desde el navegador.
  await admin.from('instructores').update({ email: null }).eq('id', p.instructorId);
  await a.comoPropietaria.from('instructores').update({ enlace_caducado: false }).eq('id', p.instructorId);
  const r = await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', false);
  assert.ok(!r.error, r.error?.message);
  const f = await ficha(p.instructorId);
  assert.deepEqual([f.auth_user_id, f.cuenta_bloqueada, f.acceso_bloqueado], [null, null, false]);
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);
}));

test('gerencia quita y devuelve a recepción, sin subirle el rol', () => conDosEstudios(async (a, _b, equipo) => {
  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  const quitar = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', true);
  assert.ok(!quitar.error, quitar.error?.message);
  // Cambiarle el rol mientras está fuera no sirve para devolverle uno distinto.
  await admin.from('instructores').update({ rol: 'INSTRUCTOR' }).eq('id', p.instructorId);
  const conOtroRol = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.match(conOtroRol.error?.message ?? '', /SIN_PERMISO/);
  await admin.from('instructores').update({ rol: 'RECEPCION' }).eq('id', p.instructorId);
  const devolver = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.ok(!devolver.error, devolver.error?.message);
  assert.equal((await p.comoInstructora.rpc('current_rol')).data, 'RECEPCION');
}));

test('gerencia no quita a gerencia, y nadie toca el bloqueo desde el navegador', () => conDosEstudios(async (a, _b, equipo) => {
  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  const otra = await alta(equipo, a.studioId, 'MANAGER');
  const r = await acceso(a.studioId, otra.instructorId, gerencia.authUserId, 'MANAGER', true);
  assert.match(r.error?.message ?? '', /SIN_PERMISO/);
  await a.comoPropietaria.from('instructores').update({ acceso_bloqueado: false, cuenta_bloqueada: otra.authUserId }).eq('id', gerencia.instructorId);
  assert.equal((await ficha(gerencia.instructorId)).cuenta_bloqueada, null);
}));

test('otra ficha con rol de propietario no puede tocar la de la cuenta propietaria', () => conDosEstudios(async (a, _b, equipo) => {
  const suplente = await alta(equipo, a.studioId, 'MANAGER');
  const { error } = await admin.from('instructores').update({ rol: 'PROPIETARIO' }).eq('id', suplente.instructorId);
  assert.ok(!error, error?.message);
  const idDuena = `${suplente.instructorId}-duena`;
  const nueva = await admin.from('instructores').insert({ id: idDuena, studio_id: a.studioId, nombre: 'Titular', rol: 'PROPIETARIO', auth_user_id: a.authUserId });
  assert.ok(!nueva.error, nueva.error?.message);

  await suplente.comoInstructora.from('instructores').update({ rol: 'INSTRUCTOR' }).eq('id', idDuena);
  await suplente.comoInstructora.from('instructores').update({ activo: false }).eq('id', idDuena);
  const f = await ficha(idDuena);
  assert.equal(f.rol, 'PROPIETARIO');
  assert.equal(f.activo, true);

  const quitar = await acceso(a.studioId, idDuena, suplente.authUserId, 'PROPIETARIO', true);
  assert.match(quitar.error?.message ?? '', /ES_LA_PROPIETARIA/);
}));

test('transferir la propiedad: solo la dueña, solo a alguien de su estudio', () => conDosEstudios(async (a, b, equipo) => {
  const destino = await alta(equipo, a.studioId, 'MANAGER');
  const deB = await alta(equipo, b.studioId, 'MANAGER');

  const noEs = await transferir(a.studioId, destino.instructorId, destino.authUserId);
  assert.match(noEs.error?.message ?? '', /NO_ES_LA_PROPIETARIA/);
  const ajena = await transferir(a.studioId, deB.instructorId, a.authUserId);
  assert.match(ajena.error?.message ?? '', /FICHA_NO_ENCONTRADA/);

  const ok = await transferir(a.studioId, destino.instructorId, a.authUserId);
  assert.ok(!ok.error, ok.error?.message);
  const { data: estudios } = await admin.from('studios').select('id, owner_auth_user_id').in('id', [a.studioId, b.studioId]);
  const duena = new Map((estudios ?? []).map(s => [s.id, s.owner_auth_user_id]));
  assert.equal(duena.get(a.studioId), destino.authUserId);
  assert.equal(duena.get(b.studioId), b.authUserId, 'el otro estudio no se toca');
  assert.equal((await ficha(destino.instructorId)).rol, 'PROPIETARIO');
  assert.equal((await a.comoPropietaria.rpc('current_rol')).data, 'MANAGER', 'la anterior se queda como responsable');

  // Nadie más cambia de acceso: la nueva dueña manda en A y el equipo de B sigue como estaba.
  assert.equal((await destino.comoInstructora.rpc('current_rol')).data, 'PROPIETARIO');
  assert.equal((await destino.comoInstructora.rpc('current_studio_id')).data, a.studioId);
  assert.equal((await a.comoPropietaria.rpc('current_studio_id')).data, a.studioId, 'la anterior no pierde el acceso');
  assert.equal((await deB.comoInstructora.rpc('current_rol')).data, 'MANAGER');

  const repetir = await transferir(a.studioId, destino.instructorId, a.authUserId);
  assert.match(repetir.error?.message ?? '', /NO_ES_LA_PROPIETARIA/);
}));

test('eliminar a quien se le quitó el acceso: si falla a mitad no cambia nada, y al terminar no queda cuenta que devolver', () => conDosEstudios(async (a, b, equipo) => {
  const gerencia = await alta(equipo, a.studioId, 'MANAGER');
  const gerenciaDeB = await alta(equipo, b.studioId, 'MANAGER');
  const p = await alta(equipo, a.studioId, 'RECEPCION');
  await acceso(a.studioId, p.instructorId, a.authUserId, 'PROPIETARIO', true);
  await admin.from('instructores').update({ activo: false }).eq('id', p.instructorId);
  const eliminar = () => admin.rpc('anonimizar_instructor', { p_studio_id: a.studioId, p_instructor_id: p.instructorId, p_ejecutada_por: a.authUserId });
  const bloqueada = await ficha(p.instructorId);
  assert.equal(bloqueada.cuenta_bloqueada, p.authUserId);
  assert.equal(bloqueada.auth_user_id, null);

  // Un fallo en el último paso, solo para este estudio.
  const sql = sqlLocal();
  const nombre = `zz_fallo_${a.studioId.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`.slice(0, 60);
  try {
    await sql.unsafe(`create function public.${nombre}() returns trigger language plpgsql as $f$ begin raise exception 'FALLO_PROVOCADO'; end $f$`);
    await ddlSinBloquear(sql, `create trigger ${nombre} before insert on public.supresiones_equipo for each row when (new.studio_id = '${a.studioId}') execute function public.${nombre}()`);
    const falla = await eliminar();
    assert.match(falla.error?.message ?? '', /FALLO_PROVOCADO/);
  } finally {
    await ddlSinBloquear(sql, `drop trigger if exists ${nombre} on public.supresiones_equipo`);
    await sql.unsafe(`drop function if exists public.${nombre}()`);
    await sql.end();
  }
  assert.deepEqual(await ficha(p.instructorId), bloqueada, 'se deshace entero');
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);

  // Ni reactivando la ficha recupera gerencia la cuenta, ni llega desde otro estudio.
  await gerencia.comoInstructora.from('instructores').update({ activo: true }).eq('id', p.instructorId);
  const devolver = await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.match(devolver.error?.message ?? '', /SIN_PERMISO/);
  const ajeno = await acceso(b.studioId, p.instructorId, gerenciaDeB.authUserId, 'MANAGER', false);
  assert.match(ajeno.error?.message ?? '', /FICHA_NO_ENCONTRADA/);
  const directo = await gerencia.comoInstructora.rpc('anonimizar_instructor', { p_studio_id: a.studioId, p_instructor_id: p.instructorId });
  assert.equal(directo.error?.code, '42501');
  assert.equal((await ficha(p.instructorId)).auth_user_id, null);

  await admin.from('instructores').update({ activo: false }).eq('id', p.instructorId);
  const ok = await eliminar();
  assert.ok(!ok.error, ok.error?.message);
  assert.equal((ok.data as { auth_user_id: string }).auth_user_id, p.authUserId, 'la cuenta se encuentra para borrarla');
  const fin = await ficha(p.instructorId);
  assert.deepEqual([fin.auth_user_id, fin.cuenta_bloqueada, fin.acceso_bloqueado], [null, null, false]);
  await acceso(a.studioId, p.instructorId, gerencia.authUserId, 'MANAGER', false);
  assert.equal((await ficha(p.instructorId)).auth_user_id, null);
  assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);
}));

test('si se reactiva la ficha mientras está sin acceso, devolver no enlaza la cuenta anterior', async () => {
  const a = await crearStudioConPropietaria(admin);
  let p; let gerencia;
  try {
    p = await crearInstructora(admin, a.studioId, 'RECEPCION');
    gerencia = await crearInstructora(admin, a.studioId, 'MANAGER');
    const id = p.instructorId;
    const actor = { uid: gerencia.authUserId, rol: 'MANAGER' };
    const baja = await admin.from('instructores').update({ activo: false }).eq('id', id);
    assert.ok(!baja.error, baja.error?.message);
    const quitado = await acceso(a.studioId, id, actor.uid, actor.rol, true);
    assert.ok(!quitado.error, quitado.error?.message);
    const alta = await gerencia.comoInstructora.from('instructores').update({ activo: true }).eq('id', id);
    assert.ok(!alta.error, alta.error?.message);
    const devuelto = await acceso(a.studioId, id, actor.uid, actor.rol, false);
    assert.ok(!devuelto.error, devuelto.error?.message);
    const { data } = await admin.from('instructores').select('auth_user_id').eq('id', id).single();
    assert.equal(data?.auth_user_id, null);
    assert.equal((await p.comoInstructora.rpc('current_studio_id')).data, null);
  } finally {
    if (p) await limpiarInstructora(admin, p);
    if (gerencia) await limpiarInstructora(admin, gerencia);
    await limpiarFixtures(admin, [a]);
  }
});
