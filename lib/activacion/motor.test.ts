import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECOMENDACIONES, detectarBloqueo, madurez, memoriaDeAprendido, recomendar, regresiones,
  type ContextoRecomendacion, type SenalesEstudio, type UsoEstudio,
} from './motor.ts';

const AHORA = '2026-12-14T12:00:00Z';
const base: SenalesEstudio = {
  hoy: '2026-12-14', ahora: AHORA, creadoEn: '2026-12-01T10:00:00Z', altaNueva: true,
  datosBasicos: true, salas: false, instructoras: false, tipos: false, clasesProgramadas: false, tarifas: false,
  cobrosOnline: false, clientas: false, marcaPersonalizada: false, enlaceCompartido: false,
  reservasTotal: 0, reservas30d: 0, ultimaAccion: '2026-12-10T10:00:00Z', funcionesUsadas: [],
};
const listo = { ...base, salas: true, instructoras: true, tipos: true, clasesProgramadas: true };
const uso: UsoEstudio = {
  clasesLlenasSinEspera: 0, cancelacionesTardias30d: 0, politicaCancelacionPuesta: true, instructoras: 1,
  sustitucionesAutomaticas: true, cobrosManuales30d: 0, cobrosAutomaticosActivos: true, clasesSinImagen: 0,
};
const todo: ContextoRecomendacion = { disponible: new Set(RECOMENDACIONES.map(r => r.requiere)), rol: 'PROPIETARIO' };

test('madurez: de registrado a avanzado por conducta, no por tiempo', () => {
  assert.equal(madurez(base).madurez, 'registrado');
  assert.equal(madurez({ ...base, salas: true }).madurez, 'en_configuracion');
  assert.equal(madurez(listo).madurez, 'preparado');
  const act = { ...listo, reservasTotal: 1, reservas30d: 1, ultimaAccion: '2026-12-13T10:00:00Z' };
  assert.equal(madurez(act).madurez, 'activado');
  const op = { ...act, reservasTotal: 40, reservas30d: 12 };
  assert.equal(madurez(op).madurez, 'operativo');
  assert.equal(madurez({ ...op, funcionesUsadas: ['a', 'b', 'c'] }).madurez, 'avanzado');
});

test('completar la guía NO es estar activado: sin reserva real no pasa de preparado', () => {
  assert.equal(madurez({ ...listo, tarifas: true, clientas: true, marcaPersonalizada: true, cobrosOnline: true }).madurez, 'preparado');
});

test('riesgo: sin dato de actividad es null (no se sabe), no «sin riesgo»', () => {
  assert.equal(madurez({ ...base, ultimaAccion: null }).riesgo, null);
  assert.equal(madurez({ ...base, ultimaAccion: '2026-12-01T10:00:00Z' }).riesgo, true);
  assert.equal(madurez({ ...base, ultimaAccion: '2026-12-13T10:00:00Z' }).riesgo, false);
});

test('bloqueo: hace falta tarea pendiente Y 24 h sin acción real', () => {
  assert.equal(detectarBloqueo({ ...base, ultimaAccion: '2026-12-14T00:00:00Z' }), null); // 12 h
  assert.equal(detectarBloqueo({ ...base, ultimaAccion: null }), null); // no se sabe
  assert.equal(detectarBloqueo(base)?.tipo, 'sin_bases');
  assert.equal(detectarBloqueo({ ...listo, clasesProgramadas: false })?.tipo, 'sin_primera_clase');
  assert.equal(detectarBloqueo(listo)?.tipo, 'app_sin_publicar');
  assert.equal(detectarBloqueo({ ...listo, enlaceCompartido: true })?.tipo, 'sin_reservas');
});

test('bloqueo: no se señala a estudios antiguos, operativos ni con reservas sin nada pendiente', () => {
  assert.equal(detectarBloqueo({ ...base, altaNueva: false }), null);
  const op = { ...listo, reservasTotal: 40, reservas30d: 12, ultimaAccion: '2026-12-13T00:00:00Z' };
  assert.equal(detectarBloqueo({ ...op, ultimaAccion: '2026-12-12T00:00:00Z' }), null);
  assert.equal(detectarBloqueo({ ...listo, enlaceCompartido: true, reservasTotal: 3, reservas30d: 3 }), null);
  assert.equal(detectarBloqueo({ ...listo, enlaceCompartido: true, reservasTotal: null }), null);
});

