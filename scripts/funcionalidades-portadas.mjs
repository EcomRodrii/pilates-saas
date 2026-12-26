#!/usr/bin/env node
// Las fotos de las páginas de funciones (components/funcionalidades/portadas.ts) y de soluciones: cuadradas, AVIF + WebP, en public/producto/portadas/.
//   node scripts/funcionalidades-portadas.mjs <carpeta-de-originales>
// Los originales NO se suben (el repositorio es público): viven fuera. Los que ya estaban publicados se leen de public/.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const origen = process.argv[2];
if (!origen || !existsSync(origen)) { console.error('Uso: node scripts/funcionalidades-portadas.mjs <carpeta-de-originales>'); process.exit(1); }
const SALIDA = 'public/producto/portadas';
mkdirSync(SALIDA, { recursive: true });

// `x`/`y`: el centro del recorte cuadrado, de 0 a 1.
const FOTOS = {
  'mujer-esterilla-reserva-clase-movil': { publico: 'public/landing/fotos-aportadas/alumna-con-movil-y-esterilla-de-yoga-864.webp', x: .5, y: .3 },
  'reformers-negros-sala-pilates': { fichero: 'blog-imagenes-originales/30-precios-reformer-mat.jpg', x: .5, y: .5 },
  'tres-mujeres-misma-postura-clase': { publico: 'public/editions/2027/fotos/confianza-1600.webp', x: .5, y: .5 },
  'clienta-selfie-espejo-reformers': { publico: 'public/landing-nueva/alumna-1-800.webp', x: .5, y: .35 },
  'sala-reformers-vacia': { fichero: 'blog-imagenes-originales/31-reducir-cancelaciones-ultima-hora.jpg', x: .5, y: .5 },
  'clienta-sonriente-caja-reformer': { fichero: 'fotos-landing-originales/heroe-alumna-caja-reformer-aportada-fundador.jpg', x: .5, y: .5 },
  'clienta-consulta-movil-cuota-estudio': { publico: 'public/landing-nueva/mujer-ropa-deportiva-consulta-movil-960.webp', x: .5, y: .5 },
  'calculadora-notas-cierre-de-ano': { fichero: 'blog-imagenes-originales/18-rentabilidad-estudio-de-pilates.jpg', x: .5, y: .5 },
  'instructoras-tableta-sala-reformers': { fichero: 'equipo-ok.png', x: .5, y: .5 },
  'entrenador-mira-reloj-control-horario': { fichero: '5.jpg', x: .5, y: .3 },
  'sesion-individual-pilates-instructora-clienta': { fichero: 'blog-imagenes-originales/22-cuanto-cobra-una-instructora-de-pilates.jpg', x: .5, y: .5 },
  'instructora-estira-sala-reformers': { fichero: 'blog-imagenes-originales/32-cubrir-baja-instructora.jpg', x: .5, y: .5 },
  'sala-reformers-madera-clara': { fichero: 'blog-imagenes-originales/33-ocupacion-clases-valle.jpg', x: .5, y: .5 },
  // Páginas de soluciones (components/soluciones/LandingSolucion.tsx).
  'clienta-ejercicio-brazos-reformer': { fichero: 'blog-imagenes-originales/23-como-ser-instructora-de-pilates.jpg', x: .42, y: .5 },
  // Las tres de disciplina: fotos que dio el fundador (25-dic-2026), recortadas sobre blanco. Las de la portada, sin cuadrar, en public/producto/disciplinas/.
  'gestion-estudio-pilates-reformer': { fichero: 'disciplinas/gestion-estudio-pilates-reformer.png', x: .5, y: .5 },
  'gestion-estudio-yoga': { fichero: 'disciplinas/gestion-estudio-yoga.png', x: .5, y: .5 },
  'gestion-estudio-barre': { fichero: 'disciplinas/gestion-estudio-barre.png', x: .5, y: .5 },
  // La dio el fundador (26-dic-2026): foto de dos personas con el fondo cambiado con IA. `xmp`: se dice qué es y no se le pone autor, porque no consta.
  'dos-amigas-rien-despues-de-entrenar': { fichero: 'dos-amigas-rien-despues-de-entrenar-cuadrada.png', x: .5, y: .5, entera: 'dos-amigas-rien-despues-de-entrenar-entera.png', xmp: {
    titulo: 'Abrir un estudio de Pilates, yoga o barre',
    descripcion: 'Dos amigas en ropa deportiva caminan del brazo y se ríen. Acompaña a la página de Tentare para quien abre su estudio. Fotografía con el fondo creado con IA.',
    alt: 'Dos amigas en ropa deportiva caminan del brazo riéndose, sobre un fondo magenta y violeta',
    claves: ['abrir un estudio', 'Pilates', 'yoga', 'barre', 'ropa deportiva'],
    origen: 'compositeWithTrainedAlgorithmicMedia', ia: 'OpenAI',
  } },
  'brindis-botellas-despues-de-entrenar': { fichero: '8.jpg', x: .5, y: .5 },
};
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const enIdiomas = (t, v) => `<${t}><rdf:Alt><rdf:li xml:lang="x-default">${esc(v)}</rdf:li><rdf:li xml:lang="es">${esc(v)}</rdf:li></rdf:Alt></${t}>`;
/** IPTC en XMP: título, descripción, alt, palabras clave y procedencia. */
const xmp = (d) => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""
 xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
 xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
 photoshop:Headline="${esc(d.titulo)}" Iptc4xmpExt:AISystemUsed="${esc(d.ia)}"
 Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${d.origen}">
