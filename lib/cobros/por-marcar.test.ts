import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recibosPorMarcar } from './por-marcar.ts';

const r = (id: string, estado: string, fechaVencimiento: string | null, socioId = 's1') => ({ id, estado, fechaVencimiento, socioId });

test('marca lo vencido, lo de hoy y lo fallido; nada más', () => {
  const todos = [
    r('ayer', 'PENDIENTE', '2026-12-02'), r('hoy', 'PENDIENTE', '2026-12-03'), r('futuro', 'PENDIENTE', '2026-12-04'),
    r('fallido', 'FALLIDO', '2026-11-01'), r('cobrado', 'COBRADO', '2026-12-01'), r('banco', 'EN_CURSO', '2026-12-01'),
    r('devuelto', 'DEVUELTO', '2026-12-01'), r('otra', 'PENDIENTE', '2026-12-01', 's2'),
  ];
  assert.deepEqual(recibosPorMarcar(todos, 's1', '2026-12-03').map((x) => x.id), ['ayer', 'hoy', 'fallido']);
});
