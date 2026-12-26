import { test, expect, type Page, type Route } from '@playwright/test';
import { ESCRITORIO, IPAD, MOVIL, enEsteNavegador, fotos, seguir as boton, titulo as rotulo } from './alta-foco-andamio';
import { json, montarAlta } from './onboarding-andamio';

// ─────────────────────────────────────────────────────────────────────────────
// «Tu primera clase» con el marco del alta (components/alta-nueva/foco/): seis
// pantallas y «¡Listo!». Lo que vale y lo que se crea es lo de siempre, y sus
// casos ya los prueba alta-nueva-primera-clase con la otra piel; aquí, lo que
// esta cambia: que cada pantalla pide lo suyo, que un fallo devuelve a donde se
// corrige y que se publica una sola vez.
//
// ⚠️ Cada camino de fallo cuenta sus intentos: «no avanzó» también sería verdad si
// no se hubiera intentado nada.
// ─────────────────────────────────────────────────────────────────────────────

const CORS = { 'access-control-allow-origin': '*' };
type Respuesta = { status: number; body: unknown; espera?: number } | 'sin-red';
const SI: Respuesta = {
  status: 200,
  body: { ok: true, clase: { nombre: 'Mat suave', cuando: 'jueves 22 a las 10:00, cada semana' }, sesiones: 4, repetida: false, veredicto: { estado: 'SI' }, correo: true },
};
const NO: Respuesta = {
  status: 200,
  body: { ok: true, clase: { nombre: 'Reformer', cuando: 'jueves 22 a las 18:30' }, sesiones: 4, repetida: false, veredicto: { estado: 'NO', motivo: 'STRIPE_SIN_CUENTA' }, correo: false },
};
const SOLAPE: Respuesta = {
  status: 409,
  body: { error: 'A esa hora la sala ya tiene otra clase. Elige otra hora o cambia la sala. No se ha creado nada.', campo: 'hora' },
};

test.use({ timezoneId: 'Europe/Madrid' });
test.describe.configure({ timeout: 180_000 });

// Debajo sigue montado el Calendario, con su «Atrás» y su «Importar horario»: aquí todo se busca dentro de la pantalla.
const capa = (page: Page) => page.getByTestId('primera-clase-en-calendario');
const titulo = (page: Page, name: string | RegExp) => rotulo(capa(page), name);
const seguir = (page: Page, name?: string) => boton(capa(page), name);

/** `respuestas`: una por intento de publicar; la última se repite. */
async function abrir(page: Page, ...respuestas: Respuesta[]) {
  const publicado: { intentoId?: string; form: Record<string, unknown> }[] = [];
  await montarAlta(page, {
    estudio: { bienvenida_vista_en: '2026-10-21T08:00:00Z' },
    antes: async (p) => {
      await p.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { altaNueva: true, onboardingNuevo: true }));
      await p.route('**/auth/v1/user**', (r) => {
        const req = r.request();
        if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        return r.fulfill({
          status: 200, contentType: 'application/json', headers: CORS,
          body: JSON.stringify({
            id: 'auth-e2e-duena', email: 'duena@example.com', aud: 'authenticated', role: 'authenticated',
            app_metadata: {}, user_metadata: (req.postDataJSON()?.data ?? {}) as Record<string, unknown>, created_at: '2026-01-01T00:00:00Z',
          }),
        });
      });
      await p.route('**/api/alta/primera-clase', async (r: Route) => {
        const toca = respuestas[Math.min(publicado.length, respuestas.length - 1)] ?? SI;
        publicado.push(r.request().postDataJSON());
        if (toca === 'sin-red') return r.abort();
        if (toca.espera) await new Promise((ok) => setTimeout(ok, toca.espera));
        return json(r, toca.body, toca.status);
      });
      // La app de verdad, al final: una mínima, sin montar /portal entero.
      await p.route('**/portal/studio-carmen**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body style="font:18px system-ui;padding:72px 20px;background:#f2f2f4">Tu app</body></html>' }));
    },
  });
  await page.goto('/calendario?primera=1');
  await expect(titulo(page, '¿Qué clase vas a dar?')).toBeVisible({ timeout: 60_000 });
  return publicado;
}

