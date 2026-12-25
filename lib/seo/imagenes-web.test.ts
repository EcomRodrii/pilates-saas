import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { FOTOS, rutaFoto, type DatosFoto } from '../../components/home-nueva/fotos.ts';
import { ANCHOS_PORTADA, PORTADAS, SOLUCIONES, rutaPortadaFuncion } from '../../components/funcionalidades/portadas.ts';
import { CAPTURAS_APP, rutaCapturaApp } from '../../components/web/home/capturas-app.ts';
import { imagenLd, imagenesDePagina, paginaLd } from './imagenes-web.ts';
import { BASE_URL, PAGINAS } from './paginas.ts';

// Lo que se pide a cada imagen de la web pública (petición del fundador, 24-dic-2026): nombre de fichero descriptivo, texto alternativo,
// título, menos de 150 KB y su ficha en los datos estructurados.

const PESO_MAX = 150 * 1024;
const EXT = ['avif', 'webp'] as const;

const ficheros: string[] = [
  ...Object.values(FOTOS as Record<string, DatosFoto>).flatMap((f) => [f, ...(f.movil ? [f.movil] : [])].flatMap((x) => x.anchos.flatMap((w) => EXT.map((e) => rutaFoto(x.archivo, w, e))))),
  ...[...Object.values(PORTADAS), ...Object.values(SOLUCIONES)].flatMap(({ imagen: i }) =>
    !i ? [] : i.tipo === 'objeto' ? [i.src] : ANCHOS_PORTADA.flatMap((w) => EXT.map((e) => rutaPortadaFuncion(i.archivo, w, e)))),
  ...Object.values(CAPTURAS_APP).flatMap((c) => ([390, 780] as const).flatMap((w) => EXT.map((e) => rutaCapturaApp(c.n, w, e)))),
];

test('cada imagen existe, pesa menos de 150 KB y su nombre la describe', () => {
  assert.ok(ficheros.length > 150);
  for (const f of ficheros) {
    assert.ok(existsSync(`public${f}`), `falta ${f}`);
    assert.ok(statSync(`public${f}`).size <= PESO_MAX, `${f} pesa ${Math.round(statSync(`public${f}`).size / 1024)} KB`);
    // Minúsculas, sin acentos, y al menos tres palabras separadas por guiones (sin contar el ancho).
    const nombre = f.split('/').pop()!.replace(/\.(avif|webp)$/, '').replace(/-\d+$/, '');
    assert.match(nombre, /^[a-z0-9]+(-[a-z0-9]+){2,}$/, f);
  }
});

test('cada foto lleva texto alternativo y un título más corto', () => {
  for (const [nombre, f] of Object.entries(FOTOS)) {
    assert.ok(f.alt.length >= 25, `${nombre}: el texto alternativo se queda corto`);
    assert.ok(f.titulo.length >= 8 && f.titulo.length < f.alt.length + 10, `${nombre}: título`);
  }
});

test('la home, cada función con foto y cada solución declaran sus imágenes', () => {
  const home = imagenesDePagina('/');
  assert.match(home[0].url, /calendario-clases-software-estudio-pilates-1800\.webp$/);
  assert.equal(new Set(home.map((i) => i.url)).size, home.length);
  for (const p of PAGINAS.filter((x) => /^\/(funcionalidades|soluciones)\//.test(x.path))) {
    const slug = p.path.split('/')[2];
    const conImagen = Boolean(PORTADAS[slug]?.imagen || PORTADAS[slug]?.pantalla || SOLUCIONES[slug]);
    assert.equal(imagenesDePagina(p.path).length > 0, conImagen, p.path);
  }
  for (const i of PAGINAS.flatMap((p) => imagenesDePagina(p.path))) {
    assert.ok(i.url.startsWith(`${BASE_URL}/`) && existsSync(`public${i.url.slice(BASE_URL.length)}`), i.url);
  }
});

test('el nodo de la página lleva su imagen principal y no inventa la autoría de las fotos', () => {
  const ld = paginaLd('/') as Record<string, unknown> & { primaryImageOfPage: Record<string, unknown>; image: unknown[] };
  assert.equal(ld['@id'], `${BASE_URL}/#pagina`);
  assert.equal(ld.primaryImageOfPage.representativeOfPage, true);
  assert.ok(ld.image.length > 10);
  const [captura, foto] = [true, false].map((propia) => imagenLd(imagenesDePagina('/').find((i) => i.propia === propia)!) as Record<string, unknown>);
  assert.deepEqual(captura.creator, { '@id': `${BASE_URL}/#organizacion` });
  assert.equal('creator' in foto, false);
});
