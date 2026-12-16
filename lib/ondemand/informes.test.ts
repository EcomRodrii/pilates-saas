import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarInforme, sumarVisionado } from './informes.ts';

test('cuenta lo visto, pero no un salto de la barra ni un rebobinado', () => {
  assert.deepEqual(sumarVisionado({}, 0, 15, '2026-12-10'), { '2026-12-10': 15 });
  assert.deepEqual(sumarVisionado({ '2026-12-10': 15 }, 15, 30, '2026-12-10'), { '2026-12-10': 30 });
  assert.deepEqual(sumarVisionado({}, 0, 900, '2026-12-10'), {});
  assert.deepEqual(sumarVisionado({}, 300, 10, '2026-12-10'), {});
});

test('el informe separa el periodo del anterior y ordena a quien más ve', () => {
  const fila = (socio_id: string, dias: Record<string, number>, extra = {}) =>
    ({ socio_id, video_id: 'v1', visto: false, favorito: false, actualizado_en: '', vistas_por_dia: dias, ...extra });
  const i = armarInforme({
    filas: [fila('a', { '2026-12-10': 600, '2026-11-01': 120 }, { favorito: true, visto: true }), fila('b', { '2026-12-09': 1200 })],
    videos: [{ id: 'v1', titulo: 'Cuello', youtube_id: null }],
    nombres: new Map([['a', 'Ana'], ['b', 'Bea']]), planes: new Map([['b', 'Mensual']]), hoy: '2026-12-10', periodo: 30,
  });
  assert.deepEqual(i.totales, { minutos: 30, reproducciones: 2, clientas: 2, meGusta: 1 });
  assert.equal(i.anterior.minutos, 2);
  assert.equal(i.dias.length, 30);
  assert.deepEqual(i.clientas.map((c) => [c.nombre, c.minutos, c.accede]), [['Bea', 20, 'Mensual'], ['Ana', 10, null]]);
  assert.equal(i.videos[0].terminan, 50);
});
