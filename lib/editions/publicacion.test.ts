import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EDICIONES, RUTA_ARCHIVO, edicionPorSlug, numeroEdicion, type EdicionRegistrada } from './registro.ts';
import { aprobadasDe, archivoPublicado, edicionesPublicadas, enlazable, estadoEdicion, estaPublicada, rutaGestionada, rutaPublica } from './publicacion.ts';
import { claveConfigurada, claveCorrecta, firmarVistaPrevia, vistaPreviaValida, LONGITUD_MINIMA_CLAVE } from './vista-previa.ts';

const LANZAMIENTO_2027 = Date.UTC(2026, 11, 25, 23, 0, 0); // 26-dic-2026 00:00 en Madrid
const e2027 = edicionPorSlug('2027')!;

test('2027 se abre el 26 de diciembre a las 00:00 de la España peninsular (UTC+1), y su fecha visible es ese día', () => {
  assert.equal(Date.parse(e2027.lanzamiento!), LANZAMIENTO_2027);
  assert.equal(e2027.fecha, e2027.lanzamiento!.slice(0, 10));
});

test('sin aprobación no se publica aunque llegue la fecha', () => {
  const despues = LANZAMIENTO_2027 + 60_000;
  assert.equal(estadoEdicion(e2027, despues, aprobadasDe(undefined)), 'sin-aprobar');
  assert.equal(estadoEdicion(e2027, despues, aprobadasDe('')), 'sin-aprobar');
  assert.equal(estadoEdicion(e2027, despues, aprobadasDe('verano-27')), 'sin-aprobar');
  assert.equal(estaPublicada(e2027, despues, aprobadasDe('')), false);
});

test('aprobada antes de la fecha queda programada; se abre en el milisegundo exacto', () => {
  const aprobadas = aprobadasDe(' 2027 , otra ');
  assert.equal(estadoEdicion(e2027, LANZAMIENTO_2027 - 1, aprobadas), 'programada');
  assert.equal(estadoEdicion(e2027, LANZAMIENTO_2027, aprobadas), 'publicada');
  assert.equal(estadoEdicion(e2027, LANZAMIENTO_2027 + 86_400_000, aprobadas), 'publicada');
});

test('una fecha ilegible nunca abre la edición', () => {
  const rota: Pick<EdicionRegistrada, 'slug' | 'lanzamiento'> = { slug: 'x', lanzamiento: 'mañana' };
  assert.equal(estadoEdicion(rota, Date.now(), aprobadasDe('x')), 'sin-aprobar');
});

test('Invierno 26 (anterior a la puerta) sigue publicada siempre', () => {
  const inv = edicionPorSlug('invierno-26')!;
  assert.equal(inv.lanzamiento, null);
  assert.equal(estaPublicada(inv, 0, aprobadasDe('')), true);
  assert.deepEqual(edicionesPublicadas(LANZAMIENTO_2027 - 1, aprobadasDe('2027')).map((e) => e.slug), ['invierno-26']);
  assert.deepEqual(edicionesPublicadas(LANZAMIENTO_2027, aprobadasDe('2027')).map((e) => e.slug), ['2027', 'invierno-26']);
});

test('el archivo /editions se estrena con la primera edición que pasa por la puerta', () => {
  assert.equal(archivoPublicado(LANZAMIENTO_2027 - 1, aprobadasDe('2027')), false);
  assert.equal(archivoPublicado(LANZAMIENTO_2027, aprobadasDe('')), false);
  assert.equal(archivoPublicado(LANZAMIENTO_2027, aprobadasDe('2027')), true);
});

test('la puerta guarda /editions entero, con y sin barra final', () => {
  assert.equal(rutaGestionada('/edicion/invierno-26'), null);
  assert.equal(rutaGestionada('/'), null);
  assert.equal(rutaGestionada('/editionsx'), null);
  assert.deepEqual(rutaGestionada('/editions'), { tipo: 'archivo' });
  assert.deepEqual(rutaGestionada('/editions/'), { tipo: 'archivo' });
  assert.deepEqual(rutaGestionada('/editions/no-existe'), { tipo: 'archivo' });
  const r = rutaGestionada('/editions/2027/');
  assert.equal(r?.tipo, 'edicion');
  assert.equal(r?.tipo === 'edicion' && r.edicion.slug, '2027');
  assert.equal(rutaGestionada('/editions/2027/opengraph-image')?.tipo, 'edicion');
});

test('rutaPublica: antes del lanzamiento nada de /editions es público', () => {
  const antes = LANZAMIENTO_2027 - 1;
  const aprobadas = aprobadasDe('2027');
  assert.equal(rutaPublica(rutaGestionada('/editions')!, antes, aprobadas), false);
  assert.equal(rutaPublica(rutaGestionada('/editions/2027')!, antes, aprobadas), false);
  assert.equal(rutaPublica(rutaGestionada('/editions')!, LANZAMIENTO_2027, aprobadas), true);
  assert.equal(rutaPublica(rutaGestionada('/editions/2027')!, LANZAMIENTO_2027, aprobadas), true);
});

