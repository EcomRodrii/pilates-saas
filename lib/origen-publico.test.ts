import test from 'node:test';
import assert from 'node:assert/strict';
import { origenPublico } from './legal-info.ts';

test('desde el panel, los enlaces públicos salen con la web, no con admin', () => {
  assert.equal(origenPublico('https://admin.tentare.app'), 'https://www.tentare.app');
  assert.equal(origenPublico('https://tentare.app'), 'https://www.tentare.app');
  assert.equal(origenPublico('https://www.tentare.app'), 'https://www.tentare.app');
});

test('fuera de Tentare no se toca (local, previews, otros dominios)', () => {
  for (const origen of ['http://localhost:3000', 'https://algo.vercel.app', 'https://admin.example.com', '']) {
    assert.equal(origenPublico(origen), origen);
  }
});