${enIdiomas('dc:title', d.titulo)}${enIdiomas('dc:description', d.descripcion)}
<dc:subject><rdf:Bag>${d.claves.map((c) => `<rdf:li>${esc(c)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>
${enIdiomas('Iptc4xmpCore:AltTextAccessibility', d.alt)}
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
const ANCHOS = [480, 900];
/** `entera`: la misma foto sin recortar y con el fondo transparente, para la portada de su página (`ENTERAS` en portadas.ts). */
const ANCHOS_ENTERA = [640, 960, 1400];
const entre = (v, max) => Math.round(Math.min(Math.max(v, 0), max));

const solo = process.argv.slice(3);
await Promise.all(Object.entries(FOTOS).filter(([n]) => !solo.length || solo.includes(n)).map(async ([nombre, f]) => {
  const ruta = f.publico ?? join(origen, f.fichero);
  if (!existsSync(ruta)) { console.error('✗ falta', ruta); process.exitCode = 1; return; }
  const giro = await sharp(ruta).rotate().toBuffer();
  const { width: w, height: h } = await sharp(giro).metadata();
  const lado = Math.round(Math.min(w, h) * (f.zoom ?? 1));
  const cuadro = sharp(giro).extract({ left: entre(w * f.x - lado / 2, w - lado), top: entre(h * f.y - lado / 2, h - lado), width: lado, height: lado });
  for (const ancho of ANCHOS) {
    let img = cuadro.clone().resize({ width: ancho, withoutEnlargement: true });
    if (f.xmp) img = img.withXmp(xmp(f.xmp));
    await img.clone().avif({ quality: 52 }).toFile(join(SALIDA, `${nombre}-${ancho}.avif`));
    await img.clone().webp({ quality: 78 }).toFile(join(SALIDA, `${nombre}-${ancho}.webp`));
  }
  if (f.entera) await Promise.all(ANCHOS_ENTERA.map(async (ancho) => {
    const img = sharp(join(origen, f.entera)).resize({ width: ancho }).withXmp(xmp(f.xmp));
    await img.clone().avif({ quality: 60 }).toFile(join(SALIDA, `${nombre}-entera-${ancho}.avif`));
    await img.clone().webp({ quality: ancho > 1000 ? 70 : 82, alphaQuality: 80 }).toFile(join(SALIDA, `${nombre}-entera-${ancho}.webp`));
  }));
  console.log('✓', nombre, `${w}×${h}`);
}));
