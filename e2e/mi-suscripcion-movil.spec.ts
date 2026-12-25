import { test, expect } from '@playwright/test';
import { montar } from './panel-sembrado';

// En el móvil, la regla de «píldora gris» de las pantallas pintaba también el botón principal y le
// dejaba el texto claro: «Reactivar mi suscripción» no se leía.
test.use({ timezoneId: 'Europe/Madrid' });

test('móvil: «Reactivar mi suscripción» es la píldora oscura, legible', async ({ page }) => {
  test.setTimeout(180_000);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo: true })));
  await page.route((u) => u.pathname === '/api/billing/status', (r) => r.fulfill(json({
    plan: 'BASE', subscriptionStatus: 'active', activo: true, configurado: true, esPropietaria: true, bloqueado: false,
    enPrueba: false, pruebaTermina: null, periodoTermina: null, complementos: { pagaAparte: false, contratados: [], disponibles: [] },
  })));
  await page.route((u) => u.pathname === '/api/billing/mi-suscripcion', (r) => r.fulfill(json({
    plan: 'BASE', complementos: [], intervalo: 'mensual', importePeriodoCents: 2900, moneda: 'eur', proximaRenovacion: null,
    accesoHasta: '2027-01-24T10:00:00.000Z', estado: 'baja_programada', estadoTexto: 'Baja programada', esCadena: false,
    mensajeSinCambios: null, metodoPago: null, facturas: [],
    acciones: { actualizarTarjeta: true, cambiarAAnual: false, pasarAEstudio: false, cancelar: false, reactivar: true },
  })));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/configuracion?tab=plan');
  const boton = page.getByRole('button', { name: 'Reactivar mi suscripción' });
  await expect(boton).toBeVisible({ timeout: 120_000 });
  await expect
    .poll(() => boton.evaluate((el) => Math.max(...getComputedStyle(el).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number))))
    .toBeLessThan(80);
});
