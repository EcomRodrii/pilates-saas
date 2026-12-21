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
//   punto 9  persona del equipo eliminada: se registra como `todo` (hoy ningún camino la reaplica)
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
  return data as { modos: Record<string, string>; reanonimizadas: number };
}

test('punto 7: solo service_role puede ejecutar restaurar_backup', async () => {
  const [p] = await sql<{ anon: boolean; auth: boolean; servicio: boolean }[]>`
    select has_function_privilege('anon', ${FIRMA}, 'EXECUTE') as anon,
           has_function_privilege('authenticated', ${FIRMA}, 'EXECUTE') as auth,
           has_function_privilege('service_role', ${FIRMA}, 'EXECUTE') as servicio`;
  assert.deepEqual(p, { anon: false, auth: false, servicio: true });
});

test('punto 2: una socia suprimida después de la copia no resucita al restaurar', async (t) => {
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
    t.diagnostic(`simulacro ${new Date().toISOString()}: modos.socios=${r.modos.socios}, reanonimizadas=${r.reanonimizadas}`);
  } finally { await limpiarFixtures(admin, [s]); }
});

test('punto 1: lo fiscal no baja ni se revierte (recibos en modo insertar_faltantes)', async (t) => {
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
    t.diagnostic(`simulacro ${new Date().toISOString()}: recibos=${filas.length}`);
  } finally { await limpiarFixtures(admin, [s]); }
});

test('punto 5: una suscripción cancelada después de la copia sigue CANCELADA', async (t) => {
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
    t.diagnostic(`simulacro ${new Date().toISOString()}: modos.suscripciones=${r.modos.suscripciones}`);
  } finally { await limpiarFixtures(admin, [s]); }
});

// Punto 9 de la cabecera de `lib/backups/restauracion.ts`: «hoy ningún camino de restauración
// reaplica `anonimizar_instructor`». Se deja como `todo`: documenta el resultado en cada ejecución
// sin poner el CI en rojo. Cuando el punto se cierre, quitar `todo`.
test('punto 9: una persona del equipo eliminada después de la copia sigue anonimizada', { todo: 'pendiente: restaurar_backup no mira supresiones_equipo' }, async (t) => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const eq = await crearInstructora(admin, s.studioId);
    const copia = { instructores: await leer('instructores', s.studioId) };

    // `anonimizar_instructor` solo acepta una ficha ya dada de baja (PERSONA_ACTIVA si no).
    const baja = await admin.from('instructores').update({ activo: false }).eq('id', eq.instructorId);
    assert.ok(!baja.error, `dar de baja falló: ${baja.error?.message}`);
    const sup = await admin.rpc('anonimizar_instructor', { p_studio_id: s.studioId, p_instructor_id: eq.instructorId });
    assert.ok(!sup.error, `anonimizar_instructor falló: ${sup.error?.message}`);

    await restaurar(s.studioId, copia);

    const [ficha] = (await leer('instructores', s.studioId)).filter(f => f.id === eq.instructorId);
    t.diagnostic(`simulacro ${new Date().toISOString()}: nombre tras restaurar=${String(ficha?.nombre)}, activo=${String(ficha?.activo)}, con cuenta=${String(ficha?.auth_user_id != null)}, email=${ficha?.email ? 'sí' : 'no'}`);
    assert.equal(ficha?.nombre, 'Persona eliminada');
    assert.equal(ficha?.auth_user_id ?? null, null, 'sin cuenta');
  } finally { await limpiarFixtures(admin, [s]); }
});
