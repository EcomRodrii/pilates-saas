import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conexionDe, nombreEnClase } from './amigas-reglas.ts';

const AHORA = new Date('2026-12-08T17:00:00Z'); // 18:00 en Madrid

test('conexión: en línea, hoy, ayer y fecha, en hora de Madrid', () => {
  const de = (vistoEn: string) => conexionDe({ vistoEn, oculta: false }, AHORA)?.texto;
  assert.equal(de('2026-12-08T16:57:00Z'), 'En línea');
  assert.equal(de('2026-12-08T08:30:00Z'), 'Última vez hoy a las 09:30');
  // 23:30 UTC del día 6 ya es día 7 en Madrid: «ayer».
  assert.equal(de('2026-12-06T23:30:00Z'), 'Última vez ayer a las 00:30');
  assert.match(de('2026-12-01T10:00:00Z') ?? '', /^Última vez el 1 dic/);
});

test('conexión: oculta o sin datos no enseña nada', () => {
  assert.equal(conexionDe({ vistoEn: AHORA.toISOString(), oculta: true }, AHORA), null);
  assert.equal(conexionDe({ vistoEn: null, oculta: false }, AHORA), null);
  assert.equal(conexionDe(null, AHORA), null);
});

test('quién va: ser amiga no basta sin su interruptor, y un bloqueo tapa todo', () => {
  const base = { nombre: 'Marta', apellidos: 'Ruiz', amiga: true, bloqueada: false, amigasVenMisClases: false, visibleEnClase: false };
  assert.equal(nombreEnClase(base), null);
  assert.deepEqual(nombreEnClase({ ...base, amigasVenMisClases: true }), { nombre: 'Marta Ruiz', amiga: true });
  assert.deepEqual(nombreEnClase({ ...base, visibleEnClase: true }), { nombre: 'Marta', amiga: true });
  assert.deepEqual(nombreEnClase({ ...base, amiga: false, visibleEnClase: true }), { nombre: 'Marta', amiga: false });
  assert.equal(nombreEnClase({ ...base, bloqueada: true, visibleEnClase: true, amigasVenMisClases: true }), null);
});
