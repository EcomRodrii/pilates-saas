import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Contrato de POST /api/public/cobertura-reserva, leyendo el fuente: quién es sale de la sesión y no escribe nada.
const raiz = join(import.meta.dirname, '..', '..');
const ruta = readFileSync(join(raiz, 'app/api/public/cobertura-reserva/route.ts'), 'utf8');
const admin = readFileSync(join(raiz, 'lib/db/supabase-data-admin.ts'), 'utf8');

test('la identidad sale de la sesión, con límite por IP y por socia', () => {
  assert.doesNotMatch(ruta, /body\??\.socioId/);
  const pos = (t: string) => { const i = ruta.indexOf(t); assert.ok(i >= 0, t); return i; };
  assert.ok(pos("enforceRateLimit(req, 'cobertura-reserva'") < pos('usuarioSupabaseConPaso(req)'));
  assert.ok(pos('socioAutenticado(r.usuario.userId, studioId)') < pos('`cobertura-reserva-socia:${socioId}`'));
  assert.ok(pos('`cobertura-reserva-socia:${socioId}`') < pos('previsualizarReservaPublica(admin'));
});

test('la consulta es de solo lectura', () => {
  const i = admin.indexOf('export async function previsualizarReservaPublica(');
  const cuerpo = admin.slice(i, admin.indexOf('\n}\n', i));
  assert.doesNotMatch(cuerpo, /\.(insert|update|upsert|delete)\(/);
  assert.deepEqual([...cuerpo.matchAll(/rpc\('([a-z_]+)'/g)].map((m) => m[1]), ['evaluar_reserva', 'cuota_de_baja_ese_dia']);
});

test('el aviso de la lista de espera tampoco escribe', () => {
  const aviso = readFileSync(join(raiz, 'lib/reservar/aviso-lista-espera.ts'), 'utf8');
  assert.doesNotMatch(aviso, /\.(insert|update|upsert|delete)\(/);
  assert.deepEqual([...aviso.matchAll(/rpc\('([a-z_]+)'/g)].map((m) => m[1]),
    ['cuota_de_baja_ese_dia', 'calcular_excede_limite_mensual', 'calcular_excede_limite_semanal', 'bono_de_respaldo', 'reserva_exige_plan']);
});
