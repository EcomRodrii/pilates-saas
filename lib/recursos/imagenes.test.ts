import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LEGAL } from '../legal-info.ts';
import { ARTICULOS } from './articulos/index.ts';
import { GUIAS } from './guias.ts';
import {
  CARPETA_IMAGENES, FOTO_DESCARGA, FRANJA, INTERIORES, PESO_MAXIMO_KB, PORTADAS, altoImagen, ficherosImagen, fotosDeGuia, fotosDeSeccion,
  imagenBlog, imagenBlogLd, imagenCanonica, imagenesOpenGraph, portadaDeGuia, srcSetImagen,
} from './imagenes.ts';
import { IMAGENES_BLOG } from './imagenes-datos.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Las fotos del blog (26-dic-2026). Lo que se protege es lo que pidió el fundador para buscadores: nombre descriptivo, alt
// preciso, AVIF y WebP por debajo de 200 KB, varios anchos sin ampliar, y autoría y derechos escritos en el propio fichero.
// Y que ninguna se presente como una foto real: están hechas con IA y lo dicen el alt, el JSON-LD y el fichero.
// ─────────────────────────────────────────────────────────────────────────────

const RAIZ = join(import.meta.dirname, '..', '..');
const CARPETA = join(RAIZ, 'public', CARPETA_IMAGENES);
const SLUGS = [...GUIAS, ...ARTICULOS].map((g) => g.slug).sort();

