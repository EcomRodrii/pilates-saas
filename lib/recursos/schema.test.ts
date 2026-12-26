import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LEGAL } from '../legal-info.ts';
import { GUIAS } from './guias.ts';
import { ARTICULOS } from './articulos/index.ts';
import { FIRMA_GUIAS, ID_BLOG, blogLd, blogPostingLd, imagenesSitemap, openGraphGuia } from './schema.ts';
import { articuloLd } from './articulos/schema.ts';
import { fotosDeGuia, imagenCanonica } from './imagenes.ts';

// JSON-LD de /recursos: lo que Google necesita para leer cada guía como un post
// de blog con imagen, y el listado como el Blog que las agrupa.

const RAIZ = join(import.meta.dirname, '..', '..');
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/;
const absoluta = (url: unknown) => typeof url === 'string' && url.startsWith(`${LEGAL.url}/`);

const ld = (slug: string) => blogPostingLd({ slug, titulo: 'Titular', descripcion: 'Descripción' });

const enDisco = (url: string) => existsSync(join(RAIZ, 'public', url.slice(LEGAL.url.length)));

test('cada guía y cada artículo es un BlogPosting con sus fotos: absolutas, con medidas y en disco', () => {
  const posts = [
    ...GUIAS.map((g) => ({ slug: g.slug, post: ld(g.slug) as { '@type': string; image: Record<string, unknown>[] } })),
    ...ARTICULOS.map((a) => ({ slug: a.slug, post: articuloLd(a) as { '@type': string; image: Record<string, unknown>[] } })),
  ];
  for (const { slug, post } of posts) {
    assert.equal(post['@type'], 'BlogPosting');
    // La portada, la misma recortada para compartir y las de dentro del texto.
    assert.equal(post.image.length, fotosDeGuia(slug).length + 1, `${slug}: faltan fotos en image`);
    for (const img of post.image) {
      assert.equal(img['@type'], 'ImageObject');
      assert.ok(absoluta(img.url), `${slug}: image no absoluta (${img.url})`);
      assert.ok(enDisco(img.url as string), `${slug}: ${img.url} no existe en public/`);
      assert.ok(Number.isInteger(img.width) && Number.isInteger(img.height) && Number(img.height) > 0, `${slug}: image sin medidas`);
      // Google pide 1200 px para enseñarla grande.
      assert.ok(Number(img.width) >= 1200, `${slug}: ${img.url} mide ${img.width} px`);
    }
    // Solo una dice que representa a la página, y es la portada.
    assert.deepEqual(post.image.map((i) => Boolean(i.representativeOfPage)), post.image.map((_, n) => n === 0), slug);
  }
});

test('las fotos dicen de quién son y que están hechas con IA', () => {
  for (const a of ARTICULOS) {
    for (const img of (articuloLd(a).image as Record<string, unknown>[]).filter((i) => i.name)) {
      // Una fotografía con el fondo hecho con IA dice qué es, y no se atribuye: no consta de quién es.
      const compuesta = String(img.digitalSourceType).includes('CompositeWith');
      for (const campo of ['caption', 'description']) assert.ok(img[campo], `${a.slug}: ${img.url} sin ${campo}`);
      for (const campo of ['creator', 'creditText', 'copyrightNotice', 'license', 'acquireLicensePage']) {
        assert.equal(Boolean(img[campo]), !compuesta, `${a.slug}: ${img.url}, ${campo}`);
      }
      assert.match(String(img.digitalSourceType), /TrainedAlgorithmicMedia/, `${a.slug}: ${img.url}`);
    }
  }
});

test('fechas ISO, idioma, sección y pertenencia al Blog', () => {
  for (const g of GUIAS) {
    const post = ld(g.slug);
    assert.match(post.datePublished, ISO, `${g.slug}: datePublished`);
    assert.match(post.dateModified, ISO, `${g.slug}: dateModified`);
    assert.equal(post.datePublished, g.publicado, `${g.slug}: la fecha no sale del registro`);
    assert.ok(post.dateModified >= post.datePublished, `${g.slug}: modificada antes de publicada`);
    assert.equal(post.inLanguage, 'es-ES');
    assert.equal(post.articleSection, g.seccion);
    assert.deepEqual(post.isPartOf, { '@type': 'Blog', '@id': ID_BLOG });
    assert.deepEqual(post.mainEntityOfPage, { '@type': 'WebPage', '@id': `${LEGAL.url}/recursos/${g.slug}` });
  }
});

