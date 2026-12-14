import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hechasEn, metaValida, primerHuecoLibre } from './objetivos-reglas.ts';

test('cuenta lo del periodo en curso: semana desde el lunes, mes desde el día 1', () => {
  const dias = ['2026-11-30', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-20'];
  assert.equal(hechasEn('semana', dias, '2026-12-16'), 2);
  assert.equal(hechasEn('mes', dias, '2026-12-16'), 3);
});

test('metas y huecos con tope', () => {
  assert.ok(metaValida('semana', 6) && metaValida('mes', 31));
  assert.ok(!metaValida('semana', 7) && !metaValida('mes', 0) && !metaValida('anio', 1) && !metaValida('mes', 2.5));
  assert.equal(primerHuecoLibre([1, 3]), 2);
  assert.equal(primerHuecoLibre([1, 2, 3]), null);
});
