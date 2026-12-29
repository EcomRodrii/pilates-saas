import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asignableEnPanel, avisoSinAsignables } from './asignable.ts';

test('asignable desde el panel: a la venta o de venta interna; desactivada o archivada, no', () => {
  assert.equal(asignableEnPanel({ activo: true }), true);
  assert.equal(asignableEnPanel({ activo: false, ventaInterna: true }), true);
  assert.equal(asignableEnPanel({ activo: false }), false);
  assert.equal(asignableEnPanel({ activo: false, ventaInterna: true, archivadoEn: '2026-12-01T00:00:00Z' }), false);
  assert.equal(asignableEnPanel({ activo: true, archivadoEn: '2026-12-01T00:00:00Z' }), false);
});

test('sin nada que asignar: dice las dos salidas y no cuenta las archivadas', () => {
  assert.match(avisoSinAsignables([{}, {}, { archivadoEn: '2026-12-01T00:00:00Z' }]).detalle, /Tus 2 tarifas no están a la venta.*Asignable desde el panel/);
  assert.match(avisoSinAsignables([{}]).detalle, /^Tu tarifa no está a la venta/);
  assert.match(avisoSinAsignables([{ archivadoEn: '2026-12-01T00:00:00Z' }]).detalle, /^Crea un bono/);
  // Solo queda un bono combinado con la venta cerrada: no se le pide que lo encienda, que ya lo está.
  const combinado = { tipo: 'BONO', repartoSesiones: [{ id: 'g1' }, { id: 'g2' }] };
  assert.match(avisoSinAsignables([combinado], {}).detalle, /^La venta de bonos combinados está cerrada\. Crea un bono/);
  assert.match(avisoSinAsignables([combinado, {}], {}).detalle, /^Tu tarifa no está a la venta/, 'cuenta solo la que se arregla encendiéndola');
});
