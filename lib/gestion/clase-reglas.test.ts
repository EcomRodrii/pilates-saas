import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mensajeSolapeEquipo, textoTrasCancelar } from './clase-reglas.ts';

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

const base = { reservasCanceladas: 0, porCorreo: 0, sinCorreo: 0, correoFallido: 0, bonosSinDevolver: 0 };

test('cancelar: se dice lo que salió, por canal, sin prometer más', () => {
  assert.deepEqual(textoTrasCancelar(base), { texto: 'Clase cancelada · nadie tenía reserva.', error: false });
  assert.equal(textoTrasCancelar({ ...base, reservasCanceladas: 1, porCorreo: 1 }).texto, 'Clase cancelada · 1 reserva cancelada · avisos: 1 por correo');
  assert.equal(
    textoTrasCancelar({ ...base, reservasCanceladas: 5, porCorreo: 3, sinCorreo: 2 }).texto,
    'Clase cancelada · 5 reservas canceladas · avisos: 3 por correo, 2 sin correo',
  );
  assert.equal(textoTrasCancelar({ ...base, reservasCanceladas: 2 }).texto, 'Clase cancelada · 2 reservas canceladas');
});

test('cancelar: lo que queda por arreglar va primero, en rojo, y aclara que la clase sí está cancelada', () => {
  const a = textoTrasCancelar({ ...base, reservasCanceladas: 3, porCorreo: 1, correoFallido: 2, bonosSinDevolver: 1 });
  assert.equal(a.error, true);
  assert.match(a.texto, /^No hemos podido devolver la sesión al bono de una clienta: revísalo en el panel\. A 2 clientas no les ha llegado el correo: avísalas\. La clase sí está cancelada\.$/);
  const b = textoTrasCancelar({ ...base, reservasCanceladas: 3, bonosSinDevolver: 2 });
  assert.match(b.texto, /^No hemos podido devolver la sesión al bono de 2 clientas/);
  assert.match(textoTrasCancelar({ ...base, reservasCanceladas: 1, correoFallido: 1 }).texto, /^A 1 clienta no le ha llegado el correo: avísala\./);
});

test('/api/gestion/clase: cancelar pasa por el mismo guardián de rol y sede, y por el reclamo atómico del servidor', () => {
  assert.ok(ruta.includes("'cancelar'"));
  assert.ok(ruta.includes('cancelarClaseGestion('));
  assert.ok(ruta.indexOf('puedeGestionarCalendario(sesion.rol)') < ruta.indexOf('cancelarClaseGestion('), 'el rol se comprueba antes de cancelar');
  const servidor = readFileSync(join(RAIZ, 'lib/gestion/clase-servidor.ts'), 'utf8');
  const cuerpo = servidor.slice(servidor.indexOf('export async function cancelarClaseGestion'));
  assert.match(cuerpo, /\.or\('cancelada\.is\.null,cancelada\.eq\.false'\)/, 'reclama la cancelación solo si sigue sin cancelar');
  assert.match(cuerpo, /\.gt\('inicio'/, 'y solo si no ha empezado');
  assert.match(cuerpo, /\.eq\('studio_id', p\.studioId\)/, 'siempre dentro de la sede de la sesión');
  assert.match(cuerpo, /motivo: 'estudio_cancela'/, 'a mano: sin motivo de sistema');
});
