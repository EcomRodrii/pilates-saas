import { test, expect, type Page } from '@playwright/test';
import { tokenDeSesion } from './enlace-de-correo';

// La entrada nueva de la app (bienvenida, perfil, elegir o explorar). Solo corre con el interruptor encendido:
// NEXT_PUBLIC_APP_ENTRADA_NUEVA=on. Con CAPTURAS=<carpeta> guarda además las pantallas. Datos inventados.

test.skip(process.env.NEXT_PUBLIC_APP_ENTRADA_NUEVA !== 'on', 'Interruptor de la entrada nueva apagado');
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
test.describe.configure({ timeout: 180_000 });

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const USUARIO = { id: 'auth-lucia', email: 'lucia@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };

const icono = (i: string, c: string) => `/icono-estudio?inicial=${i}&color=%23${c}&size=192`;
const en = (dias: number, hora: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + dias); d.setUTCHours(hora, 0, 0, 0); return d.toISOString(); };
const clase = (nombre: string, disciplina: string, foto: string, dias: number, hora: number) => ({ nombre, disciplina, foto: `/por-defecto/${foto}.webp`, inicio: en(dias, hora) });
const MIOS = [{ slug: 'alba-pilates', nombre: 'Alba Pilates', como: 'alumna', ciudad: 'Valencia', icono: icono('A', '7A8B6F'), foto: '/por-defecto/estudio-hero.webp' }];
const EXPLORAR = [
  { slug: 'alba-pilates', nombre: 'Alba Pilates', ciudad: 'Valencia', descripcion: 'Reformer en grupos reducidos', foto: '/por-defecto/estudio-hero.webp', icono: icono('A', '7A8B6F'), color: '#7A8B6F', disciplinas: ['reformer', 'mat'], proximas: [clase('Reformer', 'reformer', 'clase-reformer', 1, 8), clase('Pilates Mat', 'mat', 'clase-mat', 1, 17)] },
  { slug: 'nucleo-reformer', nombre: 'Núcleo Reformer', ciudad: 'Madrid', descripcion: 'Máquina y suelo, de lunes a sábado', foto: '/por-defecto/estudio-banner.webp', icono: icono('N', 'B4537E'), color: '#B4537E', disciplinas: ['reformer', 'maquina'], proximas: [clase('Pilates Máquina', 'maquina', 'clase-maquina', 1, 9), clase('Reformer', 'reformer', 'clase-reformer', 2, 18)] },
  { slug: 'marea-studio', nombre: 'Marea Studio', ciudad: 'Málaga', descripcion: 'Pilates y yoga frente al mar', foto: '/por-defecto/estudio-banda.webp', icono: icono('M', '3E6A82'), color: '#3E6A82', disciplinas: ['yoga', 'mat'], proximas: [clase('Yoga Flow', 'yoga', 'clase-yoga', 1, 10), clase('Pilates Mat', 'mat', 'clase-mat', 3, 17)] },
];

const foto = async (page: Page, nombre: string) => {
  const dir = process.env.CAPTURAS;
  if (!dir) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${dir}/${nombre}.png` });
};

async function montar(page: Page, { conSesion = false, estudios = MIOS as unknown[], nombre = 'Lucía' as string | null } = {}) {
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json(USUARIO)));
  await page.route('**/api/app/mis-estudios', (r) => r.fulfill(json({ estudios, nombre })));
  await page.route('**/api/public/app/explorar', (r) => r.fulfill(json({ estudios: EXPLORAR })));
  if (conSesion) {
    await page.addInitScript(([token, usuario]) => {
      localStorage.setItem('sb-portal-auth', JSON.stringify({ access_token: token, refresh_token: 'e2e-refresh', token_type: 'bearer', expires_at: 4102444800, expires_in: 999999999, user: usuario }));
    }, [tokenDeSesion('auth-lucia'), USUARIO] as const);
  }
}

test('sin sesión: bienvenida con registrarse e iniciar sesión, y cada una lleva a su puerta', async ({ page }) => {
  await montar(page);
  await page.goto('/app');
  await expect(page.getByTestId('bienvenida')).toBeVisible({ timeout: 90_000 });
  await foto(page, '1-bienvenida');
  await page.getByRole('button', { name: 'Registrarse' }).click();
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible();
  await foto(page, '2-registro');
  await page.getByRole('button', { name: 'Volver' }).click();
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Reserva en tu estudio' })).toBeVisible();
});

test('recién entrada y sin nombre: perfil; con estudio, elige entre entrar y buscar otros', async ({ page }) => {
  let nombre: string | null = null;
  await montar(page, { nombre: null });
  await page.route('**/api/app/mis-estudios', (r) => r.fulfill(json({ estudios: MIOS, nombre })));
  await page.route('**/api/auth/otp/verificar', (r) => r.fulfill(json({ ok: true, session: { access_token: tokenDeSesion('auth-lucia'), refresh_token: 'e2e-refresh' } })));
  await page.route('**/auth/v1/otp*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill(json({})));
  await page.goto('/app');
  await page.getByRole('button', { name: 'Registrarse' }).click({ timeout: 90_000 });
  await page.getByLabel('Email').fill('lucia@example.com');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByLabel('Código de 6 cifras').fill('482913', { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Completa tu perfil' })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Nombre y apellidos').fill('Lucía Prueba');
  await foto(page, '3-perfil');
  nombre = 'Lucía';
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tus estudios' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-estudio]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Entrar en mi estudio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar estudios' })).toBeVisible();
  await foto(page, '4-tu-estudio-o-buscar');
  await page.getByRole('button', { name: 'Perfil', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeVisible();
  await foto(page, '7-perfil-y-cuenta');
});

test('con sesión y sin ningún estudio: a explorar, con disciplinas, ciudad y búsqueda sin tildes', async ({ page }) => {
  await montar(page, { conSesion: true, estudios: [] });
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app\/explorar$/, { timeout: 90_000 });
  await expect(page.locator('[data-explorar]')).toHaveCount(3, { timeout: 60_000 });
  await expect(page.locator('[data-clase]')).toHaveCount(6);
  await foto(page, '5-explorar');
  await page.getByRole('button', { name: 'Yoga' }).click();
  await expect(page.locator('[data-explorar]')).toHaveCount(1);
  await foto(page, '6-explorar-yoga');
  await page.getByRole('button', { name: 'Yoga' }).click();
  await page.getByRole('button', { name: 'Madrid' }).click();
  await expect(page.locator('[data-explorar]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Todas' }).click();
  await page.getByLabel('Estudio o ciudad').fill('malaga');
  await expect(page.locator('[data-explorar]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mis estudios' }).click();
  await expect(page.getByText('Aún no tienes ningún estudio')).toBeVisible();
});
