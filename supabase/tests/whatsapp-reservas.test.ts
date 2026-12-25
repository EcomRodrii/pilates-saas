// Reservas por WhatsApp (migración 20261221100000) contra Postgres de verdad. Lo que NO puede probar el almacén en memoria:
//  · N conexiones reservando la MISMA salida: exactamente UNA recibe RESERVADO (un webhook duplicado no duplica el mensaje);
//  · una salida con resultado incierto o con la reserva abandonada NUNCA vuelve a reservarse sola;
//  · vinculación de un solo uso: consumida a la vez por N peticiones, solo una gana; caducada, de otro estudio, ficha de otro
//    estudio, contacto ya vinculado a otra ficha;
//  · el MISMO teléfono en dos estudios son dos identidades independientes (aislamiento por estudio);
//  · suprimir la ficha borra sus identidades y enlaces de pago (trigger);
//  · permisos: ni anon ni authenticated tocan las tablas ni las funciones.
//
// Solo datos ficticios en la BD local desechable de CI. No envía nada ni toca producción.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { hashToken, nuevoToken } from '../../lib/whatsapp-chat/enlaces.ts';

const admin = clienteAdminLocal();
const sql = postgres(process.env.SUPABASE_LOCAL_DB_URL as string, { max: 8 });
after(async () => { await sql.end(); });

const sufijo = `${process.pid}-${Date.now()}`;
let n = 0;
const id = (p: string) => `${p}-wa1-${sufijo}-${++n}`;

async function socio(studioId: string, telefono = '600000001') {
  const s = id('socio');
  await sql`insert into public.socios (id, studio_id, nombre, apellidos, email, telefono) values (${s}, ${studioId}, 'Ficticia', 'Prueba', ${s + '@wa-test.invalid'}, ${telefono})`;
  return s;
}
const reservar = async (studioId: string, clave: string, token = id('tok'), max = 3, caduca = 5, destino: string | null = null) =>
  (await sql`select public.reservar_salida_whatsapp(${studioId}, ${clave}, ${token}, ${max}, ${caduca}, ${destino}) as r`)[0].r as string;
const registrar = async (studioId: string, clave: string, token: string, estado: string, clase: string | null = null, prov: string | null = null) =>
  (await sql`select public.registrar_resultado_salida_whatsapp(${studioId}, ${clave}, ${token}, ${estado}, ${clase}, ${prov}) as r`)[0].r as boolean;

test('20 reservas simultáneas de la misma salida: exactamente una recibe RESERVADO', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const rs = await Promise.all(Array.from({ length: 20 }, () => reservar(f.studioId, 'msg:wamid.A:0')));
    assert.equal(rs.filter((r) => r === 'RESERVADO').length, 1);
    assert.ok(rs.filter((r) => r !== 'RESERVADO').every((r) => r === 'EN_CURSO'));
  } finally { await limpiarFixtures(admin, [f]); }
});

test('ENVIADO queda fijo: solo quien tiene el token lo anota y no se vuelve a reservar', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const t = id('tok');
    assert.equal(await reservar(f.studioId, 'c', t), 'RESERVADO');
    assert.equal(await registrar(f.studioId, 'c', 'otro', 'ENVIADO', null, 'wamid.1'), false);
    assert.equal(await registrar(f.studioId, 'c', t, 'ENVIADO', null, 'wamid.1'), true);
    assert.equal(await reservar(f.studioId, 'c'), 'YA_ENVIADO');
  } finally { await limpiarFixtures(admin, [f]); }
});

