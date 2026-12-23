import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cambiosPorAccion, estadoEmbudo, faseInvitacion, type AccionInvitacion, type FilaInvitacion,
} from './invitacion-resena.ts';

const dia = (n: number) => new Date(Date.UTC(2027, 0, 1, 10) + n * 86_400_000);
const nueva = (): FilaInvitacion => ({
  elegible_en: dia(0).toISOString(), mostrada_en: null, recordatorio_en: null, pospuesta_en: null,
  baja_en: null, clic_en: null, clic_plataforma: null, clic_origen: null,
});
/** Aplica acciones en días concretos, como lo hace el servidor. */
function historia(...pasos: [number, AccionInvitacion][]): FilaInvitacion {
  let f = nueva();
  for (const [n, accion] of pasos) {
    f = { ...f, ...cambiosPorAccion(f, accion, dia(n), accion === 'abrir' ? { plataforma: 'g2', origen: 'invitacion' } : undefined) };
  }
  return f;
}

test('volver a entrar no la repite ni la cuenta otra vez', () => {
  const f = historia([0, 'mostrada']);
  assert.equal(faseInvitacion(f, dia(3)), 'INVITACION');
  assert.equal(cambiosPorAccion(f, 'mostrada', dia(3)), null);
});

test('ignorada: una semana a la vista, un recordatorio al mes, otra semana y nunca más', () => {
  const f = historia([0, 'mostrada']);
  assert.equal(faseInvitacion(f, dia(7)), null);
  assert.equal(estadoEmbudo(f, dia(10)), 'ESPERA_RECORDATORIO');
  assert.equal(faseInvitacion(f, dia(29)), null);
  assert.equal(faseInvitacion(f, dia(30)), 'RECORDATORIO');
  const g = historia([0, 'mostrada'], [30, 'mostrada']);
  assert.equal(faseInvitacion(g, dia(36)), 'RECORDATORIO');
  for (const n of [37, 60, 400, 4000]) assert.equal(faseInvitacion(g, dia(n)), null, `día ${n}`);
  assert.equal(estadoEmbudo(g, dia(60)), 'IGNORADA');
});

test('«Ahora no» la quita al momento, deja un recordatorio y a la segunda se acaba', () => {
  const f = historia([0, 'mostrada'], [2, 'ahora-no']);
  assert.equal(faseInvitacion(f, dia(2)), null);
  assert.equal(faseInvitacion(f, dia(31)), null);
  assert.equal(faseInvitacion(f, dia(32)), 'RECORDATORIO');
  const g = historia([0, 'mostrada'], [2, 'ahora-no'], [32, 'mostrada'], [32, 'ahora-no']);
  for (const n of [32, 62, 1000]) assert.equal(faseInvitacion(g, dia(n)), null);
  assert.equal(estadoEmbudo(g, dia(40)), 'RECHAZADA');
});

test('«No volver a preguntar» y abrir un sitio son para siempre', () => {
  for (const [accion, estado] of [['no-volver', 'BAJA'], ['abrir', 'CLIC']] as const) {
    const f = historia([0, 'mostrada'], [1, accion]);
    for (const n of [1, 31, 1000]) assert.equal(faseInvitacion(f, dia(n)), null, `${accion} día ${n}`);
    assert.equal(estadoEmbudo(f, dia(31)), estado);
    assert.equal(cambiosPorAccion(f, 'mostrada', dia(31)), null);
  }
});

test('un segundo sitio no cambia el primero: a cada persona se le cuenta uno', () => {
  const f = historia([0, 'mostrada'], [1, 'abrir']);
  assert.equal(cambiosPorAccion(f, 'abrir', dia(1), { plataforma: 'capterra', origen: 'invitacion' }), null);
});

test('responder cuenta como vista aunque se perdiera ese aviso', () => {
  assert.ok(historia([0, 'ahora-no']).mostrada_en);
  assert.ok(historia([0, 'abrir']).mostrada_en);
});

test('abrir desde la Ayuda evita la invitación, pero no la cuenta como mostrada', () => {
  const f = { ...nueva(), ...cambiosPorAccion(nueva(), 'abrir', dia(0), { plataforma: 'getapp', origen: 'ayuda' }) };
  assert.equal(f.mostrada_en, null);
  assert.equal(faseInvitacion(f, dia(1)), null);
});

test('sin cumplir los mínimos no se enseña', () => {
  assert.equal(faseInvitacion({ ...nueva(), elegible_en: null }, dia(5)), null);
});
