import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objetivoCumplido, trayectoriaDe } from './trayectoria.ts';

const ids = (t: ReturnType<typeof trayectoriaDe>) => t.hitos.filter((h) => h.conseguido).map((h) => h.id);

test('sin clases no hay nada conseguido', () => {
  const t = trayectoriaDe([], '2026-12-14', []);
  assert.equal(t.total, 0);
  assert.deepEqual(ids(t), []);
});

test('hitos por clases y por un año exacto', () => {
  const dias = Array.from({ length: 10 }, (_, i) => `2025-12-${String(14 + i).padStart(2, '0')}`);
  assert.deepEqual(ids(trayectoriaDe(dias, '2026-12-13', [])), ['first-step', 'finding-balance']);
  assert.deepEqual(ids(trayectoriaDe(dias, '2026-12-14', [])), ['first-step', 'finding-balance', 'one-year']);
});

test('un objetivo cuenta solo desde que se lo puso y dentro de un mismo periodo', () => {
  const dias = ['2026-12-01', '2026-12-02', '2026-12-09', '2026-12-16'];
  assert.ok(objetivoCumplido({ periodo: 'semana', meta: 2, desde: '2026-12-01' }, dias));
  assert.ok(!objetivoCumplido({ periodo: 'semana', meta: 2, desde: '2026-12-08' }, dias));
  assert.ok(objetivoCumplido({ periodo: 'mes', meta: 4, desde: '2026-12-10' }, dias));
});

test('un objetivo quitado conserva lo que cumplió, y no suma lo de después', () => {
  const dias = ['2026-12-01', '2026-12-02', '2026-12-09', '2026-12-10'];
  assert.ok(objetivoCumplido({ periodo: 'semana', meta: 2, desde: '2026-12-01', hasta: '2026-12-03' }, dias));
  assert.ok(!objetivoCumplido({ periodo: 'mes', meta: 3, desde: '2026-12-01', hasta: '2026-12-03' }, dias));
});
