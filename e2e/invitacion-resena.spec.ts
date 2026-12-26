import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir, STUDIO_ROW } from './panel-sembrado';
import {
  cambiosPorAccion, faseInvitacion, type AccionInvitacion, type FilaInvitacion, type OrigenClic,
} from '../lib/growth/invitacion-resena.ts';
import { destinosActivos, type DestinoResena } from '../lib/growth/resenas-plataformas.ts';

// La invitación a reseñar Tentare en el navegador. El servidor de mentira guarda la fila y decide con las MISMAS
// reglas que el de verdad (lib/growth/invitacion-resena.ts); permisos, aislamiento y a quién se invita se prueban
// contra Postgres en `supabase/tests/resenas-saas-invitacion.test.ts`.
const json = (r: Route, b: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
const DIA = 86_400_000;

interface Opciones { destinos?: DestinoResena[]; elegible?: boolean; falla?: boolean }
async function montarInvitacion(page: Page, { destinos = destinosActivos(), elegible = true, falla = false }: Opciones = {}) {
  await montar(page);
  const s = {
    fila: {
      elegible_en: elegible ? new Date().toISOString() : null, mostrada_en: null, recordatorio_en: null, pospuesta_en: null,
      baja_en: null, clic_en: null, clic_plataforma: null, clic_origen: null,
    } as FilaInvitacion,
    acciones: [] as string[], lecturas: 0, opiniones: [] as unknown[], desfase: 0, falla,
  };
  const ahora = () => new Date(Date.now() + s.desfase);
  await page.route(u => u.pathname === '/api/growth/resena', r => {
    if (r.request().method() === 'GET') {
      s.lecturas++;
      const fase = destinos.length ? faseInvitacion(s.fila, ahora()) : null;
      return json(r, { invitacion: fase ? { fase, destinos } : null });
    }
    if (s.falla) return json(r, { error: 'x' }, 500);
    const c = r.request().postDataJSON() as { accion: AccionInvitacion; plataforma?: string; origen?: OrigenClic };
    s.acciones.push(c.accion);
    Object.assign(s.fila, cambiosPorAccion(s.fila, c.accion, ahora(), c.plataforma ? { plataforma: c.plataforma, origen: c.origen! } : undefined));
    return json(r, { ok: true, apuntado: true });
  });
  await page.route(u => u.pathname === '/api/growth/review-boost/feedback', r => { s.opiniones.push(r.request().postDataJSON()); return json(r, { estado: 'guardado' }); });
  // Los sitios de reseñas no se visitan desde la prueba.
  await page.context().route(/^https:\/\/[^/]*(g2|capterra|getapp)\.com\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>sitio de reseñas</p>' }));
  return s;
}
const tarjeta = (page: Page) => page.getByTestId('invitacion-resena');
const sitios = (page: Page) => tarjeta(page).getByRole('link').evaluateAll(as => as.map(a => [a.textContent, (a as HTMLAnchorElement).href]));
/** El panel ya preguntó y ha tenido tiempo de pintar: sin esto «no está» podría ser «aún no». */
async function comprobarQueNoSale(page: Page, s: { lecturas: number }, antes: number) {
  await expect.poll(() => s.lecturas, { timeout: 30_000 }).toBeGreaterThan(antes);
  await page.waitForTimeout(1_000);
  await expect(tarjeta(page)).toHaveCount(0);
}

test.use({ viewport: { width: 1280, height: 800 } });

test.describe('Invitación a reseñar Tentare', () => {
  test('con una opinión de 1★ y con una de 5★ salen el mismo texto y los mismos sitios', async ({ browser }) => {
    test.setTimeout(120_000);
    const visto: unknown[] = [];
    for (const nota of [1, 5]) {
      const contexto = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await contexto.newPage();
      const s = await montarInvitacion(page);
      await ir(page, 'dashboard');
      await page.getByTestId('boton-ayuda').click({ timeout: 90_000 });
      const ayuda = page.getByRole('dialog', { name: 'Ayuda de Tentare' });
      await ayuda.getByRole('button', { name: 'Darnos tu opinión en privado' }).click();
      const opinion = ayuda.getByRole('region', { name: 'Darnos tu opinión en privado' });
      await expect(opinion.getByRole('button', { name: 'Enviar' })).toBeDisabled();
      await opinion.getByRole('radio').nth(nota - 1).click();
      await opinion.getByRole('button', { name: 'Enviar' }).click();
      await expect(opinion.getByText('Gracias. Ya tenemos tu opinión.')).toBeVisible();
      await expect(opinion.getByRole('link')).toHaveCount(0);
      expect(s.opiniones).toEqual([{ rating: nota }]);

      await ir(page, 'dashboard');
      await expect(tarjeta(page)).toBeVisible({ timeout: 30_000 });
      visto.push([await tarjeta(page).innerText(), await sitios(page)]);
      await contexto.close();
    }
    expect(visto[0]).toEqual(visto[1]);
    expect((visto[0] as [string, unknown[]])[1]).toHaveLength(destinosActivos().length);
    expect((visto[0] as [string])[0]).toContain('sea buena o mala');
    expect((visto[0] as [string])[0]).toContain('no damos nada a cambio');
  });

  test('no tapa el panel, y volver a entrar no la cuenta dos veces', async ({ page }) => {
    const s = await montarInvitacion(page);
    await ir(page, 'dashboard');
    await expect(tarjeta(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => s.fila.mostrada_en).toBeTruthy();
    const primera = s.fila.mostrada_en;

    for (const ruta of ['clientas', 'informes', 'dashboard']) {
      await ir(page, ruta);
      await expect(tarjeta(page), ruta).toBeVisible({ timeout: 30_000 });
      await expect(tarjeta(page), ruta).toHaveCount(1);
    }
    expect(s.fila.mostrada_en).toBe(primera);
    expect(s.fila.recordatorio_en).toBeNull();
    // Trabajando no se interrumpe.
    await ir(page, 'calendario');
    await expect(page).toHaveURL(/\/calendario/);
    await expect(page.locator('#panel-portal-host')).toBeAttached();
    await page.waitForTimeout(1_000);
    await expect(tarjeta(page)).toHaveCount(0);
  });

  test('«No volver a preguntar» es para siempre', async ({ page }) => {
    const s = await montarInvitacion(page);
    await ir(page, 'clientas');
    await tarjeta(page).getByRole('button', { name: 'No volver a preguntar' }).click({ timeout: 30_000 });
    await expect(tarjeta(page)).toHaveCount(0);
    for (const dias of [0, 31, 400]) {
      s.desfase = dias * DIA;
      const antes = s.lecturas;
      await ir(page, 'clientas');
      await comprobarQueNoSale(page, s, antes);
    }
  });

  test('«Ahora no»: un recordatorio al mes y ninguno más', async ({ page }) => {
    test.setTimeout(90_000);
    const s = await montarInvitacion(page);
    await ir(page, 'clientas');
    await tarjeta(page).getByRole('button', { name: 'Ahora no' }).click({ timeout: 30_000 });
    await expect(tarjeta(page)).toHaveCount(0);
    let antes = s.lecturas;
    await ir(page, 'clientas');
    await comprobarQueNoSale(page, s, antes);

    s.desfase = 31 * DIA;
    await ir(page, 'clientas');
    await tarjeta(page).getByRole('button', { name: 'Ahora no' }).click({ timeout: 30_000 });
    await expect(tarjeta(page)).toHaveCount(0);
    s.desfase = 400 * DIA;
    antes = s.lecturas;
    await ir(page, 'clientas');
    await comprobarQueNoSale(page, s, antes);
  });

  test('si la respuesta no se guarda, se dice y la tarjeta sigue', async ({ page }) => {
    await montarInvitacion(page, { falla: true });
    await ir(page, 'clientas');
    await tarjeta(page).getByRole('button', { name: 'No volver a preguntar' }).click({ timeout: 30_000 });
    await expect(tarjeta(page).getByRole('alert')).toContainText('No se ha podido guardar');
    await expect(tarjeta(page).getByRole('button', { name: 'No volver a preguntar' })).toBeEnabled();
    // Abrir un sitio sí se puede, pero no promete lo que no se ha guardado.
    await tarjeta(page).getByRole('link', { name: /Escribir en G2/ }).click();
    await expect(tarjeta(page)).toContainText('Allí decides si la escribes.');
    await expect(tarjeta(page)).not.toContainText('No te lo volveremos a pedir');
  });

  test('abrir un sitio desde la Ayuda quita la tarjeta y se cuenta aparte', async ({ page }) => {
    const s = await montarInvitacion(page);
    await ir(page, 'clientas');
    await expect(tarjeta(page)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('boton-ayuda').click();
    await page.getByRole('region', { name: 'Publicar una reseña de Tentare' }).getByRole('link', { name: /Capterra/ }).click();
    await expect(tarjeta(page)).toHaveCount(0);
    expect([s.fila.clic_plataforma, s.fila.clic_origen]).toEqual(['capterra', 'ayuda']);
  });

  test('una segunda opinión privada no se da por guardada ni se borra lo escrito', async ({ page }) => {
    await montarInvitacion(page, { elegible: false });
    await page.route(u => u.pathname === '/api/growth/review-boost/feedback', r => json(r, { error: 'x' }, 409));
    await ir(page, 'dashboard');
    await page.getByTestId('boton-ayuda').click({ timeout: 90_000 });
    await page.getByRole('button', { name: 'Darnos tu opinión en privado' }).click();
    const opinion = page.getByRole('region', { name: 'Darnos tu opinión en privado' });
    await opinion.getByRole('radio', { name: '2 estrellas' }).check();
    await opinion.getByLabel('Comentario').fill('Algo que mejorar');
    await opinion.getByRole('button', { name: 'Enviar' }).click();
    await expect(opinion.getByRole('alert')).toContainText('esta no se ha guardado');
    await expect(opinion.getByLabel('Comentario')).toHaveValue('Algo que mejorar');
  });

  test('abrir un sitio cuenta el clic, no pide los demás y no lo da por publicado', async ({ page }) => {
    const s = await montarInvitacion(page);
    await ir(page, 'clientas');
    const nueva = page.waitForEvent('popup');
    await tarjeta(page).getByRole('link', { name: /Escribir en G2/ }).click({ timeout: 30_000 });
    expect((await nueva).url()).toBe('https://www.g2.com/products/tentare/reviews');
    await expect(tarjeta(page)).toContainText('Hemos abierto G2 en otra pestaña');
    await expect(tarjeta(page)).toContainText('No te lo volveremos a pedir.');
    await expect(tarjeta(page).getByRole('link')).toHaveCount(1);
    await expect(tarjeta(page)).not.toContainText(/gracias|publicad/i);
    await expect.poll(() => s.fila.clic_plataforma).toBe('g2');
    expect(s.fila.clic_origen).toBe('invitacion');
    const antes = s.lecturas;
    await ir(page, 'clientas');
    await comprobarQueNoSale(page, s, antes);
  });

  test('un sitio apagado no sale; sin ninguno, no hay invitación', async ({ page, context }) => {
    await montarInvitacion(page, { destinos: destinosActivos().filter(d => d.id !== 'g2') });
    await ir(page, 'clientas');
    await expect(tarjeta(page)).toBeVisible({ timeout: 30_000 });
    expect((await sitios(page)).map(([t]) => t?.split(' (')[0])).toEqual(['Escribir en Capterra', 'Escribir en GetApp']);

    const otra = await context.newPage();
    const s = await montarInvitacion(otra, { destinos: [] });
    await ir(otra, 'clientas');
    await comprobarQueNoSale(otra, s, 0);
  });

  test.describe('en la app Tentare Manager', () => {
    test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 TentareManager' });

    // En la app, esas direcciones son las de Tentare Manager, que no la enseña (`lib/gestion/direcciones.ts`).
    test('no hay panel donde salga: ni se ve, ni se pregunta, ni cuenta como vista', async ({ page }) => {
      const s = await montarInvitacion(page);
      for (const ruta of ['clientas', 'dashboard']) {
        const llega = await page.goto(`/${ruta}`, { waitUntil: 'domcontentloaded' });
        expect(new URL(llega!.url()).pathname, ruta).toBe(`/${ruta}`);
        await page.waitForTimeout(1_000);
        await expect(tarjeta(page)).toHaveCount(0);
      }
      expect(s.lecturas).toBe(0);
      expect(s.acciones).toEqual([]);
    });
  });

  test('sin cumplir los mínimos no sale, y a quien no es titular ni se le pregunta', async ({ page, context }) => {
    const s = await montarInvitacion(page, { elegible: false });
    await ir(page, 'clientas');
    await comprobarQueNoSale(page, s, 0);

    const equipo = await context.newPage();
    const t = await montarInvitacion(equipo);
    await equipo.route('**/rest/v1/studios**', r => json(r, { ...STUDIO_ROW, owner_auth_user_id: 'auth-otra' }));
    await equipo.route('**/rest/v1/instructores**', r => json(r, [
      { id: 'ins-1', studio_id: STUDIO_ROW.id, nombre: 'Marta', activo: true, rol: 'MANAGER', color: '#343825', auth_user_id: 'auth-e2e-duena' },
    ]));
    await ir(equipo, 'clientas');
    await expect(equipo.getByText('María').first()).toBeVisible({ timeout: 30_000 });
    await equipo.waitForTimeout(1_000);
    await expect(tarjeta(equipo)).toHaveCount(0);
    expect(t.lecturas).toBe(0);
  });

  for (const [nombre, ancho, alto] of [['móvil', 375, 812], ['escritorio', 1280, 800]] as const) {
    test(`cabe y se puede tocar en ${nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await montarInvitacion(page);
      await ir(page, 'dashboard');
      await expect(tarjeta(page)).toBeVisible({ timeout: 30_000 });
      const caja = (await tarjeta(page).boundingBox())!;
      expect(caja.x).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width).toBeLessThanOrEqual(ancho);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const controles = await tarjeta(page).locator('a, button').all();
      expect(controles).toHaveLength(destinosActivos().length + 2);
      for (const c of controles) {
        const b = (await c.boundingBox())!;
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width).toBeLessThanOrEqual(caja.x + caja.width);
      }
      await test.info().attach(`invitacion-${nombre}`, { body: await page.screenshot(), contentType: 'image/png' });
    });
  }
});
