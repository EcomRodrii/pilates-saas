import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { Body, Html, Link, Text } from '@react-email/components';
import { render, toPlainText } from '@react-email/render';

test('el renderizador conserva el contenido y los enlaces en HTML y texto', async () => {
  const correo = createElement(Html, null,
    createElement(Body, null,
      createElement(Text, null, 'Reserva confirmada para Ana & Eva. ',
        createElement(Link, { href: 'https://example.com/clase' }, 'Ver clase'))));
  const html = await render(correo);
  assert.match(html, /Reserva confirmada para Ana &amp; Eva/);
  assert.match(html, /href="https:\/\/example\.com\/clase"/);
  const texto = toPlainText(html);
  assert.match(texto, /Reserva confirmada para Ana & Eva/);
  assert.match(texto, /https:\/\/example\.com\/clase/);
});
