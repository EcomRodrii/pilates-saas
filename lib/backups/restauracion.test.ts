import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  comprobarSedeRestauracion, MENSAJE_SEDE_RESTAURACION_DISTINTA,
} from './restauracion.ts';

// Punto 8 de la cabecera de `restauracion.ts`: la sede que el cliente cree activa se compara en el
// servidor con la de la sesión. Aquí se prueba la función y el ORDEN de las comprobaciones en la
// ruta; no se ejercita por HTTP porque la ruta responde 423 mientras `RESTAURACION_DISPONIBLE` sea false.

test('sede: la misma sede de la sesión pasa', () => {
  assert.deepEqual(comprobarSedeRestauracion('studio-a', 'studio-a'), { ok: true });
});

test('sede: una sede distinta es 409 y no filtra ningún id', () => {
  const r = comprobarSedeRestauracion('studio-a', 'studio-b');
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 409);
    assert.equal(r.error, MENSAJE_SEDE_RESTAURACION_DISTINTA);
    assert.ok(!r.error.includes('studio-a') && !r.error.includes('studio-b'), 'el mensaje no nombra sedes');
  }
});

test('sede: la comparación es exacta (mayúsculas y espacios cuentan)', () => {
  for (const cliente of ['STUDIO-A', 'Studio-a', ' studio-a', 'studio-a ', 'studio-a\n']) {
    const r = comprobarSedeRestauracion('studio-a', cliente);
    assert.equal(r.ok, false, JSON.stringify(cliente));
    if (!r.ok) assert.equal(r.status, 409, JSON.stringify(cliente));
  }
});

test('sede: sin sedeId válido es 400 (no se asume la de la sesión)', () => {
  for (const cliente of [undefined, null, '', '   ', 0, 1, true, {}, [], ['studio-a']]) {
    const r = comprobarSedeRestauracion('studio-a', cliente);
    assert.equal(r.ok, false, JSON.stringify(cliente));
    if (!r.ok) assert.equal(r.status, 400, JSON.stringify(cliente));
  }
});

test('sede: una sesión sin sede nunca coincide, ni con un cliente que mande vacío o lo mismo', () => {
  for (const sesion of ['', undefined as unknown as string, null as unknown as string]) {
    const r = comprobarSedeRestauracion(sesion, 'studio-a');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 409);
  }
});

// Guardián estático: el orden de la ruta es lo que hace el fallo seguro. Si alguien mueve la
// comprobación detrás de la lectura de la copia o de `restaurarSnapshot`, esto avisa.
test('ruta: la sede se comprueba antes de leer la copia y de restaurar, y después del 423', () => {
  const ruta = readFileSync(new URL('../../app/api/backups/restore/route.ts', import.meta.url), 'utf8');
  const en = (trozo: string) => {
    const i = ruta.indexOf(trozo);
    assert.ok(i >= 0, `no encuentro «${trozo}» en la ruta`);
    return i;
  };
  const candado = en('RESTAURACION_DISPONIBLE)');
  const cuerpo = en('req.json()');
  const sede = en('comprobarSedeRestauracion(sesion.studioId, body?.sedeId)');
  const lecturaCopia = en(".from('backups')");
  const cargar = en('cargarSnapshot(backup');
  const restaurar = en('restaurarSnapshot(admin');
  assert.ok(candado < cuerpo && cuerpo < sede && sede < lecturaCopia && lecturaCopia < cargar && cargar < restaurar,
    'orden esperado: 423 → cuerpo → sede → leer copia → cargar → restaurar');
  assert.match(ruta, /req\.json\(\)\.catch\(\(\) => null\)/, 'un cuerpo ilegible no acaba en 500');
  assert.match(ruta, /status: sede\.status/, 'la respuesta usa el estado de la comprobación (400/409)');
  assert.equal((ruta.match(/restaurarSnapshot\(/g) ?? []).length, 1, 'solo una llamada a restaurarSnapshot');
});
