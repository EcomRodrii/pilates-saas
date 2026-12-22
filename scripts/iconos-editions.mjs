// Saca los logos y los iconos de pestaña de Tentare Editions.
//
//   node scripts/iconos-editions.mjs
//
// Regla: el símbolo de Tentare no cambia nunca de forma; cada edición lo pinta con su propio material, y ese es el logo y
// el favicon de su página. El arte se dibuja en Affinity (brand/editions/logos/tentare-editions-logos.af) y se exporta
// entero a tentare-editions-logos.webp: un panel de 1640 px por edición, en el orden de EDICIONES_ARTE. Aquí solo se
// recorta y se escala. Para una edición nueva: un panel más en Affinity, una entrada más aquí.
//
// Los iconos van por convención de fichero de Next (icon1…4.png y apple-icon.png junto a page.tsx): sustituyen a los de
// app/ solo en esa ruta. Los de /editions quedan detrás de la puerta de publicación igual que la página (proxy.ts).
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTE = path.join(REPO, 'brand/editions/logos/tentare-editions-logos.webp');
const PANEL = 1640;
const FAVICONS = [256, 48, 32, 16]; // icon1.png … icon4.png, como en app/
const APPLE = 180;

const ESTRELLAS = [[22, 30, 1.1], [58, 16, 0.7], [104, 24, 0.9], [150, 38, 1.3], [164, 84, 0.7], [34, 146, 1.2], [78, 162, 0.8], [128, 156, 1.1], [160, 138, 0.8], [14, 92, 0.8]]
  .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="0.8"/>`).join('');

/** Paneles del arte, de izquierda a derecha. `fondo` es la placa del icono de iPhone (opaca: iOS pone las esquinas). */
const EDICIONES_ARTE = [
  {
    app: 'app/editions/2027', logo: 'public/editions/2027/logo.webp',
    fondo: `<defs><radialGradient id="f" cx="0.5" cy="0.35" r="0.9"><stop offset="0" stop-color="#1c2668"/><stop offset="0.55" stop-color="#0b0f33"/><stop offset="1" stop-color="#05060f"/></radialGradient></defs><rect width="180" height="180" fill="url(#f)"/>${ESTRELLAS}`,
  },
  {
    app: 'app/edicion/invierno-26', logo: 'public/edicion/invierno-26/logo.webp',
    fondo: '<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d3e8f8"/></linearGradient></defs><rect width="180" height="180" fill="url(#f)"/>',
  },
  {
    app: 'app/editions', logo: 'public/editions/logo.webp',
    fondo: '<rect width="180" height="180" fill="#fff"/>',
    // Negro sobre una pestaña oscura no se ve: el del archivo lleva placa blanca, como el favicon general de Tentare.
    placa: true,
  },
];

const centrado = async (lado, simbolo, ancho, fondo) => {
  const base = fondo ? sharp(Buffer.from(fondo)) : sharp({ create: { width: lado, height: lado, channels: 4, background: '#0000' } });
  const dibujo = await sharp(simbolo).resize({ width: Math.round(lado * ancho), kernel: 'lanczos3' }).toBuffer();
  return base.composite([{ input: dibujo, gravity: 'centre' }]).png({ compressionLevel: 9 }).toBuffer();
};
const svg = (lado, dentro) => `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 180 180">${dentro}</svg>`;

await Promise.all(EDICIONES_ARTE.map(async ({ app, logo, fondo, placa }, i) => {
  const recorte = await sharp(ARTE).extract({ left: i * PANEL, top: 0, width: PANEL, height: 1120 }).png().toBuffer();
  const simbolo = await sharp(recorte).trim({ threshold: 0 }).png().toBuffer();
  await mkdir(path.join(REPO, path.dirname(logo)), { recursive: true });
  await sharp(simbolo).resize({ width: 480 }).webp({ quality: 90, alphaQuality: 100 }).toFile(path.join(REPO, logo));
  await Promise.all(FAVICONS.map(async (lado, n) => {
    const png = placa
      ? await centrado(lado, simbolo, 0.84, svg(lado, '<rect width="180" height="180" rx="40" fill="#fff"/>'))
      : await centrado(lado, simbolo, 1);
    await sharp(png).toFile(path.join(REPO, app, `icon${n + 1}.png`));
  }));
  await sharp(await centrado(APPLE, simbolo, 0.74, svg(APPLE, fondo))).flatten({ background: '#fff' }).toFile(path.join(REPO, app, 'apple-icon.png'));
  const { width, height } = await sharp(path.join(REPO, logo)).metadata();
  console.log(`${logo} ${width}×${height}`);
}));
