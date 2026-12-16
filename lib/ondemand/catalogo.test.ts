import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarCatalogo, type FilaColeccion, type FilaVideo, type FilaDirecto } from './catalogo.ts';
import type { AlumnaParaAcceso } from './acceso.ts';

const col = (id: string, o: Partial<FilaColeccion> = {}): FilaColeccion => ({
  id, tipo: 'COLECCION', titulo: `T-${id}`, descripcion: null, portadaUrl: null, orden: 0, publicada: true, destacada: false, acceso: 'TODAS', planIds: [], ...o,
});
const vid = (id: string, coleccionId: string, o: Partial<FilaVideo> = {}): FilaVideo => ({
  id, coleccionId, titulo: `V-${id}`, descripcion: null, youtubeId: 'dQw4w9WgXcQ', duracionMinutos: 10, nivel: null, material: null, zonas: [], orden: 0, activo: true, ...o,
});
const alumna = (o: Partial<AlumnaParaAcceso> = {}): AlumnaParaAcceso => ({ hoy: '2026-12-09', enPausa: false, suscripciones: [], autorizada: new Set(), ...o });
const AHORA = new Date('2026-12-09T10:00:00Z');
const base = { progreso: [], directos: [], minutosAntes: 10, ahora: AHORA };

test('lo que no le toca no viaja: ni título', () => {
  const r = armarCatalogo({ ...base, colecciones: [col('a'), col('b', { acceso: 'CUOTA' }), col('c', { publicada: false })], videos: [vid('1', 'a'), vid('2', 'b'), vid('3', 'c')], alumna: alumna() });
  assert.deepEqual(r.colecciones.map((c) => c.id), ['a']);
  assert.ok(!JSON.stringify(r).includes('T-b') && !JSON.stringify(r).includes('V-2'));
});

test('con cuota vigente ve la de cuota; en pausa, no', () => {
  const s = [{ planId: 'p', tipoPlan: 'MENSUAL' as const, estado: 'ACTIVA', fechaFin: null, sesionesRestantes: null }];
  const datos = { ...base, colecciones: [col('b', { acceso: 'CUOTA' })], videos: [vid('2', 'b')] };
  assert.equal(armarCatalogo({ ...datos, alumna: alumna({ suscripciones: s }) }).colecciones.length, 1);
  assert.equal(armarCatalogo({ ...datos, alumna: alumna({ suscripciones: s, enPausa: true }) }).colecciones.length, 0);
});

test('vídeos ocultos o sin enlace no salen, y una colección vacía tampoco', () => {
  const r = armarCatalogo({ ...base, colecciones: [col('a'), col('z')], videos: [vid('1', 'a', { activo: false }), vid('2', 'a', { youtubeId: null }), vid('3', 'a')], alumna: alumna() });
  assert.deepEqual(r.colecciones.map((c) => [c.id, c.videos.map((v) => v.id)]), [['a', ['3']]]);
});

test('«seguir viendo»: con segundos, sin terminar y solo de lo que puede ver', () => {
  const r = armarCatalogo({
    ...base, colecciones: [col('a'), col('b', { acceso: 'CUOTA' })], videos: [vid('1', 'a'), vid('2', 'a'), vid('3', 'a'), vid('4', 'b')], alumna: alumna(),
    progreso: [
      { videoId: '1', segundos: 300, visto: false, favorito: false }, { videoId: '2', segundos: 500, visto: true, favorito: false },
      { videoId: '3', segundos: 5, visto: false, favorito: false }, { videoId: '4', segundos: 90, visto: false, favorito: false },
    ],
  });
  assert.deepEqual(r.seguirViendo.map((x) => x.video.id), ['1']);
  assert.equal(r.colecciones[0].videos.find((v) => v.id === '1')!.segundos, 300);
});

const directo = (o: Partial<FilaDirecto> = {}): FilaDirecto => ({
  sesionId: 's1', titulo: 'Reformer', inicio: '2026-12-09T10:05:00Z', fin: '2026-12-09T11:00:00Z', cancelada: false, url: 'https://meet.google.com/abc-defg-hij', estadoReserva: 'CONFIRMADA', ...o,
});

test('el enlace del directo solo sale con plaza y dentro de la ventana', () => {
  const dentro = armarCatalogo({ ...base, colecciones: [], videos: [], alumna: alumna(), directos: [directo()] }).directos[0];
  assert.equal(dentro.estado, 'abierto');
  assert.equal(dentro.entrada?.proveedor, 'meet');
  const sinPlaza = armarCatalogo({ ...base, colecciones: [], videos: [], alumna: alumna(), directos: [directo({ estadoReserva: null })] }).directos[0];
  assert.equal(sinPlaza.entrada, null);
  assert.ok(!JSON.stringify(sinPlaza).includes('meet.google.com'));
  const pronto = armarCatalogo({ ...base, colecciones: [], videos: [], alumna: alumna(), directos: [directo({ inicio: '2026-12-09T12:00:00Z', fin: '2026-12-09T13:00:00Z' })] }).directos[0];
  assert.equal(pronto.estado, 'pronto');
  assert.equal(pronto.entrada, null);
});

test('un directo cancelado o ya terminado no sale; un enlace que no es de YouTube, Meet o Zoom, sin entrada', () => {
  const r = armarCatalogo({
    ...base, colecciones: [], videos: [], alumna: alumna(),
    directos: [directo({ cancelada: true }), directo({ sesionId: 's2', fin: '2026-12-09T09:00:00Z', inicio: '2026-12-09T08:00:00Z' }), directo({ sesionId: 's3', url: 'https://evil.example/x' })],
  });
  assert.deepEqual(r.directos.map((d) => d.sesionId), ['s3']);
  assert.equal(r.directos[0].entrada, null);
});
