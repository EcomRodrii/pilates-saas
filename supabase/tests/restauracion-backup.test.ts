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
// Sin cubrir aún (siguen siendo pendientes de la cabecera): puntos 3, 4, 6 y 8.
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

async function restaurar(studioId: string, copia: Record<string, Fila[]>) {
  const { data, error } = await admin.rpc('restaurar_backup', { p_studio_id: studioId, p_snapshot: copia });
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
