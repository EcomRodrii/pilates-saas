import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FONDO_VISTA_MOVIL, fondoVistaMovil } from './fondo-vista-movil.ts';

test('con el color del estudio, el panel de la vista previa sale en SU color, no en el azul y magenta de Tentare', () => {
  const f = fondoVistaMovil('#5a5a3c');
  assert.match(String(f.backgroundImage), /#5a5a3c/);
  assert.doesNotMatch(String(f.backgroundImage), /t-blue|t-magenta/);
});

test('sin color válido, el panel de siempre', () => {
  for (const c of [undefined, null, '', 'azul', '#12', 'var(--x)', '#5a5a3czz']) {
    assert.equal(fondoVistaMovil(c), FONDO_VISTA_MOVIL, String(c));
  }
});
