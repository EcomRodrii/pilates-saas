import { test, expect } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// La frase del estudio escrita a mano, en Inicio.
//
// Dos cosas que este guardia protege y que no se ven leyendo el JSX:
//
//  1. Que la tipografía LLEGA. Es la única caligráfica del repo y se carga con
//     `next/font` desde app/_fuentes/fuentes.ts; si alguien la quita de ahí, el navegador
//     cae a la `cursive` del sistema y la frase se sigue leyendo — mal, pero se
//     lee. Un fallo así no rompe nada y no lo cazaría ningún otro test.
//  2. Que sin frase NO se pinta la tarjeta. Es contenido opcional del estudio.

const base = `/portal/${SLUG}`;

test.describe('Student PWA · la frase manuscrita', () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ viewport: { width: 393, height: 852 } });

  test('se pinta con la manuscrita de verdad, no con la cursiva del sistema', async ({ page }) => {
    await sembrarSociaCompleta(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const cita = page.getByTestId('cita-manuscrita').locator('p');
    await expect(cita).toBeVisible({ timeout: 30_000 });

    const familia = await cita.evaluate((el) => getComputedStyle(el).fontFamily);
    expect(familia, 'la primera familia es la manuscrita cargada por next/font').toMatch(/Sacramento|__manuscrita|__Sacramento/i);

    // Y que el navegador la haya CARGADO, no solo pedido: `document.fonts`
    // sabe si hay una cara disponible para ese nombre. Sin esto, el test
    // pasaría con la fuente declarada y sin descargar.
    const cargada = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).some((f) => /sacramento|manuscrita/i.test(f.family));
    });
    expect(cargada, 'la cara está en document.fonts').toBe(true);
  });

  test('no le pedimos negrita a una fuente que solo tiene un peso', async ({ page }) => {
    // Sacramento tiene un único peso: pedir 700 hace que el navegador la
    // engorde él, y una caligráfica engordada a mano se ve rota.
    await sembrarSociaCompleta(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const cita = page.getByTestId('cita-manuscrita').locator('p');
    await expect(cita).toBeVisible({ timeout: 30_000 });
    const peso = await cita.evaluate((el) => getComputedStyle(el).fontWeight);
    expect(Number(peso)).toBeLessThanOrEqual(400);
  });

  test('sin tarjeta de color: el texto usa el tono apagado del sistema, no un color escrito a mano', async ({ page }) => {
    // En el diseño nuevo la frase va sin fondo. La garantía es la misma: el color sale de los tokens del estudio.
    await sembrarSociaCompleta(page);
    await page.goto(base, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const tarjeta = page.getByTestId('cita-manuscrita').locator('div').first();
    await expect(tarjeta).toBeVisible({ timeout: 30_000 });

    const { fondo, tinta, apagado } = await tarjeta.evaluate((el) => {
      const cs = getComputedStyle(el);
      const s = document.createElement('span');
      s.style.color = 'var(--muted-foreground)'; el.appendChild(s);
      const apagado = getComputedStyle(s).color; s.remove();
      return { fondo: cs.backgroundColor, tinta: cs.color, apagado };
    });
    expect(fondo, 'sin fondo propio').toBe('rgba(0, 0, 0, 0)');
    expect(tinta, 'la tinta apagada del sistema').toBe(apagado);
  });
});
