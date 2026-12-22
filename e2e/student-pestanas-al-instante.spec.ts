import { test, expect, type Page, type Route } from '@playwright/test';
import { SLUG, fixtureSociaLista } from './socia-lista';
import { sembrarSociaCompleta } from './socia-completa';

// Cambiar de pestaña en la app de la alumna tiene que ser instantáneo: lo último
// que vio se pinta al momento (sin esqueleto) y se refresca por detrás
// (`useAsync` con `clave`, `useSesionWidget` con la sesión recordada).
//
// ⚠️ Y la otra cara, la que importa más: eso es una caché de datos de la socia,
// y una caché «por estudio» ya le sirvió una vez a una alumna lo de la anterior
// en la misma tablet. Lo guardado va POR PERSONA (la de la sesión del
// dispositivo), así que si cambia la persona no se enseña ni un fotograma de lo
// de la otra. Se vigila con un MutationObserver puesto ANTES de navegar: mirar
// el DOM al final no vería un parpadeo.

const base = `/portal/${SLUG}`;
const pestana = (page: Page, nombre: string) =>
  page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: nombre });
// «Actividad» es una pantalla interior: se entra desde los accesos de Inicio y se sale con «Volver».
const actividad = (page: Page) =>
  page.getByRole('navigation', { name: 'Accesos rápidos' }).getByRole('link', { name: /^Actividad/ });
const volver = (page: Page) => page.getByRole('button', { name: 'Volver' });

/** Apunta si, desde ahora, aparece en `main` algo que case con `patron`, o un esqueleto. */
async function vigilar(page: Page, patron: string) {
  await page.evaluate((p) => {
    const w = window as unknown as { __visto: { texto: boolean; esqueleto: boolean } };
    w.__visto = { texto: false, esqueleto: false };
    const re = new RegExp(p);
    const mirar = () => {
      const main = document.querySelector('main');
      if (main && re.test(main.textContent ?? '')) w.__visto.texto = true;
      if (document.querySelector('.skel')) w.__visto.esqueleto = true;
    };
    new MutationObserver(mirar).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, patron);
}
const visto = (page: Page) => page.evaluate(() => (window as unknown as { __visto: { texto: boolean; esqueleto: boolean } }).__visto);

test.describe('Student PWA · pestañas al instante', () => {
  test.describe.configure({ timeout: 150_000 });

  test('volver a una pestaña ya vista la pinta al momento, sin esqueleto ni animación de entrada', async ({ page }) => {
    await sembrarSociaCompleta(page, { reservada: true });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await actividad(page).click({ timeout: 60_000 });
    // En `next dev` la ruta se compila en la primera visita.
    await expect(page.getByTestId('proxima-clase')).toBeVisible({ timeout: 60_000 });
    await volver(page).click();
    await expect(actividad(page)).toBeVisible({ timeout: 30_000 });

    await vigilar(page, '$^');
    await actividad(page).click();
    await expect(page.getByTestId('proxima-clase')).toBeVisible();
    expect((await visto(page)).esqueleto, 'al volver a «Actividad» no debe pasar por el esqueleto').toBe(false);
    // La pantalla ya vista no repite su entrada (`data-revisita` apaga `.a-up`/`.a-pop`).
    await expect(page.locator('.shell[data-revisita]')).toHaveCount(1);
  });

  test('si en el dispositivo entra Otro cliente, no ve ni un instante lo que vio la anterior', async ({ page }) => {
    await sembrarSociaCompleta(page, { reservada: true });

    // La segunda alumna: otro token, otra ficha, ninguna reserva. Lo decide el
    // servidor por el token (como en producción), así que las rutas miran la
    // cabecera; la primera sigue con lo de `sembrarSociaCompleta`.
    const esB = (r: Route) => (r.request().headers()['authorization'] ?? '') === 'Bearer token-b';
    const f = fixtureSociaLista() as unknown as { socia: Record<string, unknown> };
    f.socia = { socio: { id: 'socio-b', nombre: 'Bea Otra', email: 'bea@example.com' }, reservas: [], suscripciones: [], plazasFijas: [], recibos: [] };
    let pedidasPorB = 0;
    await page.route('**/api/public/studio-data', async (r) => {
      if (!esB(r)) return r.fallback();
      pedidasPorB++;
      // Lenta a propósito: la guardia de sesión ya ha dejado pasar a la segunda
      // cuando sus datos aún no han llegado, que es el hueco en el que una
      // memoria sin persona pintaría los de la primera.
      await new Promise((ok) => setTimeout(ok, 2500));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...f, aforoReservas: [] }) });
    });
    await page.route((u) => u.pathname === '/api/public/session', (r) => (esB(r)
      ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: 'socio-b', nombre: 'Bea Otra', email: 'bea@example.com' }) })
      : r.fallback()));

    // La primera ve su clase en «Mis clases»…
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await actividad(page).click({ timeout: 60_000 });
    await expect(page.getByTestId('proxima-clase')).toContainText('Reformer', { timeout: 60_000 });
    await volver(page).click();
    await pestana(page, 'Comunidad').click({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Tu Wellness Club' })).toBeVisible({ timeout: 45_000 });

    // …y sin recargar, la sesión del dispositivo pasa a ser de otra persona.
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('sb-portal-auth') ?? '{}');
      localStorage.setItem('sb-portal-auth', JSON.stringify({
        ...s, access_token: 'token-b', refresh_token: 'refresh-b',
        user: { ...s.user, id: 'auth-b', email: 'bea@example.com' },
      }));
    });

    await vigilar(page, 'Reformer');
    await pestana(page, 'Inicio').click();
    await actividad(page).click({ timeout: 30_000 });
    await expect(page.getByText('Tu próximo Me Time te espera')).toBeVisible({ timeout: 45_000 });
    // Contador: la pantalla de verdad se pidió con la sesión de la segunda.
    expect(pedidasPorB).toBeGreaterThan(0);
    expect((await visto(page)).texto, 'la clase del primer cliente no puede asomar en la pantalla de la segunda').toBe(false);
  });
});
