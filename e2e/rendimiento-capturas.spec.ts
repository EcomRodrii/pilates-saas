import { test, expect, type Page } from '@playwright/test';
import { montar, ir, enOscuro, CLASE_POR_LLENAR, DECISIONES, RENDIMIENTO, STUDIO_ROW } from './panel-sembrado';
import { ENCENDIDOS_DE_SERIE } from '../lib/estudio/interruptores.ts';
import { SIN_PLAN_DECISIONES } from '../lib/decision/plan-decisiones.ts';

// Revisión visual de Rendimiento con datos INVENTADOS: Vercel no construye previews de los PR
// (scripts/vercel-ignorar-build.sh), así que las imágenes salen de aquí. El CI las sube como
// artefacto `capturas-rendimiento-N`. Cada una comprueba además que hay pantalla y que nada
// obliga a desplazar la página a lo ancho.
//
// Con el panel que ven los estudios: `panel-sembrado` no enciende los interruptores y sin
// ellos sale el marco antiguo. Se leen de `ENCENDIDOS_DE_SERIE`, los mismos de producción.
test.describe.configure({ timeout: 60_000 });

const PESTANAS = [
  { ruta: 'rendimiento', nombre: 'Resumen' },
  { ruta: 'rendimiento?tab=oportunidades', nombre: 'Oportunidades' },
  { ruta: 'rendimiento?tab=autopilot', nombre: 'Autopilot' },
  { ruta: 'rendimiento?tab=campanas', nombre: 'Campañas y atribución' },
];
const VISTAS = [
  { vista: 'escritorio', width: 1440, height: 900, oscuro: false },
  { vista: 'movil', width: 390, height: 844, oscuro: false },
  { vista: 'oscuro', width: 1440, height: 900, oscuro: true },
];

const campana = (id: string, nombre: string, canal: string, gasto: number | null, fin: string | null = null) => ({
  id, studio_id: 'studio-test', nombre, canal, etiqueta: `camp-${id}`, inicio: null, fin, gasto,
  creado_en: '2026-10-01T09:00:00Z', actualizado_en: '2026-10-01T09:00:00Z',
});
const CAMPANAS = [
  campana('otono', 'Instagram · otoño', 'instagram', 120),
  campana('flyer', 'Flyer del gimnasio de al lado', 'flyer', 45),
  campana('puertas', 'Jornada de puertas abiertas', 'evento', null, '2026-10-20'),
];
const EMBUDO = [
  { origen: 'camp-otono', tipo: 'widget_loaded', n: 214 }, { origen: 'camp-otono', tipo: 'booking_completed', n: 11 },
  { origen: 'camp-flyer', tipo: 'widget_loaded', n: 38 }, { origen: 'camp-flyer', tipo: 'booking_completed', n: 4 },
  { origen: 'camp-puertas', tipo: 'widget_loaded', n: 61 }, { origen: 'camp-puertas', tipo: 'booking_completed', n: 3 },
];
const NUEVAS = [
  { origen: 'camp-otono', altas: 5, con_reserva: 4, con_compra: 3, ingresos_30_dias: 267 },
  { origen: 'camp-flyer', altas: 2, con_reserva: 2, con_compra: 1, ingresos_30_dias: 145 },
  { origen: null, altas: 2, con_reserva: 1, con_compra: 0, ingresos_30_dias: 0 },
];
const regla = (id: string, nombre: string, trigger: string, activa: boolean) => ({
  id, studio_id: 'studio-test', nombre, descripcion: 'Regla de ejemplo.', icono: 'user', trigger, condicion: {}, pasos: [], activa,
  ejecutada_veces: activa ? 4 : 0, ultima_ejecucion: null, creada_en: '2026-09-01T09:00:00Z',
});
const REGLAS = [regla('r-1', 'Recuperar a quien deja de venir', 'AUSENCIA_DIAS', true), regla('r-2', 'Recordar el pago pendiente', 'PAGO_PENDIENTE_DIAS', false)];

