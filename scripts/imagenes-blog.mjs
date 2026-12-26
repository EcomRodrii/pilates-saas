// Genera las fotos del blog (public/recursos/imagenes) desde sus originales.
//
//   node scripts/imagenes-blog.mjs [carpeta-de-originales]
//
// (Node ≥ 23.6 importa el registro `.ts` tal cual; en Node 22, añade `--experimental-strip-types` delante del script.)
//
//   · la fuente de verdad es lib/recursos/imagenes.ts (qué fotos hay, a qué anchos y con qué textos);
//   · los originales se leen de una carpeta FUERA del repo, que es público: `<archivo>.jpg`;
//   · solo hace los ficheros que faltan (para rehacer una foto, borra los suyos);
//   · AVIF y WebP bajan de calidad hasta quedar por debajo de PESO_MAXIMO_KB, y nunca se amplía un original;
//   · escribe dentro de cada fichero su título, descripción, alt, autoría y derechos (IPTC en XMP) y que está hecho con IA;
//   · no inventa datos de cámara: una imagen creada con IA no tiene ninguno.
//
// `sharp` llega instalado con Next (no se añade al package.json por esto).

import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARPETA_IMAGENES, PESO_MAXIMO_KB, TAMANO_SOCIAL, ficherosImagen } from '../lib/recursos/imagenes.ts';
import { IMAGENES_BLOG } from '../lib/recursos/imagenes-datos.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TECHO = PESO_MAXIMO_KB * 1024;

// Por defecto, la carpeta de capturas del proyecto de Claude Code de este repo. Se deriva del checkout principal (también
// desde un worktree) en vez de escribirla a mano: llevaría el usuario de la máquina a un repo público.
function originalesPorDefecto() {
  const gitComun = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: REPO, encoding: 'utf8' }).trim();
  const proyecto = path.dirname(gitComun).replace(/[^a-zA-Z0-9]/g, '-');
  return path.join(os.homedir(), '.claude/projects', proyecto, 'capturas/blog-imagenes-2026-12/originales');
}

const ORIGINALES = path.resolve(process.argv[2] ?? originalesPorDefecto());
const SALIDA = path.join(REPO, 'public', CARPETA_IMAGENES);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const enIdiomas = (t, s) => `<${t}><rdf:Alt><rdf:li xml:lang="x-default">${esc(s)}</rdf:li><rdf:li xml:lang="es">${esc(s)}</rdf:li></rdf:Alt></${t}>`;
const xmp = (i) => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""
 xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/"
 xmlns:Iptc4xmpCore="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
 photoshop:Headline="${esc(i.titulo)}"${i.compuesta ? '' : ` photoshop:Credit="Tentare" photoshop:Source="Tentare"
 xmpRights:Marked="True" xmpRights:WebStatement="https://www.tentare.app/legal"`}
 Iptc4xmpExt:AISystemUsed="${i.compuesta ? 'OpenAI' : 'Google Generative AI'}"
 Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${i.compuesta ? 'compositeWithTrainedAlgorithmicMedia' : 'trainedAlgorithmicMedia'}">
${enIdiomas('dc:title', i.titulo)}${enIdiomas('dc:description', `${i.descripcion} ${i.compuesta ? 'Fotografía con el fondo creado con IA.' : 'Imagen creada con IA.'}`)}${i.compuesta ? '' : `${enIdiomas('dc:rights', '© 2026 Tentare')}
<dc:creator><rdf:Seq><rdf:li>Tentare</rdf:li></rdf:Seq></dc:creator>`}
<dc:subject><rdf:Bag>${i.claves.map((c) => `<rdf:li>${esc(c)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>
${enIdiomas('Iptc4xmpCore:AltTextAccessibility', i.alt)}
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

async function bajoTecho(hacer, desde, hasta) {
  let calidad = desde;
  let salida = await hacer(calidad);
  while (salida.length > TECHO && calidad > hasta) { calidad -= 4; salida = await hacer(calidad); }
  return salida;
}

/** 1200×630: un recorte a la altura que dice el registro o, si el motivo ocupa todo el alto, el fondo ampliado en espejo. */
async function compartir(original, i) {
  const alto = Math.round(i.ancho * TAMANO_SOCIAL.height / TAMANO_SOCIAL.width);
  const lado = Math.ceil((i.alto * TAMANO_SOCIAL.width / TAMANO_SOCIAL.height - i.ancho) / 2);
  const corte = i.social === 'ancha'
    ? sharp(original).extend({ left: lado, right: lado, extendWith: 'mirror' })
    : sharp(original).extract({ left: 0, top: Math.min(Math.round(i.social * i.alto / 1333), i.alto - alto), width: i.ancho, height: alto });
  const { data, info } = await corte.raw().toBuffer({ resolveWithObject: true });
  return sharp(data, { raw: info }).resize(TAMANO_SOCIAL.width, TAMANO_SOCIAL.height, { fit: 'fill' }).withXmp(xmp(i)).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
}

fs.mkdirSync(SALIDA, { recursive: true });
const esperados = new Set();
let hechos = 0;
for (const i of IMAGENES_BLOG) {
  const ficheros = ficherosImagen(i);
  for (const f of ficheros) esperados.add(f.fichero);
  const faltan = ficheros.filter((f) => !fs.existsSync(path.join(SALIDA, f.fichero)));
  if (!faltan.length) continue;
  const origen = path.join(ORIGINALES, `${i.archivo}.jpg`);
  if (!fs.existsSync(origen)) throw new Error(`[${i.archivo}] no encuentro el original: ${origen}`);
  const original = fs.readFileSync(origen);
  const { width, height } = await sharp(original).metadata();
  if (width !== i.ancho || height !== i.alto) throw new Error(`[${i.archivo}] el registro dice ${i.ancho}×${i.alto} y el original mide ${width}×${height}`);
  for (const f of faltan) {
    const base = () => sharp(original).resize({ width: f.ancho }).withXmp(xmp(i));
    const salida = f.formato === 'jpg' ? await compartir(original, i)
      : f.formato === 'avif' ? await bajoTecho((q) => base().avif({ quality: q, effort: 4 }).toBuffer(), 64, 44)
        : await bajoTecho((q) => base().webp({ quality: q, effort: 4, smartSubsample: true }).toBuffer(), 84, 60);
    if (salida.length > TECHO) throw new Error(`[${f.fichero}] pesa ${Math.round(salida.length / 1024)} KB, más de ${PESO_MAXIMO_KB}`);
    fs.writeFileSync(path.join(SALIDA, f.fichero), salida);
    hechos += 1;
    console.log(`${f.fichero}  ${f.ancho}×${f.alto}  ${Math.round(salida.length / 1024)} KB`);
  }
}
const sobran = fs.readdirSync(SALIDA).filter((f) => /\.(avif|webp|jpg)$/.test(f) && !esperados.has(f));
console.log(`\n${esperados.size} ficheros, ${hechos} nuevos.${sobran.length ? ` Sobran (ya no están en el registro): ${sobran.join(', ')}` : ''}`);
