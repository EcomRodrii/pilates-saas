import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardadosDe, siguienteDePrograma } from './atajos.ts';
import type { ColeccionApp, VideoApp } from './catalogo.ts';

const v = (id: string, resto: Partial<VideoApp> = {}): VideoApp => ({
  id, titulo: id, descripcion: null, youtubeId: id, duracionMinutos: null, nivel: null, material: null, zonas: [],
  segundos: 0, visto: false, favorito: false, ...resto,
});
const c = (id: string, videos: VideoApp[]): ColeccionApp => ({ id, tipo: 'COLECCION', titulo: id, descripcion: null, portadaUrl: null, destacada: false, videos });

test('guardados: solo los marcados, sin repetir', () => {
  const fav = v('a', { favorito: true });
  assert.deepEqual(guardadosDe([c('1', [fav, v('b')]), c('2', [fav])]).map((x) => `${x.coleccionId}:${x.video.id}`), ['1:a']);
  assert.deepEqual(guardadosDe([c('1', [v('b')])]), []);
});

test('programa: sigue por la primera sin ver, y nada si está terminado', () => {
  assert.equal(siguienteDePrograma(c('p', [v('1', { visto: true }), v('2'), v('3')]))?.id, '2');
  assert.equal(siguienteDePrograma(c('p', [v('1', { visto: true })])), null);
});
