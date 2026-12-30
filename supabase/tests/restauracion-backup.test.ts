// Simulacro de `restaurar_backup` (migración 20260913205215) con DATOS FICTICIOS, contra el
// Postgres local del job `calidad-rls` (nunca contra producción ni contra una copia real).
//
// Es la evidencia fechada y repetible de la lista de comprobaciones de `lib/backups/restauracion.ts`.
// NO reactiva la restauración (`RESTAURACION_DISPONIBLE` sigue en false) ni sustituye a la prueba
// con una copia real de R2 que esa cabecera exige antes de reactivarla.
//
//   punto 2  socia suprimida después de la copia: sigue anonimizada
//   punto 1  lo fiscal (recibos) no baja ni se revierte
//   punto 5  suscripción cancelada después de la copia: sigue CANCELADA
//   punto 7  privilegios de EXECUTE (anon/authenticated no, service_role sí)
//   punto 9  ficha del equipo anonimizada que sigue existiendo: nombre anonimizado, sin cuenta ni email
//            (este caso, por sí solo, NO cubre el borrado completo de la ficha)
//   punto 9  extremo a extremo: copia ANTERIOR a la supresión + ficha borrada del todo: la restauración
//            la reinserta y la vuelve a anonimizar, y no deja sus mensajes del equipo
//
//   punto 3  ficha de salud, documentos y conversaciones de una socia: no se pierden (socios va por upsert, sin DELETE)
//   punto 4  plazas fijas, pagos históricos y recuperaciones (FK sin acción): la restauración TERMINA y no los pierde
//   punto 6  copia que no trae una tabla: esa tabla no se vacía (modo `ausente`); contraste con la tabla presente y vacía
//   aislamiento  restaurar un estudio no toca a otro, ni con una copia que trae filas ajenas o con ids ajenos
//   abortada     si algo falla a mitad (clave duplicada, guarda de la supresión del equipo) no queda ninguna escritura parcial
//
// Límites: son datos ficticios en el Postgres del CI, no una copia real de R2. El punto 8 (sede activa) vive en la
// ruta y se prueba en `lib/backups/restauracion.test.ts`, no aquí. De «conversaciones» solo se comprueba que sus filas
// siguen (no se lee su contenido). Desde la v4 el RPC exige `_meta.studio_id` y rechaza antes de escribir una copia
// ajena o inconsistente: eso se prueba en `restauracion-rechaza-copias.test.ts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSocia, crearStudioConPropietaria, crearSuscripcion,
  limpiarFixtures, sqlLocal,
} from '../../lib/db/rls-test-helpers.ts';
import { hoyEnEstudio } from '../../lib/utils.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
test.after(async () => { await sql.end(); });

type Fila = Record<string, unknown>;
const FIRMA = 'public.restaurar_backup(text, jsonb)';

async function leer(tabla: string, studioId: string): Promise<Fila[]> {
  const { data, error } = await admin.from(tabla).select('*').eq('studio_id', studioId);
  assert.ok(!error, `no se pudo leer ${tabla}: ${error?.message}`);
  return (data ?? []) as Fila[];
}

