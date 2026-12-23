// La escritura contra una tabla falsa que respeta el «solo si sigue como la leí» y el UNIQUE por titular.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { apuntarAccion, faseDeTitular } from './invitacion-resena-servidor.ts';

type Fila = Record<string, unknown>;
const VACIA = { elegible_en: null, mostrada_en: null, recordatorio_en: null, pospuesta_en: null, baja_en: null, clic_en: null, clic_plataforma: null, clic_origen: null };
function bdFalsa(inicial: Fila[] = [], estudio: Fila = {}) {
  const filas = inicial.map(f => ({ ...f }));
  let version = 0;
  const from = (tabla: string) => {
    if (tabla !== 'resenas_saas_invitaciones') {
      const uno = { select: () => uno, eq: () => uno, maybeSingle: async () => ({ data: tabla === 'studios' ? estudio : null, error: null }) };
      return uno as never;
    }
    const filtros: [string, unknown][] = [];
    let cambios: Fila | null = null;
    const casan = () => filas.filter(f => filtros.every(([c, v]) => f[c] === v));
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; },
      update: (c: Fila) => { cambios = c; return q; },
      maybeSingle: async () => ({ data: casan()[0] ? { ...casan()[0] } : null, error: null }),
      insert: async (f: Fila) => {
        if (filas.some(x => x.titular_id === f.titular_id)) return { error: { code: '23505', message: 'dup' } };
        filas.push({ ...VACIA, id: `i${filas.length}`, actualizada_en: `v${version++}`, ...f });
        return { error: null };
      },
      then: (ok: (r: unknown) => void) => {
        const tocadas = casan();
        for (const f of tocadas) Object.assign(f, cambios, { actualizada_en: `v${version++}` });
        ok({ data: tocadas.map(f => ({ id: f.id })), error: null });
      },
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, filas };
}
const T = { titularId: 'ana', studioId: 's1' };

test('dos pestañas a la vez: el sitio abierto y la vista se guardan los dos, en una sola fila', async () => {
  const { db, filas } = bdFalsa([{ ...VACIA, id: 'i0', actualizada_en: 'v0', titular_id: 'ana', elegible_en: '2027-01-01T00:00:00Z' }]);
  await Promise.all([
    apuntarAccion(db, { ...T, accion: 'mostrada' }),
    apuntarAccion(db, { ...T, accion: 'abrir', clic: { plataforma: 'g2', origen: 'invitacion' } }),
    apuntarAccion(db, { ...T, accion: 'abrir', clic: { plataforma: 'capterra', origen: 'invitacion' } }),
  ]);
  assert.equal(filas.length, 1);
  assert.ok(filas[0].mostrada_en);
  assert.ok(['g2', 'capterra'].includes(filas[0].clic_plataforma as string));
  assert.equal(await faseDeTitular(db, 'ana'), null);
});

test('abrir desde la Ayuda sin invitación crea la fila una vez; el resto de acciones no crea nada', async () => {
  const { db, filas } = bdFalsa();
  assert.equal(await apuntarAccion(db, { ...T, accion: 'no-volver' }), false);
  assert.equal(await apuntarAccion(db, { ...T, accion: 'abrir', clic: { plataforma: 'g2', origen: 'invitacion' } }), false);
  assert.equal(filas.length, 0);
  const r = await Promise.all([0, 1].map(() => apuntarAccion(db, { ...T, accion: 'abrir', clic: { plataforma: 'g2', origen: 'ayuda' } })));
  assert.deepEqual(r.sort(), [false, true]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].elegible_en, null);
});

test('si el estudio invitado pasa a ser demo o se cierra, deja de enseñarse', async () => {
  const fila = { ...VACIA, id: 'i0', actualizada_en: 'v0', titular_id: 'ana', studio_id: 's1', elegible_en: '2027-01-01T00:00:00Z' };
  assert.equal(await faseDeTitular(bdFalsa([fila]).db, 'ana'), 'INVITACION');
  for (const estudio of [{ es_demo: true }, { suspendido_en: 'x' }, { contrato_terminado_en: 'x' }, { supresion_pedida_en: 'x' }]) {
    assert.equal(await faseDeTitular(bdFalsa([fila], estudio).db, 'ana'), null);
  }
});
