import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';
import { STUDIO_ID as PANEL_ESTUDIO, instanteDeHoy, instanteDelLunesDeEstaSemana, montar, ir } from './panel-sembrado';
import { SLUG as SLUG_LISTA, SOCIO_ID, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { clase, json as jsonManager, montar as montarManager } from './manager-sembrado';
import { camaraQueEnsena, QR_E2E } from './camara-falsa';
import { leerMedidas, medirCarga } from './editions-medidas';
import { correoReserva } from '../lib/emails/estudio/clase';

// ─────────────────────────────────────────────────────────────────────────────
// Las capturas de producto de Tentare Editions 2027 (public/editions/2027/capturas/). NO es una prueba: solo corre con
// EDITIONS_CAPTURAS=<carpeta>, y luego scripts/editions-capturas.mjs las pasa a WebP.
//
//   NODE_OPTIONS="--import ./e2e/editions-directorio.mjs" EDITIONS_CAPTURAS=/tmp/capturas E2E_PORT=3127 \
//     npx playwright test e2e/editions-capturas.spec.ts --project=chromium --workers=1
//
// El NODE_OPTIONS solo hace falta para las de /estudios, que lee la base en el servidor (e2e/editions-directorio.mjs).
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
/** EDITIONS_SOLO=app-inicio,panel-semana: rehacer solo esas capturas. */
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

const respuesta = (cuerpo: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

// La semana de un estudio que da las cuatro disciplinas. El reloj, el martes de esta semana a las 10:20.
async function semanaDeEjemplo(page: Page) {
  const lunes = instanteDelLunesDeEstaSemana(0).getTime();
  const en = (dia: number, h: number, m: number) => new Date(lunes + ((dia * 24 + h) * 60 + m) * 60_000).toISOString();
  const TIPOS = [['r', 'Reformer', '#F7A6C4'], ['m', 'Mat', '#7FB2E5'], ['y', 'Yoga', '#8FC98A'], ['b', 'Barre', '#E8B45C']]
    .map(([id, nombre, color]) => ({ id: `tc-${id}`, studio_id: PANEL_ESTUDIO, nombre, duracion_min: 50, color, activo: true }));
  const DIA: Array<[string, number, number, number]> = [['r', 8, 0, 6], ['m', 9, 30, 12], ['y', 11, 0, 12], ['r', 17, 0, 6], ['b', 18, 15, 10], ['r', 19, 30, 6]];
  const turnos = [0, 1, 2, 3, 4].flatMap((d) => DIA.filter((_, i) => (d + i) % 5 !== 4).map((t, i) => ({ d, t, i })));
  turnos.push({ d: 5, t: ['y', 10, 0, 12], i: 0 }, { d: 5, t: ['r', 11, 15, 6], i: 1 });
  const PERSONAS = ['ins-cloe', 'ins-marta', 'ins-ana'];
  const sesiones = turnos.map(({ d, t: [tipo, h, m, aforo], i }) => ({
    id: `s-${d}-${i}`, studioId: PANEL_ESTUDIO, tipoClaseId: `tc-${tipo}`, salaId: aforo === 6 ? 'sala-1' : 'sala-2', instructorId: PERSONAS[(d + i) % 3],
    inicio: en(d, h, m), fin: en(d, h, m + 50), aforoMaximo: aforo, cancelada: false, notas: null, precioPuntual: null, serieId: null,
  }));
  const reservas = sesiones.flatMap((s, k) => Array.from({ length: Math.min(s.aforoMaximo, 3 + ((k * 5) % 9)) }, (_, j) => ({
    id: `r-${k}-${j}`, studioId: PANEL_ESTUDIO, sesionId: s.id, socioId: `soc-${(j % 4) + 1}`, estado: 'CONFIRMADA', spotId: null, posicionEspera: null,
    ofertaExpiraEn: null, checkInEn: null, creadoEn: en(-3, 9, 0), confirmacionPedidaEn: null, confirmadoEn: null, recordatorioConfirmacionEn: null,
    valoracionExperiencia: null, canceladaTardia: false,
  })));
  await page.clock.install({ time: new Date(en(1, 10, 20)) });
  await page.route('**/rest/v1/tipos_clase**', (r) => r.fulfill(respuesta(TIPOS)));
  await page.route((u) => u.pathname === '/api/calendario', async (r) => r.fulfill(respuesta({
    sesiones, reservas, sustituciones: [],
    salas: [{ id: 'sala-1', studioId: PANEL_ESTUDIO, nombre: 'Sala Reformer', capacidad: 6 }, { id: 'sala-2', studioId: PANEL_ESTUDIO, nombre: 'Sala Mat', capacidad: 12 }],
    instructores: [['ins-cloe', 'Elena', 'PROPIETARIO', '#343825'], ['ins-marta', 'Marta Ruiz', 'INSTRUCTOR', '#D9C29E'], ['ins-ana', 'Ana Peña', 'INSTRUCTOR', '#8B7355']]
      .map(([id, nombre, rol, color]) => ({ id, studioId: PANEL_ESTUDIO, nombre, rol, color, activo: true })),
    horaApertura: '07:00', horaCierre: '21:00', horarioSemana: [], rol: 'PROPIETARIO',
  })));
}

const CLIENTES = [['Lucía', 'Gómez'], ['Marta', 'Ruiz'], ['Paula', 'Sanz'], ['Carlos', 'Vega'], ['Irene', 'Lozano'], ['Nuria', 'Pardo'], ['Hugo', 'Marín'], ['Alba', 'Rey']];

/** Ocho personas inventadas con su cuota, su bono o su clase suelta. */
async function membresiasDeEjemplo(page: Page) {
  const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const socios = CLIENTES.map(([nombre, apellidos], i) => ({
    id: `ej-${i}`, studio_id: PANEL_ESTUDIO, nombre, apellidos, email: `cliente${i}@example.com`, telefono: null, activo: true,
    fecha_alta: '2026-03-02T09:00:00+00:00', lead_stage: 'ACTIVA', campos_extra: {}, tags: [],
  }));
  const PLAN = ['pl-mensual', 'pl-bono10', 'pl-mensual', 'pl-bono10', 'pl-mensual', 'pl-suelta', 'pl-bono10', 'pl-mensual'];
  const suscripciones = socios.map((s, i) => ({
    id: `sus-ej-${i}`, studio_id: PANEL_ESTUDIO, socio_id: s.id, plan_id: PLAN[i], estado: i === 7 ? 'PAUSADA' : 'ACTIVA', fecha_inicio: dia(-20 - i), fecha_fin: dia(9 + i * 4),
    sesiones_restantes: PLAN[i] === 'pl-bono10' ? [7, 4, 9][(i - 1) % 3] : PLAN[i] === 'pl-suelta' ? 1 : null,
    stripe_subscription_id: PLAN[i] === 'pl-mensual' ? `sub_ejemplo_${i}` : null,
  }));
  await page.route('**/rest/v1/socios**', (r) => r.fulfill(respuesta(socios)));
  await page.route('**/rest/v1/suscripciones**', (r) => r.fulfill(respuesta(suscripciones)));
  await page.route('**/rest/v1/recibos**', (r) => r.fulfill(respuesta([])));
}

/** Tres campañas inventadas con lo que ha traído cada una. */
async function campanasDeEjemplo(page: Page) {
  const FILAS = [
    { nombre: 'Reel de septiembre', canal: 'instagram', etiqueta: 'camp-reel', gasto: 60, visitas: 184, reservas: 21, altas: 9, ingresos: 612 },
    { nombre: 'Cartel de la cafetería', canal: 'flyer', etiqueta: 'camp-cartel', gasto: 25, visitas: 46, reservas: 8, altas: 4, ingresos: 247 },
    { nombre: 'Fisioterapia Olivo', canal: 'colaboracion', etiqueta: 'camp-fisio', gasto: null, visitas: 33, reservas: 9, altas: 5, ingresos: 389 },
  ];
  await page.route('**/rest/v1/campanas_enlace**', (r) => r.fulfill(respuesta(FILAS.map((f, i) => ({
    id: `camp-${i}`, studio_id: PANEL_ESTUDIO, nombre: f.nombre, canal: f.canal, etiqueta: f.etiqueta, inicio: null, fin: null, gasto: f.gasto,
    creado_en: `2026-11-0${3 - i}T09:00:00+00:00`, actualizado_en: '2026-11-03T09:00:00+00:00',
  })))));
  await page.route('**/rest/v1/rpc/embudo_widget_por_origen**', (r) => r.fulfill(respuesta(FILAS.flatMap((f) => [
    { origen: f.etiqueta, tipo: 'widget_loaded', n: f.visitas }, { origen: f.etiqueta, tipo: 'booking_completed', n: f.reservas },
  ]))));
  await page.route('**/rest/v1/rpc/clientas_nuevas_por_origen**', (r) => r.fulfill(respuesta(FILAS.map((f) => (
    { origen: f.etiqueta, altas: f.altas, con_reserva: f.altas, con_compra: f.altas - 1, ingresos_30_dias: f.ingresos }
  )))));
}

/** El Inicio que se adapta, con el estudio en marcha. En el marco de «tu app», la captura de la propia app. */
async function inicioDeEjemplo(page: Page) {
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(respuesta({ panelNuevo: true, shellNuevo: true, inicioAdaptativo: true })));
  await page.route((u) => u.pathname === '/api/onboarding/puede-reservar', (r) => r.fulfill(respuesta({ estado: 'SI' })));
  await page.route((u) => u.pathname === '/api/inicio', (r) => r.fulfill(respuesta({ aparcadas: {}, edicion: null })));
  await page.route((u) => u.pathname.startsWith('/portal/'), (r) => r.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><body style="margin:0"><img src="/editions/2027/capturas/app-inicio-780.webp" style="width:100%;display:block" alt="">',
  }));
}

