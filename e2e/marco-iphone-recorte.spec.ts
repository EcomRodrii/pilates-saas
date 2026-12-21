import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';
import { DEFAULT_THEME } from '../lib/theme-schema';

// ─────────────────────────────────────────────────────────────────────────────
// La pantalla del móvil de «Apariencia de tu app» tiene que RECORTAR sus esquinas: un estudio vio la
// app de dentro (un iframe) con las cuatro esquinas CUADRADAS, por encima del marco redondeado.
//
// Se mira el píxel, no la caja: en cada esquina, un punto a 1 px del borde de la pantalla queda
// FUERA de su radio, así que tiene que verse el bisel oscuro del teléfono y no el fondo de la app
// (crema/blanco). Se mide con el iframe REAL y con su opacidad en transición (al cambiar de
// pantalla se monta uno nuevo y se funde), que es cuando una capa propia puede saltarse el recorte.
// Corre en Chromium y, a 390 px, en WebKit (`webkit-publico`, ver playwright.config.ts).
// ─────────────────────────────────────────────────────────────────────────────

const json = (r: Route, cuerpo: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });

async function preparar(page: Page) {
  await montar(page);
  await page.route('**/rest/v1/studios**', (r) => json(r, {
    id: 'studio-test', nombre: 'Estudio Aurora', slug: 'estudio-aurora', owner_auth_user_id: 'auth-e2e-duena',
    plan: 'ESTUDIO', subscription_status: 'active', moneda: 'EUR', iva_por_defecto: 21,
  }));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true }));
  await page.route((u) => u.pathname === '/api/theme', (r) => json(r, { ...DEFAULT_THEME, primary: '#7A5C8E' }));
}

/** Los tres canales del píxel (x, y) de la captura, leído con un canvas en la propia página. */
async function pixel(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const png = await page.screenshot({ clip: { x, y, width: 4, height: 4 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as [number, number, number];
  }, png.toString('base64'));
}

async function esquinasOscuras(page: Page) {
  const pantalla = page.getByTestId('iphone-pantalla');
  await pantalla.scrollIntoViewIfNeeded();
  const b = (await pantalla.boundingBox())!;
  expect(b, 'no se pudo medir la pantalla del móvil').not.toBeNull();
  const puntos = {
    'arriba-izquierda': [b.x + 1, b.y + 1],
    'arriba-derecha': [b.x + b.width - 5, b.y + 1],
    'abajo-izquierda': [b.x + 1, b.y + b.height - 5],
    'abajo-derecha': [b.x + b.width - 5, b.y + b.height - 5],
  } as const;
  for (const [nombre, [x, y]] of Object.entries(puntos)) {
    const [r, g, bl] = await pixel(page, x, y);
    // El bisel es casi negro; el fondo de la app (crema o blanco) pasa de 200 en cada canal.
    expect(r + g + bl, `esquina ${nombre}: se ve la app (rgb ${r},${g},${bl}) en vez del bisel del teléfono`).toBeLessThan(300);
  }
}

test.describe('Marco del iPhone: recorte de las esquinas de la pantalla', () => {
  test.describe.configure({ timeout: 180_000 });

  test('con el iframe real y su opacidad en transición, las cuatro esquinas quedan recortadas', async ({ page }) => {
    await preparar(page);
    await ir(page, 'configuracion/apariencia');
    const marco = page.frameLocator('iframe[title="Vista previa de la app de tus clientes"]');
    await marco.locator('.student-app').first().waitFor({ timeout: 60_000 });
    await esquinasOscuras(page);

    // Cambiar de pantalla monta un iframe nuevo, que se funde (opacidad 0,35 → 1): se mira en pleno
    // fundido y ya asentado.
    await page.getByRole('radio', { name: 'Entrada' }).click();
    await esquinasOscuras(page);
    await marco.locator('.student-app').first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(500);
    await esquinasOscuras(page);
  });
});
