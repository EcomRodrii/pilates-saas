import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// ROOM 58 — el archivo de evidencia contractual (migración 20261218150000) es un MECANISMO sin plazos activos: ningún
// código de la aplicación, cron ni migración fija una retención, purga el archivo, archiva ni cierra accesos todavía.
// Cuándo se llama a cada función y con qué plazo es decisión de Marcos pendiente de validación jurídica; cuando se
// apruebe, este test se actualiza a propósito (queda a la vista en el diff).
const RAIZ = join(import.meta.dirname, '..', '..');
const FUNCIONES = /archivo_fijar_retencion|archivo_purgar_vencidas|archivo_suspender_purga|archivar_evidencia_estudio|cerrar_acceso_estudio|archivo_aplicar_politica|archivo_configurar_politica/;
const MIGRACION = '20261218150000_archivo_evidencia_contractual.sql';
// Segunda migración del archivo (política configurable + auditoría): solo DEFINE las funciones; la política nace apagada.
const MIGRACION_POLITICA = '20261218190000_dpa_huella_y_archivo_politica.sql';

function ficheros(dir: string, salida: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (['node_modules', '.next', '.git', 'e2e'].includes(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) ficheros(p, salida); else if (/\.(ts|tsx|mjs|js|sql|yml|yaml|json)$/.test(n)) salida.push(p);
  }
  return salida;
}

test('ningún código de la aplicación, script, workflow ni migración posterior invoca las funciones del archivo', () => {
  const llamadas = [
    ...ficheros(join(RAIZ, 'app')), ...ficheros(join(RAIZ, 'lib')), ...ficheros(join(RAIZ, 'components')),
    ...ficheros(join(RAIZ, 'scripts')), ...ficheros(join(RAIZ, '.github')), ...ficheros(join(RAIZ, 'supabase/migrations')),
  ]
    .map(p => relative(RAIZ, p))
    .filter(p => !p.endsWith(MIGRACION) && !p.endsWith(MIGRACION_POLITICA) && !p.endsWith('archivo-evidencia-sin-plazos-activos.test.ts'))
    .filter(p => !p.startsWith('supabase/tests/archivo-'))
    .filter(p => FUNCIONES.test(readFileSync(join(RAIZ, p), 'utf8')));
  assert.deepEqual(llamadas, [], 'alguien llama al archivo: ¿hay plazos aprobados? Actualiza este test a propósito si es así');
});

test('la migración no programa nada, no da plazo por defecto y no activa ningún plazo', () => {
  const sql = readFileSync(join(RAIZ, 'supabase/migrations', MIGRACION), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /cron\.schedule|pg_cron/i);
  assert.doesNotMatch(sql, /retener_hasta\s+timestamptz[^,\n]*default/i, 'retener_hasta nace NULL');
  assert.doesNotMatch(sql, /interval\s+'\d/i, 'ningún plazo escrito en SQL');
  assert.match(sql, /retener_hasta timestamptz,/);
});

test('la baja del estudio sigue sin tocar el archivo ni borrar estudios', () => {
  const migs = readdirSync(join(RAIZ, 'supabase/migrations')).filter(n => n.endsWith('.sql')).sort();
  const purga = migs.map(n => ({ n, sql: readFileSync(join(RAIZ, 'supabase/migrations', n), 'utf8').toLowerCase() }))
    .filter(m => /create or replace function public\.purgar_estudio_vencido\s*\(/.test(m.sql)).at(-1)!;
  assert.doesNotMatch(purga.sql, /archivo_evidencia_contractual/);
});

test('la migración de la política la deja apagada y sin plazo, sin programar nada', () => {
  const sql = readFileSync(join(RAIZ, 'supabase/migrations', MIGRACION_POLITICA), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /cron\.schedule|pg_cron/i);
  assert.doesNotMatch(sql, /interval\s+'\d/i, 'ningún plazo escrito en SQL');
  assert.match(sql, /activa boolean not null default false/);
  assert.match(sql, /plazo_meses integer check/);
  assert.doesNotMatch(sql, /plazo_meses[^,\n]*default\s+\d/i, 'el plazo nace NULL');
  assert.doesNotMatch(sql, /update public\.archivo_politica_conservacion[^;]*activa\s*=\s*true/i);
});
