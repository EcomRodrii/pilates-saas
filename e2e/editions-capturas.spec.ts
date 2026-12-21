import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';
import { montar, ir } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Las capturas de producto de Tentare Editions 2027 (public/editions/2027/capturas/). NO es una prueba: solo corre con
// EDITIONS_CAPTURAS=<carpeta>, y luego scripts/editions-capturas.mjs las pasa a WebP.
//
//   EDITIONS_CAPTURAS=/tmp/capturas E2E_PORT=3127 npx playwright test e2e/editions-capturas.spec.ts --project=chromium
//
// Los PNG originales se guardan en brand/editions/2027/originales/. La imagen Open Graph (og.jpg, 1200×630) sale de la
// propia portada de la edición, en vista previa con la clave de prueba de playwright.config.ts.
//
// ⚠️ Solo datos inventados: el estudio y las clientas son los de los andamiajes de e2e (socia-completa.ts y
// panel-sembrado.ts). El repositorio es público y en una captura no puede aparecer nunca un estudio ni una persona reales.
// ─────────────────────────────────────────────────────────────────────────────

const CARPETA = process.env.EDITIONS_CAPTURAS;

/** Entra en la vista previa como lo hace el fundador: clave por el formulario POST, nunca en la URL. */
async function entrarEnVistaPrevia(page: Page) {
  await page.goto('/api/editions/vista-previa?edicion=2027');
  await page.getByLabel('Clave').fill('e2e-editions-vista-previa-clave-de-prueba-0001');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL(/\/editions\/2027$/);
}
/** EDITIONS_SOLO=app-inicio,panel-calendario: rehacer solo esas capturas. */
const SOLO = process.env.EDITIONS_SOLO?.split(',');
test.skip(!CARPETA, 'Solo genera las capturas de Tentare Editions con EDITIONS_CAPTURAS');
test.describe.configure({ timeout: 300_000 });

const AMIGAS = {
  activo: true,
  yo: { verMisClases: true, salirEnQuienVa: true, mostrarConexion: true },
  codigo: 'abc.def',
  miNombreUsuario: 'LunaVeloz482',
  misClases: [{ sesionId: SESION_ID, inicio: '2026-12-10T17:00:00Z', clase: 'Reformer' }],
  solicitudes: [{ id: 'comp-1', nombre: 'Lucía' }],
  enviadas: [],
  amigas: [
    { id: 'comp-2', socioId: 's2', nombre: 'Marta Ruiz', conexion: { enLinea: true, texto: 'En línea' }, clases: [{ sesionId: 'ses-1', inicio: '2026-12-10T17:00:00Z', clase: 'Reformer', vaisJuntas: true }] },
    { id: 'comp-3', socioId: 's3', nombre: 'Paula Sanz', conexion: null, clases: null },
  ],
};

// El estudio que siembra el servidor en E2E se llama «Tentare» y la clienta «Ana Test» (lib/studio-seo.ts, socia-lista.ts):
// en una página de Tentare eso confunde. Antes de capturar se cambian esos textos —inventados igual— por otros que se leen
// como un estudio cualquiera. Solo nodos de texto exactos: «Buscar en Tentare» (texto de la app) se queda como está.
const CAMBIOS: Record<string, string> = {
  Tentare: 'Estudio Alma', T: 'A', 'Ana Test': 'Lucía Gómez', 'Calle Test 1': 'Calle del Olivo 12', 'Sala 1 · Tentare': 'Sala 1 · Estudio Alma',
};
async function datosDeEjemplo(page: Page) {
  await page.evaluate((cambios) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodos: Text[] = [];
    while (w.nextNode()) nodos.push(w.currentNode as Text);
    for (const n of nodos) {
      const t = n.data.trim();
      if (t in cambios) n.data = n.data.replace(t, cambios[t]);
    }
  }, CAMBIOS);
}

