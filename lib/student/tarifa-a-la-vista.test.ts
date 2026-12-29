import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tarifaALaVista } from './tienda.ts';

test('una tarifa archivada o desactivada no se le enseña al cliente', () => {
  assert.equal(tarifaALaVista({ activo: true, precio: 95 }), true);
  assert.equal(tarifaALaVista({ activo: false, precio: 64 }), false);
  assert.equal(tarifaALaVista({ activo: true, esPrueba: true, precio: 10 }), false);
  assert.equal(tarifaALaVista({ activo: true, precio: 0 }), false);
});

// La hoja de reserva ya no pinta tarifas (sus «Entrena más» se fueron con la «Reserva» única): solo la ficha.
test('la ficha de la clase pinta precios con ese filtro', () => {
  for (const f of ['../../app/portal/[slug]/reservar/[claseId]/page.tsx']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    // Y solo las que sirven para ESA clase: enseñar el precio de una que no la cubre sería un engaño.
    assert.match(s, /filter\(\(p\) => tarifaALaVista\(p\) && planCubreTipoClase\(p, clase\.tipoClaseId\)\)/, f);
    assert.doesNotMatch(s, /filter\(\((\w)\) => \1\.precio > 0\)/, f);
  }
});
