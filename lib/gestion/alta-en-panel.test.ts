import { test } from 'node:test';
import assert from 'node:assert/strict';
import { altaSegun, PUESTA_EN_MARCHA } from './alta-en-panel.ts';
import { pantallaEnMovil } from './direcciones.ts';

const ahora = new Date('2026-12-26T12:00:00Z');
const base = { rol: 'PROPIETARIO', bienvenidaVistaEn: '2026-12-20T10:00:00Z', creadoEn: '2026-12-20T09:00:00Z', ahora };

test('a un estudio nuevo le falta la bienvenida; después, quizá la lista; pasado su mes, nada', () => {
  assert.equal(altaSegun({ ...base, bienvenidaVistaEn: null }), 'bienvenida');
  assert.equal(altaSegun(base), 'sin-saber');
  assert.equal(altaSegun({ ...base, creadoEn: '2026-06-01T09:00:00Z' }), null);
  assert.equal(altaSegun({ ...base, rol: 'RECEPCION', bienvenidaVistaEn: null }), null);
});

test('la puesta en marcha se abre en el panel también en el móvil: Manager no la tiene', () => {
  assert.equal(pantallaEnMovil(PUESTA_EN_MARCHA, new URLSearchParams()), null);
});
