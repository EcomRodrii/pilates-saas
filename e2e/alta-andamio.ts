import { expect, type Page, type Route } from '@playwright/test';
import { json, STUDIO_ID } from './onboarding-andamio';

// Lo que comparten las pruebas del alta (alta.spec.ts y alta-retorno.spec.ts): un servidor de mentira que cuenta cada petición.

export const MOVIL = { width: 390, height: 844 };
export const ESCRITORIO = { width: 1440, height: 900 };
export const FOTOS = process.env.FOTOS_ALTA;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

// Con forma de JWT: `setSession` lo decodifica para sacar la caducidad. Sin firma válida: aquí no verifica nadie.
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', email: 'ana@example.com', role: 'authenticated', aud: 'authenticated', exp: 4102444800, iat: 1787148197 })}.firma-de-mentira`;
export const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export type Red = {
  altas: Record<string, unknown>[]; codigos: Record<string, unknown>[]; estudios: Record<string, unknown>[];
  cambios: Record<string, unknown>[]; cuenta: Record<string, unknown>[]; pasos: string[]; reenvios: number; correos: number; progreso: Record<string, unknown>[]; preguntas: number;
};

export async function servidor(page: Page, o: { verificar?: (r: Route, n: number) => Promise<void>; crearFalla?: number; selloFalla?: number; yaRegistrado?: boolean; alta?: (r: Route, n: number) => Promise<void>; progresoCaido?: boolean } = {}): Promise<Red> {
  const red: Red = { altas: [], codigos: [], estudios: [], cambios: [], cuenta: [], pasos: [], reenvios: 0, correos: 0, progreso: [], preguntas: 0 };
  let intentosDeCrear = 0;
  let sellos = 0;
  let creado = false;
  let sello: string | null = null;
  const usuario = () => ({
    id: 'u1', email: 'ana@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
  });
  await page.route('**/api/**', (r) => json(r, {}));
  await page.route('**/api/layout**', (r) => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', (r) => json(r, { bloqueado: false }));
  await page.route('**/api/billing/status**', (r) => json(r, { bloqueado: false, activo: true, plan: 'BASE', configurado: true }));
  await page.route('**/api/theme**', (r) => json(r, { primary: '#343825', secondary: '#5A6142', logoUrl: null, radius: 12 }));
  await page.route('**/api/alta/paso', (r) => { red.pasos.push(String((r.request().postDataJSON() as { paso?: string }).paso)); return json(r, { ok: true, apuntado: true }); });
  await page.route('**/api/auth/destino-post-login**', (r) => { red.preguntas += 1; return json(r, creado ? { tipo: 'entra', destino: '/dashboard' } : { tipo: 'cuenta-nueva' }); });
  await page.route('**/api/alta/estudio-creado', (r) => { red.correos += 1; return json(r, { ok: true, enviado: true }); });
  await page.route('**/api/alta/progreso', (r) => { red.progreso.push(r.request().postDataJSON() as Record<string, unknown>); return json(r, o.progresoCaido ? { error: 'caído' } : { ok: true }, o.progresoCaido ? 500 : 200); });
  await page.route('**/api/auth/otp/verificar', (r) => {
    red.codigos.push(r.request().postDataJSON() as Record<string, unknown>);
    return o.verificar ? o.verificar(r, red.codigos.length) : json(r, { ok: true, session: { access_token: JWT, refresh_token: 'refresco' } });
  });
  await page.route('**/auth/v1/signup**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    red.altas.push(r.request().postDataJSON() as Record<string, unknown>);
    if (o.alta) return o.alta(r, red.altas.length);
    return json(r, { user: { ...usuario(), identities: o.yaRegistrado ? [] : [{ id: 'i1' }] }, session: null });
  });
  await page.route('**/auth/v1/resend**', (r) => { if (r.request().method() === 'POST') red.reenvios += 1; return json(r, {}); });
  // Un JWT que no se puede validar se intenta refrescar antes de nada: sin esto la pantalla se queda quieta y no da error.
  await page.route('**/auth/v1/token**', (r) => json(r, { access_token: JWT, refresh_token: 'refresco', token_type: 'bearer', expires_in: 31536000, user: usuario() }));
  await page.route('**/auth/v1/user**', (r) => {
    const m = r.request().method();
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (m === 'PUT') red.cuenta.push((r.request().postDataJSON() as { data: Record<string, unknown> }).data);
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(usuario()) });
  });
  await page.route('**/rest/v1/**', (r) => json(r, []));
  await page.route('**/rest/v1/rpc/slug_estudio_disponible', (r) => json(r, true));
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => json(r, creado ? STUDIO_ID : null));
  await page.route('**/rest/v1/studios**', (r) => {
    const m = r.request().method();
    if (m === 'POST') {
      intentosDeCrear += 1;
      // Un error que `dbCreateStudio` no reintenta solo por dentro (los suyos son 23505 y 23503).
      if (intentosDeCrear <= (o.crearFalla ?? 0)) return json(r, { code: '55000', message: 'object not in prerequisite state' }, 500);
      creado = true;
      red.estudios.push(r.request().postDataJSON() as Record<string, unknown>);
      return json(r, [{ id: STUDIO_ID, slug: 'estudio-aurora' }], 201);
    }
    if (m === 'PATCH') {
      const cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      if (typeof cuerpo.bienvenida_vista_en === 'string') {
        sellos += 1;
        if (sellos <= (o.selloFalla ?? 0)) return json(r, { message: 'fallo de prueba' }, 500);
        sello = cuerpo.bienvenida_vista_en;
      }
      red.cambios.push(cuerpo);
      return json(r, [{ id: STUDIO_ID }]);
    }
    if (!creado) return json(r, []);
    return json(r, {
      id: STUDIO_ID, nombre: 'Estudio Aurora', slug: 'estudio-aurora', color_primario: '#343825', owner_auth_user_id: 'u1', plan: 'BASE',
      bienvenida_vista_en: sello, onb_prioridad: null, creado_en: new Date().toISOString(),
    });
  });
  return red;
}

