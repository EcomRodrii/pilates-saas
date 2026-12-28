// Salas desde Manager: qué se escribe y qué se avisa. La cerradura real es la RLS `salas_update`. Datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clasesPorEncima, guardarSala, SIN_PERMISO_SALAS, textoClasesPorEncima } from './salas.ts';

function falso(respuesta: unknown) {
  const pasos: unknown[][] = [];
  const cadena: unknown = new Proxy({}, {
    get: (_t, nombre: string) => (nombre === 'then'
      ? (ok: (v: unknown) => unknown) => ok(respuesta)
      : (...args: unknown[]) => { pasos.push([nombre, ...args]); return cadena; }),
  });
  return { db: cadena as SupabaseClient, pasos };
}

test('guardar escribe solo lo tocado, en la sala de esa sede', async () => {
  const { db, pasos } = falso({ data: [{ id: 's1' }], error: null });
  assert.deepEqual(await guardarSala(db, 'st-centro', 's1', { capacidad: 9 }), { ok: true });
  assert.deepEqual(pasos, [['from', 'salas'], ['update', { capacidad: 9 }], ['eq', 'id', 's1'], ['eq', 'studio_id', 'st-centro'], ['select', 'id']]);
});

test('si la base no toca ninguna fila (sin permiso u otra sede), no se dice «guardado»', async () => {
  const r = await guardarSala(falso({ data: [], error: null }).db, 'st-centro', 's1', { nombre: 'Sala B' });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && (r.error as Error).message, SIN_PERMISO_SALAS);
});

test('al bajar plazas cuenta solo las clases por venir, sin cancelar, de esa sala y sede, y no escribe en ellas', async () => {
  const { db, pasos } = falso({ count: 2, error: null });
  assert.equal(await clasesPorEncima(db, 'st-centro', 's1', 6, new Date('2027-01-01T00:00:00Z')), 2);
  assert.deepEqual(pasos.slice(2), [
    ['eq', 'studio_id', 'st-centro'], ['eq', 'sala_id', 's1'], ['eq', 'cancelada', false],
    ['gt', 'inicio', '2027-01-01T00:00:00.000Z'], ['gt', 'aforo_maximo', 6],
  ]);
  assert.match(textoClasesPorEncima(2, 6), /No se cambian ni se cancela ninguna reserva/);
});
