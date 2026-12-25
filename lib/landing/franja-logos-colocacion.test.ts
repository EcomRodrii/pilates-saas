import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Dónde va la franja de logos de clientes en la home, y que su cableado no se pierda.
//
// Home nueva (nov-2026, el diseño de Figma): la composición vive en app/page.tsx y la franja («Únete a los estudios que ya crecen con Tentare») va
// justo debajo del héroe y antes de «La diferencia Tentare» (25-dic-2026). Antes iba dentro de la banda oscura del héroe.
const pagina = readFileSync(join(process.cwd(), 'app/page.tsx'), 'utf8');
// En su propio fichero desde el 25-dic-2026: la usan también las páginas de solución, y así no arrastran el resto de la home.
const confianza = readFileSync(join(process.cwd(), 'components/home-nueva/confianza.tsx'), 'utf8');

test('la franja va justo tras el héroe y antes de «La diferencia Tentare»', () => {
  const heroe = pagina.indexOf('<Heroe demoHref={demoHref} />');
  const franja = pagina.indexOf('<Confianza logos={logos} />');
  const funciones = pagina.indexOf('<Diferencia />');
  assert.ok(heroe > 0 && franja > heroe && funciones > franja, 'orden inesperado');
  const sinComentarios = (t: string) => t.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').trim();
  assert.equal(sinComentarios(pagina.slice(heroe + '<Heroe demoHref={demoHref} />'.length, franja)), '');
});

test('la home lee los logos en servidor, se regenera cada hora y pinta la franja', () => {
  assert.match(pagina, /export const revalidate = 3600;/);
  assert.match(pagina, /await logosClientesLanding\(\)/);
  assert.match(pagina, /<Confianza logos=\{logos\} \/>/);
});

test('solo logos, sin el nombre escrito (fundador, 24-dic-2026), y sin movimiento se ven todos', () => {
  const franja = confianza.slice(confianza.indexOf('export function Confianza'), confianza.indexOf('</section>', confianza.indexOf('export function Confianza')));
  assert.match(franja, /alt=\{g === 0 \? l\.nombre : ''\}/, 'el nombre va solo como texto alternativo');
  assert.doesNotMatch(franja, />\s*\{l\.nombre\}\s*</, 'el nombre no se pinta');
  const css = readFileSync(join(process.cwd(), 'components/home-nueva/figma.css'), 'utf8');
  const quieto = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(quieto, /\.lf-pista \.lf-logos \{[^}]*flex-wrap: wrap/, 'sin animación la fila tiene que envolver: si no, los últimos logos quedan cortados');
});

test('la franja no pinta nada con cero logos (ni título ni hueco)', () => {
  assert.match(confianza, /if \(logos\.length === 0\) return null;/);
  const franja = readFileSync(join(process.cwd(), 'components/landing/FranjaLogos.tsx'), 'utf8');
  assert.match(franja, /if \(logos\.length === 0\) return null;/);
});
