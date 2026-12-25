import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quienCubre, textoCubrir } from './cubrir-reglas.ts';

const RANKING = [{ instructor_id: 'n', nombre: 'Noa', motivos: ['Da Mat'] }, { instructor_id: 'j', nombre: 'Julia' }, { instructor_id: 'x' }];
const contacto = (instructor_id: string, estado: string, enviado_en: string, respondido_en: string | null = null) =>
  ({ instructor_id, canal: 'email', estado, enviado_en, respondido_en });

test('quien ha dicho que no deja de ofrecerse, y se dice', () => {
  const q = quienCubre(RANKING, [contacto('n', 'rechazado', '2026-12-01T10:00:00Z', '2026-12-01T10:05:00Z')]);
  assert.deepEqual(q.candidatas, [{ id: 'j', nombre: 'Julia', motivo: null }]);
  assert.equal(textoCubrir(q), 'Elige quién la da. Noa ya ha dicho que no puede.');
});

test('si se le ha vuelto a preguntar después, vuelve a ofrecerse', () => {
  const q = quienCubre(RANKING, [
    contacto('n', 'rechazado', '2026-12-01T10:00:00Z', '2026-12-01T10:05:00Z'), contacto('n', 'enviado', '2026-12-02T09:00:00Z'),
  ]);
  assert.deepEqual(q.candidatas.map((c) => c.nombre), ['Noa', 'Julia']);
  assert.equal(textoCubrir(q), 'Elige quién la da');
});

test('sin nadie, se dice por qué', () => {
  const no = (id: string) => contacto(id, 'rechazado', '2026-12-01T10:00:00Z', '2026-12-01T10:05:00Z');
  assert.equal(textoCubrir(quienCubre(RANKING, [no('n'), no('j')])), 'No queda nadie más con hueco. Noa y Julia ya han dicho que no pueden.');
  assert.equal(textoCubrir(quienCubre([], [])), 'Nadie del equipo tiene hueco a esa hora');
  assert.equal(textoCubrir(quienCubre(null, [])), 'Todavía estamos buscando a alguien');
});