export const titulo = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
export const boton = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

export async function foto(page: Page, nombre: string) {
  if (!FOTOS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${FOTOS}/${nombre}.png` });
}

export async function nadaSeSale(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'se sale a lo ancho').toBeLessThanOrEqual(0);
}

/** Hasta que la página no responde, el botón está desactivado: esperarlo es saber que RECIBE lo que se escribe. */
export async function hastaElCodigo(page: Page, email = 'ana@example.com', ruta = '/crear-estudio') {
  await page.goto(ruta);
  await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
  await page.getByLabel('Correo electrónico').fill(email);
  await boton(page, 'Continuar con el correo').click();
  await expect(page.getByLabel('Crea una contraseña')).toBeFocused();
  await page.keyboard.type('una-frase-larga');
  await boton(page, 'Crear cuenta').click();
}

export async function codigo(page: Page, cifras = '123456') {
  await page.getByRole('textbox', { name: 'Dígito 1 de 6' }).fill(cifras);
}

export async function hastaSuEstudio(page: Page) {
  await hastaElCodigo(page);
  await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
  await codigo(page);
  await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
}

export async function crearSuEstudio(page: Page) {
  await page.getByPlaceholder('Nombre del estudio').fill('Estudio Aurora');
  await page.getByLabel('Tu nombre').fill('Ana');
  await boton(page, 'Crear mi estudio').click();
}

/** Entra con la sesión ya abierta (volvió otro día, o viene de Google). */
export async function conSesion(page: Page, user_metadata: Record<string, unknown> = {}) {
  await page.addInitScript(([jwt, m]) => {
    // Una vez: si no, cada recarga volvería a abrir la sesión que la persona acaba de cerrar.
    if (sessionStorage.getItem('e2e-sembrada')) return;
    sessionStorage.setItem('e2e-sembrada', '1');
    localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: jwt, refresh_token: 'refresco', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: 'u1', email: 'ana@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: JSON.parse(m), created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [JWT, JSON.stringify(user_metadata)] as const);
}
