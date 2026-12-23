import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proyectarPlazasFijas } from './mapeo.ts';

const proyectar = (tiposClaseIds: string[]) => proyectarPlazasFijas({
  socia: {
    plazasFijas: [{ id: 'pf', diaSemana: 4, horaInicio: '10:00:00', salaId: 'sala', tipoClaseId: 'reformer', vigenciaDesde: '2026-01-01', vigenciaHasta: null, estado: 'ACTIVA' }],
    suscripciones: [{ planId: 'cuota', estado: 'ACTIVA', fechaFin: null }],
  },
  planesTarifa: [{ id: 'cuota', tipo: 'MENSUAL', tiposClaseIds }],
} as unknown as Parameters<typeof proyectarPlazasFijas>[0], '2026-08-12')[0];

test('una cuota de otra actividad no reserva esta clase fija', () => {
  assert.equal(proyectar(['yoga']).sinCuota, true);
  assert.equal(proyectar(['reformer']).sinCuota, false);
});
