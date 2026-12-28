import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Alta desde «Acceder» en un estudio que no admite menores (23-dic-2026). El
// paso de términos no tenía la casilla de edad: el servidor rechazaba con 422 y
// el error no se pintaba ahí, así que «Aceptar y continuar» no hacía nada.
// ─────────────────────────────────────────────────────────────────────────────

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

const SLUG = 'tentare';
const STUDIO_ID = 'studio-test';

function fixture() {
  return {
    studio: {
      id: STUDIO_ID, nombre: 'Estudio Alma', slug: SLUG, ciudad: 'Marbella',
      direccion: 'Calle Larios 1', email: 'hola@alma.es', telefono: '+34 600 111 222',
      cancelacionVentanaHoras: 12,
    },
    tiposClase: [{ id: 'tc-r', studioId: STUDIO_ID, nombre: 'Reformer', color: '#7C6A52', nivel: 'TODOS', ventanaCancelacionHoras: null }],
    salas: [{ id: 'sala-1', studioId: STUDIO_ID, nombre: 'Sala 1', capacidad: 10 }],
    instructores: [{ id: 'ins-1', studioId: STUDIO_ID, nombre: 'Ana', rol: 'INSTRUCTOR' }],
    spots: [], planesTarifa: [],
    sesiones: [{ id: 'ses-r', studioId: STUDIO_ID, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1', inicio: '2026-08-12T10:00:00', fin: '2026-08-12T10:50:00', aforoMaximo: 10, cancelada: false }],
    videosOnDemand: [], rewardRules: [], rewardCatalog: [], levelDefinitions: [],
    achievementDefinitions: [], challengeDefinitions: [], citasServicios: [], citasDisponibilidad: [],
    aforoReservas: [], socia: null,
  };
}

async function llegarAAceptarTerminos(page: Page, sinMenores: boolean, consulta = 'tab=clases&acceso=1') {
  await page.clock.install({ time: new Date('2026-08-12T08:00:00') });
  await page.route('**/rest/v1/**', r => json(r, { id: STUDIO_ID }));
  await page.route('**/api/theme**', r => json(r, { primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }));
  await page.route('**/api/public/studio-data', r => json(r, fixture()));
  await page.route((u) => u.pathname === '/api/public/session', r => json(r, {}, 404));
  await page.route('**/api/public/politica-alta**', r => json(r, { exigeMayorDeEdad: sinMenores, altaMinima: false }));
  await page.addInitScript(() => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: 'u-walkin', email: 'walkin@example.com', aud: 'authenticated', role: 'authenticated',
        app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  });

  await page.goto(`/reservar/${SLUG}?${consulta}`);
  await expect(page.getByRole('heading', { name: '¿Cómo te llamas?' })).toBeVisible({ timeout: 30_000 });
  await page.getByPlaceholder('Tu nombre completo').fill('Ana');
  await page.getByPlaceholder(/Tu teléfono/).fill('+34 600 000 000');
  await page.getByRole('button', { name: 'Continuar →' }).click();
  await expect(page.getByRole('heading', { name: 'Acepta los términos' })).toBeVisible({ timeout: 30_000 });
}

for (const [nombre, viewport] of [['móvil', { width: 390, height: 844 }], ['escritorio', { width: 1280, height: 800 }]] as const) {
  test(`sin menores (${nombre}): pide la edad, la manda y el alta avanza`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await llegarAAceptarTerminos(page, true);
    const cuerpos: Record<string, unknown>[] = [];
    await page.route('**/api/public/socio', async route => {
      cuerpos.push(route.request().postDataJSON() as Record<string, unknown>);
      return json(route, { ok: true });
    });

    const boton = page.getByRole('button', { name: /Aceptar y continuar/ });
    const terminos = page.getByRole('checkbox', { name: /términos de servicio/ });
    const edad = page.getByRole('checkbox', { name: /18 años o más/ });
    await expect(page.getByRole('checkbox', { name: /novedades y ofertas/ })).not.toBeChecked();
    await expect(edad).not.toBeChecked();
    await expect(boton).toBeDisabled();
    // Ni solo la edad ni solo los términos dan de alta.
    await edad.check();
    await expect(boton).toBeDisabled();
    await edad.uncheck();
    await terminos.check();
    await expect(boton).toBeDisabled();
    expect(cuerpos).toHaveLength(0);
    await edad.check();
    await boton.dblclick();

    await expect(page.getByRole('heading', { name: 'Acepta los términos' })).toBeHidden();
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0].mayorDeEdad).toBe(true);
    expect(cuerpos[0]).not.toHaveProperty('marketing');
  });
}

test('sin menores, reservando una clase: el paso de términos lleva a confirmar y el alta sale con la edad', async ({ page }) => {
  await llegarAAceptarTerminos(page, true, 'tab=clases&paso=contrato&clase=ses-r');
  const cuerpos: Record<string, unknown>[] = [];
  await page.route('**/api/public/socio', async route => {
    cuerpos.push(route.request().postDataJSON() as Record<string, unknown>);
    return json(route, { ok: true });
  });
  await page.route('**/api/public/reserva', r => json(r, { estado: 'CONFIRMADA' }));

  await page.getByRole('checkbox', { name: /términos de servicio/ }).check();
  await page.getByRole('checkbox', { name: /18 años o más/ }).check();
  await page.getByRole('button', { name: /Aceptar y continuar/ }).click();
  // Con clase elegida el alta espera a «Confirmar»: en este paso no se ha creado nada.
  const confirmar = page.getByRole('button', { name: 'Confirmar reserva' });
  await expect(confirmar).toBeVisible();
  expect(cuerpos).toHaveLength(0);
  await confirmar.click();

  await expect.poll(() => cuerpos.length).toBe(1);
  expect(cuerpos[0].accion).toBe('registrar');
  expect(cuerpos[0].mayorDeEdad).toBe(true);
  expect(cuerpos[0]).not.toHaveProperty('marketing');
});

test('si el servidor rechaza el alta, el motivo se ve en el propio paso', async ({ page }) => {
  await llegarAAceptarTerminos(page, false);
  // La política no llegó a la pantalla y decide el servidor, como dice `usePoliticaAlta`.
  await page.route('**/api/public/socio', r => json(r, { error: 'Para darte de alta confirma que tienes 18 años o más.', codigo: 'EDAD_NO_DECLARADA' }, 422));

  await expect(page.getByRole('checkbox', { name: /18 años o más/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /términos de servicio/ }).check();
  await page.getByRole('button', { name: /Aceptar y continuar/ }).click();

  await expect(page.getByRole('alert').filter({ hasText: '18 años o más' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Acepta los términos' })).toBeVisible();
});
