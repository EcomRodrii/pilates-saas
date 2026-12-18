import { describe, it, expect } from 'vitest';
import { pasoEntre } from './transicion';

describe('movimiento entre pantallas de la alumna', () => {
  it('entrar es hacia delante y volver hacia atrás', () => {
    expect(pasoEntre('/app/cuenta', '/app/cuenta/datos')).toBe('app-adelante');
    expect(pasoEntre('/app/cuenta/datos', '/app/cuenta')).toBe('app-atras');
    expect(pasoEntre('/portal/a/reservar', '/portal/a/reservar/ses-1')).toBe('app-adelante');
    expect(pasoEntre('/portal/a/bonos', '/app/cuenta')).toBe('app-atras');
  });
  it('entre secciones de un estudio va hacia su lado', () => {
    expect(pasoEntre('/portal/a', '/portal/a/reservar')).toBe('app-adelante');
    expect(pasoEntre('/portal/a/regalo', '/portal/a/comprar')).toBe('app-atras');
  });
  it('las pestañas de abajo cambian sin moverse', () => {
    expect(pasoEntre('/app/inicio', '/app/cuenta')).toBe('none');
    expect(pasoEntre('/app/feed', '/app/feed')).toBe('none');
  });
});
