// Cancelar UNA fecha de una plaza fija desde el chat pasa por `cancelarReservaPublica`, el camino de la app: aquí se fija la
// regla de la recuperación según el plazo, con un Supabase falso y datos ficticios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otorgarRecuperacionPlazaFijaSiAplica } from '../db/supabase-data-admin.ts';

function falso(canceladaTardia: boolean) {
  const rpcs: string[] = [];
  const tablas: Record<string, unknown> = {
    reservas: { sesion_id: 'ses-1', cancelada_tardia: canceladaTardia },
    sesiones: { tipo_clase_id: null },
    studios: {},
    suscripciones: [{ id: 'sus-1', studio_id: 'e', socio_id: 's', plan_id: 'plan-1', estado: 'ACTIVA' }],
    planes_tarifa: [{ id: 'plan-1', studio_id: 'e', nombre: 'Cuota ficticia', precio: 10, tipo: 'MENSUAL', limite_semanal: 2, activo: true }],
    plan_tipos_clase: [],
    recuperaciones: { caduca_el: '2099-01-31' },
  };
  const admin = {
    from(tabla: string) {
      const q: unknown = new Proxy({}, {
        get: (_, k: string) => (k === 'then'
          ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: tablas[tabla], error: null }).then(ok)
          : () => q),
      });
      return q;
    },
    rpc: async (nombre: string) => { rpcs.push(nombre); return { data: 'CREADA', error: null }; },
  };
  return { admin: admin as never, rpcs };
}
const params = { studioId: 'e', socioId: 's', reservaId: 'res-pf-ficticia', eraConfirmada: true };

test('a tiempo y con límite semanal: una recuperación, pedida una sola vez', async () => {
  const f = falso(false);
  const r = await otorgarRecuperacionPlazaFijaSiAplica(f.admin, params);
  assert.equal(r.recuperacionCreada, true);
  assert.deepEqual(f.rpcs, ['crear_recuperacion']);
});

test('fuera de plazo, sin plaza fija o sin haber tenido plaza: no se crea nada', async () => {
  for (const [tardia, cambio] of [[true, {}], [false, { reservaId: 'res-1' }], [false, { eraConfirmada: false }]] as const) {
    const f = falso(tardia);
    assert.equal((await otorgarRecuperacionPlazaFijaSiAplica(f.admin, { ...params, ...cambio })).recuperacionCreada, false);
    assert.deepEqual(f.rpcs, []);
  }
});
