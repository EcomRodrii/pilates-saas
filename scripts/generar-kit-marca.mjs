// Escribe los SVG de docs/marca/ desde el mismo dibujo que pinta la app
// (components/marca/dibujo.ts).
//
//   node --experimental-strip-types scripts/generar-kit-marca.mjs
//
// Después: scripts/regenerar-marca.mjs, scripts/exportar-redes.mjs e
// iconos-ios, que sacan los PNG de estos SVG.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dibujoMarca, encuadre, svgMarca } from '../components/marca/dibujo.ts';

const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs/marca');
const escribe = (rel, svg) => {
  const ruta = path.join(KIT, rel);
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, `${svg}\n`);
};

/** Símbolo sobre una placa cuadrada de 1024. `ocupa` = ancho del símbolo. */
function placa(fondo, tinta, ocupa, radio = 224, producto = '') {
  const [x, y, w, h] = encuadre('isotipo');
  const escala = (1024 * ocupa) / w;
  const uid = `placa-${tinta}${producto}`;
  const relleno = Array.isArray(fondo)
    ? `<defs><linearGradient id="${uid}-fondo" x1="0" y1="0" x2="1" y2="1">${fondo.map((c, i) => `<stop offset="${i / (fondo.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="1024" height="1024" rx="${radio}" fill="url(#${uid}-fondo)"/>`
    : `<rect width="1024" height="1024" rx="${radio}" fill="${fondo}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024" role="img" aria-label="Tentare">${relleno}`
    + `<g transform="translate(${512 - (w * escala) / 2} ${512 - (h * escala) / 2}) scale(${escala}) translate(${-x} ${-y})">${dibujoMarca({ formato: 'isotipo', tinta, uid })}</g></svg>`;
}

const ROSA = ['#FF5CAF', '#FF2A93', '#EA0A7E'];
const OSCURO = '#0F0F23';

escribe('isotipo/tentare-isotipo-degradado.svg', svgMarca('isotipo', 'color'));
escribe('isotipo/tentare-isotipo-negativo.svg', svgMarca('isotipo', 'negativo'));
escribe('isotipo/tentare-isotipo-blanco.svg', svgMarca('isotipo', 'blanco'));
escribe('isotipo/tentare-isotipo-tinta.svg', svgMarca('isotipo', 'tinta'));

for (const formato of ['horizontal', 'vertical']) {
  escribe(`${formato}/tentare-${formato}-degradado.svg`, svgMarca(formato, 'color'));
  escribe(`${formato}/tentare-${formato}-blanco.svg`, svgMarca(formato, 'blanco'));
  escribe(`${formato}/tentare-${formato}-tinta.svg`, svgMarca(formato, 'tinta'));
}

escribe('icono-app/tentare-icono-claro.svg', placa('#FFFFFF', 'color', 0.72));
escribe('icono-app/tentare-icono-color.svg', placa(ROSA, 'blanco', 0.72));
escribe('icono-app/tentare-icono-oscuro.svg', placa(OSCURO, 'color', 0.72));

// Favicon: el símbolo solo se lee igual en una pestaña clara y en una oscura;
// la placa blanca es la versión para donde haga falta fondo.
const [x, y, w, h] = encuadre('isotipo');
const aire = (w - h) / 2;
escribe('favicon/tentare-favicon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="${x} ${y - aire} ${w} ${w}">${dibujoMarca({ formato: 'isotipo', tinta: 'color', uid: 'favicon' })}</svg>`);
escribe('favicon/tentare-favicon-placa.svg', placa('#FFFFFF', 'color', 0.84));

for (const producto of ['core', 'manager', 'network']) {
  const base = `productos/${producto}/tentare-${producto}`;
  // Manager es verde azulado, para no confundir su icono con el de «Tentare», la app de la alumna.
  const color = producto === 'manager' ? 'manager' : 'color';
  for (const formato of ['horizontal', 'vertical']) {
    escribe(`${base}-${formato}.svg`, svgMarca(formato, color, producto, `${producto}-${formato}`));
    escribe(`${base}-${formato}-tinta.svg`, svgMarca(formato, 'tinta', producto, `${producto}-${formato}-tinta`));
  }
  escribe(`${base}-isotipo.svg`, svgMarca('isotipo', color, undefined, `${producto}-isotipo`));
  escribe(`${base}-icono-app.svg`, placa('#FFFFFF', color, 0.72, 224, producto));
}

console.log('docs/marca regenerado');

// Los nombres antiguos del kit que aún pueda tener alguien enlazados.
escribe('isotipo/tentare-isotipo-magenta.svg', svgMarca('isotipo', 'color', undefined, 'isotipo-magenta'));
escribe('isotipo/tentare-isotipo-turquesa.svg', svgMarca('isotipo', 'color', undefined, 'isotipo-turquesa'));
for (const formato of ['horizontal', 'vertical']) {
  escribe(`productos/studio/tentare-studio-${formato}.svg`, svgMarca(formato, 'color', undefined, `studio-${formato}`));
  escribe(`productos/studio/tentare-studio-${formato}-tinta.svg`, svgMarca(formato, 'tinta', undefined, `studio-${formato}-tinta`));
  escribe(`productos/interno/tentare-interno-${formato}.svg`, svgMarca(formato, 'color', undefined, `interno-${formato}`));
  escribe(`productos/interno/tentare-interno-${formato}-tinta.svg`, svgMarca(formato, 'tinta', undefined, `interno-${formato}-tinta`));
}
for (const p of ['studio', 'interno']) {
  escribe(`productos/${p}/tentare-${p}-isotipo.svg`, svgMarca('isotipo', 'color', undefined, `${p}-isotipo`));
  escribe(`productos/${p}/tentare-${p}-icono-app.svg`, placa('#FFFFFF', 'color', 0.72, 224, p));
}
escribe('aplicaciones/tentare-avatar.svg', placa(ROSA, 'blanco', 0.62, 512, 'avatar'));
escribe('aplicaciones/tentare-sello.svg', placa('#FFFFFF', 'color', 0.62, 512, 'sello'));
escribe('aplicaciones/tentare-firma-correo.svg', svgMarca('horizontal', 'color', undefined, 'firma'));
escribe('aplicaciones/tentare-marca-agua.svg', svgMarca('isotipo', 'tinta', undefined, 'marca-agua').replace('<svg ', '<svg opacity="0.12" '));
