import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { paginaDe, urlDe } from './paginas.ts';
import { PIE_PUBLICO, PIE_RESUMIDO } from './navegacion-publica.ts';

test('marca tiene registro, URL canónica y enlaces de navegación', () => {
  assert.ok(paginaDe('/marca'));
  assert.ok(urlDe('/marca').endsWith('/marca'));
  assert.ok(PIE_PUBLICO.some(g => g.enlaces.some(e => e.href === '/marca')));
  assert.ok(PIE_RESUMIDO.some(g => g.hrefs.includes('/marca')));
});

test('los recursos descargables de marca existen y tienen el formato indicado', () => {
  for (const variante of ['degradado', 'tinta', 'blanco']) {
    const base = `public/marca/tentare-horizontal-${variante}`;
    assert.match(readFileSync(base + '.svg', 'utf8'), /<svg/);
    const png = readFileSync(base + '.png');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 2400);
  }
  for (const variante of ['color', 'claro', 'oscuro']) {
    const png = readFileSync(`public/marca/tentare-avatar-${variante}.png`);
    assert.equal(png.readUInt32BE(16), 1024);
    assert.equal(png.readUInt32BE(20), 1024);
  }
  assert.equal(readFileSync('public/marca/tentare-logos.zip').subarray(0, 4).toString('hex'), '504b0304');
  assert.ok(existsSync('public/marca/ficha-tentare.html'));
  for (const nombre of [
    'panel-software-gestion-estudio-pilates-1800.webp',
    'calendario-clases-software-estudio-pilates-1800.webp',
    'cobros-cuotas-software-estudio-pilates-1800.webp',
  ]) assert.ok(existsSync('public/landing-nueva/' + nombre), nombre);
});
