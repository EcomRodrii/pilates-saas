import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APARIENCIA_POR_DEFECTO, ESTILOS, acentoDe, tonoDelBoton, type AparienciaApp } from './apariencia.ts';
import { hexARgb, ratioContraste } from '../wcag-contrast.ts';

// La ficha lleva botones de cristal sobre la foto y el mapa; el horario, su botón teñido con el color del estudio; la
// «Reserva», filas y píldoras del color del fondo. El color lo elige cada estudio, así que se mide con los que más daño
// hacen: vivos, pastel, amarillo, casi negro y casi blanco. Las mezclas se leen del CSS: si cambian ahí, se miden aquí.

const css = ['student-tokens.css', 'student.css']
  .map((f) => readFileSync(new URL(`../../app/portal/[slug]/${f}`, import.meta.url), 'utf8')).join('\n');
const r = (a: string, b: string) => ratioContraste(a, b) ?? 0;
const MARCAS = [null, '#D50032', '#5B4FE0', '#F7A6C4', '#FFD400', '#7FD1AE', '#111111', '#F5F5F5'];

/** Lo que se ve al poner `color` con esta opacidad sobre `detras` (como lo compone el navegador, sin contar el desenfoque). */
function encima(color: string, detras: string, opacidad: number): string {
  const [a, b] = [hexARgb(color)!, hexARgb(detras)!];
  const canal = (x: number, y: number) => Math.round(x * opacidad + y * (1 - opacidad)).toString(16).padStart(2, '0');
  return `#${canal(a.r, b.r)}${canal(a.g, b.g)}${canal(a.b, b.b)}`;
}

/** El tanto por uno de una mezcla del CSS. */
function mezcla(que: string, patron: RegExp): number {
  const m = patron.exec(css);
  assert.ok(m, `no encuentro ${que} en el CSS`);
  return Number(m[1]) / 100;
}

test('el icono de los botones de cristal se ve aunque pase por detrás lo peor posible (negro o blanco puro)', () => {
  const opacidad = mezcla('--cristal-boton', /--cristal-boton: color-mix\(in srgb, var\(--card\) (\d+)%, transparent\)/);
  for (const e of ESTILOS) {
    for (const detras of ['#000000', '#FFFFFF']) {
      const boton = encima(e.card, detras, opacidad);
      assert.ok(r(e.foreground, boton) >= 3, `${e.id}: icono sobre cristal con ${detras} detrás = ${r(e.foreground, boton).toFixed(2)}`);
    }
  }
});

test('las barras de la ficha y de la «Reserva» son opacas: ningún texto se cruza con lo que pasa por debajo', () => {
  for (const selector of ['.cta-flotante {', '.pantalla-completa__pie {', '.cabecera-pantalla {']) {
    const regla = css.slice(css.indexOf(`.student-app ${selector}`));
    assert.match(regla.slice(0, regla.indexOf('}')), /background: var\(--(card|background)\);/, selector);
  }
});

test('«Reservar ahora» del horario, «Filtrar» y lo elegido en la «Reserva» se leen con cualquier color de estudio', () => {
  const fondoPct = mezcla('--suave', /--suave: color-mix\(in srgb, var\(--suave-tono\) (\d+)%, var\(--card\)\)/);
  const tintaPct = mezcla('--suave-texto', /--suave-texto: color-mix\(in srgb, var\(--suave-tono\) (\d+)%, var\(--foreground\)\)/);
  for (const e of ESTILOS) {
    for (const color of MARCAS.filter((c): c is string => !!c)) {
      const [fondo, tinta] = [encima(color, e.card, fondoPct), encima(color, e.foreground, tintaPct)];
      assert.ok(r(tinta, fondo) >= 4.5, `${e.id}/${color}: ${tinta} sobre ${fondo} = ${r(tinta, fondo).toFixed(2)}`);
    }
  }
});

test('con un botón muy claro «tal cual», «Reservar ahora» en una lista se sigue distinguiendo de la tarjeta', () => {
  const fondoPct = mezcla('--suave', /--suave: color-mix\(in srgb, var\(--suave-tono\) (\d+)%, var\(--card\)\)/);
  for (const e of ESTILOS) {
    for (const botonColor of ['#FFFFFF', '#FFD1DE', '#F3E4CD', '#1A1A1A', '#000000']) {
      const a = { ...APARIENCIA_POR_DEFECTO, estilo: e.id, boton: 'propio', botonColor, botonContraste: 'texto' } as AparienciaApp;
      const fondo = encima(tonoDelBoton(a) ?? botonColor, e.card, fondoPct);
      assert.ok(r(fondo, e.card) >= 1.15, `${e.id}/${botonColor}: ${fondo} sobre ${e.card} = ${r(fondo, e.card).toFixed(2)}`);
    }
  }
});

test('el precio de una píldora, los enlaces y el botón apagado se leen con cualquier color de estudio', () => {
  const acentoTexto = mezcla('--acento-texto', /--acento-texto: color-mix\(in srgb, var\(--accent\) (\d+)%, var\(--foreground\)\)/);
  for (const e of ESTILOS) {
    assert.ok(r(e.mutedForeground, e.muted) >= 4.5, `${e.id}: botón apagado = ${r(e.mutedForeground, e.muted).toFixed(2)}`);
    assert.ok(r(e.mutedForeground, e.background) >= 4.5, `${e.id}: detalle de una fila = ${r(e.mutedForeground, e.background).toFixed(2)}`);
    for (const marca of ['suave', 'fiel'] as const) {
      for (const color of MARCAS) {
        const a = acentoDe(color, { ...APARIENCIA_POR_DEFECTO, estilo: e.id, marca } as AparienciaApp);
        const cual = `${e.id}/${marca}/${color}`;
        assert.ok(r(a.accentSoftForeground, a.accentSoft) >= 4.5, `${cual}: elegida = ${r(a.accentSoftForeground, a.accentSoft).toFixed(2)}`);
        // El precio de una píldora y los enlaces van sobre el fondo o sobre la tarjeta: por eso llevan tinta mezclada, y no
        // el acento a secas (con un amarillo en «Luz» se quedaba en 4,3).
        const precio = encima(a.accent, e.foreground, acentoTexto);
        for (const fondo of [e.muted, e.background, e.card]) assert.ok(r(precio, fondo) >= 4.5, `${cual}: acento de texto sobre ${fondo} = ${r(precio, fondo).toFixed(2)}`);
        assert.ok(r(a.accent, e.card) >= 3, `${cual}: icono sobre tarjeta = ${r(a.accent, e.card).toFixed(2)}`);
      }
    }
  }
});