test('las guías las firma Tentare (Organization), sin inventar una persona, y el editor lleva su logo', () => {
  for (const post of [ld(GUIAS[0].slug), articuloLd(ARTICULOS[0])]) {
    assert.equal(post.author['@type'], 'Organization');
    assert.equal(post.author.name, LEGAL.marca);
    assert.equal(post.author['@id'], post.publisher['@id'], 'el autor y el editor son la misma entidad');
    assert.equal(post.publisher['@type'], 'Organization');
    assert.equal(post.publisher.logo['@type'], 'ImageObject');
    assert.ok(absoluta(post.publisher.logo.url));
    assert.ok(enDisco(post.publisher.logo.url), 'el logo del editor no existe en public/');
  }
  // Lo que se lee en la página, la decisión del fundador del 26-dic-2026.
  assert.equal(FIRMA_GUIAS, 'Admin de Tentare');
});

test('el Blog lista las guías y los artículos publicados, con el mismo @id que usan los posts', () => {
  const blog = blogLd();
  assert.equal(blog['@type'], 'Blog');
  assert.equal(blog['@id'], ID_BLOG);
  assert.equal(blog.url, `${LEGAL.url}/recursos`);
  assert.ok(blog.publisher.logo);
  const urls = blog.blogPost.map((p) => p.url);
  assert.deepEqual(urls.sort(), [...GUIAS, ...ARTICULOS].map((g) => `${LEGAL.url}/recursos/${g.slug}`).sort());
  for (const p of blog.blogPost) {
    assert.ok(p.headline && absoluta(p.url) && absoluta(p.image.url));
    assert.match(p.datePublished, ISO);
    // Cada una tiene su página de verdad: la guía, su carpeta; el artículo
    // escrito como datos, la ruta dinámica app/recursos/[slug].
    const ruta = p.url.slice(LEGAL.url.length);
    const esArticulo = ARTICULOS.some((a) => `/recursos/${a.slug}` === ruta);
    const pagina = esArticulo ? join(RAIZ, 'app', 'recursos', '[slug]', 'page.tsx') : join(RAIZ, 'app', ruta, 'page.tsx');
    assert.ok(existsSync(pagina), `${p.url} no tiene página`);
  }
});

test('Open Graph de artículo: fechas, firma y la portada a 1200×630', () => {
  for (const g of [...GUIAS]) {
    const og = openGraphGuia(g.slug);
    assert.equal(og.publishedTime, g.publicado);
    assert.match(og.modifiedTime, ISO);
    assert.deepEqual(og.authors, [FIRMA_GUIAS]);
    assert.equal(og.section, g.seccion);
    assert.equal(og.images.length, 1);
    assert.deepEqual([og.images[0].width, og.images[0].height], [1200, 630]);
    assert.ok(absoluta(og.images[0].url) && enDisco(og.images[0].url), og.images[0].url);
  }
});

test('el sitemap lleva todas las fotos de cada guía, y ninguna en las demás páginas', () => {
  for (const g of [...GUIAS, ...ARTICULOS]) {
    const imgs = imagenesSitemap(`/recursos/${g.slug}`);
    assert.deepEqual(imgs, fotosDeGuia(g.slug).map((i) => `${LEGAL.url}${imagenCanonica(i).ruta}`));
    assert.ok(imgs.length > 0 && imgs.every((u) => absoluta(u) && enDisco(u)), g.slug);
  }
  assert.deepEqual(imagenesSitemap('/recursos'), []);
  assert.deepEqual(imagenesSitemap('/precios'), []);
});

test('el JSON-LD no se escapa del <script>: sin «</» sin escapar', () => {
  // El componente reemplaza «<» por <; aquí se comprueba que no hay nada raro
  // que dependa de ello (un titular con HTML, por ejemplo).
  for (const g of GUIAS) assert.doesNotMatch(JSON.stringify(ld(g.slug)), /<\/script/i);
});
