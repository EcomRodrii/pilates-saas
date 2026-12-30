import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esPilotoPanelMovil, esPilotoMetodoDePago } from './pilotos.ts';

test('el piloto está encendido en un estudio y apagado en los demás', () => {
  assert.equal(esPilotoMetodoDePago('studio-1'), true);
  for (const otro of ['studio-2', 'studio-10', 'studio-test', '', null, undefined]) assert.equal(esPilotoMetodoDePago(otro), false);
});

test('el panel del teléfono está abierto a cualquier estudio, y apagado sin estudio', () => {
  for (const estudio of ['studio-1', 'studio-2', 'studio-test']) assert.equal(esPilotoPanelMovil(estudio), true);
  for (const nada of ['', null, undefined]) assert.equal(esPilotoPanelMovil(nada), false);
});
