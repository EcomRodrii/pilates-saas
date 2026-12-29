import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasesParaEscanear, diasDeSemana, estadoClase, lunesDe, partirDia, resumenDia } from './agenda-reglas.ts';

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

test('estado de la clase en sus límites: antes, inicio exacto, fin exacto; cancelada manda', () => {
  const c = clase('a', '2026-12-21T09:00:00Z', 55);
  const en = (iso: string, extra = {}) => estadoClase({ ...c, ...extra }, Date.parse(iso));
  assert.equal(en('2026-12-21T08:59:59Z'), 'proxima');
  assert.equal(en('2026-12-21T09:00:00Z'), 'en-curso');
  assert.equal(en('2026-12-21T09:54:59Z'), 'en-curso');
  assert.equal(en('2026-12-21T09:55:00Z'), 'finalizada');
  for (const hora of ['2026-12-21T08:00:00Z', '2026-12-21T09:20:00Z', '2026-12-21T12:00:00Z']) assert.equal(en(hora, { cancelada: true }), 'cancelada');
});

test('escáner del instructor: una sola clase abierta se abre sin preguntar', () => {
  const ahora = Date.parse('2026-03-02T09:40:00Z');
  const r = clasesParaEscanear([clase('a', '2026-03-02T10:00:00Z'), clase('b', '2026-03-02T18:00:00Z')], ahora);
  assert.equal(r.directa?.id, 'a');
  assert.equal(r.siguiente?.id, 'b');
});

test('escáner del instructor: una clase terminada ya no se ofrece, quede o no otra por delante', () => {
  const dia = [clase('a', '2026-03-02T10:00:00Z'), clase('b', '2026-03-02T18:00:00Z')];
  const tarde = clasesParaEscanear(dia, Date.parse('2026-03-02T17:30:00Z'));
  assert.equal(tarde.directa?.id, 'b');
  assert.deepEqual(tarde.abiertas.map(c => c.id), ['b']);

  const entreMedias = clasesParaEscanear(dia, Date.parse('2026-03-02T14:00:00Z'));
  assert.equal(entreMedias.directa, null);
  assert.equal(entreMedias.siguiente?.id, 'b');

  const sinMas = clasesParaEscanear([dia[0]], Date.parse('2026-03-02T14:00:00Z'));
  assert.equal(sinMas.directa, null);
  assert.deepEqual(sinMas.abiertas, []);
  assert.equal(sinMas.siguiente, null);
});

test('escáner del instructor: con dos a la vez se elige, y sin ninguna abierta se dice la siguiente', () => {
  const dos = clasesParaEscanear([clase('a', '2026-03-02T10:00:00Z'), clase('b', '2026-03-02T10:30:00Z')], Date.parse('2026-03-02T10:00:00Z'));
  assert.equal(dos.directa, null);
  assert.equal(dos.abiertas.length, 2);

  const antes = clasesParaEscanear(
    [clase('x', '2026-03-02T09:00:00Z', 55, { cancelada: true }), clase('a', '2026-03-02T10:00:00Z')],
    Date.parse('2026-03-02T01:00:00Z'),
  );
  assert.equal(antes.directa, null);
  assert.deepEqual(antes.abiertas, []);
  assert.equal(antes.siguiente?.id, 'a');
});
