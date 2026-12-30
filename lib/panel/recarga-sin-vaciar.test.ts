import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const contexto = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
const inicio = contexto.indexOf('function resetDatosPilates(');
const recarga = contexto.slice(inicio, contexto.indexOf('\n  }\n', inicio));

test('la recarga no escribe lo que se pide aparte: llega vacío y ya no se volvería a pedir', () => {
  const aparte = [...contexto.slice(contexto.indexOf('const cargarUnaVez'), contexto.indexOf('const value: StudioContextValue')).matchAll(/\b(set[A-Z]\w+)\(/g)].map((m) => m[1]);
  assert.ok(aparte.length >= 15, `solo se han encontrado ${aparte.length}`);
  // Los avisos de cargado no son datos, y los correos rebotados no vienen en la lectura.
  for (const set of aparte) assert.ok(!recarga.includes(`${set}(`), `${set} no puede estar en la recarga`);
});

test('una lectura que falla o de otra sede no cambia la pantalla, y unos «me gusta» sin leer no se borran', () => {
  const primerCambio = recarga.indexOf('setPlanesTarifa(');
  for (const guarda of ['data.lecturaFallida || !data.studio', 'ahora.studioId !== data.studio.id']) {
    assert.ok(recarga.indexOf(guarda) > 0 && recarga.indexOf(guarda) < primerCambio, guarda);
  }
  assert.match(recarga, /if \(ids\) content\.setLikedPostIds/);
});
