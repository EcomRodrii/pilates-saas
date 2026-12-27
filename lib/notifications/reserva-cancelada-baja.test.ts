import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REGLAS } from './catalog.ts';
import { EVENTOS } from './eventos.ts';

test('I-026: la cancelación por baja de cuota sale al móvil de la clienta, sin correo y sin avisar al estudio', () => {
  const regla = REGLAS[EVENTOS.RESERVA_CANCELADA_BAJA];
  assert.deepEqual(regla.canales, ['PUSH']);
  assert.equal(regla.audiencia, 'socia-del-evento');
});

test('el resto de cancelaciones sigue solo dentro de la app', () => {
  assert.deepEqual(REGLAS[EVENTOS.RESERVA_CANCELADA].canales, []);
  const fuente = readFileSync(new URL('./emit.ts', import.meta.url), 'utf8');
  assert.match(fuente, /p\.motivo === 'baja_cuota' \? EVENTOS\.RESERVA_CANCELADA_BAJA : EVENTOS\.RESERVA_CANCELADA/);
});
