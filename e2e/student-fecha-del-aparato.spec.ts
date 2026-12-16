import { test, expect } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';

// Hay iPhones cuyo ICU formatea `en-CA` como «12/16/2026». Ninguna pantalla de la app puede depender de eso:
// a una alumna recién registrada con Apple le salía «No hemos podido cargar esta pantalla» (16-dic-2026). Datos inventados.

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
test.describe.configure({ timeout: 120_000 });

for (const ruta of ['', '/reservar', '/calendario', '/notificaciones', '/bonos', '/perfil']) {
  test(`aparato que formatea en-CA a la americana · ${ruta || 'inicio'}`, async ({ page }) => {
    await sembrarSociaCompleta(page, {
      recibos: 2, conversaciones: 1, relojMadrid: true,
      avisos: [{ id: 'a1', title: 'Te damos la bienvenida', body: 'Ya puedes reservar.', category: 'reservas', eventType: 'reserva.confirmada' }],
      historial: [{ inicio: new Date(Date.now() - 86_400_000).toISOString(), estado: 'ASISTIDA' }],
    });
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(String(e.stack ?? e).slice(0, 600)));
    page.on('console', (m) => { if (m.type() === 'error' && /RangeError|TypeError/.test(m.text())) errores.push(m.text().slice(0, 600)); });
    await page.addInitScript(() => {
      localStorage.setItem('tentare:capa-global', '1');
      const otro = (l: unknown) => (l === 'en-CA' || l === 'sv-SE' ? 'en-US' : l) as string;
      Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
        construct: (T, [l, o]) => new T(otro(l), o),
        apply: (T, _t, [l, o]) => new T(otro(l), o),
      });
      const nativo = Date.prototype.toLocaleDateString;
      Date.prototype.toLocaleDateString = function (l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return nativo.call(this, otro(l), o); };
    });
    await page.goto(`/portal/${SLUG}${ruta}`);
    await expect(page.locator('main, [data-testid="error-portal"]').first()).toBeVisible({ timeout: 90_000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.clock.runFor(2500);
    const roto = await page.getByTestId('error-portal').count();
    if (roto) console.log(`ROTA ${ruta || 'inicio'}\n${errores.join('\n---\n')}`);
    expect(roto, errores.join('\n')).toBe(0);
    await expect(page.locator('main')).not.toContainText(/NaN|Invalid Date/);
  });
}
