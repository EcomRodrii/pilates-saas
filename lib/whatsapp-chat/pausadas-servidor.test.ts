import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { leerPausadas, reanudarPausadas } from './pausadas-servidor.ts';

type Respuesta = { data?: unknown; error?: { message: string } | null };

/** Un cliente que contesta en orden lo que se le da y cuenta las consultas. */
function adminFalso(...respuestas: Respuesta[]) {
  const consultas: { tabla: string; pasos: [string, unknown[]][] }[] = [];
  const admin = {
    from(tabla: string) {
      const c = { tabla, pasos: [] as [string, unknown[]][] };
      consultas.push(c);
      const r = { data: null, error: null, ...respuestas[consultas.length - 1] };
      const q: unknown = new Proxy({}, {
        get: (_, k: string) => (k === 'then'
          ? (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok)
          : (...a: unknown[]) => { c.pasos.push([k, a]); return q; }),
      });
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, consultas };
}
const ID = createHash('sha256').update('tel:+34600000001').digest('hex');
const FILAS = [{ contacto_ref: 'tel:+34600000001', humano_hasta: '2099-01-01T00:00:00Z' }];
const FALLO = { message: 'relation "public.whatsapp_conversaciones" does not exist' };

test('⚠️ sin autorizar: leer da lista vacía y reanudar se rechaza, sin tocar la base de datos', async () => {
  for (const v of [undefined, '', 'estudios:otro']) {
    const { admin, consultas } = adminFalso();
    assert.deepEqual(await leerPausadas(admin, 'est-a', v), { status: 200, body: { pausadas: [], disponible: false } });
    for (const cuerpo of [{ id: ID }, { todas: true }, null]) {
      const r = await reanudarPausadas(admin, 'est-a', v, cuerpo);
      assert.equal(r.status, 409);
      assert.equal(r.body.ok, undefined);
      assert.match(String(r.body.error), /no están disponibles/);
    }
    assert.equal(consultas.length, 0);
  }
});

test('⚠️ autorizado y con error: 500 y el fallo sale para avisar, también al leer antes de reanudar', async () => {
  const leer = await leerPausadas(adminFalso({ error: FALLO }).admin, 'est-a', '1');
  assert.deepEqual([leer.status, leer.fallo?.error, leer.fallo?.paso], [500, FALLO, 'pausadas-leer']);

  const antes = await reanudarPausadas(adminFalso({ error: FALLO }).admin, 'est-a', '1', { id: ID });
  assert.deepEqual([antes.status, antes.fallo?.paso], [500, 'pausadas-leer'], 'antes contestaba 404 «ya no está pausada»');

  const una = await reanudarPausadas(adminFalso({ data: FILAS }, { error: FALLO }).admin, 'est-a', '1', { id: ID });
  assert.deepEqual([una.status, una.fallo?.paso], [500, 'pausadas-reanudar']);

  const todas = await reanudarPausadas(adminFalso({ error: FALLO }).admin, 'est-a', '1', { todas: true });
  assert.deepEqual([todas.status, todas.fallo?.paso], [500, 'pausadas-reanudar']);
});

test('autorizado: lista con el contacto enmascarado y reanuda, siempre dentro del estudio', async () => {
  const l = adminFalso({ data: FILAS });
  const r = await leerPausadas(l.admin, 'est-a', 'estudios:est-a');
  assert.deepEqual(r.body, { disponible: true, pausadas: [{ id: ID, contacto: '+34 ••• ••• 001' }] });
  assert.ok(!JSON.stringify(r.body).includes('600000001'));

  const a = adminFalso({ data: FILAS }, {});
  assert.deepEqual(await reanudarPausadas(a.admin, 'est-a', 'estudios:est-a', { id: ID }), { status: 200, body: { ok: true } });
  assert.equal(a.consultas.length, 2);
  for (const c of [...l.consultas, ...a.consultas]) {
    assert.ok(c.pasos.some(([k, v]) => k === 'eq' && v[0] === 'studio_id' && v[1] === 'est-a'), 'filtra por el estudio de la sesión');
  }
  assert.equal((await reanudarPausadas(adminFalso({ data: [] }).admin, 'est-a', '1', { id: ID })).status, 404);
  for (const id of [0, 'x', undefined]) assert.equal((await reanudarPausadas(adminFalso().admin, 'est-a', '1', { id })).status, 400);
});