/** Ancho y alto leídos de la cabecera del fichero, sin librerías de imagen. */
function medidas(b: Buffer, fichero: string): [number, number] {
  if (fichero.endsWith('.webp')) {
    const trozo = b.toString('ascii', 12, 16);
    if (trozo === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (trozo === 'VP8L') { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
    if (trozo === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    throw new Error(`${fichero}: trozo WebP desconocido «${trozo}»`);
  }
  if (fichero.endsWith('.jpg')) {
    // Salta de segmento en segmento hasta el SOF, que es donde están las medidas.
    for (let i = 2; i < b.length;) {
      const marca = b[i + 1];
      if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + b.readUInt16BE(i + 2);
    }
    throw new Error(`${fichero}: JPEG sin medidas`);
  }
  const i = b.indexOf('ispe', 0, 'ascii');
  assert.ok(i > 0, `${fichero} no tiene caja ispe: ¿es un AVIF?`);
  return [b.readUInt32BE(i + 8), b.readUInt32BE(i + 12)];
}

test('cada guía tiene portada, y no sobra ninguna', () => {
  assert.deepEqual(Object.keys(PORTADAS).sort(), SLUGS);
  for (const slug of SLUGS) {
    const p = portadaDeGuia(slug)!;
    // Para abrir una guía hace falta el corte de compartir: solo lo tienen las portadas y la provisional.
    assert.ok(p.social !== undefined, `${slug}: «${p.archivo}» no tiene imagen para compartir`);
    assert.equal(imagenesOpenGraph(slug).length, 1);
  }
});

test('cada foto de dentro está en una sección que existe', () => {
  for (const [slug, fotos] of Object.entries(INTERIORES)) {
    const articulo = ARTICULOS.find((a) => a.slug === slug);
    for (const f of fotos) {
      if (articulo) {
        assert.ok(f.seccion === 'inicio' || articulo.secciones.some((s) => s.id === f.seccion), `${slug}: no tiene la sección «${f.seccion}»`);
      } else {
        const pagina = readFileSync(join(RAIZ, 'app', 'recursos', slug, 'page.tsx'), 'utf8');
        assert.match(pagina, new RegExp(`<FotosDeSeccion slug=(\\{[\\w.]+\\}|"${slug}") seccion="${f.seccion}"`), `${slug}: nadie pinta las fotos de «${f.seccion}»`);
      }
      assert.ok(fotosDeSeccion(slug, f.seccion).some((x) => x.archivo === f.imagen));
    }
  }
});

test('ninguna foto se repite dentro de una guía, y ninguna se queda sin usar', () => {
  const usadas = new Set<string>([...FRANJA, FOTO_DESCARGA]);
  for (const slug of SLUGS) {
    const fotos = fotosDeGuia(slug).map((f) => f.archivo);
    assert.equal(new Set(fotos).size, fotos.length, `${slug}: foto repetida`);
    fotos.forEach((f) => usadas.add(f));
  }
  assert.deepEqual(IMAGENES_BLOG.filter((i) => !usadas.has(i.archivo)).map((i) => i.archivo), []);
  assert.throws(() => imagenBlog('no-existe'));
});

test('nombres descriptivos, y textos propios que no la venden como una foto real', () => {
  for (const campo of ['archivo', 'titulo', 'alt', 'descripcion'] as const) {
    const valores = IMAGENES_BLOG.map((i) => i[campo]);
    assert.equal(new Set(valores).size, valores.length, `${campo} repetido`);
  }
  for (const i of IMAGENES_BLOG) {
    // Minúsculas, sin acentos, con guiones y al menos dos palabras: nada de «imagen-1» ni «IMG_2043».
    assert.match(i.archivo, /^[a-z]+(-[a-z]+)+$/, i.archivo);
    assert.doesNotMatch(i.archivo, /^(imagen|foto|img|captura)-/, i.archivo);
    // Una fotografía con el fondo cambiado no es una ilustración: se describe lo que se ve, y su procedencia va en sus datos.
    if (!i.compuesta) assert.match(i.alt, /^(Ilustración 3D|Escena ilustrativa): [a-záéíóúñ]/, `${i.archivo}: el alt tiene que decir qué clase de imagen es`);
    assert.ok(i.alt.length >= 40 && i.alt.length <= 160, `${i.archivo}: alt de ${i.alt.length} caracteres`);
    assert.doesNotMatch(`${i.alt} ${i.pie ?? ''}`, /nuestro estudio|estudio real|cliente de Tentare|foto de/i, `${i.archivo}: se presenta como real`);
    assert.ok(i.descripcion.length >= 60, `${i.archivo}: descripción corta`);
    assert.ok(i.claves.length >= 2, `${i.archivo}: claves`);
  }
});

test('todos los ficheros existen, a su medida, sin ampliar y por debajo de 200 KB; y no sobra ninguno', () => {
  const esperados = IMAGENES_BLOG.flatMap((i) => ficherosImagen(i).map((f) => ({ ...f, i })));
  assert.deepEqual(readdirSync(CARPETA).sort(), esperados.map((f) => f.fichero).sort());
  for (const { fichero, ancho, alto, i } of esperados) {
    const ruta = join(CARPETA, fichero);
    const kb = statSync(ruta).size / 1024;
    assert.ok(kb <= PESO_MAXIMO_KB, `${fichero} pesa ${kb.toFixed(0)} KB`);
    assert.ok(ancho <= i.ancho, `${fichero}: ampliaría un original de ${i.ancho} px`);
    assert.deepEqual(medidas(readFileSync(ruta), fichero), [ancho, alto], `${fichero} no mide lo que dice el registro`);
  }
});

test('cada fichero lleva escrito de quién es, qué se ve y que está hecho con IA', () => {
  for (const i of IMAGENES_BLOG) {
    for (const { fichero } of ficherosImagen(i)) {
      const xmp = readFileSync(join(CARPETA, fichero)).toString('utf8');
      assert.ok(xmp.includes(`digitalsourcetype/${i.compuesta ? 'compositeWithTrainedAlgorithmicMedia' : 'trainedAlgorithmicMedia'}`), `${fichero}: no dice que está hecho con IA`);
      assert.ok(xmp.includes(i.alt.replaceAll('&', '&amp;')), `${fichero}: sin su texto alternativo`);
      if (i.compuesta) assert.doesNotMatch(xmp, /<dc:creator>|<dc:rights>|photoshop:Credit/, `${fichero}: se atribuye una foto cuyo autor no consta`);
      else assert.ok(xmp.includes(LEGAL.marca), `${fichero}: sin autoría`);
      // Nada inventado: ni cámara, ni objetivo, ni sitio.
      assert.doesNotMatch(xmp, /<exif:|tiff:Model|aux:Lens|GPSLatitude/, `${fichero}: datos de cámara en una imagen que no es una foto`);
    }
  }
});

test('la dirección que ven los buscadores es estable, y el srcset ofrece varios anchos', () => {
  for (const i of IMAGENES_BLOG) {
    const { ruta, ancho, alto } = imagenCanonica(i);
    assert.match(ruta, /^\/recursos\/imagenes\/[a-z-]+-\d+\.webp$/);
    assert.equal(alto, altoImagen(i, ancho));
    const ld = imagenBlogLd(i, true);
    assert.equal(ld.contentUrl, `${LEGAL.url}${ruta}`);
    assert.ok(ld.representativeOfPage);
    if (i.uso !== 'franja') assert.ok(srcSetImagen(i, 'avif').split(', ').length >= 3, `${i.archivo}: pocos anchos`);
  }
});

test('el registro de fotos no llega al navegador', () => {
  // Son ~55 fichas con sus textos (unos 40 KB): la leen los componentes de servidor. Un componente de cliente que la importe
  // se la hace descargar a cada visita.
  const dir = join(RAIZ, 'components', 'recursos');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
    const src = readFileSync(join(dir, f), 'utf8');
    if (!/^['"]use client['"]/m.test(src)) continue;
    assert.doesNotMatch(src, /^import (?!type)[^;]*(recursos\/imagenes|recursos\/tarjetas|FotoBlog'|TarjetaGuia')/m, f);
  }
});