/** Después de `montar`: gana la ruta registrada más tarde. */
async function preparar(page: Page) {
  await montar(page);
  await page.route(u => u.pathname === '/api/estudio/interruptores', r => r.fulfill({ json: { ...Object.fromEntries(ENCENDIDOS_DE_SERIE.map(k => [k, true])), panelMovil: false } }));
  await page.route('**/rest/v1/campanas_enlace**', r => r.fulfill({ json: CAMPANAS }));
  await page.route('**/rest/v1/rpc/embudo_widget_por_origen**', r => r.fulfill({ json: EMBUDO }));
  await page.route('**/rest/v1/rpc/clientas_nuevas_por_origen**', r => r.fulfill({ json: NUEVAS }));
  await page.route('**/rest/v1/automation_rules**', r => r.fulfill({ json: REGLAS }));
}

/** Panel nuevo, datos puestos y nada a medio cargar. */
async function lista(page: Page) {
  await expect(page.locator('main .animate-pulse:not([data-en-vivo])')).toHaveCount(0, { timeout: 20_000 });
}

/** `animations: 'disabled'` lleva las transiciones a su final: sin ello el diálogo salía a medio aparecer. */
const foto = (page: Page, n: string, fullPage = true) => page.screenshot({ path: archivo(n), fullPage, animations: 'disabled' });
const archivo = (n: string) => `test-results/capturas-rendimiento/${n}.png`;

for (const v of VISTAS) {
  for (const p of PESTANAS) {
    test(`${v.vista} — ${p.nombre}`, async ({ page }) => {
      await preparar(page);
      if (v.oscuro) await enOscuro(page);
      await page.setViewportSize({ width: v.width, height: v.height });
      await ir(page, p.ruta);
      await expect(page.getByRole('tab', { name: new RegExp(`^${p.nombre}`) })).toHaveAttribute('aria-selected', 'true');
      await lista(page);
      if (v.width >= 1024) {
        const hueco = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim());
        expect(hueco, 'es el panel nuevo').toBe('220px');
      }
      if (p.nombre === 'Autopilot') {
        await expect(page.getByRole('heading', { name: 'Automatizaciones', exact: true })).toBeVisible();
        await expect(page.getByText('Recordar el pago pendiente')).toBeVisible();
        // Los tres permisos de cada fila, en una sola línea.
        const alturas = await page.getByRole('group', { name: 'Clientes que dejan de venir' }).getByRole('button')
          .evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().top)));
        expect(alturas).toHaveLength(3);
        expect(new Set(alturas).size, 'los tres permisos en la misma fila').toBe(1);
        // En el móvil, encendido y apagado llegaron a pintarse del mismo gris.
        const pista = (n: string) => page.getByRole('switch', { name: new RegExp(n) }).evaluate(b => getComputedStyle(b).backgroundColor);
        expect(await pista('Recuperar a quien deja de venir')).not.toBe(await pista('Recordar el pago pendiente'));
      }
      if (p.nombre === 'Resumen' || p.nombre === 'Campañas y atribución') await expect(page.getByText('Flyer del gimnasio de al lado').first()).toBeVisible();
      await foto(page, `${v.vista}-${PESTANAS.indexOf(p) + 1}`);
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, 'la página se desplaza a lo ancho').toBeLessThanOrEqual(1);
    });
  }
}

