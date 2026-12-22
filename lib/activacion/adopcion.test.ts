import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lunesDe, resumirAdopcion, type FilaEstudio } from './adopcion.ts';
import type { SenalesEstudio } from './motor.ts';

const AHORA = '2026-12-14T12:00:00Z';
const s0: SenalesEstudio = {
  hoy: '2026-12-14', ahora: AHORA, creadoEn: '2026-12-01T10:00:00Z', altaNueva: true, datosBasicos: true,
  salas: false, instructoras: false, tipos: false, clasesProgramadas: false, tarifas: false, cobrosOnline: false, clientas: false,
  marcaPersonalizada: false, enlaceCompartido: false, reservasTotal: 0, reservas30d: 0, ultimaAccion: '2026-12-10T10:00:00Z', funcionesUsadas: [],
};
const fila = (id: string, p: Partial<SenalesEstudio>, altaEn = '2026-12-01T10:00:00Z'): FilaEstudio => ({ studioId: id, nombre: id, altaEn, senales: { ...s0, ...p } });
const bases = { salas: true, instructoras: true, tipos: true };

test('lunes de la semana', () => {
  assert.equal(lunesDe('2026-12-14T08:00:00Z'), '2026-12-14');
  assert.equal(lunesDe('2026-12-20T23:00:00Z'), '2026-12-14');
  assert.equal(lunesDe('2026-12-13T10:00:00Z'), '2026-12-07');
});

test('sin estudios: todo a cero o «—», nunca porcentajes inventados', () => {
  const r = resumirAdopcion([], []);
  assert.equal(r.total, 0);
  assert.equal(r.masUsada, null);
  assert.ok(r.funciones.every(f => f.pct === null));
  assert.deepEqual(r.cohortes, []);
});

test('situaciones: sin terminar, sin primera clase, sin reservas, dejaron de usar', () => {
  const r = resumirAdopcion([
    fila('a', {}),
    fila('b', { ...bases }),
    fila('c', { ...bases, clasesProgramadas: true }),
    fila('d', { ...bases, clasesProgramadas: true, reservasTotal: 4, reservas30d: 4, ultimaAccion: '2026-12-13T10:00:00Z' }),
    fila('e', { ...bases, clasesProgramadas: true, reservasTotal: 4, creadoEn: '2026-10-01T10:00:00Z', ultimaAccion: '2026-11-01T10:00:00Z' }),
    fila('f', { ...bases, ultimaAccion: null }),
  ], []);
  assert.equal(r.total, 6);
  assert.equal(r.situaciones.sinTerminarConfiguracion, 3); // a (sin nada), b y f (bases, sin clase)
  assert.equal(r.situaciones.sinPrimeraClase, 2);
  assert.equal(r.situaciones.sinReservas, 1);
  assert.equal(r.situaciones.dejaronDeUsar, 1); // solo e: activada y 43 días sin actuar; a y c llevan 4 días
  assert.equal(r.situaciones.sinDatoDeActividad, 1);
  assert.equal(r.madurez.activado + r.madurez.operativo + r.madurez.avanzado, 2);
});

test('la fricción cuenta dónde se quedan, y los atascados exigen las 24 h', () => {
  const r = resumirAdopcion([
    fila('a', { ultimaAccion: '2026-12-14T11:00:00Z' }), // vuelve hoy: sigue pendiente pero no atascada
    fila('b', { ...bases }),
  ], []);
  assert.equal(r.friccion.find(f => f.tipo === 'sin_bases')?.estudios, 1);
  assert.equal(r.friccion.find(f => f.tipo === 'sin_primera_clase')?.estudios, 1);
  assert.deepEqual(r.atascados.map(a => a.studioId), ['b']);
});

test('funciones: más y menos usada, con porcentaje sobre el total', () => {
  const r = resumirAdopcion([fila('a', { ...bases }), fila('b', { salas: true }), fila('c', {})], []);
  assert.equal(r.funciones.find(f => f.id === 'salas')?.pct, 67);
  assert.equal(r.masUsada, 'Sala creada');
  assert.equal(r.funciones.find(f => f.id === 'marca')?.estudios, 0);
});

test('cohortes por semana de alta, con % hasta clase y reserva', () => {
  const r = resumirAdopcion([
    fila('a', { ...bases, clasesProgramadas: true, reservasTotal: 1 }, '2026-12-02T10:00:00Z'),
    fila('b', {}, '2026-12-03T10:00:00Z'),
    fila('c', {}, '2026-12-10T10:00:00Z'),
  ], []);
  assert.deepEqual(r.cohortes.map(c => [c.semana, c.altas, c.pctClase, c.pctReserva]), [['2026-11-30', 2, 50, 50], ['2026-12-07', 1, 0, 0]]);
});

test('recomendaciones y ayudas: se cuentan estudios, con % de descartadas', () => {
  const r = resumirAdopcion([], [
    { tipo: 'recomendacion_mostrada', clave: 'lista-espera', eventos: 9, estudios: 4, personas: 4 },
    { tipo: 'recomendacion_descartada', clave: 'lista-espera', eventos: 1, estudios: 1, personas: 1 },
    { tipo: 'recomendacion_aplazada', clave: 'lista-espera', eventos: 2, estudios: 2, personas: 2 },
    { tipo: 'recomendacion_descartada', clave: 'otra', eventos: 1, estudios: 1, personas: 1 },
    { tipo: 'ayuda_vista', clave: 'calendario.clase-recurrente', eventos: 5, estudios: 5, personas: 5 },
    { tipo: 'ayuda_cerrada', clave: 'calendario.clase-recurrente', eventos: 3, estudios: 3, personas: 3 },
    { tipo: 'visita', clave: 'x', eventos: 1, estudios: 1, personas: 1 },
  ]);
  assert.deepEqual(r.recomendaciones[0], { clave: 'lista-espera', mostradas: 4, descartadas: 1, aplazadas: 2, pctDescartadas: 25 });
  assert.equal(r.recomendaciones.find(x => x.clave === 'otra')?.pctDescartadas, null); // nunca mostrada: no se sabe
  assert.deepEqual(r.ayudas, [{ clave: 'calendario.clase-recurrente', vistas: 5, cerradas: 3 }]);
});
