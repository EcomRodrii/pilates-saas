import test from 'node:test';
import assert from 'node:assert/strict';
import { tarjetasEnVista } from './borrador-contenido.ts';
import type { BannerPortal } from '../types';

const tarjeta = (id: string, extra: Partial<BannerPortal> = {}): BannerPortal => ({
  id, studioId: 's', imagenUrl: 'https://fotos.example.com/a.jpg', titulo: id, texto: null, linkTipo: 'interno', linkValor: '/reservar',
  ubicacion: ['home'], activo: true, orden: 0, fechaInicio: null, fechaFin: null, ...extra,
} as BannerPortal);
const HOY = '2026-10-15';

test('la vista previa pinta lo que sale hoy, no las ocultas ni las de otras fechas', () => {
  const v = tarjetasEnVista([tarjeta('a'), tarjeta('b', { activo: false }), tarjeta('c', { fechaInicio: '2026-11-01' })], null, HOY);
  assert.deepEqual(v.map((x) => x.id), ['a']);
});

test('la que se edita se ve aunque esté oculta o fuera de fechas, marcada como que no sale', () => {
  for (const extra of [{ activo: false }, { fechaInicio: '2026-11-01' }]) {
    const [x] = tarjetasEnVista([tarjeta('b', extra)], 'b', HOY);
    assert.equal(x.editando, true);
    assert.equal(x.sale, false);
    assert.equal(x.t?.titulo, 'b');
  }
});

test('la que se edita sin foto se pinta como hueco, no desaparece', () => {
  const [x] = tarjetasEnVista([tarjeta('d', { imagenUrl: '', activo: false })], 'd', HOY);
  assert.equal(x.t, null);
  assert.equal(x.titulo, 'd');
});
