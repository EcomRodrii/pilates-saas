// Prepara y compila «Tentare Manager», la app de iOS del panel, desde el mismo proyecto que «Tentare».
//
//   npm run app:manager                  → compila para el simulador (no necesita cuenta de Apple)
//   npm run app:manager -- --abrir       → deja el proyecto preparado y lo abre en Xcode; Intro al acabar
//
// Toca ficheros VERSIONADOS de ios/ y los devuelve como estaban al terminar, salga bien o mal.
// ⚠️ No firma, no sube y no envía nada a Apple.
//
// Lo que quita respecto a «Tentare», porque es de la alumna: el widget de la próxima clase, sus atajos
// de Siri, Entrar con Apple, los enlaces universales y las notificaciones (el panel aún no las registra).

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { pngRgb } from './lib/png-rgb.mjs';
import { BUNDLE_MANAGER } from '../lib/app-manager/reglas.ts';
import { equipoDeXcconfig } from '../lib/nativo/compilar-estudio.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOMBRE = 'Manager';
const ASSETS = 'ios/App/App/Assets.xcassets';
const PLIST = 'ios/App/App/Info.plist';
const PERMISOS = 'ios/App/App/App.entitlements';
const PROYECTO = 'ios/App/App.xcodeproj/project.pbxproj';
const PAQUETE_SPM = 'ios/App/CapApp-SPM/Package.swift';
const TOCADOS = [ASSETS, PLIST, PERMISOS, PROYECTO, PAQUETE_SPM];
const XCCONFIG = path.join(REPO, 'ios/identidad.local.xcconfig');
const ABRIR = process.argv.includes('--abrir');

const TEXTOS_DE_PERMISO = {
  NSFaceIDUsageDescription: 'Para desbloquear la app con Face ID si activas el bloqueo.',
  NSCameraUsageDescription: 'Para escanear el QR de acceso de tus clientes y hacer fotos de tu estudio y tu perfil.',
  NSPhotoLibraryUsageDescription: 'Para subir fotos de tu estudio, tus productos y tu perfil.',
  NSPhotoLibraryAddUsageDescription: 'Para guardar en Fotos una imagen que compartes desde la app.',
  NSLocationWhenInUseUsageDescription: 'Para situar tu estudio en el mapa.',
  NSCalendarsFullAccessUsageDescription: 'Para añadir tus clases a tu calendario.',
  NSCalendarsUsageDescription: 'Para añadir tus clases a tu calendario.',
  NSCalendarsWriteOnlyAccessUsageDescription: 'Para añadir tus clases a tu calendario.',
};

function ejecutar(cmd, argv, opciones = {}) {
  console.log(`\n$ ${[cmd, ...argv].join(' ')}`);
  const r = spawnSync(cmd, argv, { cwd: REPO, stdio: 'inherit', ...opciones });
  if (r.status !== 0) throw new Error(`«${cmd}» terminó con error (${r.status ?? r.signal}).`);
}

const leer = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const escribir = (f, s) => fs.writeFileSync(path.join(REPO, f), s);

/** Quita líneas del proyecto de Xcode y falla si no estaban: un cambio de formato no puede colar el widget. */
function sinLineas(texto, patron, cuantas) {
  const lineas = texto.split('\n');
  const fuera = lineas.filter((l) => patron.test(l));
  if (fuera.length < cuantas) throw new Error(`En el proyecto de Xcode no encuentro ${patron}.`);
  return lineas.filter((l) => !patron.test(l)).join('\n');
}

/** El icono de Manager del kit de marca, a 1024 sin transparencia, y el arranque con él en el centro. */
async function componerImagenes() {
  const svg = leer('docs/marca/productos/manager/tentare-manager-icono-app.svg').replace(' rx="26"', '').replace('width="120" height="120"', 'width="1024" height="1024"');
  const fuente = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  // Sin el navegador de Playwright descargado, vale el Chrome del Mac.
  const navegador = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  try {
    const pagina = await navegador.newPage();
    const componer = async (lado, fondo, tam, esquina) => {
      const base64 = await pagina.evaluate(async ({ fuente, lado, fondo, tam, esquina }) => {
        const img = new Image();
        img.src = fuente;
        await img.decode();
        const lienzo = document.createElement('canvas');
        lienzo.width = lado; lienzo.height = lado;
        const ctx = lienzo.getContext('2d');
        ctx.fillStyle = fondo;
        ctx.fillRect(0, 0, lado, lado);
        const x = Math.round((lado - tam) / 2);
        if (esquina) { ctx.beginPath(); ctx.roundRect(x, x, tam, tam, esquina); ctx.clip(); }
        ctx.drawImage(img, x, x, tam, tam);
        const rgba = ctx.getImageData(0, 0, lado, lado).data;
        const rgb = new Uint8Array((rgba.length / 4) * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2]; }
        let binario = '';
        for (let i = 0; i < rgb.length; i += 0x8000) binario += String.fromCharCode(...rgb.subarray(i, i + 0x8000));
        return btoa(binario);
      }, { fuente, lado, fondo, tam, esquina });
      return pngRgb(Buffer.from(base64, 'base64'), lado, lado);
    };
    return {
      icono: await componer(1024, '#F8FAFC', 1024, 0),
      splash: await componer(2732, '#F8FAFC', 400, 0),
      splashOscuro: await componer(2732, '#111827', 400, 90),
    };
  } finally {
    await navegador.close();
  }
}

