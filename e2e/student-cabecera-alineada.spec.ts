import { test, expect, type Page } from '@playwright/test';
import { sembrarSociaCompleta, SLUG } from './socia-completa';

// La barra de arriba (la del estudio en Inicio, la de título en las interiores) no puede salirse de la columna de la
// página en tableta ni en escritorio. Y de paso, la ✕ nativa del campo de búsqueda, que Chrome pintaba al lado de la
// nuestra.

const base = `/portal/${SLUG}`;

async function caja(page: Page, selector: ReturnType<Page['locator']>) {
  const b = await selector.first().boundingBox();
  if (!b) throw new Error('sin caja');
  return b;
}

for (const [ancho, alto] of [[600, 900], [768, 1024], [1280, 860]] as const) {
  test.describe(`Student PWA · cabecera alineada con la página a ${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: alto } });
    test.describe.configure({ timeout: 120_000 });

    test('en una pantalla interior, la barra no se sale de la columna de la página', async ({ page }) => {
      await sembrarSociaCompleta(page, { bono: 5 });
      await page.goto(`${base}/mis-reservas`);
      await expect(page.getByRole('heading', { name: 'My Journey', exact: true })).toBeVisible({ timeout: 30_000 });
      const barra = await caja(page, page.locator('.barra-interior'));
      const pagina = await caja(page, page.locator('main.page'));
      expect(Math.abs(barra.x - pagina.x), `barra en ${barra.x}, página en ${pagina.x}`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(barra.width - pagina.width), `barra ${barra.width}, página ${pagina.width}`).toBeLessThanOrEqual(1.5);
    });

    test('en Inicio, la cabecera del estudio ocupa la misma columna que la página', async ({ page }) => {
      await sembrarSociaCompleta(page, { bono: 5 });
      await page.goto(base);
      await expect(page.getByRole('region', { name: 'Reservas anteriores' })).toBeVisible({ timeout: 30_000 });
      const cabecera = await caja(page, page.locator('.cabecera-estudio'));
      const pagina = await caja(page, page.locator('main.page'));
      expect(Math.abs(cabecera.x - pagina.x), `cabecera en ${cabecera.x}, página en ${pagina.x}`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(cabecera.width - pagina.width), `cabecera ${cabecera.width}, página ${pagina.width}`).toBeLessThanOrEqual(1.5);
    });
  });
}

test('el campo de búsqueda no pinta la ✕ nativa junto a la nuestra', async ({ page }) => {
  await sembrarSociaCompleta(page, { bono: 5 });
  await page.goto(`${base}/reservar`);
  // El buscador vive en la hoja de filtros (maqueta de oct-2026).
  await page.getByTestId('abrir-filtros').click({ timeout: 30_000 });
  const campo = page.getByRole('searchbox').first();
  await expect(campo).toBeVisible({ timeout: 30_000 });
  // ⚠️ No con `getComputedStyle(el, '::-webkit-search-cancel-button')`: Chrome no
  // expone ese pseudoelemento y devuelve el estilo del propio campo («auto»), así
  // que esa medida fallaba CON el arreglo y habría fallado sin él. Se comprueba lo
  // que de verdad decide: que hay una regla servida que le quita la apariencia
  // al botón nativo de ESTE campo.
  const oculta = await campo.evaluate((el) => {
    const PSEUDO = '::-webkit-search-cancel-button';
    const recorrer = (reglas: CSSRuleList): boolean => Array.from(reglas).some((r) => {
      if (r instanceof CSSStyleRule && r.selectorText.includes(PSEUDO)) {
        const apariencia = r.style.getPropertyValue('-webkit-appearance') || r.style.getPropertyValue('appearance');
        const bases = r.selectorText.split(',').map((s) => s.trim()).filter((s) => s.includes(PSEUDO)).map((s) => s.replace(PSEUDO, ''));
        if (apariencia === 'none' && bases.some((b) => el.matches(b))) return true;
      }
      return 'cssRules' in r ? recorrer((r as CSSGroupingRule).cssRules) : false;
    });
    return Array.from(document.styleSheets).some((hoja) => {
      try { return recorrer(hoja.cssRules); } catch { return false; }
    });
  });
  expect(oculta, 'ninguna regla servida quita la ✕ nativa de este campo').toBe(true);
});
