import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ROOM 58 — la baja de un estudio (contrato terminado → purga) NO borra la evidencia del acuerdo de encargo ni la del
// mandato SEPA. La purga trabaja con listas explícitas (`c_borrar`, vaciados) y no toca la fila de `studios`.
// ⚠️ NO se inventa aquí ningún plazo de conservación: cuánto tiempo se guarda esa evidencia y cuándo se purga es una
// decisión legal pendiente (ver docs de la sesión). Este test solo fija lo que HOY hace el código.
const MIGRACIONES = join(import.meta.dirname, '..', '..', 'supabase/migrations');
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
const ultima = readdirSync(MIGRACIONES).filter(n => n.endsWith('.sql')).sort()
  .map(n => ({ n, sql: sinComentarios(readFileSync(join(MIGRACIONES, n), 'utf8')).toLowerCase() }))
  .filter(m => /create or replace function public\.purgar_estudio_vencido\s*\(/.test(m.sql)).at(-1)!;
const cuerpo = ultima.sql.slice(ultima.sql.indexOf('function public.purgar_estudio_vencido'));
const funcion = cuerpo.slice(0, cuerpo.indexOf('\n$$;'));

test('la purga no menciona las tablas de evidencia: ni las borra ni las vacía', () => {
  for (const t of ['dpa_aceptaciones', 'dpa_versiones', 'mandatos_sepa_historial']) assert.ok(!funcion.includes(t), `${t} aparece en la purga`);
});

test('la purga nunca borra la fila del estudio (y las evidencias la referencian: su borrado queda bloqueado por la FK)', () => {
  assert.doesNotMatch(funcion, /delete\s+from\s+(public\.)?studios\b/);
});

test('las tablas de evidencia son inmutables en BD (ni UPDATE ni DELETE, tampoco en cascada)', () => {
  const dpa = readFileSync(join(MIGRACIONES, '20261218120200_dpa_versiones_y_aceptaciones.sql'), 'utf8');
  assert.match(dpa, /create trigger dpa_aceptaciones_inmutable before update or delete on public\.dpa_aceptaciones/);
  const man = readFileSync(join(MIGRACIONES, '20261218120100_mandatos_sepa_evidencia.sql'), 'utf8');
  assert.match(man, /mandatos_sepa_historial/); assert.match(man, /before update or delete/);
});
