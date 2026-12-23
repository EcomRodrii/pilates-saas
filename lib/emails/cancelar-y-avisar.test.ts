// Cancelar las reservas y enviar los correos que ya traen comprobante de plaza no se esperan entre sí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelarYAvisar } from './cancelar-y-avisar.ts';

test('cancela sin esperar a los correos con comprobante, y manda antes los que no lo traen', async () => {
  const pasos: string[] = [];
  const r = await cancelarYAvisar(['ana', 'bea', 'cris', 'sin-correo'], {
    comprobante: (d) => (d === 'bea' ? undefined : `c-${d}`),
    enviar: async (d, comprobante) => {
      pasos.push(`correo ${d} ${comprobante ?? '-'}`);
      return d === 'sin-correo' ? null : d !== 'cris';
    },
    cancelar: async () => { pasos.push('cancelar'); return { ok: true }; },
  });
  assert.deepEqual(pasos, ['correo bea -', 'cancelar', 'correo ana c-ana', 'correo cris c-cris', 'correo sin-correo c-sin-correo']);
  assert.deepEqual(r, { cancelacion: { ok: true }, avisadas: 2, sinAvisar: 1 });
});

test('un correo que no termina no retrasa la cancelación', async () => {
  let cancelada = false;
  let soltar = () => {};
  const atasco = new Promise<boolean>((resolve) => { soltar = () => resolve(true); });
  const todo = cancelarYAvisar(['ana'], {
    comprobante: () => 'c', enviar: () => atasco, cancelar: async () => { cancelada = true; },
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(cancelada, true);
  soltar();
  assert.equal((await todo).avisadas, 1);
});

test('una devolución de bonos lenta no retrasa los correos', async () => {
  let enviados = 0;
  let soltar = () => {};
  const atasco = new Promise<void>((resolve) => { soltar = resolve; });
  const todo = cancelarYAvisar(['ana', 'bea'], {
    comprobante: () => 'c', enviar: async () => { enviados++; return true; }, cancelar: () => atasco,
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(enviados, 2);
  soltar();
  assert.equal((await todo).avisadas, 2);
});
