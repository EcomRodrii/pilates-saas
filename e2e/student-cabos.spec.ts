import { test, expect, type Page } from '@playwright/test';
import { SESION_ID, SLUG, STUDIO_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { encenderDisenoNuevo } from './diseno-nuevo';

test.beforeEach(({ page }) => encenderDisenoNuevo(page));

// Los cabos sueltos del backlog de la auditoría: cosas que la app se callaba,
// decía mal, o dejaba tocar de una forma que no acertaba el dedo.

const base = `/portal/${SLUG}`;

async function montar(page: Page, ajustar?: (f: Record<string, unknown>) => void) {
  await sembrarSociaLista(page);
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  ajustar?.(f);
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(f) }));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], unread: 0 }) }));
  await page.route('**/api/notifications/preferences**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ prefs: {} }) }));
  await page.route((u) => u.pathname === '/api/public/comunidad/posts', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ posts: [] }) }));
  // `@stripe/stripe-js` inyecta js.stripe.com al IMPORTARSE, así que basta con
  // que la pantalla importe el checkout (aunque no lo monte) para que la
  // petición salga. Aquí no hay red externa: se queda pendiente y el evento
  // `load` no llega nunca, de modo que `page.goto` agotaba el tiempo ANTES de
  // mirar nada. Se corta en seco, y se navega sin esperar a `load`.
  //
  // ⚠️ SOLO Stripe. Un bloqueo genérico de «todo lo que no sea localhost»
  // pisaba la red de seguridad de `sembrarSociaLista` para `**/rest/v1/**`
  // —se registra antes, así que el último gana— y dejaba las pantallas
  // colgadas por otro motivo distinto del que se quería quitar de en medio.
  await page.route(/js\.stripe\.com/, (r) => r.abort());
  // ⚠️ `sembrarSociaLista` enruta `**/api/public/session`, pero la app la llama
  // con query (`?slug=…`) y ese glob no casa con una URL que la lleve: la
  // sesión se quedaba sin resolver y `socia.socioId` venía vacío. En la tienda
  // eso no es «no pasa nada»: el botón de comprar deriva a /acceso/verificar,
  // así que el test terminaba en «Elige tu contraseña». Con predicado sobre el
  // pathname da igual la query.
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ socioId: 'socio-e2e-1', nombre: 'Ana Test', email: 'socia-e2e@test.com' }),
  }));
}

/** Navegar sin esperar a subrecursos externos (ver el bloqueo de arriba). */
async function ir(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
}

/** Dos bonos: uno acotado a Reformer y otro que sirve para cualquier clase. */
function conBonosAcotados(f: Record<string, unknown>) {
  f.planesTarifa = [
    { id: 'plan-ref', studioId: STUDIO_ID, nombre: 'Bono Reformer', precio: 70, sesiones: 5, activo: true, tipo: 'BONO', tiposClaseIds: ['tc-r'] },
    { id: 'plan-todo', studioId: STUDIO_ID, nombre: 'Bono abierto', precio: 60, sesiones: 5, activo: true, tipo: 'BONO', tiposClaseIds: [] },
  ];
}

