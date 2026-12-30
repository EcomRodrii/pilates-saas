import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { eventosRetenidos } from './retenidos.ts';

function admin(bloqueadas: Record<string, string[]>, fallo = false): SupabaseClient {
  return { from: () => {
    let studio = ''; let tabla = ''; let ids: string[] = [];
    const c = {
      select: () => c, is: () => c, or: () => c,
      eq: (col: string, v: string) => { if (col === 'studio_id') studio = v; if (col === 'tabla') tabla = v; return c; },
      in: (_: string, v: string[]) => { ids = v; return c; },
      then: (ok: (r: unknown) => unknown) => Promise.resolve(fallo ? { data: null, error: { message: 'x' } } : {
        data: ids.filter((i) => bloqueadas[`${studio}/${tabla}`]?.includes(i)).map((fila_id) => ({ fila_id, clase: 'fiscal', roles: ['PROPIETARIO'] })), error: null,
      }).then(ok),
    };
    return c;
  } } as unknown as SupabaseClient;
}

const ev = (id: string, recurso: string, recurso_id: string, datos: unknown = null, studio_id = 's1') => ({ id, studio_id, recurso, recurso_id, datos });
const eventos = [
  ev('e1', 'recibo', 'r1'), ev('e2', 'recibo', 'r2'), ev('e3', 'factura', 'f1'), ev('e4', 'venta', 'v1'),
  ev('e5', 'devolucion', 'd1', { reciboId: 'r1' }), ev('e6', 'devolucion', 'd2', { ventaId: 'v1' }),
  ev('e7', 'recibo', 'r1', null, 's2'), ev('e8', 'reserva', 'r1'),
];
const bloqueadas = { 's1/recibos': ['r1'], 's1/facturas': ['f1'], 's1/ventas_pos': ['v1'] };

test('lo retenido no sale por los eventos, ni fiscal ni por su devolución, y sin cruzar estudios', async () => {
  assert.deepEqual([...await eventosRetenidos(admin(bloqueadas), eventos, true)].sort(), ['e1', 'e3', 'e4', 'e5', 'e6']);
});

test('apagado no consulta; si no puede saberlo, falla', async () => {
  assert.equal((await eventosRetenidos(admin(bloqueadas, true), eventos, false)).size, 0);
  await assert.rejects(eventosRetenidos(admin(bloqueadas, true), eventos, true));
});
