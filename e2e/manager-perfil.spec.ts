import { test, expect } from '@playwright/test';
import { montar } from './manager-sembrado';

// «Tu perfil» del instructor en Tentare Manager. Datos inventados; el servidor es un mock con estado.

test.use({ serviceWorkers: 'block', viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('instructor: desde «Más» edita su perfil y su foto, y el nombre nuevo se ve sin recargar', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  const escrito: unknown[] = [];
  let ficha = { nombre: 'Cloe Martín', email: 'cloe@example.com', telefono: '600 11 22 33', bio: null, fotoUrl: null };
  await page.route('**/api/portal/instructora/perfil/datos', (r) => {
    if (r.request().method() === 'PATCH') {
      const b = r.request().postDataJSON() as { cambios: Record<string, string | null> };
      escrito.push(b);
      ficha = { ...ficha, ...b.cambios };
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ficha) });
  });
  let tipoSubida = '';
  await page.route('**/api/portal/instructora/foto?*', (r) => {
    tipoSubida = r.request().headers()['content-type'] ?? '';
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: PIXEL }) });
  });

  await page.goto('/manager/mas');
  await page.getByRole('link', { name: /Editar perfil/ }).tap({ timeout: 60_000 });
  await page.getByLabel('Nombre').fill('Cloe M.', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Guardar perfil' }).tap();
  await expect(page.getByRole('status')).toHaveText('Perfil guardado');
  expect(escrito).toEqual([{ slug: 'pilates-centro', cambios: { nombre: 'Cloe M.', telefono: '600 11 22 33', bio: null } }]);

  await page.locator('input[type="file"]').setInputFiles({ name: 'yo.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL.split(',')[1], 'base64') });
  await expect(page.getByRole('img', { name: 'Tu foto' })).toBeVisible();
  // La foto viaja como fichero, no anunciada como JSON.
  expect(tipoSubida).toContain('multipart/form-data');

  // Un archivo que no es una imagen no se da por guardado ni se sube.
  tipoSubida = '';
  await page.locator('input[type="file"]').setInputFiles({ name: 'rota.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('esto no es una imagen') });
  await expect(page.getByRole('alert').filter({ hasText: 'No podemos leer esa imagen' })).toBeVisible();
  expect(tipoSubida).toBe('');

  await page.getByRole('button', { name: 'Atrás' }).tap();
  await expect(page.getByRole('link', { name: /Editar perfil/ })).toContainText('Cloe M.');
  expect(registro.sinSembrar).toEqual([]);
});
