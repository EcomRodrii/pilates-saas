import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cifraDelPeriodo, diasDelPeriodo, ingresosDeCampanas, periodoDelResumen, plazasLlenadas, reservasPorOrigen,
} from './resumen.ts';

test('el periodo: hoy dentro, y el anterior justo antes y del mismo largo', () => {
  assert.deepEqual(periodoDelResumen('2026-12-22', 7), {
    dias: 7, actual: { desde: '2026-12-16', hasta: '2026-12-22' }, anterior: { desde: '2026-12-09', hasta: '2026-12-15' },
  });
  // Cruza el cambio de hora de octubre y el de año.
  assert.deepEqual(periodoDelResumen('2026-11-10', 30).anterior, { desde: '2026-09-12', hasta: '2026-10-11' });
  assert.equal(periodoDelResumen('2027-01-05', 30).actual.desde, '2026-12-07');
});

test('?dias=: 30 si no viene, y solo los ofrecidos', () => {
  assert.equal(diasDelPeriodo(null), 30);
  assert.equal(diasDelPeriodo('7'), 7);
  for (const malo of ['', '0', '31', '-7', '7.0', '1e1', '30 ', 'NaN']) assert.equal(diasDelPeriodo(malo), null, malo);
});

test('la cifra: cada día en su sitio, los bordes entran y lo de fuera no', () => {
  const p = periodoDelResumen('2026-12-22', 7);
  const c = cifraDelPeriodo(p, [
    { dia: '2026-12-08', valor: 100 }, // antes de todo
    { dia: '2026-12-09', valor: 1 }, { dia: '2026-12-15', valor: 2 }, // bordes del anterior
    { dia: '2026-12-16', valor: 3 }, { dia: '2026-12-22', valor: 1 }, { dia: '2026-12-22', valor: 2 }, // bordes del actual
    { dia: '2026-12-23', valor: 100 }, // mañana
  ]);
  assert.deepEqual(c, { total: 6, anterior: 3, variacion: 100, serie: [3, 0, 0, 0, 0, 0, 3], serieAnterior: [1, 0, 0, 0, 0, 0, 2] });
});

test('la cifra: sin nada antes no hay porcentaje, bajar a cero es −100 % y los céntimos no se tuercen', () => {
  const p = periodoDelResumen('2026-12-22', 7);
  assert.equal(cifraDelPeriodo(p, [{ dia: '2026-12-22', valor: 5 }]).variacion, null);
  assert.equal(cifraDelPeriodo(p, []).variacion, null);
  assert.equal(cifraDelPeriodo(p, [{ dia: '2026-12-10', valor: 5 }]).variacion, -100);
  const c = cifraDelPeriodo(p, [{ dia: '2026-12-22', valor: 0.1 }, { dia: '2026-12-22', valor: 0.2 }]);
  assert.equal(c.total, 0.3);
  assert.equal(c.serie[6], 0.3);
});

test('ingresos de campañas: neto, solo de campañas y solo sus primeros 30 días', () => {
  const clientas = [
    { id: 'a', origen: 'camp-verano', diaAlta: '2026-11-22' },
    { id: 'b', origen: 'web-horario', diaAlta: '2026-11-22' },
    { id: 'c', origen: null, diaAlta: '2026-11-22' },
    { id: 'd', origen: 'camp-verano', diaAlta: null },
  ];
  const r = (socioId: string | null, fechaCobro: string | null, extra = {}) => ({ socioId, estado: 'COBRADO', importe: 50, importeDevuelto: 0, fechaCobro, ...extra });
  assert.deepEqual(ingresosDeCampanas(clientas, [
    r('a', '2026-11-22'), // el día del alta
    r('a', '2026-12-21', { importeDevuelto: 20 }), // el último día que cuenta, con una devolución parcial
    r('a', '2026-12-22'), // el día 30: ya no
    r('a', '2026-11-21'), // antes del alta
    r('a', '2026-12-01', { estado: 'PENDIENTE' }),
    r('a', '2026-12-01', { importeDevuelto: 50 }), // devuelto entero
    r('a', null), r('b', '2026-12-01'), r('c', '2026-12-01'), r('d', '2026-12-01'), r(null, '2026-12-01'),
  ]), [{ dia: '2026-11-22', valor: 50 }, { dia: '2026-12-21', valor: 30 }]);
});

test('reservas por origen: las recomendaciones se juntan sin enseñar el id, y «sin etiqueta» va al final', () => {
  const filas = reservasPorOrigen(
    [null, null, null, '  ', 'camp-verano', 'camp-verano', 'socia-1', 'socia-2', 'socia-2', 'camp-borrada', 'instagram'],
    new Map([['camp-verano', 'Verano']]), new Set(['socia-1', 'socia-2']),
  );
  assert.deepEqual(filas, [
    { tipo: 'recomendacion', nombre: 'Recomendación de un cliente', reservas: 3 },
    { tipo: 'campana', nombre: 'Verano', reservas: 2 },
    { tipo: 'campana', nombre: 'Campaña eliminada', reservas: 1 },
    { tipo: 'etiqueta', nombre: 'Etiqueta «instagram»', reservas: 1 },
    { tipo: 'sin-etiqueta', nombre: 'Sin etiqueta', reservas: 4 },
  ]);
  assert.doesNotMatch(JSON.stringify(filas), /socia-/);
});

test('reservas por origen: el id de una ficha borrada o de otro estudio tampoco sale; una etiqueta parecida, sí', () => {
  const filas = reservasPorOrigen(['soc-1766361600000', 'soc-mjg8k2p1-1-ab3de', 'soc-media-verano'], new Map(), new Set());
  assert.deepEqual(filas.map(f => [f.nombre, f.reservas]), [['Etiqueta sin reconocer', 2], ['Etiqueta «soc-media-verano»', 1]]);
});

test('reservas por origen: dos campañas con el mismo nombre no se mezclan', () => {
  const filas = reservasPorOrigen(['camp-verano', 'camp-verano-2'], new Map([['camp-verano', 'Verano'], ['camp-verano-2', 'Verano']]), new Set());
  assert.deepEqual(filas.map(f => f.reservas), [1, 1]);
});

test('plazas llenadas: esa clase, esa clienta y después de la invitación', () => {
  const inv = (socioId: string, sesionId: string, enviadaEn: string, automatica = false) => ({ socioId, sesionId, enviadaEn, automatica });
  const res = (socioId: string, sesionId: string, creadaEn: string) => ({ socioId, sesionId, creadaEn });
  const llenadas = plazasLlenadas(
    [inv('ana', 's1', '2026-12-10T10:00:00+00:00'), inv('bea', 's1', '2026-12-10T10:00:00+00:00', true), inv('eva', 's1', '2026-12-10T10:00:00+00:00')],
    [
      res('ana', 's1', '2026-12-10T10:00:00.500Z'), // medio segundo después, y con otro formato de fecha
      res('ana', 's1', '2026-12-11T10:00:00Z'), // la misma plaza, no dos
      res('ana', 's2', '2026-12-11T10:00:00Z'), // otra clase
      res('bea', 's1', '2026-12-12T10:00:00Z'),
      res('eva', 's1', '2026-12-09T10:00:00Z'), // ya tenía plaza
      res('sol', 's1', '2026-12-12T10:00:00Z'), // nadie la invitó
    ],
  );
  assert.deepEqual(llenadas.map(x => [x.socioId, x.automatica]), [['ana', false], ['bea', true]]);
});
