import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoRetirada, creadaPorClaseFija, franjaConVariasActividades } from './plazas-fijas-retirada.ts';
import type { PlazaFija } from './types.ts';

// Datos ficticios. Lunes de marzo de 2027 a las 10:00 (hora del estudio).
const pf: PlazaFija = {
  id: 'pf', studioId: 'st', socioId: 'ana', diaSemana: 1, horaInicio: '10:00:00', salaId: 'sala', tipoClaseId: null,
  spotId: null, vigenciaDesde: '2027-03-01', vigenciaHasta: null, estado: 'ACTIVA', creadaEn: '2027-02-01T00:00:00Z',
};
const clase = (dia: string, tipoClaseId: string, extra: { cancelada?: boolean; hora?: string; salaId?: string } = {}) => ({
  salaId: extra.salaId ?? 'sala', tipoClaseId, cancelada: extra.cancelada ?? false, inicio: `2027-03-${dia}T${extra.hora ?? '09:00'}:00Z`,
});

test('grupo sin tipo con Reformer y Yoga en el mismo hueco: no se pueden atribuir', () => {
  assert.equal(franjaConVariasActividades(pf, [clase('08', 'reformer'), clase('15', 'yoga')]), true);
  assert.equal(franjaConVariasActividades(pf, [clase('08', 'reformer'), clase('15', '')]), true);
});

test('con una sola actividad en su hueco sí; no cuentan las canceladas ni las de otra hora o sala', () => {
  assert.equal(franjaConVariasActividades(pf, [
    clase('08', 'reformer'), clase('15', 'reformer'), clase('22', 'yoga', { cancelada: true }),
    clase('29', 'yoga', { hora: '17:00' }), clase('29', 'yoga', { salaId: 'otra' }),
  ]), false);
});

test('un grupo CON tipo ya se identifica por él', () => {
  assert.equal(franjaConVariasActividades({ ...pf, tipoClaseId: 'reformer' }, [clase('08', 'reformer'), clase('15', 'yoga')]), false);
});

test('el aviso dice cuántas quedan en pie y no aparece si no queda ninguna', () => {
  assert.equal(avisoRetirada({ sinAtribuir: 0 }, 'alumna'), null);
  assert.match(avisoRetirada({ sinAtribuir: 1 }, 'alumna') as string, /^1 reserva de ese horario sigue en pie/);
  assert.match(avisoRetirada({ sinAtribuir: 3 }, 'panel') as string, /^3 reservas de ese horario siguen en pie.*calendario/);
});

test('sin poder leer, la retirada se dice incompleta', () => {
  assert.match(avisoRetirada({ sinComprobar: true }, 'panel') as string, /^Retirada incompleta.*no se ha cancelado ninguna/);
  assert.match(avisoRetirada({ sinComprobar: true }, 'alumna') as string, /No hemos podido comprobar tus reservas/);
});

test('solo la marca del motor acredita que una reserva es de la clase fija', () => {
  assert.equal(creadaPorClaseFija('res-pf-1234'), true);
  assert.equal(creadaPorClaseFija('res-1234'), false);
});
