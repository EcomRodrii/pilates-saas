import { test, expect } from '@playwright/test';
import { json, montarAlta } from './onboarding-andamio';

test('el tutorial del Calendario («Cada bloque es una clase…») no se abre solo sin un solo bloque; al pedirlo, sí', async ({ page }) => {
  await montarAlta(page, {
    estudio: { bienvenida_vista_en: '2026-10-21T08:00:00Z', creado_en: new Date().toISOString() },
    antes: async (p) => {
      // El Calendario de un estudio recién creado: nada de nada.
      await p.route('**/api/calendario**', (r) => json(r, {
        sesiones: [], reservas: [], sustituciones: [], salas: [], instructores: [],
        horaApertura: '07:00:00', horaCierre: '22:00:00', horarioSemana: [], rol: 'PROPIETARIO',
      }));
    },
  });
  await page.goto('/calendario');
  await expect(page.getByTestId('calendario-sin-clases')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText(/Cada bloque es una clase/)).toHaveCount(0);
  // Control: el tutorial existe y se ve al pedirlo (si no, el «no se abrió» de arriba no probaría nada).
  await page.getByTestId('boton-tutorial').first().click();
  await expect(page.getByText(/Cada bloque es una clase/)).toBeVisible();
});
