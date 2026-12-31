// Guardas sin base de datos sobre el SQL PROPUESTO (#3438): no borra, no se activa solo y el circuito SaaS va aparte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const crudo = readFileSync(new URL('../../docs/sql-propuesto/conservacion.sql', import.meta.url), 'utf8');
const sql = crudo.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');

test('no borra nada ni concede borrar', () => {
  assert.doesNotMatch(sql, /\bdelete\s+from\b|\btruncate\b|\bdrop\s|grant[^;]*\bdelete\b/i);
});

test('nace apagada: la política es inactiva por defecto y no se inserta ninguna', () => {
  assert.match(sql, /activa boolean not null default false/);
  assert.doesNotMatch(sql, /insert into public\.conservacion_politicas/i);
});

test('cada tabla nueva tiene RLS y ninguna función de escritura es ejecutable desde el navegador', () => {
  for (const [, tabla] of sql.matchAll(/create table public\.(\w+)/g)) assert.match(sql, new RegExp(`alter table public\\.${tabla} enable row level security`), tabla);
  for (const [, fn] of sql.matchAll(/create function public\.((?:registrar|solicitar|aprobar|usar|supresiones|panel|accesos|proponer|es)_\w+)/g)) assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated`), fn);
});

test('lo bloqueado no tiene roles: la visibilidad solo deja pasar lo fiscal a sus roles', () => {
  assert.match(sql, /b\.clase = 'bloqueado' or not coalesce\(public\.current_rol\(\) = any \(b\.roles\), false\)/);
  assert.match(sql, /roles_fiscales text\[\] not null default '\{PROPIETARIO\}'/);
});

test('lo bloqueado solo se abre para las finalidades del art. 32.2 y con aprobación de otra persona', () => {
  assert.match(sql, /finalidad in \('juzgados_tribunales', 'ministerio_fiscal', 'administracion_competente'\)/);
  assert.match(sql, /aprobada_por <> solicitada_por/);
  assert.match(sql, /caduca_en > now\(\)/);
});

test('el cierre lo exige la base: justificación, rol y segunda persona', () => {
  assert.match(sql, /create trigger trg_solicitudes_derechos_cierre_justificado before insert or update/);
  assert.match(sql, /cerrada_por <> propuesto_por/);
  for (const fn of ['aprobar_acceso_bloqueado', 'registrar_alta_saas', 'proponer_cierre_saas', 'registrar_cierre_saas']) {
    const cuerpo = sql.slice(sql.indexOf(`create function public.${fn}(`));
    assert.match(cuerpo.slice(0, cuerpo.indexOf('end $$')), /es_equipo_tentare\(p_actor\)/, fn);
  }
});
