import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  comprobarSedeRestauracion, MENSAJE_SEDE_RESTAURACION_DISTINTA,
} from './restauracion.ts';

// Punto 8 de la cabecera de `restauracion.ts`: la sede que el cliente cree activa se compara en el
// servidor con la de la sesión. Aquí se prueba la función y el ORDEN de las comprobaciones en la
// ruta; no se ejercita por HTTP porque la ruta responde 423 mientras `RESTAURACION_DISPONIBLE` sea false.

test('sede: la misma sede de la sesión pasa', () => {
  assert.deepEqual(comprobarSedeRestauracion('studio-a', 'studio-a'), { ok: true });
});

test('sede: una sede distinta es 409 y no filtra ningún id', () => {
  const r = comprobarSedeRestauracion('studio-a', 'studio-b');
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 409);
    assert.equal(r.error, MENSAJE_SEDE_RESTAURACION_DISTINTA);
    assert.ok(!r.error.includes('studio-a') && !r.error.includes('studio-b'), 'el mensaje no nombra sedes');
  }
});

test('sede: la comparación es exacta (mayúsculas y espacios cuentan)', () => {
  for (const cliente of ['STUDIO-A', 'Studio-a', ' studio-a', 'studio-a ', 'studio-a\n']) {
    const r = comprobarSedeRestauracion('studio-a', cliente);
    assert.equal(r.ok, false, JSON.stringify(cliente));
    if (!r.ok) assert.equal(r.status, 409, JSON.stringify(cliente));
  }
});

test('sede: sin sedeId válido es 400 (no se asume la de la sesión)', () => {
  for (const cliente of [undefined, null, '', '   ', 0, 1, true, {}, [], ['studio-a']]) {
    const r = comprobarSedeRestauracion('studio-a', cliente);
    assert.equal(r.ok, false, JSON.stringify(cliente));
    if (!r.ok) assert.equal(r.status, 400, JSON.stringify(cliente));
  }
});

test('sede: una sesión sin sede nunca coincide, ni con un cliente que mande vacío o lo mismo', () => {
  for (const sesion of ['', undefined as unknown as string, null as unknown as string]) {
    const r = comprobarSedeRestauracion(sesion, 'studio-a');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 409);
  }
});

// Guardián estático: el orden de la ruta es lo que hace el fallo seguro. Si alguien mueve la
// comprobación detrás de la lectura de la copia o de `restaurarSnapshot`, esto avisa.
test('ruta: la sede se comprueba antes de leer la copia y de restaurar, y después del 423', () => {
  const ruta = readFileSync(new URL('../../app/api/backups/restore/route.ts', import.meta.url), 'utf8');
  const en = (trozo: string) => {
    const i = ruta.indexOf(trozo);
    assert.ok(i >= 0, `no encuentro «${trozo}» en la ruta`);
    return i;
  };
  const candado = en('RESTAURACION_DISPONIBLE)');
  const cuerpo = en('req.json()');
  const sede = en('comprobarSedeRestauracion(sesion.studioId, body?.sedeId)');
  const lecturaCopia = en(".from('backups')");
  const cargar = en('cargarSnapshot(backup');
  const restaurar = en('restaurarSnapshot(admin');
  const marcada = en('esCopiaSubiendo(backup.datos)');
  assert.ok(lecturaCopia < marcada && marcada < cargar, 'una copia a medias se rechaza antes de cargarla');
  assert.ok(candado < cuerpo && cuerpo < sede && sede < lecturaCopia && lecturaCopia < cargar && cargar < restaurar,
    'orden esperado: 423 → cuerpo → sede → leer copia → cargar → restaurar');
  assert.match(ruta, /req\.json\(\)\.catch\(\(\) => null\)/, 'un cuerpo ilegible no acaba en 500');
  assert.match(ruta, /status: sede\.status/, 'la respuesta usa el estado de la comprobación (400/409)');
  assert.equal((ruta.match(/restaurarSnapshot\(/g) ?? []).length, 1, 'solo una llamada a restaurarSnapshot');
  assert.match(ruta, /restaurarSnapshot\(admin, sesion\.studioId, snapshot, backup\.studio_id\)/,
    'la copia viaja con el studio_id de la fila de backups, no el del fichero');
});

// ── Defensa en profundidad del RPC (migración v4) ────────────────────────────────────────────────
// Lo que de verdad prueba el comportamiento son los tests de BD (`supabase/tests/restauracion-rechaza-copias.test.ts`).
// Aquí se protegen dos cosas que un test de BD no ve: que la v4 siga siendo la definición vigente y que la
// validación esté ANTES de todo bloqueo, borrado o inserción (si se mueve, una copia ajena podría borrar tablas).
const DIR_MIGRACIONES = new URL('../../supabase/migrations/', import.meta.url);
const V4 = '20261222120000_restaurar_backup_rechaza_copias_ajenas.sql';

test('v4: es la ÚLTIMA migración que define restaurar_backup', () => {
  const definen = readdirSync(DIR_MIGRACIONES).filter(f => f.endsWith('.sql')).sort().filter(f =>
    /create (or replace )?function public\.restaurar_backup\(/i.test(readFileSync(new URL(f, DIR_MIGRACIONES), 'utf8')));
  assert.equal(definen.at(-1), V4, `la última definición es ${definen.at(-1)}: revisa que conserve la validación de la v4`);
});

test('v4: la validación de la copia va antes de cualquier bloqueo, borrado o inserción', () => {
  const sql = readFileSync(new URL(V4, DIR_MIGRACIONES), 'utf8');
  const cuerpo = sql.slice(sql.indexOf('begin\n  if p_studio_id is null'));
  const pos = (t: string) => {
    const i = cuerpo.indexOf(t);
    assert.ok(i >= 0, `no encuentro «${t}» en la v4`);
    return i;
  };
  const ultimaValidacion = Math.max(pos("raise exception 'COPIA_SIN_METADATOS'"), pos("raise exception 'COPIA_DE_OTRO_ESTUDIO'"),
    pos("raise exception 'COPIA_INCONSISTENTE'"), cuerpo.lastIndexOf("raise exception 'COPIA_"));
  for (const escritura of ['pg_advisory_xact_lock', 'delete from public', 'insert into public', 'perform public.anonimizar', 'update public.']) {
    assert.ok(ultimaValidacion < pos(escritura), `«${escritura}» no puede ir antes de la validación`);
  }
  assert.ok(!/\bdelete\b|\binsert\b|\bupdate\b/i.test(cuerpo.slice(0, ultimaValidacion).replace(/--[^\n]*/g, '').replace(/'[^']*'/g, "''")),
    'la validación no escribe nada');
});

test('v4: conserva firma, privilegios (solo service_role) y su comprobación al aplicarse', () => {
  const sql = readFileSync(new URL(V4, DIR_MIGRACIONES), 'utf8');
  const firma = 'public.restaurar_backup(text, jsonb)';
  assert.ok(sql.includes(`drop function if exists ${firma};`));
  for (const rol of ['public', 'anon', 'authenticated']) {
    assert.ok(sql.includes(`revoke all on function ${firma} from ${rol};`), `falta revoke ${rol}`);
  }
  assert.ok(sql.includes(`grant execute on function ${firma} to service_role;`));
  for (const rol of ['anon', 'authenticated', 'service_role']) {
    assert.ok(sql.includes(`has_function_privilege('${rol}', '${firma}'`), `falta comprobación ${rol}`);
  }
});