/** v4: el servidor añade `_meta.studio_id` (de la fila de backups) antes de llamar al RPC; aquí se imita. */
const conMeta = (studioId: string, copia: Record<string, Fila[]>) => ({ ...copia, _meta: { studio_id: studioId, origen: 'backups.studio_id' } });
const sufijo = () => `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const idNuevo = (prefijo: string) => `${prefijo}-${sufijo()}`;

async function sembrar(tabla: string, fila: Fila) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `no se pudo sembrar ${tabla}: ${error?.message}`);
}

/** Como `restaurar`, pero devuelve el error en lugar de exigir que no lo haya. */
async function intentarRestaurar(studioId: string, copia: Record<string, Fila[]>) {
  const { data, error } = await admin.rpc('restaurar_backup', { p_studio_id: studioId, p_snapshot: conMeta(studioId, copia) });
  return { data, error };
}

async function restaurar(studioId: string, copia: Record<string, Fila[]>) {
  const { data, error } = await admin.rpc('restaurar_backup', { p_studio_id: studioId, p_snapshot: conMeta(studioId, copia) });
  assert.ok(!error, `restaurar_backup falló: ${error?.message}`);
  return data as { modos: Record<string, string>; reanonimizadas: number; equipo_reanonimizado?: number };
}

test('punto 7: solo service_role puede ejecutar restaurar_backup', async () => {
  const [p] = await sql<{ anon: boolean; auth: boolean; servicio: boolean }[]>`
    select has_function_privilege('anon', ${FIRMA}, 'EXECUTE') as anon,
           has_function_privilege('authenticated', ${FIRMA}, 'EXECUTE') as auth,
           has_function_privilege('service_role', ${FIRMA}, 'EXECUTE') as servicio`;
  assert.deepEqual(p, { anon: false, auth: false, servicio: true });
});

test('punto 2: una socia suprimida después de la copia no resucita al restaurar', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const suprimida = await crearSocia(admin, s.studioId);
    const intacta = await crearSocia(admin, s.studioId);
    const copia = { socios: await leer('socios', s.studioId) };

    const sup = await admin.rpc('anonimizar_socio', { p_studio_id: s.studioId, p_socio_id: suprimida });
    assert.ok(!sup.error, `anonimizar_socio falló: ${sup.error?.message}`);

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.modos.socios, 'actualizar', 'socios se restaura por upsert, sin DELETE');
    assert.ok(r.reanonimizadas >= 1, 'se reaplicó la supresión');

    const filas = await leer('socios', s.studioId);
    const a = filas.find(f => f.id === suprimida)!;
    const b = filas.find(f => f.id === intacta)!;
    assert.notEqual(a.nombre, 'RLS', 'el nombre de la socia suprimida no vuelve');
    assert.match(String(a.email), /@anon\.invalid$/, 'su correo sigue anonimizado');
    assert.ok(a.borrado_en, 'sigue con borrado_en');
    assert.equal(b.nombre, 'RLS', 'la otra socia no se toca');
  } finally { await limpiarFixtures(admin, [s]); }
});

// La copia ANTERIOR a la supresión trae la ficha con su cuenta. El acceso a una ficha se resuelve por `auth_user_id`:
// la supresión tiene que estar reaplicada en la misma transacción que restaura, sin ningún estado intermedio.
test('punto 2 bis: restaurar una copia anterior a la supresión no devuelve el acceso, ni antes de confirmar', async () => {
  const s = await crearStudioConPropietaria(admin);
  let cuenta: string | undefined;
  try {
    const socia = await crearSocia(admin, s.studioId);
    const alta = await admin.auth.admin.createUser({ email: `${idNuevo('acceso')}@rls-test.invalid`, password: 'rls-test-password-1234', email_confirm: true });
    assert.ok(!alta.error, alta.error?.message);
    cuenta = alta.data.user!.id;
    const vinculo = await admin.from('socios').update({ auth_user_id: cuenta }).eq('id', socia);
    assert.ok(!vinculo.error, vinculo.error?.message);
    const conAcceso = async () => (await sql`select 1 from public.socios where studio_id = ${s.studioId} and auth_user_id = ${cuenta!}`).length;

    const copia = { socios: await leer('socios', s.studioId) };
    assert.equal(copia.socios.find(f => f.id === socia)!.auth_user_id, cuenta, 'la copia la trae con cuenta');
    assert.equal(await conAcceso(), 1);
    const sup = await admin.rpc('anonimizar_socio', { p_studio_id: s.studioId, p_socio_id: socia });
    assert.ok(!sup.error, sup.error?.message);
    assert.equal(await conAcceso(), 0);

    // Dentro de la transacción de la restauración, antes de que nadie más pueda ver nada.
    await sql.begin(async t => {
      await t`select public.restaurar_backup(${s.studioId}, ${t.json(conMeta(s.studioId, copia) as never)})`;
      const [f] = await t`select auth_user_id, borrado_en, email from public.socios where id = ${socia}`;
      assert.equal(f.auth_user_id, null, 'sin cuenta antes de confirmar');
      assert.ok(f.borrado_en);
      assert.match(String(f.email), /@anon\.invalid$/);
    });
    assert.equal(await conAcceso(), 0, 'ni después');
  } finally {
    await limpiarFixtures(admin, [s]);
    if (cuenta) await admin.auth.admin.deleteUser(cuenta).catch(() => {});
  }
});

test('punto 1: lo fiscal no baja ni se revierte (recibos en modo insertar_faltantes)', async () => {
  const s = await crearStudioConPropietaria(admin);
  const hoy = hoyEnEstudio();
  const nuevo = (id: string, importe: number) =>
    ({ id, studio_id: s.studioId, concepto: 'Simulacro restauración', importe, estado: 'PENDIENTE', fecha_vencimiento: hoy });
  const antes = `rec-sim-antes-${process.pid}-${Date.now()}`;
  const despues = `rec-sim-despues-${process.pid}-${Date.now()}`;
  try {
    const a = await admin.from('recibos').insert(nuevo(antes, 10));
    assert.ok(!a.error, a.error?.message);
    const copia = { recibos: await leer('recibos', s.studioId) };

    // Después de la copia: un recibo nuevo y otro modificado.
    const b = await admin.from('recibos').insert(nuevo(despues, 20));
    assert.ok(!b.error, b.error?.message);
    const u = await admin.from('recibos').update({ importe: 99 }).eq('id', antes);
    assert.ok(!u.error, u.error?.message);

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.modos.recibos, 'insertar_faltantes');

    const filas = await leer('recibos', s.studioId);
    assert.equal(filas.length, 2, 'ningún recibo desaparece');
    assert.equal(Number(filas.find(f => f.id === antes)!.importe), 99, 'el recibo modificado no se revierte');
    assert.ok(filas.some(f => f.id === despues), 'el recibo posterior a la copia sigue');
  } finally { await limpiarFixtures(admin, [s]); }
});

test('punto 5: una suscripción cancelada después de la copia sigue CANCELADA', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const socio = await crearSocia(admin, s.studioId);
    const sus = await crearSuscripcion(admin, s.studioId, socio);
    const copia = { socios: await leer('socios', s.studioId), suscripciones: await leer('suscripciones', s.studioId) };
    assert.equal(copia.suscripciones[0]?.estado, 'ACTIVA', 'la copia la trae ACTIVA');

    const c = await admin.from('suscripciones').update({ estado: 'CANCELADA' }).eq('id', sus);
    assert.ok(!c.error, c.error?.message);

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.modos.suscripciones, 'insertar_faltantes', 'no se reemplaza ni se revierte');

    const [despues] = await leer('suscripciones', s.studioId);
    assert.equal(despues.estado, 'CANCELADA', 'no vuelve a ACTIVA (no se renovaría ni cobraría)');
  } finally { await limpiarFixtures(admin, [s]); }
});

// Punto 9 de la cabecera de `lib/backups/restauracion.ts`. Alcance acotado: solo cubre una ficha del
// equipo que sigue existiendo (de baja y anonimizada) tras la copia, y que `restaurar_backup` la
// reaplica (`equipo_reanonimizado`). NO demuestra qué ocurre si la ficha se borra por completo.
test('punto 9: una ficha del equipo anonimizada después de la copia sigue anonimizada (ficha aún existente)', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const eq = await crearInstructora(admin, s.studioId);
    const copia = { instructores: await leer('instructores', s.studioId) };

    // `anonimizar_instructor` solo acepta una ficha ya dada de baja (PERSONA_ACTIVA si no).
    const baja = await admin.from('instructores').update({ activo: false }).eq('id', eq.instructorId);
    assert.ok(!baja.error, `dar de baja falló: ${baja.error?.message}`);
    const sup = await admin.rpc('anonimizar_instructor', { p_studio_id: s.studioId, p_instructor_id: eq.instructorId });
    assert.ok(!sup.error, `anonimizar_instructor falló: ${sup.error?.message}`);

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.equipo_reanonimizado, 1, 'restaurar_backup reaplica anonimizar_instructor a la persona suprimida');

    const [ficha] = (await leer('instructores', s.studioId)).filter(f => f.id === eq.instructorId);
    assert.equal(ficha?.nombre, 'Persona eliminada');
    assert.equal(ficha?.auth_user_id ?? null, null, 'sin cuenta');
    assert.ok(!ficha?.email, 'sin email');
  } finally { await limpiarFixtures(admin, [s]); }
});

// Punto 9 extremo a extremo (datos ficticios, Postgres local): la copia es ANTERIOR a la supresión y
// la ficha desaparece del todo después (p. ej. una ficha sin historial borrada). `instructores` y
// `mensajes_equipo` van en modo `insertar_faltantes`, así que la copia las devuelve con nombre,
// email y cuenta. `restaurar_backup` v3 debe volver a anonimizar la ficha y borrar lo vinculado.
// Límite: solo cubre lo que la copia respalda (la ficha y `mensajes_equipo`); las demás tablas que
// borra `anonimizar_instructor` no están en BACKUP_TABLES y no pueden volver por esta vía.
test('punto 9 (extremo a extremo): una copia anterior no recrea una ficha borrada ni sus mensajes', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const eq = await crearInstructora(admin, s.studioId);
    const email = 'equipo-ficticio@rls-test.invalid';
    const mejorar = await admin.from('instructores').update({ nombre: 'Nombre Ficticio Equipo', email }).eq('id', eq.instructorId);
    assert.ok(!mejorar.error, `preparar ficha falló: ${mejorar.error?.message}`);
    const idMensaje = `msg-${eq.instructorId}`;
    const msg = await admin.from('mensajes_equipo').insert({
      id: idMensaje, studio_id: s.studioId, autor_instructor_id: eq.instructorId,
      autor_nombre: 'Nombre Ficticio Equipo', texto: 'Mensaje ficticio del equipo',
    });
    assert.ok(!msg.error, `crear mensaje falló: ${msg.error?.message}`);

    // Copia ANTERIOR a la supresión.
    const copia = {
      instructores: await leer('instructores', s.studioId),
      mensajes_equipo: await leer('mensajes_equipo', s.studioId),
    };
    assert.equal(copia.mensajes_equipo.length, 1, 'la copia lleva el mensaje');

    // Supresión y borrado completo de la ficha.
    const baja = await admin.from('instructores').update({ activo: false }).eq('id', eq.instructorId);
    assert.ok(!baja.error, `dar de baja falló: ${baja.error?.message}`);
    const sup = await admin.rpc('anonimizar_instructor', { p_studio_id: s.studioId, p_instructor_id: eq.instructorId });
    assert.ok(!sup.error, `anonimizar_instructor falló: ${sup.error?.message}`);
    await admin.from('instructor_enlaces_vigentes').delete().eq('instructor_id', eq.instructorId);
    const borrar = await admin.from('instructores').delete().eq('id', eq.instructorId);
    assert.ok(!borrar.error, `borrar la ficha falló: ${borrar.error?.message}`);
    assert.equal((await leer('instructores', s.studioId)).filter(f => f.id === eq.instructorId).length, 0, 'precondición: ficha borrada');
    assert.equal((await leer('mensajes_equipo', s.studioId)).length, 0, 'precondición: sin mensajes');

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.equipo_reanonimizado, 1, 'la persona suprimida se reaplica');

    const fichas = (await leer('instructores', s.studioId)).filter(f => f.id === eq.instructorId);
    assert.equal(fichas.length, 1, 'la copia reinserta la ficha');
    assert.equal(fichas[0].nombre, 'Persona eliminada');
    assert.equal(fichas[0].auth_user_id ?? null, null, 'sin cuenta');
    assert.ok(!fichas[0].email, 'sin email');
    assert.equal(fichas[0].activo, false, 'de baja');
    const mensajes = await leer('mensajes_equipo', s.studioId);
    assert.equal(mensajes.filter(m => m.autor_instructor_id === eq.instructorId).length, 0, 'sus mensajes no vuelven');
    assert.ok(!JSON.stringify(await leer('instructores', s.studioId)).includes('Nombre Ficticio Equipo'), 'el nombre no queda en instructores');
  } finally { await limpiarFixtures(admin, [s]); }
});

// ── Puntos 3, 4 y 6, aislamiento y restauración abortada (datos ficticios) ──────────────────────────

test('punto 3: la ficha de salud, los documentos y las conversaciones de una socia no se pierden al restaurar', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const socia = await crearSocia(admin, s.studioId);
    await sembrar('condiciones_salud', {
      id: idNuevo('cond'), studio_id: s.studioId, socio_id: socia, categoria: 'OTRO',
      etiqueta: 'Condición ficticia', inicio: hoyEnEstudio(),
    });
    await sembrar('documentos_socio', {
      id: idNuevo('doc'), studio_id: s.studioId, socio_id: socia, categoria: 'OTRO', titulo: 'Documento ficticio',
      storage_path: 'ficticio/documento.pdf', subido_por: s.authUserId,
    });
    const conv = idNuevo('conv');
    await sql`insert into public.conversaciones (id, studio_id, tipo) values (${conv}, ${s.studioId}, 'ALUMNA_MOSTRADOR')`;
    await sql`insert into public.conversacion_participantes (conversacion_id, auth_user_id, rol_en_conversacion, socio_id)
              values (${conv}, ${s.authUserId}, 'SOCIO', ${socia})`;
    await sql`insert into public.mensajes (id, conversacion_id, studio_id, remitente_auth_user_id, cuerpo)
              values (${idNuevo('msg')}, ${conv}, ${s.studioId}, ${s.authUserId}, 'Mensaje ficticio')`;

    const contar = async () => ({
      condiciones: (await leer('condiciones_salud', s.studioId)).length,
      documentos: (await leer('documentos_socio', s.studioId)).length,
      conversaciones: (await leer('conversaciones', s.studioId)).length,
      mensajes: (await leer('mensajes', s.studioId)).length,
      participantes: (await sql`select count(*)::int as n from public.conversacion_participantes where conversacion_id = ${conv}`)[0].n as number,
    });
    const antes = await contar();
    assert.deepEqual(antes, { condiciones: 1, documentos: 1, conversaciones: 1, mensajes: 1, participantes: 1 }, 'precondición: todo sembrado');

    const copia = { socios: await leer('socios', s.studioId) };
    const cambio = await admin.from('socios').update({ nombre: 'Cambiada' }).eq('id', socia);
    assert.ok(!cambio.error, cambio.error?.message);

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.modos.socios, 'actualizar', 'socios se restaura por upsert, sin DELETE que arrastre en cascada');

    assert.deepEqual(await contar(), antes, 'ni la ficha de salud, ni los documentos, ni la conversación ni sus mensajes desaparecen');
    const [socioDespues] = (await leer('socios', s.studioId)).filter(f => f.id === socia);
    assert.equal(socioDespues?.nombre, 'RLS', 'y la restauración sí se aplicó (no pasa por vacío)');
  } finally { await limpiarFixtures(admin, [s]); }
});

test('punto 4: con plazas fijas, pagos históricos y recuperaciones (FK sin acción) la restauración termina y no los pierde', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const socia = await crearSocia(admin, s.studioId);
    const sala = idNuevo('sala');
    await sembrar('salas', { id: sala, studio_id: s.studioId, nombre: 'Sala ficticia' });
    const tipo = idNuevo('tipo');
    await sembrar('tipos_clase', { id: tipo, studio_id: s.studioId, nombre: 'Tipo ficticio' });
    await sembrar('plazas_fijas', {
      id: idNuevo('pf'), studio_id: s.studioId, socio_id: socia, dia_semana: 2, hora_inicio: '10:00:00',
      sala_id: sala, tipo_clase_id: tipo, vigencia_desde: '2026-01-05', estado: 'ACTIVA',
    });
    await sembrar('pagos_historicos', {
      id: idNuevo('pago'), studio_id: s.studioId, socio_id: socia, fecha: hoyEnEstudio(), concepto: 'Pago ficticio', importe: 10,
    });
    await sembrar('recuperaciones', {
      id: idNuevo('rec'), studio_id: s.studioId, socio_id: socia, motivo: 'test',
      caduca_el: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
    });
    const notaPrevia = idNuevo('nota-previa');
    await sembrar('notas_internas', { id: notaPrevia, studio_id: s.studioId, texto: 'Nota previa a la copia' });

    const copia = {
      socios: await leer('socios', s.studioId),
      salas: await leer('salas', s.studioId),
      tipos_clase: await leer('tipos_clase', s.studioId),
      notas_internas: await leer('notas_internas', s.studioId),
    };
    const notaPosterior = idNuevo('nota-posterior');
    await sembrar('notas_internas', { id: notaPosterior, studio_id: s.studioId, texto: 'Nota posterior a la copia' });

    const r = await restaurar(s.studioId, copia); // la v1 fallaba entera aquí
    assert.equal(r.modos.socios, 'actualizar');
    assert.notEqual(r.modos.salas, 'reemplazar', 'una sala con plazas fijas no se borra');
    assert.notEqual(r.modos.tipos_clase, 'reemplazar', 'un tipo de clase con plazas fijas no se borra');
    assert.equal(r.modos.notas_internas, 'reemplazar', 'lo que no cuelga de nada ajeno sí se restaura entero');

    for (const tabla of ['plazas_fijas', 'pagos_historicos', 'recuperaciones', 'salas', 'tipos_clase']) {
      assert.equal((await leer(tabla, s.studioId)).length, 1, `${tabla} sigue ahí`);
    }
    const notas = (await leer('notas_internas', s.studioId)).map(n => n.id);
    assert.deepEqual(notas, [notaPrevia], 'la tabla en modo reemplazar vuelve a lo de la copia (no pasa por vacío)');
  } finally {
    // Estas tablas cuelgan del estudio sin borrado en cascada: se quitan antes que él.
    for (const t of ['plazas_fijas', 'pagos_historicos', 'recuperaciones', 'salas', 'tipos_clase', 'socios']) {
      await admin.from(t).delete().eq('studio_id', s.studioId);
    }
    await limpiarFixtures(admin, [s]);
  }
});

test('punto 6: una copia que no trae una tabla no la vacía (modo ausente); si la trae vacía, sí', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    await crearSocia(admin, s.studioId);
    await sembrar('dashboard_charts', { id: idNuevo('graf'), studio_id: s.studioId, nombre: 'Gráfico ficticio', metrica: 'ingresos' });
    // Copia «anterior a que la tabla existiera»: no trae la clave `dashboard_charts`.
    const copia = { socios: await leer('socios', s.studioId) };
    assert.ok(!('dashboard_charts' in copia));

    const r = await restaurar(s.studioId, copia);
    assert.equal(r.modos.dashboard_charts, 'ausente');
    assert.equal((await leer('dashboard_charts', s.studioId)).length, 1, 'la tabla ausente de la copia no se vacía');

    // Contraste: la misma tabla PRESENTE y vacía en la copia sí se reemplaza (la copia dice que estaba vacía).
    const r2 = await restaurar(s.studioId, { ...copia, dashboard_charts: [] });
    assert.equal(r2.modos.dashboard_charts, 'reemplazar');
    assert.equal((await leer('dashboard_charts', s.studioId)).length, 0, 'presente y vacía sí la vacía');
  } finally { await limpiarFixtures(admin, [s]); }
});

test('aislamiento: una fila de la copia con el id de otro estudio no lo pisa ni se cuela', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    const sa = await crearSocia(admin, a.studioId);
    await crearSocia(admin, b.studioId);
    const na = idNuevo('nota-a');
    await sembrar('notas_internas', { id: na, studio_id: a.studioId, texto: 'Nota de A' });
    await sembrar('notas_internas', { id: idNuevo('nota-b'), studio_id: b.studioId, texto: 'Nota de B' });

    const antesB = { socios: await leer('socios', b.studioId), notas: await leer('notas_internas', b.studioId) };
    assert.equal(antesB.socios.length, 1);
    assert.equal(antesB.notas.length, 1);

    // La copia está etiquetada como de A (pasa la validación de la v4) pero una fila de socios usa el id de
    // la socia de B: no puede pisarla ni quedarse en A (`ON CONFLICT … WHERE destino.studio_id = A`).
    const copia = {
      socios: [...(await leer('socios', a.studioId)), { ...antesB.socios[0], studio_id: a.studioId, nombre: 'ROBADA' }],
      notas_internas: await leer('notas_internas', a.studioId),
    };
    await restaurar(a.studioId, copia);

    assert.deepEqual(await leer('socios', b.studioId), antesB.socios, 'las socias de B quedan idénticas');
    assert.deepEqual(await leer('notas_internas', b.studioId), antesB.notas, 'las notas de B quedan idénticas');
    assert.deepEqual((await leer('socios', a.studioId)).map(f => f.id), [sa], 'A no recibe ninguna socia de B');
  } finally { await limpiarFixtures(admin, [a, b]); }
});

test('restauración abortada por una clave duplicada: no queda ninguna escritura parcial, ni en el estudio ni en otro', async () => {
  const a = await crearStudioConPropietaria(admin);
  const b = await crearStudioConPropietaria(admin);
  try {
    await crearSocia(admin, a.studioId);
    await sembrar('notas_internas', { id: idNuevo('nota-a'), studio_id: a.studioId, texto: 'Nota de A' });
    await sembrar('notas_internas', { id: idNuevo('nota-b'), studio_id: b.studioId, texto: 'Nota de B' });
    const antes = {
      sociosA: await leer('socios', a.studioId), notasA: await leer('notas_internas', a.studioId),
      sociosB: await leer('socios', b.studioId), notasB: await leer('notas_internas', b.studioId),
    };

    // `socios` se escribe ANTES (upsert real: cambia el nombre) y `notas_internas` se borra ANTES de insertar;
    // la inserción de la nota con el id de una nota de B revienta la clave primaria al final.
    const copia = {
      socios: antes.sociosA.map(f => ({ ...f, nombre: 'CAMBIADA' })),
      notas_internas: [{ ...antes.notasB[0], studio_id: a.studioId }],
    };
    const r = await intentarRestaurar(a.studioId, copia);
    assert.ok(r.error, 'la restauración debe fallar');
    assert.equal(r.error?.code, '23505', `esperaba clave duplicada, llegó: ${r.error?.message}`);

    assert.deepEqual(await leer('socios', a.studioId), antes.sociosA, 'el upsert de socios se revirtió');
    assert.deepEqual(await leer('notas_internas', a.studioId), antes.notasA, 'el borrado de notas se revirtió');
    assert.deepEqual(await leer('socios', b.studioId), antes.sociosB, 'B intacto (socios)');
    assert.deepEqual(await leer('notas_internas', b.studioId), antes.notasB, 'B intacto (notas)');
  } finally { await limpiarFixtures(admin, [a, b]); }
});

test('restauración abortada por la supresión del equipo (v3): una guarda se niega y no queda nada a medias', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const eq = await crearInstructora(admin, s.studioId);
    await sembrar('notas_internas', { id: idNuevo('nota'), studio_id: s.studioId, texto: 'Nota previa' });
    // Una clase futura asignada a la persona: `anonimizar_instructor` se niega (TIENE_CLASES_FUTURAS).
    const inicio = new Date(Date.now() + 7 * 86_400_000);
    await sembrar('sesiones', {
      id: idNuevo('sesion'), studio_id: s.studioId, instructor_id: eq.instructorId,
      inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(),
    });
    const baja = await admin.from('instructores').update({ activo: false }).eq('id', eq.instructorId);
    assert.ok(!baja.error, baja.error?.message);
    // Constancia de supresión en el registro (solo el rol de base de datos puede escribirla; ningún rol de la API).
    await sql`insert into public.supresiones_equipo (studio_id, instructor_id) values (${s.studioId}, ${eq.instructorId})`;

    const antes = { notas: await leer('notas_internas', s.studioId), equipo: await leer('instructores', s.studioId) };
    const copia = { notas_internas: [] as Fila[], instructores: antes.equipo };

    const r = await intentarRestaurar(s.studioId, copia);
    assert.ok(r.error, 'la restauración debe abortar');
    assert.match(String(r.error?.message), /TIENE_CLASES_FUTURAS/);

    assert.deepEqual(await leer('notas_internas', s.studioId), antes.notas, 'el borrado de la tabla en modo reemplazar se revirtió');
    assert.deepEqual(await leer('instructores', s.studioId), antes.equipo, 'la ficha no se tocó');
  } finally { await limpiarFixtures(admin, [s]); }
});
