#!/usr/bin/env node
// Pasa las capturas de e2e/landing-panel-capturas.spec.ts (PNG a 2x) a AVIF + WebP para public/landing-nueva/.
//   node scripts/landing-panel-capturas.mjs <carpeta-con-los-png>
// Los PNG no se suben: se regeneran con la spec cuando cambie el producto.
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';

const origen = process.argv[2];
if (!origen || !existsSync(origen)) { console.error('Uso: node scripts/landing-panel-capturas.mjs <carpeta-con-los-png>'); process.exit(1); }

// «Traer mis datos» va junto a un texto, a media página: solo su columna (en px de la captura a 2x), sin menú ni margen vacío.
// El Inicio es la pantalla del héroe: sin el blanco de debajo de la última tarjeta.
const RECORTES = {
  'traer-datos': { zona: { left: 470, top: 96, width: 1560, height: 1380 }, anchos: [760, 1200] },
  // La Caja en el móvil: de la cabecera a la segunda fila de artículos, sin el menú de abajo tapado a medias.
  'caja-movil': { zona: { left: 0, top: 96, width: 780, height: 1000 }, anchos: [480, 780] },
  inicio: { zona: { left: 0, top: 0, width: 2880, height: 1600 }, anchos: [1000, 1800] },
};
// El nombre con que se publica cada captura (el mismo que usan components/home-nueva/fotos.ts y las páginas de funciones).
const PUBLICADA = {
  inicio: 'panel-software-gestion-estudio-pilates',
  calendario: 'calendario-clases-software-estudio-pilates',
  cobros: 'cobros-cuotas-software-estudio-pilates',
  clientes: 'clientes-bonos-software-estudio-pilates',
  informes: 'informes-ingresos-ocupacion-software-estudio-pilates',
  equipo: 'equipo-instructores-software-estudio-pilates',
  ficha: 'ficha-cliente-software-estudio-pilates',
  planes: 'bonos-membresias-software-estudio-pilates',
  caja: 'tpv-caja-software-estudio-pilates',
  fichajes: 'control-horario-software-estudio-pilates',
  'traer-datos': 'importar-clientes-excel-software-estudio-pilates',
};
const ANCHOS = { movil: [480, 780], escritorio: [1000, 1800] };
for (const fichero of readdirSync(origen).filter((f) => f.endsWith('.png'))) {
  const nombre = basename(fichero, '.png');
  const recorte = RECORTES[nombre];
  const movil = nombre.endsWith('-movil');
  const publicada = PUBLICADA[movil ? nombre.slice(0, -'-movil'.length) : nombre];
  if (!publicada) { console.error(`Sin nombre público para «${nombre}»: añádelo a PUBLICADA.`); process.exitCode = 1; continue; }
  for (const ancho of recorte?.anchos ?? (movil ? ANCHOS.movil : ANCHOS.escritorio)) {
    const salida = join('public/landing-nueva', `${publicada}${movil ? '-movil' : ''}-${ancho}`);
    let img = sharp(join(origen, fichero));
    if (recorte) img = img.extract(recorte.zona);
    img = img.resize({ width: ancho });
    // Texto pequeño sobre blanco: 4:4:4 para que las letras de color no salgan sucias.
    await img.clone().avif({ quality: 56, chromaSubsampling: '4:4:4' }).toFile(`${salida}.avif`);
    await img.clone().webp({ quality: 80, smartSubsample: true }).toFile(`${salida}.webp`);
    console.log('✓', salida);
  }
}
