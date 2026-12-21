import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoAlQuitarNoShow } from './aviso-penalizacion.ts';

test('sin penalización, anulada o ya devuelta: no hay nada que avisar', () => {
  assert.equal(avisoAlQuitarNoShow(null), null);
  assert.equal(avisoAlQuitarNoShow(undefined), null);
  for (const estado of ['DETECTADA', 'PENDIENTE_APROBACION', 'OMITIDA_REVERTIDA', 'OMITIDA_FRANQUICIA', 'REEMBOLSADA']) {
    assert.equal(avisoAlQuitarNoShow({ estado, importe: 10 }), null, estado);
  }
});

test('con dinero en juego dice qué queda y dónde se resuelve, sin prometer que se anula solo', () => {
  const recibo = avisoAlQuitarNoShow({ estado: 'RECIBO_CREADO', importe: 7.5 });
  assert.match(recibo ?? '', /7,50\s€/);
  assert.match(recibo ?? '', /recibo pendiente/);
  assert.match(recibo ?? '', /Cobros/);
  assert.match(avisoAlQuitarNoShow({ estado: 'FALLIDA', importe: 7.5 }) ?? '', /falló/);
  const cobrada = avisoAlQuitarNoShow({ estado: 'COBRADA', importe: 10 });
  assert.match(cobrada ?? '', /ya está cobrada/);
  assert.match(cobrada ?? '', /devuélvela desde Cobros/);
});

test('un importe que no es número no rompe el texto', () => {
  assert.match(avisoAlQuitarNoShow({ estado: 'COBRADA', importe: Number.NaN }) ?? '', /su importe/);
});