/** De la primera pantalla al precio, con lo que ya viene puesto. */
async function hastaElPrecio(page: Page) {
  await seguir(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  await seguir(page).click();
  await expect(titulo(page, '¿Quién la da y dónde?')).toBeVisible();
  await capa(page).getByLabel('Cómo te llamas').fill('Lucía');
  await seguir(page).click();
  await expect(titulo(page, '¿Cuánto cuesta?')).toBeVisible();
}

async function hastaPublicar(page: Page) {
  await hastaElPrecio(page);
  await capa(page).getByLabel('Precio por clase').fill('20');
  await seguir(page).click();
  await expect(titulo(page, '¿Cómo te pagan?')).toBeVisible();
  await seguir(page).click();
  await expect(titulo(page, 'Revisa y publica')).toBeVisible();
}

/** «Seguir» por las pantallas que se dicen, comprobando que llega a cada una. */
async function pasarPor(page: Page, ...titulos: string[]) {
  for (const t of titulos) {
    await seguir(page).click();
    await expect(titulo(page, t)).toBeVisible();
  }
}

const publicar = (page: Page) => seguir(page, 'Publicar mi primera clase');
const listo = (page: Page) => titulo(page, /^¡Listo! Tu clase «.+» ya está publicada$/);

for (const [donde, tamanos] of [['iPhone', [MOVIL]], ['iPad y escritorio', [...IPAD, ESCRITORIO]]] as const) {
  test(`de la primera pregunta a «¡Listo!», en ${donde}`, async ({ page }) => {
    const [, ancho, alto] = enEsteNavegador([...tamanos]).at(-1)!;
    await page.setViewportSize({ width: ancho, height: alto });
    const publicado = await abrir(page, { ...SI, espera: 2_000 });
    const foto = (n: string) => fotos(page, n, [...tamanos]);
    await expect(page.getByRole('dialog', { name: 'Tu primera clase' })).toBeVisible();

    await capa(page).getByRole('radio', { name: 'Mat', exact: true }).click();
    await capa(page).getByLabel('Nombre de la clase').fill('Mat suave');
    await expect(capa(page).getByRole('radio', { name: '55 min' })).toHaveAttribute('aria-checked', 'true');
    await foto('clase-1-que');
    await seguir(page).click();

    await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
    const dias = capa(page).getByRole('radiogroup', { name: 'Día' }).getByRole('radio');
    await expect(dias).toHaveCount(14);
    await dias.nth(4).click();
    await expect(dias.nth(4)).toHaveAttribute('aria-checked', 'true');
    const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(Date.now() + 4 * 86_400_000);
    await capa(page).getByLabel('Hora').fill('10:00');
    await expect(capa(page).getByText('Termina a las 10:55.')).toBeVisible();
    await expect(capa(page).getByRole('switch', { name: /Repetir cada semana/ })).toHaveAttribute('aria-checked', 'true');
    await foto('clase-2-cuando');
    await seguir(page).click();

    // Su cuenta no tiene nombre: se pide aquí, y sin él no se sigue.
    await expect(titulo(page, '¿Quién la da y dónde?')).toBeVisible();
    await seguir(page).click();
    await expect(capa(page).getByText('Escribe tu nombre: así sale en tu ficha y en tu app.')).toBeVisible();
    await expect(capa(page).getByLabel('Cómo te llamas')).toBeFocused();
    await capa(page).getByLabel('Cómo te llamas').fill('Lucía');
    const plazas = Number(await capa(page).getByTestId('plazas').textContent());
    await capa(page).getByRole('button', { name: 'Una plaza menos' }).click();
    await expect(capa(page).getByTestId('plazas')).toHaveText(String(plazas - 1));
    const sala = await capa(page).getByLabel('Sala', { exact: true }).inputValue();
    expect(sala).not.toBe('');
    await foto('clase-3-donde');
    await seguir(page).click();

    await expect(titulo(page, '¿Cuánto cuesta?')).toBeVisible();
    await capa(page).getByLabel('Precio por clase').fill('20');
    // Va montada dentro del panel, que en el móvil encoge títulos y campos: aquí mandan los tamaños del alta.
    await expect(capa(page).getByLabel('Precio por clase')).toHaveCSS('font-size', '34px');
    if (ancho < 700) await expect(titulo(page, '¿Cuánto cuesta?')).toHaveCSS('font-size', '25px');
    await foto('clase-4-precio');
    await page.keyboard.press('Enter');

    await expect(titulo(page, '¿Cómo te pagan?')).toBeVisible();
    await expect(capa(page).getByTestId('aviso-online-sin-stripe')).toHaveCount(0);
    await capa(page).getByRole('radio', { name: /Online, con tarjeta/ }).click();
    await expect(capa(page).getByTestId('aviso-online-sin-stripe')).toContainText('Hasta que conectes Stripe');
    await foto('clase-5-cobro');
    await capa(page).getByRole('radio', { name: /En el estudio/ }).click();
    await expect(capa(page).getByTestId('aviso-online-sin-stripe')).toHaveCount(0);
    await seguir(page).click();

    await expect(titulo(page, 'Revisa y publica')).toBeVisible();
    const resumen = capa(page).getByTestId('resumen-primera-clase');
    await expect(resumen).toContainText('El tipo de clase «Mat suave», de 55 minutos');
    await expect(resumen).toContainText('La tarifa «Clase suelta» a 20,00 €, activa');
    await foto('clase-6-publicar');
    await publicar(page).click();
    await expect(capa(page).getByRole('button', { name: 'Publicando…' })).toBeDisabled();

    await expect(listo(page)).toBeVisible();
    await expect(capa(page).getByTestId('comprobado-reservar')).toHaveText('Comprobado: un cliente nuevo puede reservar');
    await expect(capa(page).getByTestId('aviso-correo-reservas')).toBeVisible();
    await expect(capa(page).getByRole('link', { name: 'Mandarlo por WhatsApp' })).toHaveAttribute('href', /wa\.me.*%2Fportal%2Fstudio-carmen/);
    await expect(page.locator('iframe[name="tentare-solo-mirar"]')).toHaveAttribute('src', '/portal/studio-carmen');
    await foto('clase-7-lista');
    expect(publicado).toHaveLength(1);
    expect(publicado[0].form).toEqual({
      tipo: 'Mat', nombre: 'Mat suave', duracion: 55, fecha, hora: '10:00', semanal: true, quien: 'yo', otraPersona: '', sala, plazas: plazas - 1,
      venta: 'suelta', precio: '20', bonoClases: '10', gratis: false, cobro: 'estudio',
    });

    await capa(page).getByRole('button', { name: 'Código QR' }).click();
    await expect(page.getByRole('dialog', { name: 'Código QR · App de tus clientes' })).toBeVisible();
    await page.keyboard.press('Escape');
    await seguir(page, 'Ir a mi panel').click();
    await expect(page.getByTestId('primera-clase-en-calendario')).toHaveCount(0);
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  });
}

test('cada pantalla pide lo suyo y no deja pasar sin ello', async ({ page }) => {
  const publicado = await abrir(page);
  await capa(page).getByLabel('Nombre de la clase').fill(' ');
  await seguir(page).click();
  await expect(capa(page).getByLabel('Nombre de la clase')).toBeFocused();
  await expect(capa(page).getByLabel('Nombre de la clase')).toHaveAttribute('aria-invalid', 'true');
  await expect(titulo(page, '¿Qué clase vas a dar?')).toBeVisible();
  await capa(page).getByLabel('Nombre de la clase').fill('Reformer');

  await hastaElPrecio(page);
  // No llega ya en rojo: el error, cuando se intenta seguir sin él.
  await expect(capa(page).getByTestId('mensaje-precio')).toHaveText(/^Lo que paga el cliente/);
  await seguir(page).click();
  await expect(capa(page).getByTestId('mensaje-precio')).toHaveText('Falta el precio: es lo único que no podemos poner por ti.');
  await expect(capa(page).getByLabel('Precio por clase')).toBeFocused();
  await capa(page).getByLabel('Precio por clase').fill('0');
  await seguir(page).click();
  await expect(capa(page).getByTestId('mensaje-precio')).toContainText('marca «Esta clase es gratis»');
  // Un precio raro avisa y deja seguir.
  await capa(page).getByLabel('Precio por clase').fill('900');
  await expect(capa(page).getByTestId('mensaje-precio')).toHaveText('¿Seguro? 900,00 € es mucho para una clase suelta. Revisa el número.');
  await seguir(page).click();
  await expect(titulo(page, '¿Cómo te pagan?')).toBeVisible();
  expect(publicado).toHaveLength(0);
});

test('gratis no pregunta cómo te pagan, ni a la ida ni a la vuelta', async ({ page }) => {
  const publicado = await abrir(page, NO);
  await hastaElPrecio(page);
  await capa(page).getByRole('switch', { name: /Esta clase es gratis/ }).click();
  await expect(capa(page).getByLabel('Precio por clase')).toHaveCount(0);
  await seguir(page).click();
  await expect(titulo(page, 'Revisa y publica')).toBeVisible();
  await expect(capa(page).getByTestId('resumen-primera-clase')).toContainText('Sin tarifa: la clase es gratis');
  await seguir(page, 'Atrás').click();
  await expect(titulo(page, '¿Cuánto cuesta?')).toBeVisible();
  await seguir(page).click();
  await publicar(page).click();
  // Publicada, pero el servidor dice que un cliente nuevo todavía no puede: se avisa y no se promete.
  await expect(listo(page)).toBeVisible();
  await expect(capa(page).getByTestId('aviso-listo')).toContainText('Un cliente nuevo todavía no puede reservar');
  await expect(capa(page).getByTestId('comprobado-reservar')).toHaveCount(0);
  await expect(capa(page).getByTestId('aviso-correo-reservas')).toHaveCount(0);
  expect(publicado).toHaveLength(1);
  expect(publicado[0].form.gratis).toBe(true);
});

test('un bono que da otra persona: pide su nombre y cuántas clases trae', async ({ page }) => {
  const publicado = await abrir(page);
  await pasarPor(page, '¿Cuándo es?', '¿Quién la da y dónde?');
  await capa(page).getByRole('radio', { name: 'Otra persona' }).click();
  await seguir(page).click();
  await expect(capa(page).getByText('Escribe el nombre de quien la da.')).toBeVisible();
  await expect(capa(page).getByLabel('Nombre de quien la da')).toBeFocused();
  await capa(page).getByLabel('Nombre de quien la da').fill('Marta');
  await pasarPor(page, '¿Cuánto cuesta?');
  await capa(page).getByRole('radio', { name: 'Bono' }).click();
  await capa(page).getByLabel('Precio del bono').fill('150');
  await capa(page).getByLabel('Clases del bono').fill('');
  await seguir(page).click();
  await expect(capa(page).getByText('Escribe cuántas clases trae el bono, por ejemplo 10.')).toBeVisible();
  await expect(capa(page).getByLabel('Clases del bono')).toBeFocused();
  await capa(page).getByLabel('Clases del bono').fill('5');
  await pasarPor(page, '¿Cómo te pagan?', 'Revisa y publica');
  await expect(capa(page).getByTestId('resumen-primera-clase')).toContainText('Bono 5 clases');
  await publicar(page).click();
  await expect(listo(page)).toBeVisible();
  expect(publicado).toHaveLength(1);
  expect(publicado[0].form).toMatchObject({ quien: 'otra', otraPersona: 'Marta', venta: 'bono', precio: '150', bonoClases: '5', gratis: false });
});

test('un doble clic publica una sola vez', async ({ page }) => {
  const publicado = await abrir(page, { ...SI, espera: 400 });
  await hastaPublicar(page);
  await publicar(page).dblclick();
  await expect(listo(page)).toBeVisible();
  expect(publicado).toHaveLength(1);
});

test('si a esa hora la sala está ocupada, vuelve a la hora, lo dice y no se ha creado nada', async ({ page }) => {
  const publicado = await abrir(page, SOLAPE, SI);
  await hastaPublicar(page);
  await publicar(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  await expect(capa(page).getByTestId('error-guardar')).toContainText('A esa hora la sala ya tiene otra clase');
  await expect(capa(page).getByLabel('Hora')).toBeFocused();
  await capa(page).getByLabel('Hora').fill('12:00');
  await expect(capa(page).getByTestId('error-guardar')).toHaveCount(0);
  await pasarPor(page, '¿Quién la da y dónde?', '¿Cuánto cuesta?', '¿Cómo te pagan?', 'Revisa y publica');
  await publicar(page).click();
  await expect(listo(page)).toBeVisible();
  expect(publicado.map((p) => p.form.hora)).toEqual([expect.any(String), '12:00']);
  expect(publicado[1].intentoId).not.toBe(publicado[0].intentoId);
});

test('si la hora pasa mientras la rellena, vuelve a ella y dice por qué', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-10T10:00:00+01:00'));
  const publicado = await abrir(page);
  await pasarPor(page, '¿Cuándo es?');
  await capa(page).getByRole('radiogroup', { name: 'Día' }).getByRole('radio').first().click();
  await capa(page).getByLabel('Hora').fill('10:05');
  await pasarPor(page, '¿Quién la da y dónde?');
  await capa(page).getByLabel('Cómo te llamas').fill('Lucía');
  await pasarPor(page, '¿Cuánto cuesta?');
  await capa(page).getByLabel('Precio por clase').fill('20');
  await pasarPor(page, '¿Cómo te pagan?', 'Revisa y publica');

  await page.clock.setFixedTime(new Date('2026-11-10T10:06:00+01:00'));
  await publicar(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  await expect(capa(page).getByText('Esa hora ya ha pasado hoy. Elige otra hora u otro día.')).toBeVisible();
  await expect(capa(page).getByLabel('Hora')).toBeFocused();
  // Y no deja seguir con ella.
  await seguir(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  expect(publicado).toHaveLength(0);
});

test('si el servidor rechaza el día, vuelve al día y lo dice', async ({ page }) => {
  const publicado = await abrir(page, { status: 400, body: { error: 'Ese día ya ha pasado. Elige otro.', campo: 'fecha' } });
  await hastaPublicar(page);
  await publicar(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  await expect(capa(page).getByTestId('error-guardar')).toHaveText('Ese día ya ha pasado. Elige otro.');
  await capa(page).getByRole('radiogroup', { name: 'Día' }).getByRole('radio').nth(3).click();
  await expect(capa(page).getByTestId('error-guardar')).toHaveCount(0);
  expect(publicado).toHaveLength(1);
});

test('sin conexión lo dice, sigue donde está y al reintentar no crea dos', async ({ page }) => {
  const publicado = await abrir(page, 'sin-red', SI);
  await hastaPublicar(page);
  await publicar(page).click();
  await expect(capa(page).getByTestId('error-guardar')).toContainText('No hemos podido hablar con el servidor');
  await expect(titulo(page, 'Revisa y publica')).toBeVisible();
  await publicar(page).click();
  await expect(listo(page)).toBeVisible();
  expect(publicado).toHaveLength(2);
  expect(publicado[1].intentoId).toBe(publicado[0].intentoId);
});

test('«Cerrar» y Escape la cierran sin crear nada; publicando, no', async ({ page }) => {
  const publicado = await abrir(page, { ...SI, espera: 4_000 });
  await seguir(page).click();
  await expect(titulo(page, '¿Cuándo es?')).toBeVisible();
  await capa(page).getByRole('button', { name: 'Cerrar sin crear la clase' }).click();
  await expect(page.getByTestId('primera-clase-en-calendario')).toHaveCount(0);
  expect(publicado).toHaveLength(0);

  await page.goto('/calendario?primera=1');
  await expect(titulo(page, '¿Qué clase vas a dar?')).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('primera-clase-en-calendario')).toHaveCount(0);
  expect(publicado).toHaveLength(0);

  await page.goto('/calendario?primera=1');
  await expect(titulo(page, '¿Qué clase vas a dar?')).toBeVisible({ timeout: 60_000 });
  await hastaPublicar(page);
  await publicar(page).click();
  await expect(capa(page).getByRole('button', { name: 'Cerrar sin crear la clase' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(listo(page)).toBeVisible();
  expect(publicado).toHaveLength(1);
});
