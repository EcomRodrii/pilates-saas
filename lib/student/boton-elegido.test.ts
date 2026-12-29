import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESTILOS, resolverApariencia, colorCorregido, colorDelBoton, temaAppCssText } from './apariencia.ts';
import { ratioContraste } from '../wcag-contrast.ts';
import { appAlumnaSchema } from '../theme-schema.ts';
import { temaReservarCssText } from '../reservar/tema-app.ts';

test('el botón elegido conserva el fondo en todos los estilos y adapta solo el texto', () => {
  for (const estilo of ESTILOS) for (const fondo of ['#FFD1DE', '#245C42', '#FF0048', '#777777', '#F3E4CD', '#FFFFFF', '#000000', '#2865AD']) {
    const app = resolverApariencia({ estilo: estilo.id, boton: 'propio', botonColor: fondo, botonContraste: 'texto' });
    const boton = colorDelBoton('#FF0048', app)!;
    assert.equal(boton.accent, fondo);
    assert.ok((ratioContraste(boton.accent, boton.accentForeground) ?? 0) >= 4.5, `${estilo.id}/${fondo}`);
    assert.match(temaAppCssText('#FF0048', app), new RegExp(`--studio-primary:${fondo}`));
  }
});

test('sin la señal nueva se conserva la semántica publicada, incluido el rosa corregido', () => {
  const antiguo = resolverApariencia({ estilo: 'rubor', boton: 'propio', botonColor: '#FFD1DE' });
  assert.deepEqual(colorDelBoton('#FF0048', antiguo), colorCorregido('#FFD1DE', antiguo));
  assert.equal(colorDelBoton('#FF0048', antiguo)!.accent, '#DB003E');
  assert.equal(antiguo.botonContraste, undefined);
});

test('la señal nueva pasa el esquema JSON y no cambia la herencia de reservas', () => {
  const elegido = resolverApariencia({ estilo: 'arena', boton: 'propio', botonColor: '#FFD1DE', botonContraste: 'texto' });
  assert.equal(appAlumnaSchema.parse(elegido).botonContraste, 'texto');
  assert.equal(temaReservarCssText('#245C42', elegido, null), temaReservarCssText('#245C42', { ...elegido, botonContraste: undefined }, null));
});