// El buscador de estudios de la app, con estudios inventados: su foto de portada (e2e/fixtures/editions-portadas, Unsplash) y su logo (e2e/fixtures/editions-logos, dibujados para el ejemplo), como los pinta un estudio real.
const EJEMPLOS = [
  { nombre: 'Estudio Alma', ciudad: 'Madrid', logo: 'alma', foto: 'recepcion', color: '#5b4a3f', d: ['reformer', 'mat'] },
  { nombre: 'Casa Núcleo', ciudad: 'Madrid', logo: 'nucleo', foto: 'reformer', color: '#343825', d: ['reformer'] },
  { nombre: 'Respira Pilates', ciudad: 'Valencia', logo: 'respira', foto: 'sala', color: '#8a5a7a', d: ['mat', 'yoga'] },
  { nombre: 'Sala Gracia', ciudad: 'Barcelona', logo: 'gracia', foto: 'material', color: '#2b5675', d: ['reformer'] },
];
const DESCUBRIR = EJEMPLOS.map((x, i) => ({
  slug: `ejemplo-${i}`, nombre: x.nombre, ciudad: x.ciudad, provincia: null, color: x.color,
  icono: `/__ejemplo/logo/${x.logo}.svg`, foto: `/__ejemplo/foto/${x.foto}.webp`, disciplinas: x.d, recomendado: false,
  clases: [8, 10, 18].map((h, k) => ({ id: `c${i}-${k}`, inicio: `2026-12-12T${String(h - 1).padStart(2, '0')}:00:00Z`, nombre: 'Reformer', disciplina: x.d[0], libres: 2 + i + k })),
}));

async function estudiosDeEjemplo(page: Page) {
  await page.route('**/api/public/app/descubrir**', (r) => r.fulfill({ json: { estudios: DESCUBRIR } }));
  await page.route('**/__ejemplo/logo/*.svg', (r) => r.fulfill({ path: `e2e/fixtures/editions-logos/${new URL(r.request().url()).pathname.split('/').pop()}`, contentType: 'image/svg+xml' }));
  await page.route('**/__ejemplo/foto/**', (r) => r.fulfill({ path: `e2e/fixtures/editions-portadas/${new URL(r.request().url()).pathname.split('/').pop()}`, contentType: 'image/webp' }));
}

async function amigas(page: Page) {
  await page.route('**/api/public/social/nombre-usuario**', (r) => r.fulfill({ json: { nombre: 'LunaVeloz482', elegido: true, cambios: 0 } }));
  await page.route('**/api/public/social/amigas**', (r) => r.fulfill({ json: AMIGAS }));
  await page.route('**/api/public/social/clase/**', (r) => r.fulfill({
    json: { activo: true, companeras: [{ socioId: 's2', nombre: 'Marta Ruiz', amiga: true }, { socioId: 's9', nombre: 'Carla', amiga: false }], otrasSinNombre: 3 },
  }));
}

const APP: Array<{ nombre: string; ruta: string; amigas?: boolean }> = [
  { nombre: 'app-inicio', ruta: '' },
  { nombre: 'app-clases', ruta: '/reservar' },
  { nombre: 'app-membresias', ruta: '/bonos' },
  { nombre: 'app-amigas', ruta: '/amigas', amigas: true },
  { nombre: 'app-qr', ruta: '/perfil/qr' },
  { nombre: 'app-ranking', ruta: '/perfil/ranking' },
  { nombre: 'app-logros', ruta: '/logros' },
  { nombre: 'app-comunidad', ruta: '/comunidad' },
  { nombre: 'app-ondemand', ruta: '/ondemand' },
  { nombre: 'app-privacidad', ruta: '/perfil/privacidad' },
  { nombre: 'app-perfil', ruta: '/perfil' },
  { nombre: 'app-buscar', ruta: '@/app/buscar' },
];

