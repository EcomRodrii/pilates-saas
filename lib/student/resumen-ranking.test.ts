import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mesAnterior, resumenDe } from './resumen-mensual.ts';
import { clasificar, puedeSerMayor, semanasDe } from './ranking.ts';

test('el resumen solo cuenta el mes pedido', () => {
  const r = resumenDe([
    { dia: '2026-11-02', clase: 'Reformer' }, { dia: '2026-11-09', clase: 'Reformer' }, { dia: '2026-11-10', clase: 'Mat' }, { dia: '2026-12-01', clase: 'Mat' },
  ], '2026-11');
  assert.deepEqual(r, { mes: '2026-11', total: 3, semanas: 2, claseFavorita: 'Reformer', diaFavorito: 'lunes', xp: 30 });
  assert.equal(mesAnterior('2027-01-05'), '2026-12');
  assert.equal(resumenDe([], '2026-11').claseFavorita, null);
});

test('ir más veces la misma semana no suma en el ranking', () => {
  assert.equal(semanasDe(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-09', '2026-11-30'], '2026-12'), 2);
});

test('empates compartidos; sin semanas solo sale una misma', () => {
  const t = clasificar([{ id: 'a', semanas: 2 }, { id: 'b', semanas: 2 }, { id: 'c', semanas: 1 }, { id: 'd', semanas: 0 }, { id: 'yo', semanas: 0 }], 'yo');
  assert.deepEqual(t.map((f) => [f.id, f.puesto]), [['a', 1], ['b', 1], ['c', 3], ['yo', 4]]);
});

test('una menor no se apunta aunque diga que es mayor', () => {
  assert.equal(puedeSerMayor('2009-01-01', '2026-12-14'), false);
  assert.equal(puedeSerMayor('2008-12-14', '2026-12-14'), true);
  assert.equal(puedeSerMayor(null, '2026-12-14'), true);
});

test('el ranking exige apuntarse, mayoría de edad, mínimo y el interruptor social del estudio', () => {
  const ruta = readFileSync(new URL('../../app/api/public/ranking/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /amigasActivas\(admin, studioId, socioId\)/);
  assert.match(ruta, /body\.mayor !== true \|\| !puedeSerMayor/);
  assert.match(ruta, /if \(!apuntada\) return/);
  assert.match(ruta, /participantes\.length < MINIMO_PARTICIPANTES/);
  assert.match(ruta, /puedeSerMayor\(p\.fecha_nacimiento, hoy\)/);
  assert.match(ruta, /bloqueadas\.has\(p\.id\)/);
});
