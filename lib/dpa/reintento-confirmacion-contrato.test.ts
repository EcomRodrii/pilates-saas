import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Contrato de la ruta de reintento de la confirmación (ENSAYO TÉCNICO): quién puede llamarla y de dónde sale el estudio.
const fuente = readFileSync(new URL('../../app/api/estudio/dpa/confirmacion/route.ts', import.meta.url), 'utf8');
const codigo = fuente.replace(/\/\/.*$/gm, '');

test('solo propietario, con aal2 y con límite de ritmo; el estudio sale de la sesión, no del cuerpo', () => {
  assert.match(codigo, /verificarSesionStaff/);
  assert.match(codigo, /rol !== 'PROPIETARIO'[\s\S]*403/);
  assert.match(codigo, /aut\?\.nivel !== 'aal2'[\s\S]*SEGUNDO_FACTOR_REQUERIDO/);
  assert.match(codigo, /enforceRateLimit/);
  assert.match(codigo, /studioId:\s*sesion\.studioId/);
  assert.doesNotMatch(codigo, /req\.json|body\./, 'no lee cuerpo: no se puede apuntar a otra aceptación ni estudio');
});

test('no firma ni escribe aceptaciones, y queda auditado con la sesión entera', () => {
  assert.doesNotMatch(codigo, /dpa_aceptaciones|\.insert\(/);
  assert.match(codigo, /registrarAuditoriaServidor\(admin,\s*\{\s*sesion,/);
  assert.match(codigo, /DPA_CONFIRMACION_REINTENTADA/);
});