test.describe('app del cliente', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Europe/Madrid' });
  for (const p of APP.filter((x) => !SOLO || SOLO.includes(x.nombre))) {
    test(p.nombre, async ({ page }) => {
      await sembrarSociaCompleta(page, {
        bono: 6, reservada: true, conTarjeta: true, conversaciones: 2, recibos: 2, posts: 2, relojMadrid: true,
        historial: [
          { inicio: '2026-12-01T08:00:00Z', estado: 'ASISTIDA' },
          { inicio: '2026-12-03T08:00:00Z', estado: 'ASISTIDA' },
          { inicio: '2026-12-05T09:00:00Z', estado: 'ASISTIDA' },
          { inicio: '2026-12-08T08:00:00Z', estado: 'ASISTIDA' },
        ],
      });
      await encenderDisenoNuevo(page);
      if (p.amigas) await amigas(page);
      await estudiosDeEjemplo(page);
      await page.goto(p.ruta.startsWith('@') ? p.ruta.slice(1) : `/portal/${SLUG}${p.ruta}`);
      await expect(page.locator('main')).toBeVisible({ timeout: 240_000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.clock.runFor(2000);
      await page.waitForTimeout(800);
      await datosDeEjemplo(page);
      await page.screenshot({ path: `${CARPETA}/${p.nombre}.png` });
    });
  }
});

test.describe('panel', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'Europe/Madrid' });
  const PANEL: Array<{ nombre: string; ruta: string; accion?: (page: Page) => Promise<void> }> = [
  { nombre: 'panel-membresias', ruta: 'productos' },
  { nombre: 'panel-cuota', ruta: 'productos', accion: async (p) => { await p.getByText('Mensual ilimitado').first().click(); } },
  { nombre: 'panel-calendario', ruta: 'calendario' },
  { nombre: 'panel-crear-clase', ruta: 'calendario', accion: async (p) => { await p.getByRole('button', { name: /Crear clase/ }).first().click(); await p.waitForTimeout(500); await p.getByText(/^Clase semanal/).first().click().catch(() => {}); } },
  { nombre: 'panel-clientas', ruta: 'clientas' },
  { nombre: 'panel-centro', ruta: 'centro-de-control' },
  { nombre: 'panel-apariencia', ruta: 'configuracion/apariencia' },
  { nombre: 'panel-proteccion', ruta: 'configuracion/proteccion-datos' },
  { nombre: 'panel-altas', ruta: 'configuracion?tab=altas' },
  { nombre: 'panel-crecimiento', ruta: 'configuracion?tab=crecimiento-web&vista=resultados' },
  { nombre: 'panel-autopilot', ruta: 'configuracion?tab=crecimiento-web&vista=autopilot' },
];
// El panel sembrado (e2e/panel-sembrado.ts) llama «Cloe» a la propietaria y «Pilates Centro» al estudio: en la edición
// todo va con el mismo estudio de ejemplo que la app.
const CAMBIOS_PANEL: Record<string, string> = { Cloe: 'Elena', cloe: 'elena', 'Pilates Centro': 'Estudio Alma', 'pilates-centro': 'estudio-alma' };
// Origen de las clientas nuevas (Crecimiento F1), inventado: lo pinta «Cómo le va a tu página».
const ORIGENES = [
  { origen: 'instagram', altas: 9, con_reserva: 7, con_compra: 5, ingresos_30_dias: 412 },
  { origen: 'google', altas: 6, con_reserva: 5, con_compra: 4, ingresos_30_dias: 356 },
  { origen: 'recomendacion', altas: 4, con_reserva: 4, con_compra: 3, ingresos_30_dias: 267 },
  { origen: null, altas: 3, con_reserva: 2, con_compra: 1, ingresos_30_dias: 89 },
];
  for (const { nombre, ruta, accion } of PANEL.filter((x) => !SOLO || SOLO.includes(x.nombre))) {
    test(nombre, async ({ page }) => {
      await montar(page);
      await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }),
      }));
      await page.route('**/rest/v1/rpc/clientas_nuevas_por_origen**', (r) => r.fulfill({ json: ORIGENES }));
      await ir(page, ruta);
      await page.locator('aside[data-panel-menu]').waitFor({ state: 'attached', timeout: 240_000 }).catch(() => {});
      await page.waitForFunction(() => !document.querySelector('.animate-pulse:not([data-en-vivo])'), null, { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(1200);
      if (accion) { await accion(page).catch(() => {}); await page.waitForTimeout(1200); }
      await page.evaluate((cambios) => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const nodos: Text[] = [];
        while (w.nextNode()) nodos.push(w.currentNode as Text);
        for (const n of nodos) for (const [de, a] of Object.entries(cambios)) if (n.data.includes(de)) n.data = n.data.split(de).join(a);
      }, CAMBIOS_PANEL);
      await page.screenshot({ path: `${CARPETA}/${nombre}.png` });
    });
  }
});