test.describe('panel', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'Europe/Madrid' });
  type CapturaDePanel = { nombre: string; ruta: string; antes?: (page: Page) => Promise<void>; accion?: (page: Page) => Promise<void> };
  const PANEL: CapturaDePanel[] = [
  { nombre: 'panel-membresias', ruta: 'productos' },
  { nombre: 'panel-cuota', ruta: 'productos', accion: async (p) => { await p.getByText('Mensual ilimitado').first().click(); } },
  { nombre: 'panel-contratadas', ruta: 'productos?tab=contratadas', antes: membresiasDeEjemplo },
  { nombre: 'panel-crear-clase', ruta: 'calendario', accion: async (p) => { await p.getByRole('button', { name: /Crear clase/ }).first().click(); await p.waitForTimeout(500); await p.getByText(/^Clase semanal/).first().click().catch(() => {}); } },
  { nombre: 'panel-semana', ruta: 'calendario', antes: semanaDeEjemplo, accion: async (p) => { await p.getByRole('button', { name: 'Semana', exact: true }).first().click({ timeout: 5000 }); } },
  { nombre: 'panel-inicio', ruta: 'dashboard', antes: inicioDeEjemplo },
  { nombre: 'panel-rendimiento', ruta: 'rendimiento' },
  { nombre: 'panel-origen', ruta: 'rendimiento?tab=campanas', antes: campanasDeEjemplo },
  { nombre: 'panel-apariencia', ruta: 'configuracion/apariencia' },
  { nombre: 'panel-altas', ruta: 'configuracion?tab=altas' },
  { nombre: 'panel-autopilot', ruta: 'rendimiento?tab=autopilot' },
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
  for (const { nombre, ruta, antes, accion } of PANEL.filter((x) => !SOLO || SOLO.includes(x.nombre))) {
    test(nombre, async ({ page }) => {
      await montar(page);
      await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true }),
      }));
      await page.route('**/rest/v1/rpc/clientas_nuevas_por_origen**', (r) => r.fulfill({ json: ORIGENES }));
      if (antes) await antes(page);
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

