import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MENSAJE_RESERVA_RPC } from './errores-rpc.ts';

// Máximo de clases AL MES en las cuotas mensuales (migr 20261204231502). Guardianes sobre el fuente de lo que no se puede
// invocar desde node:test; el comportamiento contra Postgres real vive en `supabase/tests/rls-limite-mensual.test.ts`.

const leer = (ruta: string) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const DIR = new URL('../../supabase/migrations/', import.meta.url);
const NOMBRE = readdirSync(DIR).find((f) => f.endsWith('_limite_mensual_cuotas.sql'));
assert.ok(NOMBRE, 'falta la migración del máximo mensual');
const SQL = readFileSync(new URL(NOMBRE, DIR), 'utf8');
const SIN_COMENTARIOS = SQL.replace(/--.*$/gm, '');

/** El cuerpo de una función definida en la migración (de su `create or replace` al `$function$` que la cierra). */
function cuerpoDe(nombre: string): string {
  const ini = SIN_COMENTARIOS.indexOf(`create or replace function public.${nombre}(`);
  assert.ok(ini >= 0, `la migración no define ${nombre}`);
  const abre = SIN_COMENTARIOS.indexOf('$function$', ini);
  const cierra = SIN_COMENTARIOS.indexOf('$function$', abre + 10);
  return SIN_COMENTARIOS.slice(abre, cierra);
}

test('⚠️ las CUATRO funciones que deciden plaza miran el máximo mensual, y ANTES que el semanal', () => {
  for (const f of ['evaluar_reserva', 'resolver_reserva_pendiente', 'promocionar_siguiente_espera', 'aceptar_oferta_lista_espera']) {
    const c = cuerpoDe(f);
    const mensual = c.indexOf('calcular_excede_limite_mensual(');
    const semanal = c.indexOf('calcular_excede_limite_semanal(');
    assert.ok(mensual > 0, `${f} no mira el máximo mensual`);
    assert.ok(semanal > mensual, `${f}: el mensual tiene que ir ANTES que el semanal (una recuperación paga el semanal, no el mensual)`);
  }
});

test('⚠️ ninguna recuperación paga lo que supera el máximo mensual: se rechaza sin consumir nada', () => {
  // En cada función, entre la llamada al mensual y la del semanal no puede haber `intentar_consumir_recuperacion_semanal`.
  for (const f of ['resolver_reserva_pendiente', 'promocionar_siguiente_espera', 'aceptar_oferta_lista_espera', 'evaluar_reserva']) {
    const c = cuerpoDe(f);
    const entre = c.slice(c.indexOf('calcular_excede_limite_mensual('), c.indexOf('calcular_excede_limite_semanal('));
    assert.ok(!/intentar_consumir_recuperacion_semanal|recuperaciones/.test(entre), `${f}: no puede tocar una recuperación antes del semanal`);
  }
});

test('cada función rechaza con SU manera de rechazar y el mismo nombre', () => {
  assert.match(cuerpoDe('resolver_reserva_pendiente'), /raise exception 'LIMITE_MENSUAL'/);
  assert.match(cuerpoDe('aceptar_oferta_lista_espera'), /return query select 'LIMITE_MENSUAL'::text/);
  assert.match(cuerpoDe('evaluar_reserva'), /'codigo', 'limite-mensual', 'detalle', 'LIMITE_MENSUAL'/);
  // Promocionar no rechaza: salta a la candidata (sigue en la espera), como con el semanal.
  assert.match(cuerpoDe('promocionar_siguiente_espera'), /calcular_excede_limite_mensual\([^)]*\) then\s+continue;/);
});

