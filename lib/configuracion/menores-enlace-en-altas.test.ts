import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILAS_EXTERNAS } from './secciones.ts';

// ROOM 58 no encontró cómo quitar la declaración «tengo 18 años o más»: el control vive en Protección de datos y «Alta de
// clientas» (Altas y fichas) no lo mencionaba. La fila de esa sección debe llevar a la pantalla que sí lo tiene.
const altas = readFileSync(new URL('../../components/configuracion/secciones/seccion-altas.tsx', import.meta.url), 'utf8');
const proteccion = readFileSync(new URL('../../app/(dashboard)/configuracion/proteccion-datos/page.tsx', import.meta.url), 'utf8');

test('«Alta de clientes» enlaza al control de menores de Protección de datos', () => {
  assert.match(altas, /<FilaExterna[\s\S]*?id="menores-de-edad"[\s\S]*?href=\{FILAS_EXTERNAS\['proteccion-datos'\]\.href\}/);
  assert.equal(FILAS_EXTERNAS['proteccion-datos'].href, '/configuracion/proteccion-datos');
});

test('el control de menores se puede desactivar y la pantalla lo dice', () => {
  assert.match(proteccion, /clave: 'bloquearMenores'/);
  assert.match(proteccion, /pol\[a\.clave\] \? 'Desactivar' : 'Activar'/);
  assert.match(proteccion, /esa declaración deja de aparecer/);
});