test('resultado INCIERTO (timeout) o reserva abandonada: nunca se reenvía solo, ni pasadas 24 h', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const t = id('tok');
    await reservar(f.studioId, 'u', t);
    assert.equal(await registrar(f.studioId, 'u', t, 'INCIERTO', 'INCIERTO'), true);
    assert.equal(await reservar(f.studioId, 'u'), 'INCIERTO');
    await sql`update public.whatsapp_salidas set reservado_en = now() - interval '25 hours' where studio_id = ${f.studioId} and clave = 'u'`;
    assert.equal(await reservar(f.studioId, 'u'), 'INCIERTO');
    // reserva abandonada: dentro de 5 min EN_CURSO; después INCIERTO
    await reservar(f.studioId, 'a');
    assert.equal(await reservar(f.studioId, 'a'), 'EN_CURSO');
    await sql`update public.whatsapp_salidas set reservado_en = now() - interval '6 minutes' where studio_id = ${f.studioId} and clave = 'a'`;
    assert.equal(await reservar(f.studioId, 'a'), 'INCIERTO');
    // un ENVIADO confirmado tarde gana a un INCIERTO
    const t2 = id('tok');
    await reservar(f.studioId, 'g', t2);
    await sql`update public.whatsapp_salidas set reservado_en = now() - interval '6 minutes' where studio_id = ${f.studioId} and clave = 'g'`;
    assert.equal(await reservar(f.studioId, 'g'), 'INCIERTO');
    assert.equal(await registrar(f.studioId, 'g', t2, 'ENVIADO', null, 'wamid.9'), true);
    assert.equal(await reservar(f.studioId, 'g'), 'YA_ENVIADO');
  } finally { await limpiarFixtures(admin, [f]); }
});

test('fallo RECUPERABLE se reintenta con tope; DEFINITIVO no', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    for (let i = 0; i < 3; i++) {
      const t = id('tok');
      assert.equal(await reservar(f.studioId, 'r', t), 'RESERVADO');
      assert.equal(await registrar(f.studioId, 'r', t, 'FALLIDO', 'RECUPERABLE'), true);
    }
    assert.equal(await reservar(f.studioId, 'r'), 'AGOTADO');
    const t = id('tok');
    await reservar(f.studioId, 'd', t);
    await registrar(f.studioId, 'd', t, 'FALLIDO', 'DEFINITIVO');
    assert.equal(await reservar(f.studioId, 'd'), 'DEFINITIVO');
  } finally { await limpiarFixtures(admin, [f]); }
});

test('la misma clave en dos estudios son dos salidas distintas', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    assert.equal(await reservar(a.studioId, 'msg:x:0'), 'RESERVADO');
    assert.equal(await reservar(b.studioId, 'msg:x:0'), 'RESERVADO');
  } finally { await limpiarFixtures(admin, [a, b]); }
});

async function vinculacion(studioId: string, contacto: string, minutos = 30) {
  const token = nuevoToken();
  await sql`insert into public.whatsapp_vinculaciones (id, studio_id, contacto_ref, token_hash, expira_en)
            values (${id('wv')}, ${studioId}, ${contacto}, ${hashToken(token)}, now() + make_interval(mins => ${minutos}))`;
  return hashToken(token);
}
const consumir = async (hash: string, studioId: string, socioId: string) =>
  (await sql`select public.consumir_vinculacion_whatsapp(${hash}, ${studioId}, ${socioId}) as r`)[0].r as string;

test('vinculación: 10 peticiones a la vez con el mismo token, solo una vincula; el resto USADA', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const s = await socio(f.studioId);
    const h = await vinculacion(f.studioId, 'bsuid:ABC.123456');
    const rs = await Promise.all(Array.from({ length: 10 }, () => consumir(h, f.studioId, s)));
    assert.equal(rs.filter((r) => r === 'OK').length, 1);
    assert.ok(rs.filter((r) => r !== 'OK').every((r) => r === 'USADA'));
    const [fila] = await sql`select socio_id, origen from public.whatsapp_identidades where studio_id = ${f.studioId} and contacto_ref = 'bsuid:ABC.123456'`;
    assert.equal(fila.socio_id, s);
    assert.equal(fila.origen, 'vinculacion');
  } finally { await limpiarFixtures(admin, [f]); }
});

