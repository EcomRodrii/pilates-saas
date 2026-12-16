import type { Page } from '@playwright/test';

// El diseño nuevo, que es el que ve la alumna en producción. CI no enciende el interruptor, así que lo hace el
// propio test: `test.beforeEach(({ page }) => encenderDisenoNuevo(page));`.
export async function encenderDisenoNuevo(page: Page) {
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  // La cabecera pregunta si sigue al estudio.
  await page.route('**/api/app/seguir*', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ slugs: [], seguidores: null }) }));
}