test.describe('imagen para redes', () => {
  test.use({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  test('og', async ({ page }) => {
    // Un solo fotograma, quieto: el mismo que ve quien pide menos movimiento.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await entrarEnVistaPrevia(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
    await page.evaluate(() => document.fonts.ready);
    // La portada en 1200×630: el cartel con su sello y la línea de la edición; sin franja, foto ni móvil.
    await page.addStyleTag({ content: `
      .fe27-franja, .fe-vp, .fe-saltar, .fe-barra, .fe27-portada-escena { display: none !important; }
      .fe27-portada { height: 630px; overflow: hidden; }
      .fe27-portada-cab { padding-top: 64px; }
      .fe27-portada-titulo { font-size: 200px; }
      .fe27-portada-sello.fe27-pegatina { width: 190px; top: 60px; }
      .fe27-portada-marca { font-size: 30px; padding-top: 40px; }
    ` });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${CARPETA}/og.png` });
    await page.screenshot({ path: `${CARPETA}/og.jpg`, type: 'jpeg', quality: 86 });
  });
});

// Revisión antes del PR: la página entera a 390 y 1440 px y la comprobación de enlaces (internos responden, anclas existen).
test.describe('revisión', () => {
  for (const ancho of [390, 1440]) {
    test(`edición y archivo a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await entrarEnVistaPrevia(page);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      // Que carguen las fotos diferidas: se recorre la página antes de la captura entera.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await page.waitForLoadState('networkidle').catch(() => {});
      // Solo las que se pintan: una diferida dentro de algo oculto (el tercer iPhone del abanico en el móvil) no carga nunca.
      await page.evaluate(() => Promise.all([...document.images].filter((i) => i.getClientRects().length > 0).map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${CARPETA}/revision-2027-${ancho}.png`, fullPage: true });
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(desborde, 'scroll horizontal').toBeLessThanOrEqual(0);
      await page.goto('/editions');
      await page.screenshot({ path: `${CARPETA}/revision-archivo-${ancho}.png`, fullPage: true });
    });
  }

  for (const ancho of [390, 1440]) {
    test(`estantería a ${ancho}px: la pila, sacar, dar la vuelta`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await entrarEnVistaPrevia(page);
      await page.goto('/editions');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      await page.waitForTimeout(1600);
      await page.screenshot({ path: `${CARPETA}/estante-${ancho}-1.png` });
      await page.getByRole('button', { name: /Tentare Editions 2027/ }).click();
      await page.waitForTimeout(1100);
      await page.screenshot({ path: `${CARPETA}/estante-${ancho}-2.png` });
      await page.getByRole('button', { name: /Tentare Editions 2027/ }).click();
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${CARPETA}/estante-${ancho}-3.png` });
      await page.keyboard.press('Escape');
      // La de detrás asoma por arriba: con el teclado se trae delante sin depender de dónde cae el clic.
      await page.getByRole('button', { name: /Invierno 26/ }).focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1100);
      await page.screenshot({ path: `${CARPETA}/estante-${ancho}-4.png` });
    });
  }

  test('enlaces', async ({ page }) => {
    await entrarEnVistaPrevia(page);
    const malos: string[] = [];
    for (const ruta of ['/editions/2027', '/editions']) {
      await page.goto(ruta);
      // Que sea la página de verdad y no una pantalla de error sin enlaces.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      const hrefs = await page.$$eval('a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')!))]);
      for (const h of hrefs) {
        if (h.startsWith('#')) {
          if (h.length > 1 && !(await page.locator(`[id="${h.slice(1)}"]`).count())) malos.push(`${ruta} → ${h} (ancla sin destino)`);
        } else if (h.startsWith('/')) {
          const r = await page.request.get(h, { maxRedirects: 5 });
          if (r.status() >= 400) malos.push(`${ruta} → ${h} (${r.status()})`);
        }
      }
    }
    expect(malos).toEqual([]);
  });
});
