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
  const m = leer('lib/valoraciones/enviar-correo-alumna.ts'); // el cuerpo del envío por alumna vive aquí
  assert.match(w, /canal: 'CORREO'/);
  assert.doesNotMatch(w, /previa\?\.estado === 'PENDIENTE' && previa\.sesionId === c\.id/);
  const envio = m.indexOf('deps.reclamarEnvioCorreo(admin');
  assert.ok(m.indexOf('decidirEnvioCorreo({') > 0 && m.indexOf('decidirEnvioCorreo({') < envio && envio < m.indexOf('deps.enviar({'));
  assert.ok(m.indexOf("from('socios')") < envio, 'la ficha se relee ANTES de consumir el reclamo');
});

test('la tarjeta proactiva de la app solo sale si el canal ganador es APP; los envíos exigen ajustes confirmados', () => {
  assert.match(leer('app/api/public/valorar-clase/route.ts'), /previa\.sesionId === cand\.id && previa\.canal === 'APP'/);
  const w = leer('lib/inngest/valoraciones.ts');
  assert.doesNotMatch(w, /error \? true/);
  const m = leer('lib/valoraciones/enviar-correo-alumna.ts');
  assert.equal((w.match(/ajustesConfirmados\(/g) ?? []).length + (m.match(/ajustesConfirmados\(/g) ?? []).length, 3);
});

// ⚠️ La atomicidad real de `registrar_valoracion` (candado FOR UPDATE, transacción, UNIQUE) NO la prueba nada de este
// fichero ni el doble en memoria de elegibilidad.test.ts: son comprobaciones de contrato y de lógica. Hay que probarla
// en una BD DESECHABLE (Postgres local/CI con las migraciones aplicadas), con dos transacciones concurrentes de la
// misma combinación y un fallo forzado entre el insert y el update. No se ha ejecutado contra ninguna BD.

test('la ruta manda `descartable` y el worker lee antes de marcar la clase', () => {
  assert.match(leer('app/api/public/valorar-clase/route.ts'), /pendiente: datosPendiente\(\{[\s\S]{0,120}conEsquema/);
  const w = leer('lib/inngest/valoraciones.ts');
  assert.match(w, /marcarYPreparar\(\{\s*leer: \(\) => hayEsquemaSolicitudes\(admin\)/);
  assert.equal((w.match(/hayEsquemaSolicitudes\(admin\)/g) ?? []).length, 1);
});
