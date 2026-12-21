import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventoAsistencia } from './evento-asistencia.ts';
import { construirEvento } from '../analytics-eventos.ts';

const INICIO = '2026-12-21T09:00:00.000Z';
const t = (iso: string) => Date.parse(iso);

test('solo se mide un toque que cambió algo', () => {
  assert.equal(eventoAsistencia({ cambio: false, clase: { inicio: INICIO } }, 'asistio', 'lista', t(INICIO)), null);
  assert.notEqual(eventoAsistencia({ cambio: true, clase: { inicio: INICIO } }, 'asistio', 'lista', t(INICIO)), null);
});

test('minutos desde el inicio: negativo antes de empezar, redondeado, sin «-0»', () => {
  const min = (ahora: string) =>
    eventoAsistencia({ cambio: true, clase: { inicio: INICIO } }, 'asistio', 'qr', t(ahora))?.props.minutos_desde_inicio;
  assert.equal(min('2026-12-21T08:50:00.000Z'), -10);
  assert.equal(min('2026-12-21T09:07:29.000Z'), 7);
  assert.equal(min('2026-12-21T09:07:31.000Z'), 8);
  assert.ok(Object.is(min('2026-12-21T08:59:50.000Z'), 0));
});

test('una hora de clase ilegible no se mide (no manda NaN)', () => {
  assert.equal(eventoAsistencia({ cambio: true, clase: { inicio: 'no-es-fecha' } }, 'deshacer', 'lista', Date.now()), null);
});

test('al construirlo solo viajan acción, vía y minutos: ni la clase ni la reserva', () => {
  const r = { cambio: true, clase: { inicio: INICIO, id: 'ses-1' }, reservaId: 'res-1', estado: 'asistio' };
  const evento = eventoAsistencia(r, 'deshacer', 'lista', t('2026-12-21T09:30:00.000Z'));
  assert.ok(evento);
  assert.deepEqual(construirEvento('studio-x', evento).properties, {
    accion: 'deshacer', via: 'lista', minutos_desde_inicio: 30, studio_id: 'studio-x', $lib: 'tentare-server',
  });
});
