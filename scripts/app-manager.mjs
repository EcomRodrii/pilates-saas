// Prepara y compila «Tentare Manager», la app de iOS del panel, desde el mismo proyecto que «Tentare».
//
//   npm run app:manager                  → compila para el simulador (no necesita cuenta de Apple)
//   npm run app:manager -- --abrir       → deja el proyecto preparado y lo abre en Xcode; Intro al acabar
//   npm run app:manager -- --archivar    → la compilación para la App Store, firmada y comprobada, en build/app-manager
//   npm run app:manager -- --archivar --subir → además la sube a App Store Connect (TestFlight)
//
// Toca ficheros VERSIONADOS de ios/ y los devuelve como estaban al terminar, salga bien o mal.
// ⚠️ `--archivar` firma con la cuenta de Apple y, la primera vez, crea allí el App ID. `--subir` necesita la ficha de
// la app ya creada. Nada de esto envía la app a revisión: eso se hace a mano en App Store Connect.
//
// Lo que quita respecto a «Tentare», porque es de la alumna: el widget de la próxima clase, sus atajos
// de Siri, Entrar con Apple y los enlaces universales. Los avisos se quedan: son los del equipo.

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { pngRgb } from './lib/png-rgb.mjs';
import { BUNDLE_MANAGER } from '../lib/app-manager/reglas.ts';
import { entitlementsDeManager, equipoDeXcconfig, manifiestoDeManager, numeroDeBuild, opcionesDeExport } from '../lib/nativo/compilar-estudio.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOMBRE = 'Manager';
const ASSETS = 'ios/App/App/Assets.xcassets';
const PLIST = 'ios/App/App/Info.plist';
const PERMISOS = 'ios/App/App/App.entitlements';
const PROYECTO = 'ios/App/App.xcodeproj/project.pbxproj';
const PAQUETE_SPM = 'ios/App/CapApp-SPM/Package.swift';
const PRIVACIDAD = 'ios/App/App/PrivacyInfo.xcprivacy';
const TOCADOS = [ASSETS, PLIST, PERMISOS, PROYECTO, PAQUETE_SPM, PRIVACIDAD];
const XCCONFIG = path.join(REPO, 'ios/identidad.local.xcconfig');
const ABRIR = process.argv.includes('--abrir');
const ARCHIVAR = process.argv.includes('--archivar');
const SUBIR = process.argv.includes('--subir');
/** La versión que se ve en la App Store. Manager lleva la suya: la del proyecto es la de «Tentare». */
const VERSION = '1.0';
const SALIDA = path.join(REPO, 'build/app-manager');

/** Lo que la app de la alumna recoge y Manager no: aquí nadie paga, compra, hace su valoración ni chatea. */
const DATOS_QUE_NO_RECOGE = [
  'NSPrivacyCollectedDataTypePaymentInfo', 'NSPrivacyCollectedDataTypePurchaseHistory',
  'NSPrivacyCollectedDataTypeFitness', 'NSPrivacyCollectedDataTypeEmailsOrTextMessages',
];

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
  const svg = leer('docs/marca/productos/manager/tentare-manager-icono-app.svg').replace(/(<rect [^>]*?) rx="[\d.]+"/, '$1');
  // Las esquinas las redondea iOS: si el dibujo las trae, asoman en la App Store.
  if (!/^<svg [^>]*width="1024" height="1024"/.test(svg) || /<rect [^>]*rx=/.test(svg)) throw new Error('El icono de Manager ha cambiado de forma.');
  const fuente = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  // Sin el navegador de Playwright descargado, vale el Chrome del Mac; sin GPU, que con ella el borde sale dentado.
  const navegador = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }));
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
      icono: await componer(1024, '#FFFFFF', 1024, 0),
      splash: await componer(2732, '#FFFFFF', 400, 0),
      splashOscuro: await componer(2732, '#111827', 400, 90),
    };
  } finally {
    await navegador.close();
  }
}

/** Archiva, exporta el IPA a disco y COMPRUEBA lo firmado; solo entonces, y si se pide, lo sube. */
function archivar() {
  const build = numeroDeBuild();
  const archivo = path.join(SALIDA, `Manager-${build}.xcarchive`);
  ejecutar('xcodebuild', [
    'archive', '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release',
    '-destination', 'generic/platform=iOS', '-archivePath', archivo, '-allowProvisioningUpdates', '-quiet',
    `MARKETING_VERSION=${VERSION}`, `CURRENT_PROJECT_VERSION=${build}`,
  ]);
  const exportar = (destino) => {
    const opciones = path.join(SALIDA, `ExportOptions-${destino}.plist`);
    const carpeta = path.join(SALIDA, `${destino}-${build}`);
    fs.writeFileSync(opciones, opcionesDeExport(equipo, destino));
    ejecutar('xcodebuild', ['-exportArchive', '-archivePath', archivo, '-exportOptionsPlist', opciones, '-exportPath', carpeta, '-allowProvisioningUpdates']);
    return carpeta;
  };
  const carpeta = exportar('export');
  const ipa = fs.readdirSync(carpeta).find((f) => f.endsWith('.ipa'));
  if (!ipa) throw new Error('La exportación no dejó ningún .ipa.');
  ejecutar('unzip', ['-q', path.join(carpeta, ipa), '-d', path.join(carpeta, 'ipa')]);
  const app = path.join(carpeta, 'ipa/Payload/App.app');
  const dato = (clave) => spawnSync('plutil', ['-extract', clave, 'raw', path.join(app, 'Info.plist')], { encoding: 'utf8' }).stdout.trim();
  const firma = spawnSync('codesign', ['-d', '--entitlements', ':-', app], { encoding: 'utf8' });
  const { problemas } = entitlementsDeManager(`${firma.stdout}\n${firma.stderr}`);
  if (dato('CFBundleIdentifier') !== BUNDLE_MANAGER) problemas.push(`es la app ${dato('CFBundleIdentifier')}, no ${BUNDLE_MANAGER}`);
  if (dato('CFBundleShortVersionString') !== VERSION || dato('CFBundleVersion') !== build) problemas.push('la versión no es la pedida');
  if (fs.existsSync(path.join(app, 'PlugIns'))) problemas.push('lleva el widget de la alumna');
  if (problemas.length) throw new Error(`El IPA no está bien: ${problemas.join('; ')}. No se sube.`);
  console.log(`\n✔ Manager ${VERSION} (${build}) firmada y comprobada: ${path.join(carpeta, ipa)}`);
  if (!SUBIR) return;
  exportar('upload');
  console.log(`\n✔ Subida a App Store Connect: ${BUNDLE_MANAGER} ${VERSION} (${build}). Aparece en TestFlight al procesarse.`);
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
if (ARCHIVAR && !/^[A-Z0-9]{10}$/.test(equipo)) {
  console.error('✖ Falta el equipo de Apple (TENTARE_APPLE_TEAM_ID).');
  process.exit(1);
}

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
  escribir(PERMISOS, leer(PERMISOS).replace(/<dict>[\s\S]*<\/dict>/, '<dict>\n\t<key>aps-environment</key>\n\t<string>development</string>\n</dict>'));
  escribir(PRIVACIDAD, manifiestoDeManager(leer(PRIVACIDAD), DATOS_QUE_NO_RECOGE));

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
  } else if (ARCHIVAR) {
    archivar();
  } else {
    ejecutar('xcodebuild', [
      'build', '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug',
      '-sdk', 'iphonesimulator', '-destination', 'generic/platform=iOS Simulator',
      '-derivedDataPath', 'build/app-manager', '-quiet', `MARKETING_VERSION=${VERSION}`,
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
