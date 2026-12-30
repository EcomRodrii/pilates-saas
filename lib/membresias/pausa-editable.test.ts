import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Con una pausa abierta no se puede «pausar» ni, a veces, «reanudar»: si editarla dependiera de esos botones, nadie podría
// cambiarla, terminarla ni anularla. Va con el permiso de cobros, como en la ficha del cliente.
test('Contratadas: la pausa abierta se edita con el permiso de cobros, como en la ficha', () => {
  const lee = (ruta: string) => readFileSync(new URL(`../../components/${ruta}`, import.meta.url), 'utf8');
  assert.match(lee('membresias/contratadas.tsx'), /<EstadoPausa [^\n]*puedeEditar=\{puedeMoverDinero\(rol\)\}/);
  assert.match(lee('clientas/ficha-clienta.tsx'), /puedeEditar=\{puedeCobrar\}/);
});
