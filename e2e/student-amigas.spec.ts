import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';

// «Amigas» de la app de la alumna. Lo que se vigila: que la privacidad nunca se
// quede enseñando algo que el servidor no guardó, y que quitar pida confirmación.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const AMIGAS = {
  activo: true,
  yo: { verMisClases: false, salirEnQuienVa: false, mostrarConexion: true },
  codigo: 'abc.def',
  solicitudes: [{ id: 'comp-1', nombre: 'Lucía' }],
  enviadas: [],
  amigas: [
    { id: 'comp-2', socioId: 's2', nombre: 'Marta Ruiz', conexion: { enLinea: true, texto: 'En línea' }, clases: [{ sesionId: 'ses-1', inicio: '2026-12-10T17:00:00Z', clase: 'Reformer' }] },
    { id: 'comp-3', socioId: 's3', nombre: 'Paula Sanz', conexion: null, clases: null },
  ],
};

async function montar(page: Page, estadoPost = 200) {
  const enviados: Record<string, unknown>[] = [];
  await sembrarSociaCompleta(page, {});
  await page.route('**/api/public/social/amigas**', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: AMIGAS });
    const cuerpo = r.request().postDataJSON() as Record<string, unknown>;
    if (cuerpo.accion !== 'latido') enviados.push(cuerpo);
    return r.fulfill({ status: estadoPost, json: estadoPost === 200 ? { ok: true } : { error: 'No se ha podido guardar.' } });
  });
  await page.route('**/api/public/social/clase/**', (r) => r.fulfill({
    json: { activo: true, companeras: [{ socioId: 's2', nombre: 'Marta Ruiz', amiga: true }, { socioId: 's9', nombre: 'Carla', amiga: false }], otrasSinNombre: 3 },
  }));
  return enviados;
}

test('quitar a una amiga pide confirmación y manda la petición', async ({ page }) => {
  const enviados = await montar(page);
  await page.goto(`/portal/${SLUG}/amigas`);
  await expect(page.getByText('En línea')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar a Marta Ruiz' }).click();
  expect(enviados).toHaveLength(0);
  await page.getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect.poll(() => enviados.length).toBeGreaterThan(0);
  expect(enviados[0]).toMatchObject({ accion: 'quitar', id: 'comp-2' });
});

test('si el servidor dice que no, el interruptor de privacidad vuelve a como estaba', async ({ page }) => {
  const enviados = await montar(page, 500);
  await page.goto(`/portal/${SLUG}/amigas/mi-perfil`);
  const ver = page.getByRole('switch', { name: 'Que mis amigas vean a qué clases voy' });
  await expect(ver).toHaveAttribute('aria-checked', 'false');
  await ver.click();
  await expect.poll(() => enviados.length).toBeGreaterThan(0);
  await expect(page.getByText('No se ha podido guardar.')).toBeVisible();
  await expect(ver).toHaveAttribute('aria-checked', 'false');
});

test('la ficha de una clase dice quién va y deja avisar a una amiga', async ({ page }) => {
  const enviados = await montar(page);
  await page.goto(`/portal/${SLUG}/reservar/${SESION_ID}`);
  const bloque = page.getByTestId('quien-va');
  await expect(bloque.getByText('y 3 personas más')).toBeVisible();
  await bloque.scrollIntoViewIfNeeded();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/quien-va.png` });
  await bloque.getByRole('button', { name: 'Avisar a una amiga de esta clase' }).click();
  await page.getByRole('button', { name: 'Avisar', exact: true }).first().click();
  await expect.poll(() => enviados.length).toBeGreaterThan(0);
  expect(enviados[0]).toMatchObject({ accion: 'avisar', amigaSocioId: 's2', sesionId: SESION_ID });
});
