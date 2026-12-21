import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mensajeSolapeEquipo } from './clase-reglas.ts';

test('el choque dice quién chocó, hablando al equipo', () => {
  assert.match(mensajeSolapeEquipo('violates sesiones_instructor_sin_solape'), /Esa instructora ya tiene una clase/);
  assert.match(mensajeSolapeEquipo('violates sesiones_sala_sin_solape'), /sala está ocupada/);
  assert.match(mensajeSolapeEquipo('otra cosa'), /choca con otra clase/);
});

// La ruta usa service-role: la RLS no está debajo, así que la puerta se ata aquí.
const RAIZ = join(import.meta.dirname, '..', '..');
const ruta = readFileSync(join(RAIZ, 'app/api/gestion/clase/route.ts'), 'utf8');

test('/api/gestion/clase: rol del equipo, nunca instructora, y la sede sale de la sesión', () => {
  assert.ok(ruta.includes('verificarSesionStaff('));
  assert.ok(ruta.includes('puedeGestionarCalendario(sesion.rol)'));
  assert.ok(ruta.includes("sesion.rol === 'INSTRUCTOR'"));
  assert.ok(ruta.includes('enforceRateLimit('));
  assert.doesNotMatch(ruta, /body\.studioId|body\.studio_id/, 'la sede no sale del body');
  assert.doesNotMatch(ruta.replace(/\/\/.*$/gm, ''), /^export (?!async function POST)/m, 'solo exporta el método HTTP');
});

test('Manager no usa useStudio() (decisión D4): ni el formulario de clase ni el cliente', () => {
  for (const rel of ['components/manager/HojaClase.tsx', 'lib/gestion/cliente.ts', 'lib/gestion/clase-servidor.ts']) {
    assert.doesNotMatch(readFileSync(join(RAIZ, rel), 'utf8'), /useStudio\(/, rel);
  }
});

test('mover avisa con el mismo envío que el panel', () => {
  assert.ok(ruta.includes('enviarAvisoCambioClase('));
  assert.ok(readFileSync(join(RAIZ, 'app/api/clases/avisar-cambio-clase/route.ts'), 'utf8').includes('enviarAvisoCambioClase('));
});
