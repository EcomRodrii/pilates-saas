import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearContadorDePersona, sinPermiso } from './cambio-de-persona.ts';
import { MemoriaVistas } from './memoria-vistas.ts';

test('cambiar, salir y volver a entrar cuentan; renovar el token no', () => {
  let persona: string | null = 'ada';
  const c = crearContadorDePersona(() => persona);
  assert.equal(c.revisar(), false);
  for (const [siguiente, epoca] of [['bea', 1], [null, 2], ['ada', 3]] as const) {
    persona = siguiente;
    assert.equal(c.revisar(), true);
    assert.equal(c.epoca(), epoca);
  }
});

test('401 y 403 vacían; un fallo de red o del servidor, no', () => {
  assert.deepEqual([401, 403, 500, 404, undefined].map(sinPermiso), [true, true, false, false, false]);
});

test('olvidar una vista solo borra la de esa persona', () => {
  const m = new MemoriaVistas();
  m.guardar('cliente:x:y', 'ada', 'ada', 1);
  m.guardar('cliente:x:y', 'bea', 'bea', 2);
  m.olvidar('cliente:x:y', 'ada');
  assert.equal(m.leer('cliente:x:y', 'ada'), undefined);
  assert.equal(m.leer('cliente:x:y', 'bea'), 2);
});
