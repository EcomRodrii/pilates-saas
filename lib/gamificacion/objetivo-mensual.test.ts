import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objetivoMensualAlcanzado } from '../engines/streak-engine.ts';
import type { Reserva, Sesion } from '../types.ts';

// El objetivo mensual paga créditos: solo cuenta la asistencia confirmada (decisión del fundador, 14-dic-2026).
const ahora = new Date('2026-12-14T12:00:00+01:00');
const sesiones = [1, 2].map((n) => ({ id: `s${n}`, inicio: `2026-12-0${n}T10:00:00+01:00` })) as Sesion[];
const reservas = (...estados: string[]) => estados.map((estado, i) => ({ id: `r${i}`, sesionId: `s${i + 1}`, estado })) as Reserva[];

test('una reserva pasada sin confirmar no cuenta para el objetivo', () => {
  assert.equal(objetivoMensualAlcanzado(reservas('ASISTIDA', 'CONFIRMADA'), sesiones, 2, ahora), false);
  assert.equal(objetivoMensualAlcanzado(reservas('ASISTIDA', 'ASISTIDA'), sesiones, 2, ahora), true);
});
