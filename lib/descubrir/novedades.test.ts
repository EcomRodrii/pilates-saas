// Qué publicaciones le llegan a cada quien en el Feed: miembro, solo seguidor y estudio en pausa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarPostgrest } from '../test/postgrest-en-memoria.ts';

const estudio = (id: string, extra: Record<string, unknown> = {}) => ({
  id, slug: id, nombre: `Estudio ${id}`, pagina_publica_oculta: false, es_demo: false, visible_en_app: true, ...extra,
});
const post = (id: string, studio_id: string, extra: Record<string, unknown> = {}) => ({
  id, studio_id, texto: id, imagen_url: null, creado_en: '2026-12-01T10:00:00Z', tipo: 'POST', audiencia: 'TODAS', visible_fuera: true, ...extra,
});

const pausados = new Set<string>();
montarPostgrest({
  studios: [estudio('abierto'), estudio('oculto', { pagina_publica_oculta: true, visible_en_app: false, es_demo: true }), estudio('dormido')],
  posts_comunidad: [
    post('abierto-fuera', 'abierto'), post('abierto-dentro', 'abierto', { visible_fuera: false }),
    post('abierto-equipo', 'abierto', { audiencia: 'EQUIPO' }),
    post('oculto-fuera', 'oculto'), post('oculto-dentro', 'oculto', { visible_fuera: false }),
    post('dormido-fuera', 'dormido'),
  ],
}, { estudios_en_pausa: () => [...pausados].map((studio_id) => ({ studio_id, en_pausa: true })) });

const TODOS = ['abierto', 'oculto', 'dormido'];
const ve = async (miembroDe: string[]) => {
  const { novedadesDe } = await import('./servidor.ts');
  return (await novedadesDe(TODOS, 20, miembroDe)).map((n) => n.id).sort();
};

test('solo seguidor: lo publicado hacia fuera, y nada de un estudio oculto', async () => {
  assert.deepEqual(await ve([]), ['abierto-fuera', 'dormido-fuera']);
});

test('miembro: todo lo «para todas» de su estudio, también si está oculto de cara a fuera', async () => {
  assert.deepEqual(await ve(['abierto', 'oculto']), ['abierto-dentro', 'abierto-fuera', 'dormido-fuera', 'oculto-dentro', 'oculto-fuera']);
});

test('estudio en pausa: no sale ni para su propia gente', async () => {
  pausados.add('dormido');
  assert.deepEqual(await ve(['dormido']), ['abierto-fuera']);
});
