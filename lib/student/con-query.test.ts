import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { conQuery } from './con-query.ts';

test('conserva la medición y lo que el destino sabe leer', () => {
  assert.equal(conQuery('/portal/a/reservar/s1', { utm_source: 'x y', utm_term: ['1', '2'] }), '/portal/a/reservar/s1?utm_source=x+y&utm_term=1&utm_term=2');
  assert.equal(conQuery('/app/buscar', '?q=alma&v=favoritos', ['q']), '/app/buscar?q=alma');
  assert.equal(conQuery('/portal/a/reservar/s1', {}), '/portal/a/reservar/s1');
});

test('ninguna dirección vieja puede pedir una reserva, un cobro ni salir del sitio', () => {
  const inyecciones = [
    '?reservar=auto', '?reservar=1', '?pagar=1', '?RESERVAR=auto', '?reservar%3Dauto=1', '?next=//mal.example', '?next=https://mal.example',
    '?utm_source=a%26reservar%3Dauto', '?utm_source=%23%26pagar%3D1', '?payment_intent=pi_1&redirect_status=succeeded',
  ];
  for (const q of inyecciones) {
    const u = new URL(conQuery('/portal/a/reservar/s1', q), 'https://www.tentare.app');
    assert.equal(u.origin, 'https://www.tentare.app', q);
    assert.equal(u.pathname, '/portal/a/reservar/s1', q);
    assert.equal(u.hash, '', q);
    assert.deepEqual([...u.searchParams.keys()].filter((k) => !k.startsWith('utm_')), [], q);
  }
});

test('el parámetro propio del destino manda', () => {
  assert.equal(conQuery('/portal/a/mis-reservas?tab=fijas', { tab: 'otra' }, ['tab']), '/portal/a/mis-reservas?tab=fijas');
});

test('las tres direcciones retiradas pasan por aquí', () => {
  for (const f of ['app/portal/[slug]/clases-fijas/page.tsx', 'app/portal/[slug]/clases-fijas/[sesionId]/page.tsx', 'components/app-descubrir/UnSoloBuscador.tsx']) {
    assert.match(readFileSync(f, 'utf8'), /conQuery\(/, f);
  }
});
