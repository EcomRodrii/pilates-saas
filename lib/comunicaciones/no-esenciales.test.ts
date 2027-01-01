import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CLAVE_SOLO_ESENCIALES, cuentaPideSoloEsenciales, pideSoloEsenciales } from './no-esenciales.ts';

const cuentas: Record<string, Record<string, unknown>> = {
  pide: { [CLAVE_SOLO_ESENCIALES]: true }, otra: {}, revertida: { [CLAVE_SOLO_ESENCIALES]: false }, texto: { [CLAVE_SOLO_ESENCIALES]: 'true' },
};
const admin = {
  auth: { admin: { getUserById: async (id: string) => cuentas[id]
    ? { data: { user: { app_metadata: cuentas[id] } }, error: null }
    : { data: { user: null }, error: { message: 'caída' } } } },
} as unknown as SupabaseClient;

test('solo afecta a la cuenta que lo pidió, y se revierte', async () => {
  assert.equal(await cuentaPideSoloEsenciales(admin, 'pide'), true);
  for (const id of ['otra', 'revertida', 'texto']) assert.equal(await cuentaPideSoloEsenciales(admin, id), false, id);
  // Lo que escriba la propia persona en user_metadata no cuenta.
  assert.equal(pideSoloEsenciales({ user_metadata: { [CLAVE_SOLO_ESENCIALES]: true } } as never), false);
});

test('si no se puede leer la cuenta, lanza: no se envía a ciegas', async () => {
  await assert.rejects(cuentaPideSoloEsenciales(admin, 'no-existe'));
});

test('solo la leen los emisores no esenciales: reservas, cobros, seguridad y cuenta no', () => {
  const raiz = join(import.meta.dirname, '..', '..');
  const ficheros = (dir: string): string[] => readdirSync(join(raiz, dir), { withFileTypes: true }).flatMap(e => {
    const ruta = join(dir, e.name);
    return e.isDirectory() ? ficheros(ruta) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [ruta] : [];
  });
  const usan = ['app', 'lib', 'components'].flatMap(ficheros)
    .filter(f => /comunicaciones\/no-esenciales/.test(readFileSync(join(raiz, f), 'utf8')))
    .map(f => relative('.', f)).sort();
  assert.deepEqual(usan, ['lib/activacion/recuperacion-servidor.ts', 'lib/alta/recordatorio-servidor.ts', 'lib/decision/resumen-semanal-cron.ts']);
});
