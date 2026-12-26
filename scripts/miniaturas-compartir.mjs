#!/usr/bin/env node
// Las fotos de las miniaturas para compartir (lib/og-image.tsx): 630×630 en JPG, porque el generador de Next no pinta WebP ni AVIF.
//   node scripts/miniaturas-compartir.mjs                      las fotos
//   node scripts/miniaturas-compartir.mjs <carpeta-de-logos>   y además la de la portada
// Salen de las portadas ya publicadas (public/producto/portadas/); se rehacen cuando cambie una de ellas.
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ORIGEN = 'public/producto/portadas';
const SALIDA = 'public/compartir';
mkdirSync(SALIDA, { recursive: true });
// Los renders (sin medidas en el nombre) van sobre su gris; las fotos ya son cuadradas.
const ficheros = readdirSync(ORIGEN).filter((f) => f.endsWith('-900.webp') || !/-\d+\.(webp|avif)$/.test(f));
await Promise.all(ficheros.map(async (f) => {
  const nombre = f.replace(/(-900)?\.webp$/, '');
  const objeto = !f.endsWith('-900.webp');
  const img = objeto
    ? sharp({ create: { width: 630, height: 630, channels: 3, background: '#f1f1f1' } }).composite([{ input: await sharp(`${ORIGEN}/${f}`).resize(520, 520, { fit: 'inside' }).toBuffer() }])
    : sharp(`${ORIGEN}/${f}`).keepXmp().resize(630, 630);
  await img.jpeg({ quality: 76, mozjpeg: true }).toFile(`${SALIDA}/${nombre}.jpg`);
}));
console.log('✓', ficheros.length, 'fotos en', SALIDA);

// La miniatura de la portada (app/page.tsx): fondo claro, nuestro logo, una fila de logos de estudios en gris y el panel asomando.
// Los logos son los que la home ya enseña (estudios con `mostrar_logo_en_landing`, lib/landing/logos-clientes.ts): se bajan de ahí a una
// carpeta de fuera del repositorio, en el orden en que deben salir. ⚠️ Si un estudio retira su permiso hay que rehacer esta imagen sin él.
const carpeta = process.argv[2];
if (!carpeta) process.exit(0);
if (!existsSync(carpeta)) { console.error('No existe', carpeta); process.exit(1); }

const { ImageResponse } = await import('next/dist/compiled/@vercel/og/index.node.js');
const { svgMarca } = await import('../components/marca/dibujo.ts');
const FONDO = '#f3f4f2';
const GRIS = 142;
const ALTO_LOGO = 50;
const ANCHO_LOGO = 118;

/** Un logo de cualquier color, en gris y sin su recuadro: lo que se aparta del fondo es tinta; lo demás, transparente. */
async function enGris(ruta) {
  const { data, info } = await sharp(ruta).resize(900, 900, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const luz = (i) => (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  // El fondo es el color de las esquinas; si son transparentes, blanco.
  const esquinas = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => (data[p * 4 + 3] > 128 ? luz(p * 4) : 1));
  const fondo = esquinas.sort()[1];
  const tinta = Buffer.alloc(w * h * 4, GRIS);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const a = data[i + 3] / 255;
    const distancia = Math.abs((luz(i) * a + fondo * (1 - a)) - fondo);
    tinta[i + 3] = Math.round(255 * Math.min(1, Math.max(0, distancia - 0.06) * 1.7));
  }
  const limpio = await sharp(tinta, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const img = await sharp(limpio).trim({ threshold: 12 }).resize(ANCHO_LOGO * 3, ALTO_LOGO * 3, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
  return { src: `data:image/png;base64,${img.data.toString('base64')}`, ancho: img.info.width / 3, alto: img.info.height / 3 };
}

const caja = (style, ...children) => ({ type: 'div', props: { style: { display: 'flex', flexShrink: 0, ...style }, children } });
const imagen = (src, width, height, style = {}) => ({ type: 'img', props: { src, width, height, style: { flexShrink: 0, ...style } } });
const logos = await Promise.all(readdirSync(carpeta).filter((f) => !f.startsWith('.')).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((f) => enGris(join(carpeta, f))));
const panel = await sharp('public/landing-nueva/informes-ingresos-ocupacion-software-estudio-pilates-1800.webp').jpeg({ quality: 92 }).toBuffer();
const marca = `data:image/svg+xml;base64,${Buffer.from(svgMarca('horizontal', 'color')).toString('base64')}`;
const portada = new ImageResponse(
  caja({ width: '100%', height: '100%', flexDirection: 'column', alignItems: 'center', background: FONDO, overflow: 'hidden' },
    imagen(marca, 314, 64, { marginTop: 58 }),
    caja({ marginTop: 50, height: ALTO_LOGO, alignItems: 'center', justifyContent: 'space-between', width: 960 }, ...logos.map((l) => imagen(l.src, l.ancho, l.alto))),
    caja({ marginTop: 50, borderRadius: 18, overflow: 'hidden', boxShadow: '0 18px 60px rgba(11, 26, 18, .20)' }, imagen(`data:image/jpeg;base64,${panel.toString('base64')}`, 1000, 622)),
  ), { width: 1200, height: 630 });
await sharp(Buffer.from(await portada.arrayBuffer())).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(`${SALIDA}/software-gestion-estudios-pilates-yoga-barre.jpg`);
console.log('✓ miniatura de la portada, con', logos.length, 'logos');
