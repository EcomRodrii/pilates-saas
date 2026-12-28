// «Tus datos» a pantalla completa (acceso de quien ya ha entrado). Contrato ligero, sin navegador: lo que hace que con
// teclado, muesca o en escritorio el formulario y el botón sigan alcanzables, y que mande el logo del estudio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { esTrazoNegro } from './logo-entrada.ts';

const fuente = readFileSync('components/student/acceso/EntradaEstudio.tsx', 'utf8');
const regla = (selector: string) => {
  const i = fuente.indexOf(`\n        ${selector}{`);
  assert.ok(i >= 0, `falta la regla ${selector}`);
  return fuente.slice(i, fuente.indexOf('}', i) + 1);
};

test('teclado: la página se desplaza; solo la foto va fija y nada recorta el formulario', () => {
  assert.match(regla('.st-entrada-foto'), /position:fixed/);
  for (const s of ['.st-entrada', '.st-entrada-frente', '.st-entrada .st-entrada-tarjeta']) {
    assert.doesNotMatch(regla(s), /position:fixed|overflow:hidden|[;{]height:|max-height/);
  }
  assert.match(regla('.st-entrada'), /min-height:100dvh/);
});

test('muesca, barra de inicio y apaisado: se respetan las zonas seguras', () => {
  assert.match(regla('.st-entrada-marca'), /var\(--safe-top\)/);
  assert.match(regla('.st-entrada-firma'), /var\(--safe-bottom\)/);
  assert.match(regla('.st-entrada-frente'), /safe-area-inset-right.*safe-area-inset-left/);
});

test('escritorio: columna centrada y sin las dos columnas del marco de acceso', () => {
  assert.match(regla('.st-entrada-frente'), /max-width:480px.*margin:0 auto/);
  assert.match(regla('.st-auth:has(.st-entrada)'), /display:block/);
  assert.match(regla('.st-auth:has(.st-entrada) > .st-auth-body'), /display:block;max-width:none/);
});

test('el logo del estudio manda sobre el icono', () => {
  assert.match(fuente, /estudio\.logoUrl\s*\?\s*<LogoDelEstudio/);
});

test('solo un trazo negro sobre transparente se pinta en blanco', () => {
  const px = (r: number, g: number, b: number, a: number, n: number) => Array.from({ length: n }, () => [r, g, b, a]).flat();
  const hueco = px(0, 0, 0, 0, 60);
  assert.equal(esTrazoNegro([...px(20, 20, 20, 255, 40), ...hueco]), true);
  assert.equal(esTrazoNegro([...px(250, 250, 250, 255, 40), ...hueco]), false);
  assert.equal(esTrazoNegro([...px(20, 30, 120, 255, 40), ...hueco]), false);
  assert.equal(esTrazoNegro(px(20, 20, 20, 255, 100)), false);
  assert.equal(esTrazoNegro(hueco), false);
});
