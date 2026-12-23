import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASE_URL, PAGINAS } from './paginas.ts';
import { ARTICULOS, CATEGORIAS, urlArticulo } from '../ayuda/registro.ts';

const texto = readFileSync(new URL('../../public/llms.txt', import.meta.url), 'utf8');
const enlaces = [...texto.matchAll(/\]\(([^)]+)\)/g)].map((m) => new URL(m[1]));

test('llms.txt: enlaces absolutos HTTPS, sin duplicados ni copias de Tentare en otro host', () => {
  assert.ok(enlaces.length > 0);
  assert.equal(new Set(enlaces.map((u) => u.href)).size, enlaces.length);
  const dominio = new URL(BASE_URL).hostname.replace(/^www\./, '');
  for (const u of enlaces) {
    assert.equal(u.protocol, 'https:', u.href);
    if (u.hostname === dominio || u.hostname.endsWith('.' + dominio)) {
      assert.equal(u.origin, BASE_URL, u.href);
      assert.equal(u.search, '', u.href);
    }
  }
});

test('llms.txt: las fichas y guías citadas existen en el registro público', () => {
  const validas = new Set([
    ...PAGINAS.map((p) => p.path),
    ...CATEGORIAS.map((c) => '/ayuda/' + c.slug),
    ...ARTICULOS.filter((a) => a.estado === 'publicado').map((a) => urlArticulo(a)),
    '/api/v1/openapi.json', '/estudios/llms.txt', '/sitemap.xml',
  ]);
  for (const u of enlaces.filter((u) => u.origin === BASE_URL)) {
    assert.ok(validas.has(u.pathname), u.href);
  }
  assert.ok(enlaces.some((u) => u.pathname === '/precios' && u.origin === BASE_URL));
});
