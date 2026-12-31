import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Rol } from './types.ts';
import { contarConteosEstudio } from './estado-estudio-servidor.ts';

// Donde se aprueba a mano, una plaza libre con gente esperando la tiene que dar el estudio: el panel se lo dice. Lo que cuenta
// Postgres está en `supabase/tests/aprobar-a-mano-lista-de-espera.test.ts`; aquí, quién lo ve y qué pasa si no llega el dato.
const MIGRACION = readFileSync(join(import.meta.dirname, '..', 'supabase', 'migrations', '20261230093100_bandeja_plazas_por_dar.sql'), 'utf8');

/** Contesta a la función de los recuentos con `datos` y apunta qué se le pidió. Lo demás (festivos, plan) no viene al caso. */
async function contar(rol: Rol, datos: unknown) {
  let fuentes: string[] = [];
  const nada: Record<string, unknown> = { then: (si: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'sin datos' } }).then(si) };
  const cadena: unknown = new Proxy(nada, { get: (o, k) => (k === 'then' ? o.then : () => cadena) });
  const admin = {
    from: () => cadena,
    rpc: async (fn: string, args: { p_fuentes: string[] }) => {
      if (fn === 'estado_estudio_conteos') fuentes = args.p_fuentes;
      return { data: fn === 'estado_estudio_conteos' ? datos : null, error: null };
    },
  } as unknown as SupabaseClient;
  const c = await contarConteosEstudio(admin, { studioId: 'st-1', rol, userId: 'u-1', ahora: new Date('2026-12-30T10:00:00Z') });
  return { pedida: fuentes.includes('plazasPorDar'), n: c.plazasPorDar, sesion: c.plazasPorDarSesionId };
}

test('la ve quien puede ofrecer la plaza; una instructora no', async () => {
  for (const rol of ['PROPIETARIO', 'MANAGER', 'RECEPCION'] as const) {
    assert.deepEqual(await contar(rol, { plazasPorDar: { clases: 2, sesionId: 'ses-1' } }), { pedida: true, n: 2, sesion: 'ses-1' }, rol);
  }
  assert.deepEqual(await contar('INSTRUCTOR', { plazasPorDar: { clases: 2, sesionId: 'ses-1' } }), { pedida: false, n: undefined, sesion: null });
});

test('sin el dato (la migración aún no está aplicada, o falló) no se enseña: nunca un cero inventado', async () => {
  assert.deepEqual(await contar('PROPIETARIO', {}), { pedida: true, n: null, sesion: null });
  assert.deepEqual(await contar('PROPIETARIO', { plazasPorDar: { clases: 0, sesionId: null } }), { pedida: true, n: 0, sesion: null });
});

test('la migración solo cuenta: ni escribe filas ni avisa a nadie', () => {
  const sql = MIGRACION.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(sql, /\b(insert|update|delete|notify|net\.|http)\b/i);
  assert.match(sql, /coalesce\(tc\.requiere_aprobacion, st\.requiere_aprobacion, false\)/, 'manda la actividad y, si no, el estudio');
});
