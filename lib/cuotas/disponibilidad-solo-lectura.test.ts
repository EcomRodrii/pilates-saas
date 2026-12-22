// Abrir o refrescar Membresías (GET /api/planes/disponibilidad) NO escribe ni toca Stripe.
// Contrato de la ruta (se lee el código) + comportamiento de `disponibilidadDeTarifa` con un cliente que registra todo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { disponibilidadDeTarifa } from './espera.ts';

const RUTA = readFileSync(new URL('../../app/api/planes/disponibilidad/route.ts', import.meta.url), 'utf8');
const codigo = RUTA.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');

test('la ruta GET no importa el recuperador de plazas, ni Stripe, ni el motor de cobros', () => {
  assert.doesNotMatch(codigo, /opening\/cupo/);
  assert.doesNotMatch(codigo, /recuperarPlazas/);
  assert.doesNotMatch(codigo, /from ['"]stripe['"]|lib\/stripe|\bStripe\b/);
  assert.doesNotMatch(codigo, /liberarPlaza|reservarPlazas/);
});

test('la ruta GET solo usa RPC de lectura y SELECT: ningún insert/update/delete/upsert', () => {
  assert.doesNotMatch(codigo, /\.(insert|update|delete|upsert)\s*\(/);
  const rpcs = [...codigo.matchAll(/\.rpc\(\s*['"]([a-z_]+)['"]/g)].map(m => m[1]).sort();
  assert.deepEqual([...new Set(rpcs)], ['capacidad_ventana', 'capacidad_ventanas_de_alta']);
  assert.doesNotMatch(codigo, /export (async )?function (POST|PUT|PATCH|DELETE)/);
  assert.match(codigo, /export async function GET/);
});

test('disponibilidadDeTarifa solo llama a la RPC de lectura tarifa_disponibilidad', async () => {
  const llamadas: string[] = [];
  const admin = {
    rpc: async (nombre: string) => {
      llamadas.push(`rpc:${nombre}`);
      return { data: [{ existe: true, completa: false, motivo: '', cerrada_a_mano: false }], error: null };
    },
    from: (t: string) => { llamadas.push(`from:${t}`); throw new Error('no debe leer tablas a mano'); },
  };
  const d = await disponibilidadDeTarifa(admin as never, 'estudio-ficticio', 'plan-ficticio');
  assert.equal(d.existe, true);
  assert.deepEqual(llamadas, ['rpc:tarifa_disponibilidad']);
});
