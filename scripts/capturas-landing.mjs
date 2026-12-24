// Genera las capturas de producto de la landing (AVIF + WebP) desde los PNG
// crudos que deja e2e/landing-capturas.spec.ts.
//
//   1. Arranca el servidor de desarrollo con el estudio de muestra:
//        E2E_COLOR_PRIMARIO=#214E36 E2E_PORTADA_URL=/landing/fotos/sala-pilates-reformers-madera-cierre-1280.webp \
//        E2E_PORT=3219 npm run dev   (con las variables de e2e de playwright.config.ts)
//   2. CAPTURAS_LANDING=<carpeta> E2E_PORT=3219 npx playwright test e2e/landing-capturas.spec.ts --project=chromium --workers=1
//   3. node scripts/capturas-landing.mjs <carpeta>
//
// Los datos son 100 % de muestra (los andamiajes de e2e: nombres inventados,
// `@example.com`, estudio ficticio). Nunca se capturan datos reales: el repo es
// público. Los PNG crudos NO se versionan, solo los derivados, sin metadatos.
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ENTRADA = process.argv[2];
if (!ENTRADA) { console.error('Uso: node scripts/capturas-landing.mjs <carpeta-de-png-crudos>'); process.exit(1); }
const SALIDA = new URL('../public/landing/capturas/', import.meta.url).pathname;

const MOVIL = [390, 780];

// Las capturas de la app salen a 402 × 815 pt (e2e/landing-capturas.spec.ts): la pantalla
// del iPhone 17 Pro menos los 59 pt de la barra de estado. Aquí se le añade ese hueco
// arriba para que queden a 402 × 874, la pantalla entera, y el marco
// (components/ui/marco-iphone.tsx) pinte la hora y la isla sin tapar la cabecera.
const BARRA_ESTADO = 59 * 3;

// Las que usan las páginas (components/web/home/piezas.tsx, CAPTURAS_APP). v4: 24-dic-2026, la app con el buscador arriba, la reserva en su
// propia pantalla y el verde de Tentare (E2E_COLOR_PRIMARIO=#214E36). El hueco de la barra de estado se rellena con el color de arriba de cada pantalla.
export const CAPTURAS = {
  'app-alumna-inicio-v4': { crudo: 'app-inicio', anchos: MOVIL },
  'app-alumna-reservar-v4': { crudo: 'app-horario-manana', anchos: MOVIL },
  'app-alumna-mi-plan-v4': { crudo: 'app-plan-al-dia', anchos: MOVIL },
  'app-alumna-elegir-reformer-v4': { crudo: 'app-elegir-reformer-4', anchos: MOVIL },
  'app-alumna-perfil-v4': { crudo: 'app-perfil', anchos: MOVIL },
};

await mkdir(SALIDA, { recursive: true });
for (const [nombre, { crudo, anchos }] of Object.entries(CAPTURAS)) {
  const origen = sharp(join(ENTRADA, `${crudo}.png`)).removeAlpha();
  const [r0, g0, b0] = await origen.clone().extract({ left: 600, top: 2, width: 1, height: 1 }).raw().toBuffer();
  const base = origen.extend({ top: BARRA_ESTADO, background: { r: r0, g: g0, b: b0 } });
  const buf = await base.png().toBuffer();
  for (const ancho of anchos) {
    const r = sharp(buf).resize({ width: ancho, withoutEnlargement: true });
    const webp = await r.clone().webp({ quality: 80, effort: 6 }).toBuffer();
    const avif = await r.clone().avif({ quality: 52, effort: 4 }).toBuffer();
    await writeFile(join(SALIDA, `${nombre}-${ancho}.webp`), webp);
    await writeFile(join(SALIDA, `${nombre}-${ancho}.avif`), avif);
    console.log(`${nombre}-${ancho}: webp ${(webp.length / 1024).toFixed(0)} KB · avif ${(avif.length / 1024).toFixed(0)} KB`);
  }
}