// ── La web, la tienda de la app y el correo ──
const FOTO_DE_EJEMPLO = 'https://example.supabase.co/storage/v1/object/public/avatars/ejemplo';
const fotosDeEjemplo = (page: Page) => page.route('**/avatars/ejemplo/*.webp', (r) => r.fulfill({
  path: `e2e/fixtures/editions-portadas/${new URL(r.request().url()).pathname.split('/').pop()}`, contentType: 'image/webp', headers: { 'access-control-allow-origin': '*' },
}));
const toca = (nombre: string) => !SOLO || SOLO.includes(nombre);

test.describe('web, tienda y correo', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Europe/Madrid' });

  for (const disciplina of ['reformer', 'mat', 'yoga', 'barre'].filter((d) => toca(`web-estudios-${d}`))) {
    test(`web-estudios-${disciplina}`, async ({ page }) => {
      await fotosDeEjemplo(page);
      await page.goto(`/estudios?disciplina=${disciplina}`);
      // Los estudios los contesta e2e/editions-directorio.mjs: si no se ha cargado, no hay lista y no hay captura.
      await expect(page.getByRole('link', { name: /Ver estudio/ }).first()).toBeVisible({ timeout: 240_000 });
      await page.locator('#resultados').scrollIntoViewIfNeeded();
      await page.evaluate(() => { const y = document.querySelector('#resultados')!.getBoundingClientRect().top + window.scrollY; window.scrollTo({ top: y - 60, behavior: 'instant' }); });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${CARPETA}/web-estudios-${disciplina}.png` });
    });
  }

  if (toca('web-asegura')) test('web-asegura', async ({ page }) => {
    const tipo = (id: string, nombre: string, foto: string) => ({ id, studioId: 'studio-test', nombre, color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null, fotoUrl: `${FOTO_DE_EJEMPLO}/${foto}.webp` });
    await page.clock.install({ time: new Date('2026-08-12T08:00:00+02:00') });
    await page.route('**/api/**', (r) => r.fulfill(respuesta({})));
    await page.route('**/rest/v1/**', (r) => r.fulfill(respuesta({ id: 'studio-test' })));
    await page.route('**/auth/v1/**', (r) => r.fulfill(respuesta({})));
    await page.route('**/api/public/session', (r) => r.fulfill(respuesta({ error: 'sin sesión' }, 401)));
    await fotosDeEjemplo(page);
    await page.route('**/api/public/studio-data', (r) => r.fulfill(respuesta({
      studio: {
        id: 'studio-test', nombre: 'Estudio Alma', slug: 'tentare', ciudad: 'Madrid', direccion: 'Calle del Olivo 12', email: 'hola@example.com',
        telefono: '+34 600 111 222', cancelacionVentanaHoras: 12, colorPrimario: '#5b4a3f', logoUrl: null,
      },
      tiposClase: [tipo('tc-r', 'Reformer', 'reformer'), tipo('tc-y', 'Yoga', 'sala')],
      salas: [{ id: 'sala-1', studioId: 'studio-test', nombre: 'Sala 1', capacidad: 6 }],
      instructores: [{ id: 'ins-1', studioId: 'studio-test', nombre: 'Marta Ruiz', rol: 'INSTRUCTOR' }],
      spots: [], sesiones: [['s1', 'tc-r', '10'], ['s2', 'tc-y', '18']].map(([id, tipoClaseId, h]) => ({
        id, studioId: 'studio-test', tipoClaseId, salaId: 'sala-1', instructorId: 'ins-1', inicio: `2026-08-12T${h}:00:00+02:00`, fin: `2026-08-12T${h}:50:00+02:00`, aforoMaximo: 6, cancelada: false,
      })),
      planesTarifa: [{ id: 'plan-suelta', studioId: 'studio-test', nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1, precio: 20, activo: true, validezDias: 30 }],
      videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [], achievementDefinitions: [], challengeDefinitions: [],
      citasServicios: [], citasDisponibilidad: [], aforoReservas: [], socia: null,
    })));
    await page.goto('/reservar/tentare?tab=clases');
    await page.getByRole('button', { name: /Reformer a las 10:00/ }).click({ timeout: 240_000 });
    await expect(page.getByRole('heading', { name: 'Asegura tu plaza' })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.ficha-mapa-web')).toBeVisible();
    await page.waitForTimeout(1500);
    await datosDeEjemplo(page);
    await page.screenshot({ path: `${CARPETA}/web-asegura.png` });
  });

  if (toca('app-tienda')) test('app-tienda', async ({ page }) => {
    await sembrarSociaLista(page, { relojMadrid: true });
    const f = fixtureSociaLista() as unknown as Record<string, unknown>;
    f.planesTarifa = [
      { id: 'plan-cuota', studioId: STUDIO_ID, nombre: 'Cuota 2 días a la semana', tipo: 'MENSUAL', sesiones: null, precio: 69, activo: true, periodicidadMeses: 1, limiteSemanal: 2, tiposClaseIds: ['tc-r', 'tc-m'] },
      { id: 'plan-bono10', studioId: STUDIO_ID, nombre: 'Bono 10 clases', tipo: 'BONO', sesiones: 10, precio: 136, activo: true, validezDias: 150 },
      { id: 'plan-suelta', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1, precio: 20, activo: true, validezDias: 30 },
    ];
    f.tiposClase = [['tc-r', 'Reformer'], ['tc-m', 'Mat']].map(([id, nombre]) => ({ id, studioId: STUDIO_ID, nombre, color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }));
    (f.studio as Record<string, unknown>).stripeAccountId = 'acct_test_123';
    await page.route('**/api/public/studio-data', (r) => r.fulfill(respuesta(f)));
    await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(respuesta({ items: [], unread: 0 })));
    await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(respuesta({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' })));
    await page.route(/js\.stripe\.com/, (r) => r.abort());
    await encenderDisenoNuevo(page);
    await page.goto(`/portal/${SLUG_LISTA}/comprar`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('article').filter({ hasText: 'Bono 10 clases' })).toBeVisible({ timeout: 240_000 });
    await page.waitForTimeout(1200);
    await datosDeEjemplo(page);
    await page.screenshot({ path: `${CARPETA}/app-tienda.png` });
  });

  // El correo de verdad (lib/emails/estudio/clase.ts), con la marca del estudio de ejemplo.
  if (toca('correo-reserva')) test('correo-reserva', async ({ page }) => {
    const { html } = correoReserva({
      socioNombre: 'Lucía', claseNombre: 'Reformer', fecha: 'jueves, 7 de enero', hora: '18:00', sala: 'Sala 1', instructor: 'Marta Ruiz',
      marca: { estudioNombre: 'Estudio Alma', colorPrimario: '#5b4a3f' }, direccion: 'Calle del Olivo 12, Madrid',
      politica: 'Sin coste hasta 12 horas antes.', url: 'https://tentare.app/portal/estudio-alma',
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: `${CARPETA}/correo-reserva.png`, clip: { x: 0, y: 0, width: 390, height: 550 } });
  });
});

// ── Tentare Manager, la app del equipo en el móvil ──
const CAMBIOS_MANAGER: Record<string, string> = {
  'Pilates Centro': 'Estudio Alma', 'Cloe Martín': 'Elena Ríos', Cloe: 'Elena', 'Ana Ferrer': 'Marta Ruiz', 'Laura Mena': 'Paula Sanz', 'Laura M.': 'Lucía G.', 'Carmen Rey': 'Irene Lozano',
};
test.describe('Tentare Manager', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: 'Europe/Madrid' });
  const AHORA = instanteDeHoy(18, 10).getTime();
  const clases = [
    clase('c-ahora', -10, { confirmadas: 5, aforo: 6 }, AHORA),
    clase('c-tarde', 65, { tipo: 'Barre', color: '#E8B45C', sala: 'Sala 2', confirmadas: 7, aforo: 10 }, AHORA),
    clase('c-noche', 140, { confirmadas: 6, aforo: 6, enEspera: 2 }, AHORA),
    clase('c-antes', -490, { tipo: 'Yoga', color: '#8FC98A', sala: 'Sala 2', confirmadas: 9, aforo: 12 }, AHORA),
  ];
  const alumnas = ['Lucía G.', 'Marta R.', 'Irene L.', 'Nuria P.', 'Hugo M.'].map((nombre, i) => ({ reservaId: `r${i + 1}`, nombre, estado: i === 1 || i === 3 ? 'asistio' as const : 'por-marcar' as const }));

  async function listo(page: Page, nombre: string) {
    await page.waitForTimeout(1500);
    await page.evaluate((cambios) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodos: Text[] = [];
      while (w.nextNode()) nodos.push(w.currentNode as Text);
      for (const n of nodos) for (const [de, a] of Object.entries(cambios)) if (n.data.includes(de)) n.data = n.data.split(de).join(a);
    }, CAMBIOS_MANAGER);
    await page.screenshot({ path: `${CARPETA}/${nombre}.png` });
  }

  const PANTALLAS = [
    { nombre: 'manager-negocio', rol: 'PROPIETARIO', ruta: '/manager/cobros' },
    { nombre: 'manager-llegadas', rol: 'RECEPCION', ruta: '/manager/hoy' },
    { nombre: 'manager-instructor', rol: 'INSTRUCTOR', ruta: '/manager/hoy' },
  ] as const;
  for (const p of PANTALLAS.filter((x) => toca(x.nombre))) {
    test(p.nombre, async ({ page }) => {
      await page.clock.install({ time: new Date(AHORA) });
      await montarManager(page, { rol: p.rol, clases, alumnas, qrAcceso: true });
      await page.goto(p.ruta);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 240_000 });
      await listo(page, p.nombre);
    });
  }

  if (toca('manager-acceso')) test('manager-acceso', async ({ page }) => {
    await page.clock.install({ time: new Date(AHORA) });
    await montarManager(page, { rol: 'PROPIETARIO', clases, alumnas, qrAcceso: true });
    await page.route((u) => u.pathname === '/api/acceso/escanear', (r) => jsonManager(r, {
      escaneoId: 11, alumna: { nombre: 'Lucía Gómez', foto: null },
      clase: { id: 'c-ahora', inicio: clases[0].inicio, fin: clases[0].fin, cancelada: false, nombre: 'Reformer', sala: 'Sala 1', instructora: 'Marta Ruiz' },
      otraClase: null, candidatas: [], tipoAcceso: 'RESERVA', plazaFija: null, reservaId: 'r1', avisos: [], yaEntroEn: null, asistenciaAlTerminar: false, errorAsistencia: null,
      puerta: 'sin-kisi', acciones: [], claseEmpezada: true, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: true, estadoReserva: 'ASISTIDA',
    }));
    await camaraQueEnsena(page, QR_E2E);
    await page.goto('/manager/escanear');
    await expect(page.getByTestId('resultado-acceso')).toHaveAttribute('data-veredicto', 'PERMITIDO', { timeout: 240_000 });
    await listo(page, 'manager-acceso');
  });
});

test.describe('imagen para redes', () => {
  test.use({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  test('og', async ({ page }) => {
    // Un solo fotograma, quieto: el mismo que ve quien pide menos movimiento.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await entrarEnVistaPrevia(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
    await page.evaluate(() => document.fonts.ready);
    // La portada en 1200×630: la pared con el título, el hilo y el móvil, y la línea de la edición abajo.
    await page.addStyleTag({ content: `
      .fe27-franja, .fe-vp, .fe-saltar, .fe-barra, .fe27-pie-hilo, .fe27-portada-pie > :not(p:first-of-type) { display: none !important; }
      .fe27-portada { position: relative; height: 630px; overflow: hidden; }
      .fe27-portada::after { content: ''; position: absolute; inset: auto 0 0; height: 170px; background: linear-gradient(transparent, #20130ad9); }
      .fe27-portada-pie { position: absolute; z-index: 1; left: 0; bottom: 0; display: block; padding: 0 37px 28px; font-size: 27px; }
    ` });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${CARPETA}/og.png` });
    await page.screenshot({ path: `${CARPETA}/og.jpg`, type: 'jpeg', quality: 86 });
  });
});

