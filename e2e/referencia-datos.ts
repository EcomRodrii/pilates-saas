import type { Page } from '@playwright/test';
import { SLUG, sembrarSociaCompleta } from './socia-completa';
import { tokenDeSesion } from './enlace-de-correo';

// Los datos ficticios de la referencia (una alumna con tres estudios, bono, recibos, mensajes, tienda...). Los usan
// las capturas de Playwright (`referencia-momence.spec.ts`) y el servidor de pruebas del simulador (`sim/`).

export { SLUG };
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
export const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { datos_app: true }, created_at: '2026-01-01T00:00:00Z' };
const icono = (n: string, c: string) => `/icono-estudio?inicial=${n}&color=${encodeURIComponent(c)}&size=192`;
const estudio = (slug: string, nombre: string, color: string) => ({ slug, nombre, como: 'alumna', ciudad: 'Madrid', color, icono: icono(nombre[0], color) });

export const MIS_ESTUDIOS = {
  nombre: 'Lucía',
  estudios: [estudio(SLUG, 'Tentare', '#3d4a36'), estudio('nucleo-reformer', 'Núcleo', '#7a4b3a'), estudio('alba-pilates', 'Alba', '#2f3f55')],
  propias: [],
  proximas: [],
};

export async function montarReferencia(page: Page, opciones: Parameters<typeof sembrarSociaCompleta>[1] = {}) {
  const andamiaje = await sembrarSociaCompleta(page, {
    recibos: 3, conTarjeta: true, conversaciones: 2, posts: 3, conTienda: true, relojMadrid: true,
    avisos: [
      { id: 'a1', title: 'Plaza confirmada', body: 'Reformer, miércoles a las 10:00.', category: 'reservas', eventType: 'reserva.confirmada' },
      { id: 'a2', title: 'Recibo pendiente', body: 'Mensual ilimitado, 89 €.', category: 'pagos', eventType: 'pago.pendiente', leido: true },
    ],
    ...opciones,
  });
  await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(USUARIO)));
  await page.addInitScript(([token, usuario]) => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario,
    }));
  }, [tokenDeSesion('auth-lucia'), USUARIO] as const);
  await page.route('**/api/app/mis-estudios*', (r) => r.fulfill(json(MIS_ESTUDIOS)));
  await page.route('**/api/app/mis-fichas*', (r) => r.fulfill(json({ fichas: [] })));
  await page.route('**/api/public/regalo/mis-tarjetas*', (r) => r.fulfill(json({ tarjetas: [] })));
  await page.route('**/api/public/regalo/info*', (r) => r.fulfill(json({
    nombreEstudio: 'Tentare', aLaVenta: true, importesEur: [25, 50, 75, 100], permiteImporteLibre: true,
    importeMinEur: 20, importeMaxEur: 500, caducidadMeses: 12, terminos: null,
  })));
  return andamiaje;
}