for (const v of VISTAS) test(`${v.vista} — sin análisis de hoy ni clases por llenar`, async ({ page }) => {
  await preparar(page);
  if (v.oscuro) await enOscuro(page);
  await page.route(u => u.pathname === '/api/decisiones', r => r.fulfill({ json: { ...DECISIONES, veredicto: { tipo: 'SIN_ANALIZAR' } } }));
  await page.route(u => u.pathname === '/api/rendimiento/resumen/oportunidades', r => r.fulfill({ json: { ...RENDIMIENTO.oportunidades, clasesPorLlenar: { total: 0, clases: [] } } }));
  await page.setViewportSize({ width: v.width, height: v.height });
  await ir(page, 'rendimiento');
  await lista(page);
  await expect(page.getByRole('button', { name: 'Analizar ahora', exact: true })).toBeVisible();
  await expect(page.getByText(/Las que suelen ir medio vacías salen en las recomendaciones/)).toBeVisible();
  await foto(page, `${v.vista}-sin-analizar`);
});

test('las pestañas no se mueven al cambiar de una a otra', async ({ page }) => {
  await preparar(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ir(page, 'rendimiento');
  await lista(page);
  const alturas: number[] = [];
  for (const p of PESTANAS) {
    const tab = page.getByRole('tab', { name: new RegExp(`^${p.nombre}`) });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await lista(page);
    alturas.push(Math.round((await tab.boundingBox())!.y));
  }
  expect(new Set(alturas).size, alturas.join(', ')).toBe(1);
});

for (const v of VISTAS) test(`${v.vista} — Invitar a una clase`, async ({ page }) => {
  await preparar(page);
  if (v.oscuro) await enOscuro(page);
  // Solo lectura: si algo intentara enviar (POST), la prueba falla.
  const envios: string[] = [];
  await page.route(u => u.pathname === `/api/rendimiento/llenar-clases/${CLASE_POR_LLENAR.sesionId}`, r => {
    if (r.request().method() !== 'GET') { envios.push(r.request().method()); return r.abort(); }
    return r.fulfill({ json: {
      clase: { id: CLASE_POR_LLENAR.sesionId, nombre: CLASE_POR_LLENAR.nombre, inicio: CLASE_POR_LLENAR.inicio, plazasLibres: 6 },
      invitadas: 0, sinCerrar: [], tope: 6, fueraDelTope: [],
      invitables: [
        { socioId: 'soc-1', nombre: 'María García', motivo: 'Suele venir a esta hora' },
        { socioId: 'soc-4', nombre: 'Bea Ortega', motivo: 'Suele venir a Mat' },
      ],
      noInvitables: [{ socioId: 'soc-3', nombre: 'Carmen Del Río', motivo: 'Suele venir a esta hora', porQue: 'No ha aceptado recibir comunicaciones' }],
    } });
  });
  await page.setViewportSize({ width: v.width, height: v.height });
  await ir(page, 'rendimiento?tab=oportunidades');
  await page.getByRole('button', { name: /^Invitar/ }).first().click();
  await expect(page.getByRole('dialog').getByText('Carmen Del Río')).toBeVisible();
  await foto(page, `${v.vista}-5-invitar`, false);
  expect(envios).toEqual([]);
});

/** Apunta cualquier petición que enviaría, cobraría o cambiaría algo. Las de lectura no cuentan. */
function vigilarEnvios(page: Page): string[] {
  const vistos: string[] = [];
  page.on('request', r => {
    const { pathname } = new URL(r.url());
    const delicada = /^\/api\/(emails|whatsapp|automatizaciones|decisiones|rendimiento|stripe)\b/.test(pathname) || /^\/rest\/v1\/(automation_|campanas_enlace|recibos)/.test(pathname);
    if (delicada && r.method() !== 'GET') vistos.push(`${r.method()} ${pathname}`);
  });
  return vistos;
}

const pestanas = (page: Page) => page.getByRole('tablist', { name: 'Rendimiento' }).getByRole('tab');

for (const v of VISTAS) test(`${v.vista} — propietaria sin el complemento`, async ({ page }) => {
  await preparar(page);
  if (v.oscuro) await enOscuro(page);
  const envios = vigilarEnvios(page);
  // Founding Studio de pago sin el complemento: el servidor cierra la parte de IA, y solo esa.
  await page.route('**/rest/v1/studios**', r => r.fulfill({ json: { ...STUDIO_ROW, plan: 'BASE', subscription_status: 'active', regimen_addons: true, addons: [] } }));
  for (const ruta of ['/api/decisiones', '/api/decisiones/autonomia', '/api/rendimiento/resumen/oportunidades', '/api/rendimiento/llenar-clases', '/api/rendimiento/clientas-riesgo']) {
    await page.route(u => u.pathname === ruta, r => r.fulfill({ status: 403, json: { error: SIN_PLAN_DECISIONES } }));
  }
  // Sin las oportunidades, `plazasLlenadas` llega a null (app/api/rendimiento/resumen/route.ts).
  await page.route(u => u.pathname === '/api/rendimiento/resumen', r => r.fulfill({ json: { ...RENDIMIENTO.resumen, plazasLlenadas: null } }));
  await page.setViewportSize({ width: v.width, height: v.height });
  const puerta = page.getByTestId('centro-no-incluido');

  // Común a todos los planes: el Resumen, sin puerta ni error.
  await ir(page, 'rendimiento');
  await expect(page.getByRole('heading', { name: 'Cómo va' })).toBeVisible();
  await lista(page);
  await expect(puerta).toHaveCount(0);
  await expect(page.getByText('No hemos podido cargar')).toHaveCount(0);
  await expect(page.getByText('Plazas llenadas')).toHaveCount(0);
  await foto(page, `${v.vista}-6-sin-plan-resumen`);

  // De pago: las oportunidades.
  await ir(page, 'rendimiento?tab=oportunidades');
  await expect(puerta.getByRole('heading', { name: 'Las oportunidades y Autopilot son un complemento' })).toBeVisible();
  await expect(puerta.getByRole('link', { name: 'Activarlo por 22€/mes' })).toHaveAttribute('href', '/suscripcion#complementos');
  await expect(page.locator('[data-recomendacion]')).toHaveCount(0);
  await foto(page, `${v.vista}-7-sin-plan-oportunidades`);

  // Autopilot, cerrado; las Automatizaciones de debajo, enteras.
  await ir(page, 'rendimiento?tab=autopilot');
  await expect(puerta).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Automatizaciones', exact: true })).toBeVisible();
  await expect(page.getByText('Recordar el pago pendiente')).toBeVisible();
  await foto(page, `${v.vista}-8-sin-plan-autopilot`);

  await ir(page, 'rendimiento?tab=campanas');
  await expect(page.getByText('Flyer del gimnasio de al lado').first()).toBeVisible();
  await expect(puerta).toHaveCount(0);
  expect(envios).toEqual([]);
});

for (const v of VISTAS) test(`${v.vista} — gerencia: Resumen y Campañas`, async ({ page }) => {
  await preparar(page);
  if (v.oscuro) await enOscuro(page);
  const envios = vigilarEnvios(page);
  const pedidas: string[] = [];
  page.on('request', r => { pedidas.push(new URL(r.url()).pathname); });
  // La gerencia entra con su ficha del equipo: el estudio es de otra cuenta.
  await page.route('**/rest/v1/studios**', r => r.fulfill({ json: { ...STUDIO_ROW, owner_auth_user_id: 'auth-otra-duena' } }));
  await page.route('**/rest/v1/instructores**', r => r.fulfill({ json: [
    { id: 'ins-gerencia', studio_id: 'studio-test', nombre: 'Laura Gil', activo: true, rol: 'MANAGER', color: '#2C352C', auth_user_id: STUDIO_ROW.owner_auth_user_id },
  ] }));
  await page.route('**/rest/v1/rpc/mis_estudios', r => r.fulfill({ json: [{ id: 'studio-test', nombre: 'Pilates Centro', slug: 'pilates-centro', ciudad: null, rol: 'MANAGER' }] }));
  // Lo que el servidor le manda: ni ingresos ni plazas llenadas, a null y no a cero.
  await page.route(u => u.pathname === '/api/rendimiento/resumen', r => r.fulfill({ json: { ...RENDIMIENTO.resumen, ingresosCampanas: null, plazasLlenadas: null } }));
  await page.setViewportSize({ width: v.width, height: v.height });

  await ir(page, 'rendimiento');
  await expect(page.getByRole('heading', { name: 'Cómo va' })).toBeVisible();
  await expect(pestanas(page)).toHaveText(['Resumen', 'Campañas y atribución']);
  await lista(page);
  await expect(page.locator('main').getByText('Reservas de campañas').first()).toBeVisible();
  await expect(page.locator('main').getByText(/Ingresos/)).toHaveCount(0);
  await expect(page.locator('main').getByText(/\d\s?€/)).toHaveCount(0);
  await expect(page.locator('main').getByRole('link', { name: 'Informes' })).toHaveCount(0);
  await foto(page, `${v.vista}-9-gerencia-resumen`);

  // Escribir la dirección a mano no abre lo que es de la propietaria.
  for (const tab of ['oportunidades', 'autopilot']) {
    await ir(page, `rendimiento?tab=${tab}`);
    await expect(pestanas(page).filter({ hasText: 'Resumen' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Automatizaciones', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-recomendacion]')).toHaveCount(0);
  }
  // Ni la pide: el servidor la rechazaría igual.
  expect(pedidas.filter(p => /^\/api\/rendimiento\/(resumen\/oportunidades|llenar-clases|clientas-riesgo)/.test(p))).toEqual([]);
  expect(envios).toEqual([]);
});

const accionHecha = (id: string, socia: string | null, accion: string, resultado: string, detalle: string) => ({
  id, studio_id: 'studio-test', rule_id: 'r-1', rule_name: 'Recuperar a quien deja de venir', socio_id: null, socio_nombre: socia, paso_index: 0,
  accion, resultado, detalle, mensaje_cliente: null, ejecutado_en: new Date().toISOString(), proxima_accion_en: null, recibo_id: null, automatizacion_id: null,
});

for (const v of VISTAS) test(`${v.vista} — Registro de acciones`, async ({ page }) => {
  await preparar(page);
  if (v.oscuro) await enOscuro(page);
  const envios = vigilarEnvios(page);
  await page.route('**/rest/v1/automation_logs**', r => r.fulfill({ json: [
    accionHecha('log-1', 'Bea Ortega', 'ENVIAR_EMAIL', 'EJECUTADO', 'Correo de ejemplo enviado.'),
    accionHecha('log-2', 'Laura Martín', 'ENVIAR_EMAIL', 'FALLIDO', 'No tiene correo en su ficha.'),
  ] }));
  await page.setViewportSize({ width: v.width, height: v.height });
  await ir(page, 'rendimiento?tab=autopilot');
  await page.getByRole('button', { name: 'Registro de acciones' }).click();
  await expect(page.getByText('Correo de ejemplo enviado.')).toBeVisible();
  await expect(page.getByText('No tiene correo en su ficha.')).toBeVisible();
  await lista(page);
  await foto(page, `${v.vista}-10-registro`);
  // El filtro elegido se distingue de los demás (en el móvil quedaba en blanco sobre gris).
  const fondo = (n: string) => page.getByRole('button', { name: n, exact: true }).evaluate(b => getComputedStyle(b).backgroundColor);
  expect(await fondo('Todas')).not.toBe(await fondo('Fallido'));
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, 'la página se desplaza a lo ancho').toBeLessThanOrEqual(1);

  // El filtro deja solo lo que falló. Mirar el registro no envía nada.
  await page.getByRole('button', { name: 'Fallido', exact: true }).click();
  await expect(page.getByText('Correo de ejemplo enviado.')).toHaveCount(0);
  await expect(page.getByText('No tiene correo en su ficha.')).toBeVisible();
  expect(envios).toEqual([]);
});
