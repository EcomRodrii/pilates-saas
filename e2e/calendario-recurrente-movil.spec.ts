import { test, expect, type Locator, type Page } from '@playwright/test';
import { montar, ir, instanteDeHoy } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// «Nueva clase semanal» (la que se repite cada semana) cabe en un móvil.
//
// El fundador lo describió como «0 responsive, muy a lo ancho». Medido a 375 px
// antes del arreglo: el diálogo iba de borde a borde de la pantalla (x = 0,
// 375 px de ancho) porque su `max-w-lg` pisaba el `max-w` del componente base,
// que es el que deja 1rem de margen a cada lado; «Crear» y «Cancelar» estaban al
// final del formulario, a dos pantallas de scroll; los días de la semana medían
// 36 px y los campos iban a 14 px, que en iOS amplía la página al enfocarlos.
//
// Nada de eso falla en un test que solo busca el formulario: se mide.
//
// Desde el 20-dic-2026 la clase semanal es el MISMO formulario que «Nueva clase»
// (el cajón lateral, a pantalla completa en el móvil), no una ventana aparte:
// lo que se mide es que ese cajón cabe y se usa con el dedo.
// ⚠️ Playwright no reproduce ni el zoom de iOS ni su teclado. Esto no sustituye
// abrirlo en un iPhone.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 120_000 });

async function abrir(page: Page, ahora?: Date): Promise<Locator> {
  // Con `ahora`, el reloj del navegador queda fijo: el formulario decide el día que ofrece según la hora de Madrid.
  if (ahora) await page.clock.setFixedTime(ahora);
  await montar(page);
  await ir(page, 'calendario');
  await page.getByRole('button', { name: 'Crear clase', exact: true }).click({ timeout: 60_000 });
  await page.getByTestId('crear-clase-fija').click();
  await page.getByTestId('empezar-con-tipo').first().click();
  const dialogo = page.getByRole('dialog', { name: 'Nueva clase semanal' });
  await expect(dialogo.getByRole('heading', { name: 'Nueva clase semanal' })).toBeVisible();
  // Entra escalando: se mide cuando ha llegado.
  await page.waitForTimeout(400);
  return dialogo;
}

/** Desbordes del cajón y controles que se salen de su caja. */
const geometria = (page: Page) => page.evaluate(() => {
  const d = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Nueva clase semanal"]')!;
  const caja = d.getBoundingClientRect();
  const fuera = [...d.querySelectorAll<HTMLElement>('input, select, button, [role="group"]')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < caja.left - 0.5 || r.right > caja.right + 0.5);
    })
    .map((el) => `${el.tagName.toLowerCase()} «${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24)}»`);
  // El propio cajón y sus piezas (cabecera, formulario, botones).
  const deLado = [d, ...Array.from(d.querySelectorAll<HTMLElement>(':scope > *, :scope > * > *'))]
    .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').length;
  return {
    pagina: document.documentElement.scrollWidth - window.innerWidth,
    fuera,
    deLado,
  };
});

