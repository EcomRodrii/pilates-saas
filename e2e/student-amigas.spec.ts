import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, sembrarSociaCompleta } from './socia-completa';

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
  const enviados = await montar(page);
  await page.goto(`/portal/${SLUG}/amigas`);
  await expect(page.getByRole('heading', { name: 'Mejor juntas' })).toBeVisible();
  await expect(page.getByText('Vais juntas · Ver mi reserva')).toBeVisible();
  await page.getByRole('button', { name: 'Invitar a una amiga', exact: true }).click();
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
      if (r.request().method() === 'GET') return r.fulfill({ json: { nombre: 'AnaSerena', elegido: true, cambios: 1 } });
      escrituras++;
      expect(r.request().headers().authorization).toBeTruthy();
      expect(r.request().postDataJSON()).toMatchObject({ studioId: 'studio-test', nombre: 'AnaMar' });
      return r.fulfill({ status: falla ? 409 : 200, json: falla ? { error: 'Ese nombre de usuario ya está ocupado.' } : { nombre: 'AnaMar', elegido: true, cambios: 2 } });
    });
    await page.goto(`/portal/${SLUG}/amigas/mi-perfil`);
    await expect(page.getByText('@AnaSerena', { exact: true })).toBeVisible();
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
      await expect(page.getByText('@AnaMar', { exact: true })).toBeVisible();
      await expect(page.getByText('Te quedan 0 cambios de usuario.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cambiar usuario', exact: true })).toHaveCount(0);
    }
  });
}
