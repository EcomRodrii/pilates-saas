import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';

// «Amigas» de la app de la alumna. Lo que se vigila: que la privacidad nunca se
// quede enseñando algo que el servidor no guardó, y que quitar pida confirmación.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

const AMIGAS = {
  activo: true,
  yo: { verMisClases: false, salirEnQuienVa: false, mostrarConexion: true },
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

async function montar(page: Page, estadoPost = 200) {
  const enviados: Record<string, unknown>[] = [];
  await sembrarSociaCompleta(page, {});
  await page.route('**/api/public/social/nombre-usuario**', (r) => r.fulfill({ json: { nombre: 'LunaVeloz482', elegido: false, cambios: 0 } }));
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

test('eliminar a una amiga pide confirmación y manda la petición', async ({ page }) => {
  const enviados = await montar(page);
  await page.goto(`/portal/${SLUG}/amigas`);
  await expect(page.getByText('En línea')).toBeVisible();
  await page.getByRole('button', { name: 'Opciones de Marta Ruiz' }).click();
  await page.getByRole('button', { name: 'Eliminar a Marta Ruiz' }).click();
  expect(enviados).toHaveLength(0);
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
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

// El contador es lo que importa: sin él, «no dio las gracias» sería verdad por no haber intentado nada.
for (const estado of [200, 500]) {
  test(`reportar pide confirmación y solo da las gracias si el servidor lo acepta (${estado})`, async ({ page }) => {
    await montar(page);
    const reportes: Record<string, unknown>[] = [];
    await page.route('**/api/public/social/companeras/*/reportar', (r) => {
      reportes.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ status: estado, json: estado === 200 ? { ok: true } : { error: 'No se ha podido enviar.' } });
    });
    await page.goto(`/portal/${SLUG}/amigas`);
    await page.getByRole('button', { name: 'Opciones de Marta Ruiz' }).click();
    await page.getByRole('button', { name: 'Reportar a Marta Ruiz' }).click();
    expect(reportes).toHaveLength(0);
    await page.getByRole('textbox', { name: 'Qué ha pasado (opcional)' }).fill('Mensajes que no quiero');
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/reportar-${estado}.png` });
    await page.getByRole('button', { name: 'Reportar y bloquear' }).click();
    await expect.poll(() => reportes.length).toBeGreaterThan(0);
    expect(reportes[0]).toMatchObject({ detalle: 'Mensajes que no quiero' });
    await expect(page.getByText(estado === 200 ? 'Gracias. Lo revisaremos.' : 'No se ha podido enviar.')).toBeVisible();
    if (estado !== 200) await expect(page.getByText('Gracias. Lo revisaremos.')).toHaveCount(0);
  });
}


test('Amigas propone tus reservas y permite invitar sin reservar por tu amiga', async ({ page }) => {
  await encenderDisenoNuevo(page);
  await page.setViewportSize({ width: 320, height: 844 });
  const enviados = await montar(page);
  await page.goto(`/portal/${SLUG}/amigas`);
  await expect(page.getByRole('heading', { name: '¿Vamos juntas?' })).toBeVisible();
  await expect(page.getByText('Vais juntas · Ver mi reserva')).toBeVisible();
  await page.getByRole('button', { name: 'Invitar a una amiga', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Girl Time', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/08-girl-time-320.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Invitar a Paula Sanz' }).click();
  await expect.poll(() => enviados.some((p) => p.accion === 'avisar')).toBe(true);
  expect(enviados.find((p) => p.accion === 'avisar')).toMatchObject({ sesionId: SESION_ID, amigaSocioId: 's3' });
  await expect(page.getByRole('button', { name: 'Invitada · Paula Sanz' })).toBeDisabled();
});

for (const falla of [false, true]) {
  test(`el usuario se edita en Mi perfil y solo consume un cambio confirmado (${falla ? 'conflicto' : 'guardado'})`, async ({ page }) => {
    await montar(page);
    let escrituras = 0;
    await page.route('**/api/public/social/nombre-usuario**', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { nombre: 'anaserena', elegido: true, cambios: 1, estado: 'active' } });
      escrituras++;
      expect(r.request().headers().authorization).toBeTruthy();
      expect(r.request().postDataJSON()).toMatchObject({ studioId: 'studio-test', nombre: 'AnaMar' });
      return r.fulfill({ status: falla ? 409 : 200, json: falla ? { error: 'Ese nombre de usuario ya está ocupado.' } : { nombre: 'anamar', elegido: true, cambios: 2, estado: 'active' } });
    });
    await page.goto(`/portal/${SLUG}/amigas/mi-perfil`);
    await expect(page.getByText('@anaserena', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cambiar usuario', exact: true }).click();
    await page.getByLabel('Nombre de usuario', { exact: true }).fill('AnaMar');
    await page.getByRole('button', { name: 'Guardar usuario', exact: true }).click();
    expect(escrituras).toBe(0);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect.poll(() => escrituras).toBe(1);
    if (falla) {
      await expect(page.getByRole('region', { name: 'Tu nombre de usuario' }).getByRole('alert')).toHaveText('Ese nombre de usuario ya está ocupado.');
      await expect(page.getByText('Te queda 1 cambio de usuario.')).toBeVisible();
    } else {
      await expect(page.getByText('@anamar', { exact: true })).toBeVisible();
      await expect(page.getByText('Te quedan 0 cambios de usuario.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cambiar usuario', exact: true })).toHaveCount(0);
    }
  });
}

for (const estado of ['pending_review', 'exception'] as const) test(`un usuario ${estado} conserva el nombre y puede sustituirlo gratis con el cupo agotado`, async ({ page }) => {
  await montar(page);
  let escrituras = 0;
  await page.route('**/api/public/social/nombre-usuario**', r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { nombre: 'FénixSerena482', elegido: true, cambios: 2, estado, cambioGratuito: true } });
    escrituras++;
    return r.fulfill({ json: { nombre: 'fenixserena482', elegido: true, cambios: 2, estado: 'active' } });
  });
  await page.goto(`/portal/${SLUG}/amigas/mi-perfil`);
  const region = page.getByRole('region', { name: 'Tu nombre de usuario' });
  await expect(region.getByText('@FénixSerena482', { exact: true })).toBeVisible();
  await expect(region.getByText(/sin gastar cambios/)).toBeVisible();
  await region.getByRole('button', { name: 'Cambiar usuario', exact: true }).click();
  const input = page.getByLabel('Nombre de usuario', { exact: true });
  await input.fill('niño');
  await expect(region.getByRole('button', { name: 'Guardar usuario' })).toBeDisabled();
  await input.fill('fenixserena482');
  await region.getByRole('button', { name: 'Guardar usuario' }).click();
  await expect(page.getByText('Sustituir este usuario no gasta ninguno de tus cambios. Tus amigas actuales se mantienen.')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect.poll(() => escrituras).toBe(1);
  await expect(region.getByText('@fenixserena482', { exact: true })).toBeVisible();
  await expect(region.getByRole('button', { name: 'Cambiar usuario', exact: true })).toHaveCount(0);
});

test('si falta la migración, el perfil muestra el usuario sin ofrecer una edición insegura', async ({ page }) => {
  await montar(page);
  await page.route('**/api/public/social/nombre-usuario**', r => r.fulfill({ json: { nombre: 'Legado482', edicionDisponible: false } }));
  await page.goto(`/portal/${SLUG}/amigas/mi-perfil`);
  const region = page.getByRole('region', { name: 'Tu nombre de usuario' });
  await expect(region.getByText('@Legado482', { exact: true })).toBeVisible();
  await expect(region.getByText('La edición de usuario no está disponible temporalmente. Inténtalo más tarde.')).toBeVisible();
  await expect(region.getByRole('button')).toHaveCount(0);
  await expect(region.getByText(/Te quedan/)).toHaveCount(0);
});
