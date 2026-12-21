#!/usr/bin/env node
// Pasa las capturas de e2e/editions-capturas.spec.ts (PNG a 2x) a WebP para public/editions/2027/capturas/.
//   node scripts/editions-capturas.mjs <carpeta-con-los-png>
// Usa `cwebp` (libwebp). Los PNG originales no se suben: se regeneran con la spec cuando cambie el producto.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const origen = process.argv[2];
if (!origen || !existsSync(origen)) { console.error('Uso: node scripts/editions-capturas.mjs <carpeta-con-los-png>'); process.exit(1); }
const destino = join(process.cwd(), 'public/editions/2027/capturas');
mkdirSync(destino, { recursive: true });

// Anchos servidos: el móvil se ve a ~300 px (1x y 2x); el panel, dentro de un portátil a media o toda la pantalla.
const ANCHOS = { app: [390, 780], panel: [1200, 1920] };

for (const fichero of readdirSync(origen).filter((f) => f.endsWith('.png'))) {
  const nombre = basename(fichero, '.png');
  const anchos = nombre.startsWith('panel-') ? ANCHOS.panel : ANCHOS.app;
  for (const ancho of anchos) {
    const salida = join(destino, `${nombre}-${ancho}.webp`);
    execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', '-resize', String(ancho), '0', '-metadata', 'none', join(origen, fichero), '-o', salida]);
    console.log('✓', salida.replace(process.cwd() + '/', ''));
  }
}
