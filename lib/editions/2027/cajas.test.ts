import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPITULOS_2027 } from './contenido.ts';
import { CAJAS_2027, CAJAS_PORTADA_2027 } from './cajas.ts';

const novedades = CAPITULOS_2027.flatMap((c) => [...c.lanzamientos, ...c.ademas]);

test('cada novedad tiene su caja, y no sobra ninguna', () => {
  const ids = new Set(novedades.map((n) => n.id));
  for (const n of novedades) assert.ok(CAJAS_2027[n.id], `falta la caja de ${n.id}`);
  for (const id of Object.keys(CAJAS_2027)) assert.ok(ids.has(id), `caja sin novedad: ${id}`);
});

test('cada lanzamiento tiene nombre de producto y un icono por punto', () => {
  for (const n of CAPITULOS_2027.flatMap((c) => c.lanzamientos)) {
    const caja = CAJAS_2027[n.id]!;
    assert.ok(caja.producto, `${n.id} sin producto`);
    assert.equal(caja.puntos?.length ?? 0, n.puntos?.length ?? 0, `${n.id}: iconos y puntos no cuadran`);
  }
});

test('las cajas caben: una o dos líneas cortas', () => {
  for (const [id, c] of Object.entries(CAJAS_2027)) {
    assert.ok(c.etiqueta.length >= 1 && c.etiqueta.length <= 2, id);
    for (const l of c.etiqueta) assert.ok(l.length <= 12, `${id}: «${l}» es demasiado larga para el frente`);
  }
});

test('la portada del disco solo usa cajas que existen', () => {
  for (const id of CAJAS_PORTADA_2027) assert.ok(CAJAS_2027[id], id);
});
