import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diasDeSemana, enCurso, lunesDe, partirDia, resumenDia } from './agenda-reglas.ts';

const clase = (id: string, inicio: string, min = 55, extra: Partial<{ cancelada: boolean; confirmadas: number; aforo: number }> = {}) => ({
  id, inicio, fin: new Date(Date.parse(inicio) + min * 60_000).toISOString(), cancelada: false, confirmadas: 4, aforo: 8, ...extra,
});

test('la semana empieza en lunes, también si el día es domingo o lunes', () => {
  assert.equal(lunesDe('2026-12-21'), '2026-12-21'); // lunes
  assert.equal(lunesDe('2026-12-27'), '2026-12-21'); // domingo
  assert.equal(lunesDe('2026-12-24'), '2026-12-21');
  assert.equal(lunesDe('2027-01-01'), '2026-12-28', 'cruza de año');
  assert.deepEqual(diasDeSemana('2026-12-28'), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
  ]);
});

test('el día desde la puerta: la de ahora abre una hora antes y deja de serlo al terminar', () => {
  const ahora = Date.parse('2026-12-21T09:30:00Z');
  const p = partirDia([
    clase('tarde', '2026-12-21T17:00:00Z'),
    clase('ya', '2026-12-21T09:00:00Z'),
    clase('pronto', '2026-12-21T10:15:00Z'),
    clase('temprano', '2026-12-21T07:00:00Z'),
    clase('cancelada', '2026-12-21T10:00:00Z', 55, { cancelada: true }),
  ], ahora);
  assert.deepEqual(p.ahora.map((c) => c.id), ['ya', 'pronto']);
  assert.deepEqual(p.despues.map((c) => c.id), ['cancelada', 'tarde'], 'una cancelada no se atiende, pero sigue en su hora');
  assert.deepEqual(p.antes.map((c) => c.id), ['temprano']);
});

test('el resumen no cuenta las canceladas', () => {
  assert.deepEqual(resumenDia([
    clase('a', '2026-12-21T09:00:00Z', 55, { confirmadas: 6, aforo: 8 }),
    clase('b', '2026-12-21T10:00:00Z', 55, { confirmadas: 3, aforo: 10 }),
    clase('c', '2026-12-21T11:00:00Z', 55, { cancelada: true, confirmadas: 5, aforo: 8 }),
  ]), { clases: 2, ocupadas: 9, plazas: 18 });
});

test('en curso: entre el inicio y el fin, nunca cancelada', () => {
  const c = clase('a', '2026-12-21T09:00:00Z');
  assert.equal(enCurso(c, Date.parse('2026-12-21T08:59:00Z')), false);
  assert.equal(enCurso(c, Date.parse('2026-12-21T09:20:00Z')), true);
  assert.equal(enCurso({ ...c, cancelada: true }, Date.parse('2026-12-21T09:20:00Z')), false);
});
