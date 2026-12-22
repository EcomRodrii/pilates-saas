import { test, expect, type Page } from '@playwright/test';
import { montar, ir, enOscuro, CLASE_POR_LLENAR } from './panel-sembrado';
import { ENCENDIDOS_DE_SERIE } from '../lib/estudio/interruptores.ts';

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
  await page.route(u => u.pathname === '/api/estudio/interruptores', r => r.fulfill({ json: Object.fromEntries(ENCENDIDOS_DE_SERIE.map(k => [k, true])) }));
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
