import { test, expect, type Page } from '@playwright/test';
import { UA_IPHONE } from './manager-sembrado';
import { montar, ir } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager (el panel en el teléfono y la app, también en un iPad y girados) lleva siempre la identidad de Tentare: el color que un estudio elige para su
// app, su web o sus reservas no la toca. El escritorio sigue como estaba. La app de la alumna y /reservar leen el tema por
// otro camino, con sus propias pruebas (`reservar-tema-de-la-app.spec.ts`).
// ─────────────────────────────────────────────────────────────────────────────

const ESTUDIOS = [
  { primary: '#c1121f', secondary: '#780000' },
  { primary: '#1d4ed8', secondary: '#0b2a6f' },
];
const VARIABLES = ['--brand', '--brand-foreground', '--brand-secondary', '--brand-medio'];

test.describe.configure({ timeout: 180_000 });

async function colores(page: Page, tema: { primary: string; secondary: string }, oscuro: boolean) {
  await montar(page);
  await page.addInitScript((d) => { localStorage.setItem('panel-dark-mode', d ? '1' : '0'); }, oscuro);
  // Después de `montar`: Playwright prueba las rutas en orden inverso al registro.
  await page.route((u) => u.pathname === '/api/theme', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...tema, logoUrl: null, radius: 12, faviconUrl: null }) }));
  await ir(page, 'clientas?completo=1');
  // El tema ha llegado y se ha aplicado (o se ha decidido no aplicarlo).
  await expect.poll(() => page.evaluate(() => localStorage.getItem('panel-theme-cache') ?? ''), { timeout: 60_000 }).toContain(tema.primary);
  const panel = page.locator('.panel-app').first();
  return {
    panel,
    leer: () => panel.evaluate((el, vs) => Object.fromEntries(vs.map((v) => [v, getComputedStyle(el).getPropertyValue(v).trim()])), VARIABLES),
  };
}

const UA_APP_IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 TentareManager';

const APARATOS = [
  { nombre: 'teléfono', userAgent: UA_IPHONE, vertical: { width: 390, height: 844 } },
  { nombre: 'app en iPad', userAgent: UA_APP_IPAD, vertical: { width: 820, height: 1180 } },
];

for (const aparato of APARATOS) for (const oscuro of [false, true]) {
  test(`${aparato.nombre}, ${oscuro ? 'oscuro' : 'claro'}: dos estudios de colores opuestos ven el mismo Manager, también girado`, async ({ browser }) => {
    const { width, height } = aparato.vertical;
    const vistos: Record<string, string>[] = [];
    for (const tema of ESTUDIOS) {
      const contexto = await browser.newContext({ userAgent: aparato.userAgent, viewport: aparato.vertical, serviceWorkers: 'block' });
      const page = await contexto.newPage();
      const { panel, leer } = await colores(page, tema, oscuro);
      const sinColorDelEstudio = () => panel.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--brand'));
      expect(await sinColorDelEstudio()).toBe('');
      vistos.push(await leer());
      await page.setViewportSize({ width: height, height: width });
      await expect.poll(sinColorDelEstudio).toBe('');
      await contexto.close();
    }
    expect(vistos[0]).toEqual(vistos[1]);
    expect(vistos[0]['--brand'].toLowerCase()).not.toBe(ESTUDIOS[0].primary);
  });
}

test('en el escritorio el panel sigue con el color del estudio, también con la ventana estrecha', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await contexto.newPage();
  const { leer } = await colores(page, ESTUDIOS[0], false);
  await expect.poll(async () => (await leer())['--brand']).toBe(ESTUDIOS[0].primary);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await leer())['--brand']).toBe(ESTUDIOS[0].primary);
  await contexto.close();
});
