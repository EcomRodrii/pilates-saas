import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Aviso temprano, sin base de datos, de lo que comprueba supabase/tests/hoy-de-madrid.test.ts: en SQL el día se pide con
// `public.hoy_estudio()`. `current_date` es el día UTC y entre las 00:00 y las 02:00 de Madrid sigue en el anterior.
const CARPETA = new URL('../supabase/migrations/', import.meta.url);

test('las migraciones desde el 27-dic-2026 no miden el día con current_date', () => {
  const nuevas = readdirSync(CARPETA).filter(f => f.endsWith('.sql') && f >= '20261227');
  assert.ok(nuevas.length > 0);
  const con = nuevas.filter(f => /\bcurrent_date\b/i.test(readFileSync(new URL(f, CARPETA), 'utf8').replace(/--.*$/gm, '')));
  assert.deepEqual(con, []);
});