// Revisión antes del PR: la página entera a 390, 768 y 1440 px, lo que tarda y se mueve, y los enlaces (los internos
// responden, las anclas existen).
const ALTO_REVISION: Record<number, number> = { 390: 844, 768: 1024, 1440: 900 };
test.describe('revisión', () => {
  for (const ancho of [390, 768, 1440]) {
    test(`edición y archivo a ${ancho}px`, async ({ page }) => {
      const alto = ALTO_REVISION[ancho];
      await page.setViewportSize({ width: ancho, height: alto });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await entrarEnVistaPrevia(page);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'scroll horizontal').toBeLessThanOrEqual(0);
      // Pantalla a pantalla: entera mide más de lo que Chrome sabe pintar en una sola imagen.
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0, n = 0; y < total; y += alto, n += 1) {
        await page.evaluate((d) => window.scrollTo({ top: d, behavior: 'instant' }), y);
        await page.waitForTimeout(180);
        await page.screenshot({ path: `${CARPETA}/revision-${ancho}-${String(n).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 72 });
      }
      await page.goto('/editions');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      await page.screenshot({ path: `${CARPETA}/revision-archivo-${ancho}.png`, fullPage: true });
    });

    // Contra `next dev` el LCP sale peor que en producción: sirve para comparar anchos y ver qué elemento es.
    test(`medidas a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ALTO_REVISION[ancho] });
      await entrarEnVistaPrevia(page);
      await medirCarga(page);
      await page.goto('/editions/2027');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 120_000 });
      await page.waitForTimeout(1500);
      const carga = await leerMedidas(page);
      await page.getByRole('radio', { name: 'Yoga' }).check({ force: true });
      await page.getByRole('searchbox').fill('bono');
      await page.waitForTimeout(400);
      const { interaccion } = await leerMedidas(page);
      const peso = await page.evaluate(() => Math.round(performance.getEntriesByType('resource')
        .filter((r) => /\.(webp|avif|jpe?g|png)|_next\/image/.test(r.name)).reduce((n, r) => n + (r as PerformanceResourceTiming).transferSize, 0) / 1024));
      console.log(`MEDIDAS ${ancho}px · LCP ${carga.lcp} ms (${carga.elemento}) · CLS ${carga.cls} · interacción más lenta ${interaccion} ms · imágenes ${peso} KB`);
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
      // El pie es el de toda la web y tiene sus propias pruebas.
      const hrefs = await page.$$eval('main a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')!))]);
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
