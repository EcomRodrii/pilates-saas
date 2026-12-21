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

test('quien no ve dinero (la gerencia) recibe el aviso sin importe y sabe a quién avisar', async () => {
  const { avisoAlQuitarNoShowParaRol } = await import('./aviso-penalizacion.ts');
  for (const estado of ['RECIBO_CREADO', 'FALLIDA', 'COBRADA']) {
    const aviso = avisoAlQuitarNoShowParaRol({ estado, importe: 12 }, false) ?? '';
    assert.ok(aviso.length > 0, estado);
    assert.doesNotMatch(aviso, /€|\d/, `${estado}: sin importe`);
    assert.match(aviso, /propietaria/);
  }
  assert.equal(avisoAlQuitarNoShowParaRol({ estado: 'DETECTADA', importe: 12 }, false), null);
  assert.equal(avisoAlQuitarNoShowParaRol(null, false), null);
  // Con dinero, el de siempre.
  assert.equal(avisoAlQuitarNoShowParaRol({ estado: 'COBRADA', importe: 12 }, true), avisoAlQuitarNoShow({ estado: 'COBRADA', importe: 12 }));
});
