import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (r: string) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8');
const servidor = leer('lib/db/supabase-data-admin.ts');

test('el historial pide las faltas con el estado que existe en la base (NO_ASISTIO)', () => {
  assert.match(servidor, /\.in\('reservas\.estado', \['ASISTIDA', 'CANCELADA', 'NO_ASISTIO'\]\)/);
});

test('pasar lista en el panel evalúa logros y retos en el servidor', () => {
  assert.match(leer('app/api/gamificacion/semana-completa/route.ts'), /await evaluarGamificacionServidor\(/);
});

test('el tope de referidos no lee el libro entero del estudio', () => {
  assert.match(servidor, /from\('reward_actions'\)\.select\('\*'\)[^\n]*\.eq\('trigger', 'REFERIDO_AMIGO'\)[^\n]*\.gte\('creado_en'/);
});

test('corregir una asistencia retira sus créditos desde la base, venga de donde venga', () => {
  const sql = leer('supabase/migrations/20261214140000_corregir_asistencia_retira_creditos.sql');
  assert.match(sql, /when \(old\.estado = 'ASISTIDA' and new\.estado is distinct from 'ASISTIDA'\)/);
  assert.match(sql, /delete from reward_actions/);
  assert.match(sql, /revoke all on function public\.reservas_retirar_creditos_asistencia\(\) from public, anon, authenticated/);
});
