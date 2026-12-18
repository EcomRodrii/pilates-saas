// La baja con preaviso cambia cobros futuros: confirmar y revocar exigen el mismo permiso que la RLS de `suscripciones`
// (puedeMoverDinero: propietaria y recepción), no solo gestionar clientas (que admite manager). Contrato sobre el código de la ruta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { puedeMoverDinero, puedeGestionarClientas } from '../permisos-reglas.ts';

const ruta = readFileSync(new URL('../../app/api/suscripciones/baja-preaviso/route.ts', import.meta.url), 'utf8');

test('la ruta exige puedeMoverDinero salvo para previsualizar', () => {
  assert.match(ruta, /accion !== 'previsualizar' && !puedeMoverDinero\(sesion\.rol\)/);
  assert.ok(ruta.indexOf('puedeMoverDinero(sesion.rol)') < ruta.indexOf('requireSupabaseAdmin()'), 'el permiso se comprueba antes de tocar la base');
});

test('el manager gestiona clientas pero no mueve dinero (por eso no puede confirmar ni revocar)', () => {
  assert.equal(puedeGestionarClientas('MANAGER'), true);
  assert.equal(puedeMoverDinero('MANAGER'), false);
  assert.equal(puedeMoverDinero('PROPIETARIO'), true);
  assert.equal(puedeMoverDinero('RECEPCION'), true);
});