test('enlazable: el sitemap y el pie solo enlazan una edición con la puerta abierta', () => {
  const aprobada = new Set(['2027']);
  assert.equal(enlazable('/editions/2027', LANZAMIENTO_2027, aprobada), true);
  assert.equal(enlazable('/editions/2027', LANZAMIENTO_2027 - 1, aprobada), false, 'antes de la hora');
  assert.equal(enlazable('/editions/2027', LANZAMIENTO_2027, new Set()), false, 'sin aprobar o retirada');
  assert.equal(enlazable('/precios', 0, new Set()), true, 'el resto de la web no pasa por la puerta');
  assert.equal(enlazable('/edicion/invierno-26', 0, new Set()), true);
});

test('el registro es coherente: slugs y rutas únicos, la más reciente primero', () => {
  assert.equal(new Set(EDICIONES.map((e) => e.slug)).size, EDICIONES.length);
  assert.equal(new Set(EDICIONES.map((e) => e.ruta)).size, EDICIONES.length);
  const numeros = EDICIONES.map((e) => e.numero);
  assert.deepEqual(numeros, [...numeros].sort((a, b) => b - a));
  for (const e of EDICIONES) {
    if (e.lanzamiento !== null) assert.ok(e.ruta.startsWith(`${RUTA_ARCHIVO}/`), `${e.slug} vive bajo ${RUTA_ARCHIVO}`);
    assert.match(e.fecha, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(numeroEdicion(e2027), 'Nº 02');
});

test('vista previa: sin clave configurada (o corta) no existe', async () => {
  assert.equal(claveConfigurada(undefined), null);
  assert.equal(claveConfigurada('corta'), null);
  assert.equal(claveConfigurada('x'.repeat(LONGITUD_MINIMA_CLAVE - 1)), null);
  assert.equal(await claveCorrecta('loquesea', null), false);
  assert.equal(await vistaPreviaValida('v1.9999999999999.abc', null, 0), false);
});

test('vista previa: la cookie firmada vale hasta que caduca y solo con la misma clave', async () => {
  const clave = claveConfigurada('k'.repeat(40))!;
  const otra = claveConfigurada('j'.repeat(40))!;
  assert.equal(await claveCorrecta('k'.repeat(40), clave), true);
  assert.equal(await claveCorrecta('k'.repeat(39), clave), false);
  const ahora = 1_000_000;
  const cookie = await firmarVistaPrevia(clave, ahora + 5_000);
  assert.equal(await vistaPreviaValida(cookie, clave, ahora), true);
  assert.equal(await vistaPreviaValida(cookie, otra, ahora), false, 'cambiar la clave invalida las cookies');
  assert.equal(await vistaPreviaValida(cookie, clave, ahora + 5_000), false, 'caducada');
  const [v, caduca, firma] = cookie.split('.');
  assert.equal(await vistaPreviaValida(`${v}.${Number(caduca) + 10_000_000}.${firma}`, clave, ahora), false, 'alargar la caducidad rompe la firma');
  assert.equal(await vistaPreviaValida(`v2.${caduca}.${firma}`, clave, ahora), false);
  assert.equal(await vistaPreviaValida('basura', clave, ahora), false);
});

test('puerta del proxy: cerrada sin vista previa, vista previa con cookie válida, abierta al publicarse', async () => {
  const { decidirPuerta } = await import('./puerta.ts');
  const clave = 'z'.repeat(48);
  const antes = LANZAMIENTO_2027 - 3_600_000;
  const cookie = await firmarVistaPrevia(clave, antes + 86_400_000);
  const entorno = { TENTARE_EDITIONS_VISTA_PREVIA: clave };
  assert.equal(await decidirPuerta('/precios', undefined, entorno, antes), 'no-aplica');
  assert.equal(await decidirPuerta('/editions/2027', undefined, entorno, antes), 'cerrada');
  assert.equal(await decidirPuerta('/editions/2027', 'v1.1.falsa', entorno, antes), 'cerrada');
  assert.equal(await decidirPuerta('/editions/2027', cookie, entorno, antes), 'vista-previa');
  assert.equal(await decidirPuerta('/editions/2027/og.jpg', cookie, {}, antes), 'cerrada', 'sin clave en el entorno no hay vista previa');
  assert.equal(await decidirPuerta('/editions', cookie, entorno, antes), 'vista-previa');
  // Llega la fecha: sin aprobar sigue cerrada; aprobada, abierta para todos.
  assert.equal(await decidirPuerta('/editions/2027', undefined, entorno, LANZAMIENTO_2027), 'cerrada');
  assert.equal(await decidirPuerta('/editions/2027', undefined, { ...entorno, TENTARE_EDITIONS_APROBADAS: '2027' }, LANZAMIENTO_2027), 'abierta');
  assert.equal(await decidirPuerta('/editions', undefined, { TENTARE_EDITIONS_APROBADAS: '2027' }, LANZAMIENTO_2027), 'abierta');
});
