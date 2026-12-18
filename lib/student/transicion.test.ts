import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pasoEntre } from './transicion.ts';

describe('movimiento entre pantallas de la alumna', () => {
  it('entrar es hacia delante y volver hacia atrás', () => {
    assert.equal(pasoEntre('/app/cuenta', '/app/cuenta/datos'), 'app-adelante');
    assert.equal(pasoEntre('/app/cuenta/datos', '/app/cuenta'), 'app-atras');
    assert.equal(pasoEntre('/portal/a/reservar', '/portal/a/reservar/ses-1'), 'app-adelante');
    assert.equal(pasoEntre('/portal/a/bonos', '/app/cuenta'), 'app-atras');
  });
  it('entre secciones de un estudio va hacia su lado', () => {
    assert.equal(pasoEntre('/portal/a', '/portal/a/reservar'), 'app-adelante');
    assert.equal(pasoEntre('/portal/a/regalo', '/portal/a/comprar'), 'app-atras');
  });
  it('las pestañas de abajo cambian sin moverse', () => {
    assert.equal(pasoEntre('/app/inicio', '/app/cuenta'), 'none');
    assert.equal(pasoEntre('/app/feed', '/app/feed'), 'none');
  });
});
