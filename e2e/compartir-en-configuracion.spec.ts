import { test, expect } from '@playwright/test';
import { montar } from './panel-sembrado';

// «Mi app» y «Mi web» (Configuración) dicen arriba qué enlace mandar, a quién, y dónde se copia el widget.
test('Mi app y Mi web empiezan por lo que se comparte', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await montar(page);
  await page.route(u => u.pathname === '/api/estudio/interruptores', r => r.fulfill({
    json: { panelNuevo: true, shellNuevo: true, miWebNueva: true, miWebShopify: true },
  }));

  await page.goto('/configuracion?tab=marca');
  await expect(page.getByTestId('compartir-app')).toContainText('/portal/', { timeout: 90_000 });

  await page.goto('/configuracion?tab=web');
  await expect(page.getByTestId('compartir-reservas')).toContainText('/reservar/', { timeout: 90_000 });
  await expect(page.getByTestId('compartir-widget').getByRole('link', { name: 'Elegir widget y copiar' }))
    .toHaveAttribute('href', /pagina=widgets/);

  // Con la página oculta, el bloque no promete que vayan a poder reservar.
  await page.route(u => u.pathname === '/api/pagina-publica', r => r.fulfill({ json: { oculta: true, tieneClave: false } }));
  await page.reload();
  await expect(page.getByTestId('compartir-oculta')).toContainText('solo verá un aviso', { timeout: 90_000 });
});