test('el mes es el NATURAL en hora de Madrid, nunca el de UTC, y el «hoy» es el del estudio', () => {
  const c = cuerpoDe('calcular_excede_limite_mensual');
  assert.match(c, /date_trunc\('month', p_inicio at time zone 'Europe\/Madrid'\) at time zone 'Europe\/Madrid'/);
  assert.match(c, /interval '1 month'\) at time zone 'Europe\/Madrid'/);
  assert.match(c, /public\.hoy_estudio\(\)/);
  assert.ok(!/current_date/.test(c), 'current_date es el día de UTC');
  // Cuenta lo mismo que el semanal, no-show incluido (sin avisar no se escapa del tope).
  assert.match(c, /r\.estado in \('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO'\)/);
  assert.match(c, /coalesce\(ss\.cancelada, false\) = false/);
  assert.match(c, /p\.tipo = 'MENSUAL'/);
});

test('⚠️ la función nueva es SOLO del servidor: los tres pasos explícitos y comprobados', () => {
  const sig = 'public\\.calcular_excede_limite_mensual\\(text, text, text, timestamp with time zone\\)';
  assert.match(SQL, new RegExp(`revoke all on function ${sig} from public;`));
  assert.match(SQL, new RegExp(`revoke all on function ${sig} from anon;`));
  assert.match(SQL, new RegExp(`revoke all on function ${sig} from authenticated;`));
  assert.match(SQL, new RegExp(`grant execute on function ${sig} to service_role;`));
  assert.match(SQL, /public\.calcular_excede_limite_mensual\(text,text,text,timestamptz\)'::regprocedure/);
  assert.match(SQL, /has_function_privilege\('anon', f, 'EXECUTE'\)/);
});

test('la columna solo admite máximos positivos y solo en cuotas MENSUALES, sin tocar las filas existentes', () => {
  assert.match(SQL, /add column if not exists limite_mensual integer;/);
  assert.match(SQL, /check \(limite_mensual is null or \(limite_mensual > 0 and tipo = 'MENSUAL'\)\)/);
  assert.ok(!/\bdrop\s+(constraint|table|column)\b/i.test(SIN_COMENTARIOS), 'apply_migration se cuelga con un DROP');
  assert.ok(!/\bdefault\b[^;]*limite_mensual|limite_mensual[^;]*\bdefault\b/i.test(SIN_COMENTARIOS), 'nace a NULL: sin máximo');
});

test('el código nuevo tiene su traducción, su acción y su clasificación en TypeScript', () => {
  assert.ok(MENSAJE_RESERVA_RPC.LIMITE_MENSUAL, 'falta el mensaje de LIMITE_MENSUAL');
  assert.match(leer('lib/student/reserva-codigos.ts'), /\| 'limite-mensual'/);
  assert.match(leer('lib/student/reserva-acciones.ts'), /'limite-mensual': \[/);
  assert.match(leer('lib/reservas/proximas-reglas.ts'), /'limite-mensual': \{ resultado: 'SUPERA_TOPE', parar: false \}/);
  assert.match(leer('lib/reservas/plaza-antes-de-cobrar.ts'), /'limite-mensual': 'Ya has llegado a las clases de este mes/);
  const admin = leer('lib/db/supabase-data-admin.ts');
  assert.match(admin, /esCodigoReserva\(error\.message, 'LIMITE_MENSUAL'\)/);
  // El intento fallido se guarda: el CHECK de la columna tiene que admitirlo o la fila se pierde en silencio.
  assert.match(admin, /motivo: 'LIMITE_MENSUAL'/);
  const check = readdirSync(DIR).find((f) => f.endsWith('_intentos_fallidos_limite_mensual.sql'));
  assert.ok(check && readFileSync(new URL(check, DIR), 'utf8').includes("'LIMITE_MENSUAL'"), 'el CHECK de intentos_reserva_fallidos no admite LIMITE_MENSUAL');
});

test('«LIMITE_MENSUAL» no se confunde con ningún otro código (no es prefijo ni contiene a otro)', () => {
  const codigos = Object.keys(MENSAJE_RESERVA_RPC);
  for (const otro of codigos.filter((c) => c !== 'LIMITE_MENSUAL')) {
    assert.ok(!otro.includes('LIMITE_MENSUAL') && !'LIMITE_MENSUAL'.includes(otro), `${otro} y LIMITE_MENSUAL se pisarían con un includes`);
  }
});