test('vinculación: caducada, inexistente, ficha de otro estudio y contacto ya vinculado a otra ficha NO vinculan ni queman el token', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const sa = await socio(a.studioId);
    const sb = await socio(b.studioId);
    assert.equal(await consumir(await vinculacion(a.studioId, 'tel:+34600000001', -1), a.studioId, sa), 'CADUCADA');
    assert.equal(await consumir(hashToken('no-existe'), a.studioId, sa), 'NO_EXISTE');
    // la ficha de OTRO estudio no sirve (y el token sigue vivo)
    const h = await vinculacion(a.studioId, 'tel:+34600000002');
    assert.equal(await consumir(h, a.studioId, sb), 'FICHA_OTRO_ESTUDIO');
    assert.equal(await consumir(h, b.studioId, sb), 'FICHA_OTRO_ESTUDIO'); // el enlace es de A
    assert.equal(await consumir(h, a.studioId, sa), 'OK');
    // el mismo contacto ya está con sa: otra ficha de A no puede quedárselo
    const sa2 = await socio(a.studioId, '600000009');
    assert.equal(await consumir(await vinculacion(a.studioId, 'tel:+34600000002'), a.studioId, sa2), 'CONTACTO_YA_VINCULADO');
  } finally { await limpiarFixtures(admin, [a, b]); }
});

test('el mismo teléfono en dos estudios: dos identidades independientes, cada una con SU ficha', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const sa = await socio(a.studioId);
    const sb = await socio(b.studioId);
    await sql`insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen) values (${a.studioId}, 'tel:+34600000001', ${sa}, 'telefono-unico')`;
    await sql`insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen) values (${b.studioId}, 'tel:+34600000001', ${sb}, 'telefono-unico')`;
    const filas = await sql`select studio_id, socio_id from public.whatsapp_identidades where contacto_ref = 'tel:+34600000001' and studio_id in (${a.studioId}, ${b.studioId})`;
    assert.equal(filas.length, 2);
    assert.equal(filas.find((x) => x.studio_id === a.studioId)?.socio_id, sa);
    assert.equal(filas.find((x) => x.studio_id === b.studioId)?.socio_id, sb);
    // no se puede colgar a una ficha de otro estudio sin su estudio: la FK de socio no lo impide, la función de vincular sí (arriba)
    await assert.rejects(sql`insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen) values (${a.studioId}, 'tel:+34600000001', ${sb}, 'telefono-unico')`);
  } finally { await limpiarFixtures(admin, [a, b]); }
});

test('suprimir la ficha borra sus identidades y enlaces de pago; no toca las de otra ficha', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const s1 = await socio(f.studioId, '600000001');
    const s2 = await socio(f.studioId, '600000002');
    for (const [s, ref] of [[s1, 'tel:+34600000001'], [s2, 'tel:+34600000002']] as const) {
      await sql`insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen) values (${f.studioId}, ${ref}, ${s}, 'telefono-unico')`;
      await sql`insert into public.whatsapp_enlaces_pago (id, studio_id, socio_id, sesion_id, plan_id, contacto_ref, token_hash, importe_centimos, expira_en)
                values (${id('wp')}, ${f.studioId}, ${s}, 'ses', 'plan', ${ref}, ${id('h')}, 1800, now() + interval '30 minutes')`;
    }
    await sql`update public.socios set borrado_en = now() where id = ${s1}`;
    assert.equal((await sql`select 1 from public.whatsapp_identidades where socio_id = ${s1}`).length, 0);
    assert.equal((await sql`select 1 from public.whatsapp_enlaces_pago where socio_id = ${s1}`).length, 0);
    assert.equal((await sql`select 1 from public.whatsapp_identidades where socio_id = ${s2}`).length, 1);
    assert.equal((await sql`select 1 from public.whatsapp_enlaces_pago where socio_id = ${s2}`).length, 1);
  } finally { await limpiarFixtures(admin, [f]); }
});

