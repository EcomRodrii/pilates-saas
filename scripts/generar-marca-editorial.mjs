import { mkdir, writeFile, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { dibujoMarca, encuadre, svgMarca } from '../components/marca/dibujo.ts';
import { AUTOR_BLOG, RUTA_AUTOR } from '../lib/blog/autor.ts';
import { LEGAL } from '../lib/legal-info.ts';

// Ejecutar con node --experimental-strip-types scripts/generar-marca-editorial.mjs
const destino = 'public/marca';
await mkdir(destino, { recursive: true });
const variantes = [['degradado', 'color'], ['tinta', 'tinta'], ['blanco', 'blanco']];
const archivos = [];
for (const [nombre, tinta] of variantes) {
  const base = `tentare-horizontal-${nombre}`;
  const svg = svgMarca('horizontal', tinta);
  await writeFile(join(destino, base + '.svg'), svg);
  await sharp(Buffer.from(svg)).resize({ width: 2400 }).png().toFile(join(destino, base + '.png'));
  archivos.push(base + '.svg', base + '.png');
}
const [x, y, w, h] = encuadre('isotipo');
for (const [nombre, tinta, fondo] of [['color', 'color', '#FFFFFF'], ['oscuro', 'color', '#0B0B1F'], ['claro', 'tinta', '#FFFFFF']]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${fondo}"/><svg x="190" y="190" width="644" height="644" viewBox="${[x,y,w,h].join(' ')}" preserveAspectRatio="xMidYMid meet">${dibujoMarca({ formato: 'isotipo', tinta, uid: 'avatar-' + nombre })}</svg></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(join(destino, `tentare-avatar-${nombre}.png`));
  archivos.push(`tentare-avatar-${nombre}.png`);
}
const leeme = 'Tentare\nLogos horizontales en SVG y PNG de 2400 px. Avatares de 1024 px.\nUsa blanco sobre fondo oscuro y tinta sobre fondo claro. Conserva las proporciones.\nMarca y recursos: ' + LEGAL.url + '/marca\n';
await writeFile(join(destino, 'LEEME.txt'), leeme);
const temporal = await mkdtemp(join(tmpdir(), 'tentare-marca-'));
try {
  for (const archivo of [...archivos, 'LEEME.txt']) await copyFile(join(destino, archivo), join(temporal, archivo));
  // zip escribe un archivo nuevo en el directorio temporal.
  execFileSync('zip', ['-X', '-q', 'tentare-logos.zip', ...archivos, 'LEEME.txt'], { cwd: temporal });
  await copyFile(join(temporal, 'tentare-logos.zip'), join(destino, 'tentare-logos.zip'));
} finally {
  await rm(temporal, { recursive: true, force: true });
}
const escapar = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
await writeFile(join(destino, 'ficha-tentare.html'), `<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ficha de Tentare</title>
<h1>Tentare</h1>
<p>Software español de gestión para estudios boutique de Pilates, yoga y barre. Incluye reservas, bonos, cuotas, cobros, facturación y equipo, con una app para clientes.</p>
<h2>Fundador</h2><p>${escapar(AUTOR_BLOG.nombre)}, fundador de Tentare, Barcelona, España.</p>
<p><a href="${escapar(LEGAL.url + RUTA_AUTOR)}">Perfil del fundador</a></p>
<p><a href="${escapar(LEGAL.url + '/prensa')}">Sala de prensa y contacto</a></p>
<p><a href="${escapar(LEGAL.url + '/marca')}">Recursos de marca</a></p></html>\n`);
