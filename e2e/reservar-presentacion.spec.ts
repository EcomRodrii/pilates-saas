import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';
import { pruebasDePresentacion } from './reservar-presentacion-casos';

pruebasDePresentacion();

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
const TEMA = { primary: '#343825', secondary: '#D9C29E', radius: 12 };

async function panel(page: Page, falla: boolean) {
  await montar(page);
  const publicaciones: unknown[] = [];
  await page.route(u => u.pathname === '/api/theme', r => json(r, TEMA));
  await page.route(u => u.pathname === '/api/theme/publish', r => {
    publicaciones.push(r.request().postDataJSON());
    return falla
      ? json(r, { error: 'No se han podido publicar los cambios.' }, 500)
      : json(r, { ...TEMA, ...(r.request().postDataJSON() as { campos?: object }).campos });
  });
  await ir(page, 'configuracion?tab=web');
  return publicaciones;
}

for (const [titulo, campo] of [['Ocultar instructores', 'reservarSinInstructor'], ['Filtro de actividad en un desplegable', 'reservarFiltroDesplegable']] as const) {
  test(`Mi web: «${titulo}» nace apagado y se publica solo`, async ({ page }) => {
    test.setTimeout(180_000);
    const publicaciones = await panel(page, false);
    const interruptor = page.getByRole('switch', { name: titulo });
    await expect(interruptor).toHaveAttribute('aria-checked', 'false', { timeout: 90_000 });
    await interruptor.click();
    await expect.poll(() => publicaciones.length).toBe(1);
    expect(publicaciones[0]).toEqual({ campos: { [campo]: true }, conoceBotonContraste: true });
    await expect(interruptor).toHaveAttribute('aria-checked', 'true');
  });
}

for (const falla of [false, true]) {
  test(`Mi web: «Fotos de actividad grandes» ${falla ? 'no se da por guardado si el servidor falla' : 'se publica solo'}`, async ({ page }) => {
    test.setTimeout(180_000);
    const publicaciones = await panel(page, falla);
    const interruptor = page.getByRole('switch', { name: 'Fotos de actividad grandes' });
    await expect(interruptor).toHaveAttribute('aria-checked', 'false', { timeout: 90_000 });
    await interruptor.click();
    await expect.poll(() => publicaciones.length).toBe(1);
    expect(publicaciones[0]).toEqual({ campos: { reservarFotoAncha: true }, conoceBotonContraste: true });
    if (falla) await expect(page.locator('#reservas-foto-ancha')).toContainText('No se han podido publicar los cambios.');
    await expect(interruptor).toHaveAttribute('aria-checked', falla ? 'false' : 'true');
  });
}
