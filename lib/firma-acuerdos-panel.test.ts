import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FIRMAS_POR_PAGINA, leerDetalleFirma, listarFirmas, trazoASvg } from './firma-acuerdos-panel.ts';

type Respuesta = { data: unknown; error: { code: string } | null };

/** Cliente mínimo: contesta por tabla y apunta los filtros `eq` de cada consulta. */
function falso(tablas: Record<string, Respuesta>) {
  const filtros: Record<string, Record<string, unknown>> = {};
  const db = {
    from(tabla: string) {
      const eqs = (filtros[tabla] = {} as Record<string, unknown>);
      const q: Record<string, unknown> = {
        then: (ok: (r: Respuesta) => unknown) => Promise.resolve(tablas[tabla]).then(ok),
        eq(col: string, v: unknown) { eqs[col] = v; return q; },
      };
      for (const m of ['select', 'order', 'range', 'in', 'maybeSingle']) q[m] = () => q;
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, filtros };
}
const bien = (data: unknown): Respuesta => ({ data, error: null });
const mal = (code: string): Respuesta => ({ data: null, error: { code } });
const fila = (id: string, hash: string, sesion: string | null) => ({
  id, texto_hash: hash, sesion_id: sesion, firmado_en: '2026-12-15T10:00:00Z',
  socios: { nombre: 'Ana', apellidos: 'Pérez' },
});

test('lista: nombre, vigente, clase, y todo filtrado por estudio', async () => {
  const { db, filtros } = falso({
    studios: bien({ firma_acuerdos_hash: 'nuevo' }),
    firmas_acuerdos: bien([fila('1', 'nuevo', 's1'), fila('2', 'viejo', null), fila('3', 'nuevo', 'borrada')]),
    sesiones: bien([{ id: 's1', inicio: '2026-12-16T09:00:00Z', tipo_clase_id: 't1' }]),
  });
  const r = await listarFirmas(db, 'est-1');
  assert.ok(r.estado === 'ok');
  assert.equal(r.hayMas, false);
  assert.deepEqual(r.firmas.map(f => [f.nombre, f.vigente, f.clase]), [
    ['Ana Pérez', true, { inicio: '2026-12-16T09:00:00Z', tipoClaseId: 't1' }],
    ['Ana Pérez', false, null],
    ['Ana Pérez', true, { inicio: null, tipoClaseId: null }],
  ]);
  assert.equal(filtros.studios.id, 'est-1');
  assert.equal(filtros.firmas_acuerdos.studio_id, 'est-1');
  assert.equal(filtros.sesiones.studio_id, 'est-1');
});

test('sin texto vigente, ninguna firma es del vigente', async () => {
  const { db } = falso({ studios: bien({ firma_acuerdos_hash: null }), firmas_acuerdos: bien([fila('1', 'x', null)]) });
  const r = await listarFirmas(db, 'e');
  assert.ok(r.estado === 'ok' && r.firmas[0].vigente === false);
});

test('pagina: la fila de más solo sirve para saber que hay más', async () => {
  const filas = Array.from({ length: FIRMAS_POR_PAGINA + 1 }, (_, i) => fila(String(i), 'h', null));
  const { db } = falso({ studios: bien({}), firmas_acuerdos: bien(filas) });
  const r = await listarFirmas(db, 'e');
  assert.ok(r.estado === 'ok' && r.hayMas && r.firmas.length === FIRMAS_POR_PAGINA);
});

test('sin migración aplicada degrada; otro fallo es error', async () => {
  assert.deepEqual(await listarFirmas(falso({ studios: mal('42703') }).db, 'e'), { estado: 'sin-migracion' });
  assert.deepEqual(await listarFirmas(falso({ studios: bien({}), firmas_acuerdos: mal('PGRST205') }).db, 'e'), { estado: 'sin-migracion' });
  assert.deepEqual(await listarFirmas(falso({ studios: bien({}), firmas_acuerdos: mal('57014') }).db, 'e'), { estado: 'error' });
});

test('detalle: texto de SU versión y trazo validado, dentro del estudio', async () => {
  const trazo = [[[100, 500], [900, 500]]];
  const { db, filtros } = falso({
    firmas_acuerdos: bien({ trazo }),
    acuerdos_firma_versiones: bien({ texto: 'El de entonces' }),
  });
  assert.deepEqual(await leerDetalleFirma(db, 'est-1', { id: 'f1', hash: 'viejo' }), { trazo, texto: 'El de entonces' });
  assert.deepEqual(filtros.firmas_acuerdos, { studio_id: 'est-1', id: 'f1' });
  assert.deepEqual(filtros.acuerdos_firma_versiones, { studio_id: 'est-1', hash: 'viejo' });
});

test('detalle: sin fila visible (RLS) o trazo corrupto', async () => {
  const version = bien({ texto: 't' });
  assert.equal(await leerDetalleFirma(falso({ firmas_acuerdos: bien(null), acuerdos_firma_versiones: version }).db, 'e', { id: 'f', hash: 'h' }), null);
  assert.deepEqual(
    await leerDetalleFirma(falso({ firmas_acuerdos: bien({ trazo: ['<script>'] }), acuerdos_firma_versiones: version }).db, 'e', { id: 'f', hash: 'h' }),
    { trazo: null, texto: 't' },
  );
});

test('trazoASvg: líneas y puntos sueltos', () => {
  assert.equal(trazoASvg([[[1, 2], [3, 4]], [[5, 6]]]), 'M1 2L3 4M5 6h1');
});