const VISTAS = [
  { nombre: 'móvil 375×812', uso: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, tactil: true },
  { nombre: 'móvil pequeño 320×568', uso: { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, tactil: true },
  { nombre: 'iPad 768×1024', uso: { viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }, tactil: true },
  { nombre: 'portátil 1280×720', uso: { viewport: { width: 1280, height: 720 } }, tactil: false },
] as const;

for (const vista of VISTAS) {
  test.describe(`Clases recurrentes en ${vista.nombre}`, () => {
    test.use(vista.uso);

    test('cabe sin salirse de lado', async ({ page }) => {
      await abrir(page);
      const g = await geometria(page);
      expect(g.pagina, 'la página se sale de lado').toBeLessThanOrEqual(0);
      expect(g.deLado, 'el cajón tiene scroll lateral').toBe(0);
      expect(g.fuera, `\n${g.fuera.join('\n')}\n`).toEqual([]);
    });

    test('los siete días van en una fila y se tocan con el dedo', async ({ page }) => {
      const dialogo = await abrir(page);
      const dias = dialogo.getByRole('group', { name: 'Días de la semana' }).getByRole('button');
      await expect(dias).toHaveCount(7);
      const cajas = await Promise.all((await dias.all()).map((d) => d.boundingBox()));
      expect(new Set(cajas.map((c) => Math.round(c!.y))).size, 'los días parten en dos filas').toBe(1);
      if (vista.tactil) {
        for (const c of cajas) expect(c!.height, 'alto de un día').toBeGreaterThanOrEqual(44);
      }
      // El formulario preselecciona UN día: hoy, o mañana cuando en Madrid ya pasan de las 21:00 y no queda hora de hoy
      // (un «Martes» fijo fallaba cada martes, y «el que no sea hoy» fallaba cada noche tras las 21:00). Se lee cuál
      // ha dejado marcado y se prueba con otro, sea cual sea la fecha y la hora del CI.
      const estados = await Promise.all((await dias.all()).map(async (d) => ({ d, marcado: (await d.getAttribute('aria-pressed')) === 'true' })));
      expect(estados.filter((e) => e.marcado), 'el formulario preselecciona un único día').toHaveLength(1);
      const dia = estados.find((e) => !e.marcado)!.d;
      await expect(dia).toHaveAttribute('aria-pressed', 'false');
      await dia.click();
      await expect(dia).toHaveAttribute('aria-pressed', 'true');
    });

    test('«Crear» y «Atrás» se ven sin bajar hasta el final, y siguen ahí al bajar', async ({ page }) => {
      const dialogo = await abrir(page);
      const crear = dialogo.getByRole('button', { name: /^Crear( \d+)? clases?$/ });
      const cancelar = dialogo.getByRole('button', { name: 'Atrás' });
      await expect(crear).toBeInViewport({ ratio: 1 });
      await expect(cancelar).toBeInViewport({ ratio: 1 });
      // Al fondo del formulario («Configuración avanzada» es el último bloque).
      await dialogo.getByText('Configuración avanzada').scrollIntoViewIfNeeded();
      await expect(crear).toBeInViewport({ ratio: 1 });
      if (vista.tactil) {
        expect((await crear.boundingBox())!.height, 'alto de «Crear»').toBeGreaterThanOrEqual(44);
      }
    });

    if (vista.tactil) {
      test('con el dedo, ningún campo por debajo de 16 px (iOS amplía la página al enfocarlo)', async ({ page }) => {
        await abrir(page);
        const pequenos = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea')]
          .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
          .map((el) => `${(el as HTMLInputElement).type} ${getComputedStyle(el).fontSize}`));
        expect(pequenos).toEqual([]);
      });
    }
  });
}

// La frontera de las 21:00 de Madrid, con el reloj del navegador FIJO (no depende de la hora del CI): hasta las 20:59 la
// siguiente hora en punto aún es de hoy (21:00) y el formulario ofrece el día de hoy; desde las 21:00 la siguiente sería
// las 22:00, que no se ofrece, y pasa a mañana. Es lo que rompía el test de arriba cada noche.
test.describe('Clases recurrentes: el día que ofrece el formulario cruza las 21:00 de Madrid', () => {
  test.use(VISTAS[0].uso);
  const diaDeLaSemana = (d: Date) => {
    const nombre = new Intl.DateTimeFormat('es-ES', { weekday: 'long', timeZone: 'Europe/Madrid' }).format(d);
    return nombre.charAt(0).toUpperCase() + nombre.slice(1);
  };
  const CASOS = [
    { cuando: '20:59', ahora: instanteDeHoy(20, 59), ofrece: 'hoy', esperado: diaDeLaSemana(instanteDeHoy(20, 59)) },
    { cuando: '21:00', ahora: instanteDeHoy(21, 0), ofrece: 'mañana', esperado: diaDeLaSemana(new Date(instanteDeHoy(21, 0).getTime() + 24 * 3_600_000)) },
  ];
  for (const c of CASOS) {
    test(`a las ${c.cuando} ofrece ${c.ofrece} (${c.esperado}), y el test elige otro día`, async ({ page }) => {
      const dialogo = await abrir(page, c.ahora);
      const dias = dialogo.getByRole('group', { name: 'Días de la semana' }).getByRole('button');
      await expect(dias).toHaveCount(7);
      await expect(dialogo.getByRole('group', { name: 'Días de la semana' }).locator('[aria-pressed="true"]')).toHaveCount(1);
      await expect(dialogo.getByRole('button', { name: c.esperado, exact: true })).toHaveAttribute('aria-pressed', 'true');
      const libre = dialogo.getByRole('button', { name: c.esperado === 'Lunes' ? 'Martes' : 'Lunes', exact: true });
      await expect(libre).toHaveAttribute('aria-pressed', 'false');
      await libre.click();
      await expect(libre).toHaveAttribute('aria-pressed', 'true');
    });
  }
});