test('el contacto solo admite tel:+E164 o bsuid:… (nada de números crudos ni nombres)', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const s = await socio(f.studioId);
    for (const malo of ['600000001', 'Ana García', 'tel:600000001', 'bsuid:a b']) {
      await assert.rejects(sql`insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen) values (${f.studioId}, ${malo}, ${s}, 'vinculacion')`, malo);
    }
  } finally { await limpiarFixtures(admin, [f]); }
});

test('permisos: anon y authenticated no pueden ejecutar las funciones ni tocar las tablas; service_role sí', async () => {
  for (const fn of [
    'public.reservar_salida_whatsapp(text, text, text, integer, integer, text)',
    'public.conciliar_salida_whatsapp(text, text, text, text)',
    'public.registrar_resultado_salida_whatsapp(text, text, text, text, text, text)',
    'public.consumir_vinculacion_whatsapp(text, text, text)',
    'public.purgar_whatsapp_reservas()',
  ]) {
    const [r] = await sql`select has_function_privilege('anon', ${fn}, 'execute') as anon,
      has_function_privilege('authenticated', ${fn}, 'execute') as auth, has_function_privilege('service_role', ${fn}, 'execute') as servicio`;
    assert.deepEqual([r.anon, r.auth, r.servicio], [false, false, true], fn);
  }
  for (const t of ['whatsapp_identidades', 'whatsapp_vinculaciones', 'whatsapp_conversaciones', 'whatsapp_enlaces_pago', 'whatsapp_salidas', 'whatsapp_servicio_entregados']) {
    const [r] = await sql`select has_table_privilege('anon', ${'public.' + t}, 'select') as anon, has_table_privilege('authenticated', ${'public.' + t}, 'select') as auth,
      (select relrowsecurity from pg_class where oid = ${'public.' + t}::regclass) as rls`;
    assert.deepEqual([r.anon, r.auth, r.rls], [false, false, true], t);
  }
});

test('conciliar: un INCIERTO a ese destino pasa a ENVIADO cuando Meta avisa; con dos, ambigua y no se toca; jamás se reenvía', async () => {
  const f = await crearStudioConPropietaria(admin);
  try {
    const conc = async (destino: string, wamid: string, estado = 'delivered') =>
      (await sql`select public.conciliar_salida_whatsapp(${f.studioId}, ${destino}, ${wamid}, ${estado}) as r`)[0].r as string;
    const incierta = async (clave: string, destino: string) => {
      const t = id('tok');
      await reservar(f.studioId, clave, t, 3, 5, destino);
      await registrar(f.studioId, clave, t, 'INCIERTO', 'INCIERTO');
    };
    // Una sola: se concilia, y el mismo wamid otra vez es ya conocido.
    await incierta('a', 'hash-A');
    assert.equal(await conc('hash-A', 'wamid.1', 'failed'), 'SIN_COINCIDENCIA'); // un fallo de Meta no concilia nada
    assert.equal(await conc('hash-A', 'wamid.1'), 'CONCILIADA');
    assert.equal(await reservar(f.studioId, 'a'), 'YA_ENVIADO');
    assert.equal(await conc('hash-A', 'wamid.1'), 'YA_CONOCIDA');
    // Dos INCIERTAS al mismo destino: ambigua, siguen INCIERTAS (y NO se reenvían).
    await incierta('b1', 'hash-B');
    await incierta('b2', 'hash-B');
    assert.equal(await conc('hash-B', 'wamid.2'), 'AMBIGUA');
    assert.equal(await reservar(f.studioId, 'b1'), 'INCIERTO');
    assert.equal(await reservar(f.studioId, 'b2'), 'INCIERTO');
    // Otro destino o ninguna INCIERTA: nada.
    assert.equal(await conc('hash-C', 'wamid.3'), 'SIN_COINCIDENCIA');
  } finally { await limpiarFixtures(admin, [f]); }
});