test('regresiones: lo hecho antes y roto hoy se avisa; lo desconocido no', () => {
  assert.deepEqual(regresiones(new Set(['salas', 'tipos']), { salas: false, tipos: true, marca: false }), ['salas']);
  assert.deepEqual(regresiones(new Set(['salas']), {}), []);
});

test('recomendaciones: solo si aplican, según rol, plan y publicación', () => {
  const s = { ...listo, reservasTotal: 5, marcaPersonalizada: true, enlaceCompartido: true };
  assert.deepEqual(recomendar(s, uso, todo, []), []);
  const llenas = { ...uso, clasesLlenasSinEspera: 3 };
  assert.equal(recomendar(s, llenas, todo, [])[0]?.id, 'lista-espera');
  assert.deepEqual(recomendar(s, llenas, { ...todo, rol: 'RECEPCION' }, []), []);
  assert.deepEqual(recomendar(s, llenas, { ...todo, disponible: new Set() }, []), []);
  assert.deepEqual(recomendar(s, llenas, { ...todo, noPublicadas: new Set(['lista_espera']) }, []), []);
  assert.deepEqual(recomendar(s, { ...llenas, clasesLlenasSinEspera: null }, todo, []), []); // null: no se dispara
});

test('recomendaciones: descartar enfría, aplazar espera, y hecha desaparece', () => {
  const s = { ...listo, reservasTotal: 5, marcaPersonalizada: true, enlaceCompartido: true };
  const llenas = { ...uso, clasesLlenasSinEspera: 3 };
  assert.equal(recomendar(s, llenas, todo, [{ id: 'lista-espera', descartadaEn: '2026-12-05' }]).length, 0); // 14 d
  assert.equal(recomendar(s, llenas, todo, [{ id: 'lista-espera', descartadaEn: '2026-11-20' }]).length, 1);
  assert.equal(recomendar(s, llenas, todo, [{ id: 'lista-espera', hasta: '2026-12-14' }]).length, 0);
  assert.equal(recomendar(s, llenas, todo, [{ id: 'lista-espera', hasta: '2026-12-13' }]).length, 1);
  assert.equal(recomendar({ ...s, funcionesUsadas: ['lista_espera'] }, llenas, todo, []).length, 0);
});

test('recomendaciones: por prioridad y con tope', () => {
  const s = { ...listo, reservasTotal: 5, marcaPersonalizada: true, enlaceCompartido: false };
  const u = { ...uso, clasesLlenasSinEspera: 3, clasesSinImagen: 2 };
  assert.deepEqual(recomendar(s, u, todo, [], 3).map(r => r.id), ['lista-espera', 'compartir-enlace', 'imagenes-clases'].sort((a, b) =>
    RECOMENDACIONES.find(r => r.id === a)!.prioridad - RECOMENDACIONES.find(r => r.id === b)!.prioridad));
  assert.equal(recomendar(s, u, todo, [], 1).length, 1);
});

test('cada recomendación es completa y sus textos caben', () => {
  const ids = new Set<string>();
  for (const r of RECOMENDACIONES) {
    assert.ok(!ids.has(r.id)); ids.add(r.id);
    assert.ok(r.titulo.length <= 45 && r.beneficio.length <= 130 && r.accion.href.startsWith('/'), r.id);
    assert.ok(r.enfriamientoDias >= 7, r.id);
  }
});

test('sinInactividad: la tarea sigue pendiente aunque la persona haya vuelto hoy', () => {
  const reciente = { ...base, ultimaAccion: '2026-12-14T11:00:00Z' };
  assert.equal(detectarBloqueo(reciente), null);
  assert.equal(detectarBloqueo(reciente, { sinInactividad: true })?.tipo, 'sin_bases');
  assert.equal(detectarBloqueo({ ...base, ultimaAccion: null }, { sinInactividad: true }), null);
});

test('memoria: descartada enfría, aplazada espera, hecha desaparece y lo visto no cuenta', () => {
  const mem = memoriaDeAprendido([
    { clave: 'a', estado: 'descartada', hasta: null, actualizadoEn: '2026-12-05T10:00:00Z' },
    { clave: 'b', estado: 'aplazada', hasta: '2026-12-20' },
    { clave: 'c', estado: 'hecha', hasta: null, actualizadoEn: '2026-12-01T10:00:00Z' },
    { clave: 'd', estado: 'vista', hasta: null },
  ]);
  assert.deepEqual(mem, [{ id: 'a', descartadaEn: '2026-12-05' }, { id: 'b', hasta: '2026-12-20' }, { id: 'c', hechaEn: '2026-12-01' }]);
});
