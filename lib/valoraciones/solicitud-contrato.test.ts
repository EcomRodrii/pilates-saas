import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Guardia de contrato de la migración y de las rutas: lo que no se puede probar sin una base de datos real.
const RAIZ = join(import.meta.dirname, '..', '..');
const leer = (r: string) => readFileSync(join(RAIZ, r), 'utf8');
const SQL = leer('supabase/migrations/20261218100000_valoraciones_una_por_combinacion.sql').replace(/--.*$/gm, '');

test('la combinación es única y la escritura es atómica bajo el candado de su fila', () => {
  assert.match(SQL, /unique \(studio_id, socio_id, tipo_clase_id, instructor_id\)/);
  const fn = SQL.slice(SQL.indexOf('function public.registrar_valoracion'));
  assert.match(fn, /for update/);
  assert.ok(fn.indexOf('insert into public.valoraciones ') < fn.indexOf("set estado = 'VALORADA'"), 'valoración y registro en la misma función');
  assert.match(fn, /grant execute on function public\.registrar_valoracion[^;]*to service_role/);
  assert.match(fn, /revoke all on function public\.registrar_valoracion[^;]*from public, anon, authenticated/);
  assert.doesNotMatch(SQL, /delete from public\.valoraciones\b/i, 'el histórico no se borra');
  assert.doesNotMatch(SQL, /drop\s+(table|index|constraint)/i);
});

test('guardarValoracion escribe por la función atómica, sin segunda escritura que se pueda tragar', () => {
  const g = leer('lib/valoraciones/guardar.ts');
  assert.match(g, /rpc\('registrar_valoracion'/);
  assert.doesNotMatch(g, /marcarValorada|\.delete\(\)/);
  assert.doesNotMatch(g, /catch\s*\{\s*\/\*/);
});

test('el worker reclama como CORREO y revalida estado y ajustes justo antes de enviar', () => {
  const w = leer('lib/inngest/valoraciones.ts');
  assert.match(w, /canal: 'CORREO'/);
  assert.doesNotMatch(w, /previa\?\.estado === 'PENDIENTE' && previa\.sesionId === c\.id/);
  const envio = w.indexOf('reclamarEnvioCorreo(admin');
  assert.ok(w.indexOf('decidirEnvioCorreo({') > 0 && w.indexOf('decidirEnvioCorreo({') < envio && envio < w.indexOf('enviarEmailPedirValoracion({'));
});