const sucio = spawnSync('git', ['status', '--porcelain', '--', ...TOCADOS], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
if (sucio) {
  console.error(`✖ Hay cambios sin guardar en lo que este script pisa; guárdalos o descártalos antes:\n${sucio}`);
  process.exit(1);
}

const xcconfigAnterior = fs.existsSync(XCCONFIG) ? fs.readFileSync(XCCONFIG, 'utf8') : null;
const equipo = process.env.TENTARE_APPLE_TEAM_ID || equipoDeXcconfig(xcconfigAnterior ?? '') || '';
const env = { ...process.env, TENTARE_APP_ID: BUNDLE_MANAGER, TENTARE_APP_NAME: NOMBRE, TENTARE_APPLE_TEAM_ID: equipo };
let bien = false;

try {
  const imagenes = await componerImagenes();
  fs.writeFileSync(path.join(REPO, ASSETS, 'AppIcon.appiconset/AppIcon-1024.png'), imagenes.icono);
  fs.writeFileSync(path.join(REPO, ASSETS, 'Splash.imageset/splash.png'), imagenes.splash);
  fs.writeFileSync(path.join(REPO, ASSETS, 'Splash.imageset/splash-oscuro.png'), imagenes.splashOscuro);

  let plist = leer(PLIST);
  for (const [clave, texto] of Object.entries(TEXTOS_DE_PERMISO)) {
    const patron = new RegExp(`(<key>${clave}</key>\\s*<string>)[^<]*(</string>)`);
    if (!patron.test(plist)) throw new Error(`Info.plist ya no tiene ${clave}.`);
    plist = plist.replace(patron, `$1${texto}$2`);
  }
  escribir(PLIST, plist);
  escribir(PERMISOS, leer(PERMISOS).replace(/<dict>[\s\S]*<\/dict>/, '<dict/>'));

  let proyecto = leer(PROYECTO);
  proyecto = sinLineas(proyecto, /TentareWidget\.appex in Embed Foundation Extensions \*\/,/, 1);
  proyecto = sinLineas(proyecto, /^\t{4}7E47A2E2[0-9A-F]+ \/\* PBXTargetDependency \*\/,/, 1);
  proyecto = sinLineas(proyecto, /ProximaClaseIntents\.swift in Sources \*\/,/, 1);
  // Manager también es para iPad (en recepción); «Tentare» es solo de iPhone.
  if (!proyecto.includes('TARGETED_DEVICE_FAMILY = 1;')) throw new Error('En el proyecto de Xcode no encuentro TARGETED_DEVICE_FAMILY.');
  proyecto = proyecto.replaceAll('TARGETED_DEVICE_FAMILY = 1;', 'TARGETED_DEVICE_FAMILY = "1,2";');
  escribir(PROYECTO, proyecto);

  ejecutar('node', ['scripts/identidad-ios.mjs'], { env });
  ejecutar('node', ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'ios'], { env });
  const cambioSpm = spawnSync('git', ['diff', '--stat', '--', PAQUETE_SPM], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  if (cambioSpm) throw new Error(`node_modules no coincide con package.json (faltan plugins). Haz «npm ci».\n${cambioSpm}`);

  if (ABRIR) {
    ejecutar('node', ['node_modules/@capacitor/cli/bin/capacitor', 'open', 'ios'], { env });
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await rl.question('\nProyecto preparado. Cuando termines en Xcode, pulsa Intro para devolverlo a «Tentare». ');
    rl.close();
  } else {
    ejecutar('xcodebuild', [
      'build', '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug',
      '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator',
      '-derivedDataPath', 'build/app-manager', '-quiet',
    ]);
    console.log('\n✔ build/app-manager/Build/Products/Debug-iphonesimulator/App.app');
  }
  bien = true;
} catch (e) {
  console.error(`\n✖ ${e.message}`);
} finally {
  spawnSync('git', ['checkout', '--', ...TOCADOS], { cwd: REPO, stdio: 'inherit' });
  if (xcconfigAnterior !== null) fs.writeFileSync(XCCONFIG, xcconfigAnterior); else fs.rmSync(XCCONFIG, { force: true });
}
process.exit(bien ? 0 : 1);
