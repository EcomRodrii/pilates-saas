import test from 'node:test';
import assert from 'node:assert/strict';
import { sinTopeSiFaltaLaColumna } from './tipos-clase-tope.ts';

const FALTA = { code: 'PGRST204', message: "Could not find the 'max_plazas_fijas' column of 'tipos_clase' in the schema cache" };

async function correr(fila: Record<string, unknown>, error: { code: string; message: string } | null) {
  const vistas: Record<string, unknown>[] = [];
  const r = await sinTopeSiFaltaLaColumna(fila, async (f) => { vistas.push(f); return { error: vistas.length === 1 ? error : null }; });
  return { r, vistas };
}

test('sin la columna y con el tope vacío: se repite sin ella', async () => {
  const { r, vistas } = await correr({ nombre: 'A', max_plazas_fijas: null }, FALTA);
  assert.equal(r.error, null);
  assert.deepEqual(vistas[1], { nombre: 'A' });
});

test('con un número no se descarta: el error llega', async () => {
  const { r, vistas } = await correr({ max_plazas_fijas: 2 }, FALTA);
  assert.equal(r.error, FALTA);
  assert.equal(vistas.length, 1);
});

test('cualquier otro error no se traga', async () => {
  for (const e of [{ code: '42501', message: 'permiso' }, { code: 'PGRST204', message: "Could not find the 'color' column" }]) {
    const { r, vistas } = await correr({ max_plazas_fijas: null }, e);
    assert.equal(r.error, e);
    assert.equal(vistas.length, 1);
  }
});
