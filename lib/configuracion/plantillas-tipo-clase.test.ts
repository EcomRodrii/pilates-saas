import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyClaseForm } from './tipo-clase-form.ts';
import {
  PALETA_CLASES, PLANTILLAS_TIPO_CLASE, aplicarPlantilla, esColorHex, usosDeColor,
} from './plantillas-tipo-clase.ts';

test('la paleta son colores válidos y sin repetir', () => {
  assert.ok(PALETA_CLASES.every(esColorHex));
  assert.equal(new Set(PALETA_CLASES.map(c => c.toLowerCase())).size, PALETA_CLASES.length);
});

test('cada plantilla tiene nombre, una duración que el formulario acepta y un color de la paleta', () => {
  const ids = new Set<string>();
  for (const p of PLANTILLAS_TIPO_CLASE) {
    assert.ok(p.nombre.trim().length > 0);
    assert.ok(Number.isInteger(p.duracionMinutos) && p.duracionMinutos >= 5);
    assert.ok((PALETA_CLASES as readonly string[]).includes(p.color), p.id);
    assert.ok(!ids.has(p.id), `id repetido: ${p.id}`);
    ids.add(p.id);
  }
});

test('aplicar una plantilla cambia lo básico y no toca las reglas del estudio ni las plazas', () => {
  const base = {
    ...emptyClaseForm('#C9CED6'),
    aforoPorDefecto: '6', reservaExigirPlan: 'no' as const, ventanaCancelacionHoras: '24', descripcion: 'Mi texto', esOnline: true,
  };
  const r = aplicarPlantilla(base, PLANTILLAS_TIPO_CLASE[0]);
  assert.equal(r.nombre, 'Reformer');
  assert.equal(r.duracionMinutos, '50');
  assert.equal(r.color, PLANTILLAS_TIPO_CLASE[0].color);
  assert.deepEqual({ ...r, nombre: '', duracionMinutos: '', nivel: 'TODOS', color: '' }, { ...base, nombre: '', duracionMinutos: '', nivel: 'TODOS', color: '' });
});

test('contar el uso de un color no distingue mayúsculas ni espacios', () => {
  assert.equal(usosDeColor('#f7a6c4', ['#F7A6C4', ' #f7a6c4 ', '#7FB2E5']), 2);
  assert.equal(usosDeColor('#000000', []), 0);
});

test('solo vale un color hexadecimal completo', () => {
  assert.ok(esColorHex('#aabbcc') && esColorHex(' #AABBCC '));
  assert.ok(!esColorHex('#abc') && !esColorHex('rojo') && !esColorHex('#gggggg'));
});
