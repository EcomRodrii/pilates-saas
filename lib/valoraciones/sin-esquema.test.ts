import test from 'node:test';
import assert from 'node:assert/strict';
import { esquemaPendiente } from './elegibilidad.ts';
import { guardarValoracion } from './guardar.ts';
import { hayEsquemaSolicitudes } from './solicitud.ts';

// El código puede publicarse antes que la migración 20261218100000: entonces todo funciona como antes.
function cliente(opts: { rpc: { data: unknown; error: unknown }; insertError?: unknown; select?: unknown }) {
  const insertadas: unknown[] = [];
  const admin = {
    rpc: async () => opts.rpc,
    from: (tabla: string) => ({
      select: () => ({
        limit: async () => ({ error: opts.select ?? null }),
        eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { instructor_id: 'i1', studio_id: 'e1', tipo_clase_id: 't1' } }) }) }),
      }),
      insert: async (fila: unknown) => { if (tabla === 'valoraciones') insertadas.push(fila); return { error: opts.insertError ?? null }; },
    }),
  };
  return { admin: admin as never, insertadas };
}
const voto = { studioId: 'e1', sesionId: 's1', socioId: 'c1', puntuacion: 5, comentario: null };

test('solo «no existe» cuenta como esquema pendiente', () => {
  for (const code of ['42P01', '42883', 'PGRST205', 'PGRST202']) assert.equal(esquemaPendiente({ code }), true, code);
  for (const e of [null, {}, { code: '23505' }, { code: '57014' }, { message: 'timeout' }]) assert.equal(esquemaPendiente(e), false);
});

test('sin la función en la base de datos, la valoración se guarda como antes', async () => {
  const { admin, insertadas } = cliente({ rpc: { data: null, error: { code: 'PGRST202' } } });
  assert.deepEqual(await guardarValoracion(admin, voto), { ok: true, actualizada: false });
  assert.equal(insertadas.length, 1);
});

test('con otro error no se escribe por la vía antigua', async () => {
  const { admin, insertadas } = cliente({ rpc: { data: null, error: { code: '57014' } } });
  const r = await guardarValoracion(admin, voto);
  assert.equal(r.ok, false);
  assert.equal(insertadas.length, 0);
});

test('la sonda del esquema distingue «no existe» de un fallo', async () => {
  const con = (select: unknown) => hayEsquemaSolicitudes(cliente({ rpc: { data: null, error: null }, select }).admin);
  assert.equal(await con(null), true);
  assert.equal(await con({ code: 'PGRST205' }), false);
  await assert.rejects(() => con({ code: '57014', message: 'timeout' }), /timeout/);
});