test.describe('Student PWA · cabos sueltos de la auditoría', () => {
  // Los casos que encadenan DOS interacciones (abrir la tienda y pulsar
  // comprar; abrir la lista de pagos y entrar en un recibo) no caben en los
  // 30 s por defecto cuando la máquina va cargada: la primera carga se los
  // come y el fallo es del reloj, no del código. Es el mismo error que ya
  // cometí una vez en `student-honestidad`, así que aquí se da margen en vez
  // de correr una carrera.
  test.describe.configure({ timeout: 120_000 });

  test('la tienda dice a qué tipo de clase está acotado un bono, ANTES de pagar', async ({ page }) => {
    // Lo decidía el servidor (`planCubreTipoClase`) y la tienda se lo callaba:
    // el bono se compraba, y el rechazo llegaba al ir a reservar.
    await montar(page, conBonosAcotados);
    await ir(page, `${base}/comprar`);
    await expect(page.getByText('Bono Reformer')).toBeVisible({ timeout: 30_000 });
    // Desde P09 cada tarjeta dice para qué clases sirve: el acotado, las suyas;
    // el abierto, «todas». Lo que se comprueba es lo mismo: que el acotado lo
    // dice y que el abierto no se anuncia como acotado.
    await expect(page.locator('article').filter({ hasText: 'Bono Reformer' }).getByTestId('cobertura')).toHaveText('Para Reformer');
    await expect(page.locator('article').filter({ hasText: 'Bono abierto' }).getByTestId('cobertura')).toHaveText('Para todas las clases');
  });

  test('la hoja de compra repite la restricción en la pantalla del pago', async ({ page }) => {
    await montar(page, conBonosAcotados);
    await ir(page, `${base}/comprar`);
    await expect(page.getByText('Bono Reformer')).toBeVisible({ timeout: 30_000 });
    // El «Comprar» de ESA tarjeta, no el primero de la lista: dentro de cada
    // familia se ordena de más barato a más caro, así que el primero es el
    // bono abierto —el que no tiene restricción— y el test habría comprobado
    // la ausencia del aviso creyendo comprobar su presencia.
    await page.locator('article').filter({ hasText: 'Bono Reformer' })
      .getByRole('button', { name: 'Comprar' }).click();
    await expect(page.getByTestId('cobertura-compra')).toHaveText('Solo para Reformer');
  });

  test('un recibo sin cobrar no se pinta como un cobro en marcha', async ({ page }) => {
    // `PENDIENTE` es una deuda, no un adeudo saliendo del banco. Decirle
    // «te avisaremos» la deja esperando un aviso que nadie va a mandar.
    await montar(page, (f) => {
      (f.socia as Record<string, unknown>).recibos = [{
        id: 'rec-1', studioId: STUDIO_ID, socioId: 'socio-e2e-1', concepto: 'Cuota de septiembre',
        importe: 60, estado: 'PENDIENTE', fechaVencimiento: '2026-09-01', fechaCobro: null,
        metodoCobro: null, suscripcionId: null,
      }];
    });
    await ir(page, `${base}/pagos`);
    await expect(page.getByText('Pendiente')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Procesando')).toHaveCount(0);

    await page.getByRole('link', { name: /Cuota de septiembre/ }).click();
    await expect(page.getByText(/todavía está sin cobrar/i)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/el banco todavía no ha confirmado/i)).toHaveCount(0);
  });

  test('al abrir una hoja el foco entra en ella, y al cerrarla vuelve al botón', async ({ page }) => {
    // Sin esto el foco se quedaba debajo del velo: con teclado, Tab seguía
    // recorriendo la página tapada y no había forma de entrar en el diálogo.
    await montar(page, conBonosAcotados);
    await ir(page, `${base}/comprar`);
    const abrir = page.getByRole('button', { name: 'Comprar' }).first();
    await expect(abrir).toBeVisible({ timeout: 30_000 });
    // Con el teclado, como lo haría quien navega sin ratón. Un clic no vale para
    // esto en Safari: allí pulsar un botón NO le da el foco (se queda en el
    // <body>), así que no hay botón al que volver — es el navegador, no la hoja.
    await abrir.focus();
    await page.keyboard.press('Enter');

    const hoja = page.getByRole('dialog');
    await expect(hoja).toBeVisible();
    // El foco está DENTRO del diálogo, no en el botón de debajo.
    await expect.poll(() => hoja.evaluate((d) => d.contains(document.activeElement))).toBe(true);

    await page.keyboard.press('Escape');
    // Y vuelve exactamente a donde estaba, que es lo que espera quien navega
    // sin ratón: no al principio de la página.
    await expect.poll(() => abrir.evaluate((b) => b === document.activeElement)).toBe(true);
  });

  test('los chips de acción de una reserva se pueden tocar con el pulgar', async ({ page }) => {
    // Se pintan a 34 px a propósito (cuatro no caben a 44 en 320 px), pero
    // debajo hay una tarjeta que es un enlace: el toque que se salía llevaba a
    // otra pantalla. La zona sensible crece sin mover lo que se ve.
    // Con `reservas: []` esta pantalla sale vacía y no pinta un solo chip: el
    // test habría medido el botón de volver de la cabecera y pasado sin probar
    // nada de lo que dice probar.
    await montar(page, (f) => {
      (f.socia as Record<string, unknown>).reservas = [{
        id: 'res-1', studioId: STUDIO_ID, socioId: 'socio-e2e-1', sesionId: SESION_ID,
        estado: 'CONFIRMADA', creadoEn: '2026-08-11T10:00:00', spotId: null,
      }];
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await ir(page, `${base}/mis-reservas`);
    // Que los chips EXISTAN es parte de lo que se comprueba.
    await expect(page.getByRole('button', { name: 'Cancelar', exact: true })).toBeVisible({ timeout: 30_000 });

    const alturas = await page.locator('.tap').evaluateAll((els) => els.map((el) => {
      const caja = el.getBoundingClientRect();
      const pseudo = getComputedStyle(el, '::after');
      return { pintado: Math.round(caja.height), tactil: parseFloat(pseudo.height) };
    }));
    // Cuatro chips + el botón de volver de la cabecera, como mínimo.
    expect(alturas.length).toBeGreaterThan(1);
    // Y lo que se PINTA sigue siendo compacto: la corrección no debía engordar
    // la fila, solo la zona sensible.
    expect(Math.min(...alturas.map((a) => a.pintado))).toBeLessThan(44);
    for (const a of alturas) expect(a.tactil).toBeGreaterThanOrEqual(44);
  });

  test('escribir al estudio se alcanza desde la app, no solo tecleando la URL', async ({ page }) => {
    // ⚠️ Este guardia nace de quitar la tarjeta de «Mensajes» de Inicio. Era la
    // ÚNICA puerta a `/mensajes` en toda la app —comprobado con grep—, así que
    // sacarla sin poner otra habría dejado la pantalla viva, servida y
    // completamente inalcanzable: una alumna sin forma de escribir a su
    // estudio. Comunidad no tenía ese problema, ya se llegaba desde Perfil.
    await montar(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const enlace = page.getByRole('link', { name: 'Mensaje', exact: true });
    await expect(enlace).toBeVisible({ timeout: 30_000 });
    await enlace.click();
    await expect(page).toHaveURL(new RegExp(`${base}/mensajes$`));
  });
});
