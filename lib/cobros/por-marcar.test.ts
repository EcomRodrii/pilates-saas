import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recibosPorMarcar, seleccionDeRecibos } from './por-marcar.ts';
import { readFileSync } from 'node:fs';

const r = (id: string, estado: string, fechaVencimiento: string | null, socioId = 's1') => ({ id, estado, fechaVencimiento, socioId });

test('marca lo vencido, lo de hoy y lo fallido; nada más', () => {
  const todos = [
    r('ayer', 'PENDIENTE', '2026-12-02'), r('hoy', 'PENDIENTE', '2026-12-03'), r('futuro', 'PENDIENTE', '2026-12-04'),
    r('fallido', 'FALLIDO', '2026-11-01'), r('cobrado', 'COBRADO', '2026-12-01'), r('banco', 'EN_CURSO', '2026-12-01'),
    r('devuelto', 'DEVUELTO', '2026-12-01'), r('otra', 'PENDIENTE', '2026-12-01', 's2'),
  ];
  assert.deepEqual(recibosPorMarcar(todos, 's1', '2026-12-03').map((x) => x.id), ['ayer', 'hoy', 'fallido']);
});

test('al cobrar varios, el recibo que se quita no se marca ni se suma', () => {
  const lista = [{ id: 'cuota', importe: 45 }, { id: 'proporcional', importe: 19.5 }];
  assert.deepEqual(seleccionDeRecibos(lista, new Set()), { ids: ['cuota', 'proporcional'], total: 64.5 });
  assert.deepEqual(seleccionDeRecibos(lista, new Set(['proporcional'])), { ids: ['cuota'], total: 45 });
  assert.deepEqual(seleccionDeRecibos(lista, new Set(['cuota', 'proporcional'])), { ids: [], total: 0 });
  assert.equal(seleccionDeRecibos([{ id: 'a', importe: 0.1 }, { id: 'b', importe: 0.2 }], new Set()).total, 0.3);
});

// Ningún «cobrar varios» puede volver a marcar recibos que no se han visto uno a uno.
test('cada botón de cobrar varios enseña los recibos y manda solo los marcados', () => {
  const leer = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  assert.match(leer('components/clientas/boton-marcar-pagado.tsx'), /recibos=\{suyos\}[\s\S]*cobrar\(metodo, ids, fecha\)/);
  assert.match(leer('components/cobros/ficha-deudora.tsx'), /recibos=\{aCobrar\}[\s\S]*cobrarTodo\(m, ids, fecha\)/);
  const ficha = leer('components/clientas/ficha-clienta.tsx');
  assert.equal(ficha.match(/recibos=\{pendientesDeGolpe\(pendientes\)\}/g)?.length, 2);
  assert.equal(ficha.match(/cobrarTodosPendientes\(id, metodo, ids, fecha\)/g)?.length, 2);
  assert.match(leer('app/(dashboard)/dashboard/page.tsx'), /recibos=\{cobrarTodos\.recibos\}/);
  const lote = leer('components/cobros/dialogo-cobro-en-lote.tsx');
  assert.match(lote, /<ListaRecibosACobrar /);
  assert.match(lote, /marcarCobradoVarios\(aCobrar, metodo/);
  assert.doesNotMatch(lote, /marcarCobradoVarios\(ids,/);
});
