import { test, expect, type Page } from '@playwright/test';
import { tokenDeSesion } from './enlace-de-correo';
import { abrirClaseSinSesion, AHORA, fixtureClaseConPlanPuntual, SLUG, STUDIO_ID } from './reservar-sin-cuenta';

test.use({ timezoneId: 'Europe/Madrid' });
test.setTimeout(180_000);

// ─────────────────────────────────────────────────────────────────────────────
// Código de descuento en /reservar (P0.4, 12-oct-2026): lo que se cobra y lo que
// se enseña son lo mismo, y un código que no entra se dice.
//
// Antes, en la clase pagada sin cuenta, el botón decía el precio del plan
// (`datosPlan.precio`) aunque el servidor hubiera aplicado el código: pantalla
// 18 €, Stripe 15 €. Y un código que no valía se ignoraba sin una palabra. En la
// pestaña de planes, el código ni se comprobaba: se iba a Stripe y se pagaba el
// precio entero.
//
// El importe lo decide SIEMPRE el servidor: aquí solo se mira que la pantalla
// enseñe el suyo. Todo camino que espera una petición exige intentos > 0.
// ─────────────────────────────────────────────────────────────────────────────

const SECRETO = 'pi_3QeXaMPLe000000000000_secret_ExAmPle0000000000000000';

async function hastaElPago(page: Page, respuesta: Record<string, unknown>, fixture?: object) {
  await abrirClaseSinSesion(page, fixture);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  // La comprobación en vivo del campo (permisiva para quien aún no tiene cuenta).
  await page.route('**/api/public/validar-codigo-descuento', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, descuento: 3 }) }));
  const pedidas: Record<string, unknown>[] = [];
  await page.route('**/api/public/checkout-embebido', (r) => {
    pedidas.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ clientSecret: SECRETO, ...respuesta }) });
  });

  await page.getByPlaceholder('Nombre y apellido').fill('Persona Prueba');
  await page.getByPlaceholder('Email').fill('persona@example.com');
  await page.getByPlaceholder('Móvil').fill('+34 600 123 456');
  await page.getByRole('button', { name: '¿Tienes un código promocional?' }).click();
  await page.getByPlaceholder('Código promocional').fill('VERANO');
  await page.getByRole('checkbox', { name: /política de privacidad/i }).check();
  await page.getByRole('button', { name: /Continuar al pago/ }).click();
  await expect.poll(() => pedidas.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(pedidas[0].codigoDescuento).toBe('VERANO');
}

for (const caso of [
  { nombre: 'código aplicado', status: 200, cuerpo: { ok: true, descuento: 3 }, texto: /Código aplicado/ },
  { nombre: 'sin poder comprobarlo', status: 429, cuerpo: { error: 'Demasiadas peticiones' }, texto: /Sin comprobar/ },
]) test(`al llegar la respuesta (${caso.nombre}), la casilla de privacidad no se mueve de debajo del dedo`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await abrirClaseSinSesion(page);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  let responder = () => {};
  const permiso = new Promise<void>((ok) => { responder = ok; });
  let preguntas = 0;
  await page.route('**/api/public/validar-codigo-descuento', async (r) => {
    preguntas += 1;
    await permiso;
    await r.fulfill({ status: caso.status, contentType: 'application/json', body: JSON.stringify(caso.cuerpo) });
  });
  await page.getByRole('button', { name: '¿Tienes un código promocional?' }).click();
  await page.getByPlaceholder('Código promocional').fill('VERANO');
  await expect.poll(() => preguntas, { timeout: 15_000 }).toBeGreaterThan(0);
  // En la página, no en la ventana: que el navegador se desplace no es que la casilla se mueva.
  const altura = () => page.getByRole('checkbox', { name: /política de privacidad/i })
    .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const antes = await altura();
  responder();
  await expect(page.getByText(caso.texto)).toBeVisible({ timeout: 15_000 });
  expect(Math.abs((await altura()) - antes)).toBeLessThanOrEqual(1);
});

test('con el código aplicado, el botón dice lo que cobra Stripe, no el precio de catálogo', async ({ page }) => {
  await hastaElPago(page, { importe: 15, descuento: 3, codigoAplicado: true, matricula: 0, total: 15 });
  await expect(page.getByRole('button', { name: 'Pagar 15 € y reservar' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toHaveCount(0);
});

test('un código que el servidor no aplica: se dice por qué, y el botón pide el precio entero', async ({ page }) => {
  await hastaElPago(page, { importe: 18, descuento: 0, codigoAplicado: false, matricula: 0, total: 18, motivoCodigo: 'Ese código ya ha caducado' });
  await expect(page.getByRole('status').filter({ hasText: 'Ese código ya ha caducado. Pagas el precio normal.' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeVisible();
});

test('un servidor que no manda el total: el botón sigue con el precio del plan (como antes)', async ({ page }) => {
  await hastaElPago(page, {});
  await expect(page.getByRole('button', { name: 'Pagar 18 € y reservar' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Pagas el precio normal' })).toHaveCount(0);
});

// ── La pestaña de planes (el widget «Planes y precios») ─────────────────────

const BONO_10 = { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 10 clases', tipo: 'BONO', precio: 150, sesiones: 10, activo: true };

async function abrirPlanes(page: Page, soloEste?: { nombre: string } & Record<string, unknown>) {
  await page.clock.install({ time: new Date(`${AHORA}+02:00`) });
  const fixture = fixtureClaseConPlanPuntual();
  fixture.planesTarifa = (soloEste ? [soloEste] : [...fixture.planesTarifa, BONO_10]) as typeof fixture.planesTarifa;
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: STUDIO_ID }) }));
  await page.route('**/api/theme**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }) }));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'sin sesión' }) }));
  await page.goto(`/reservar/${SLUG}?tab=planes&embed=1`);
  await expect(page.getByText(soloEste?.nombre ?? BONO_10.nombre)).toBeVisible({ timeout: 60_000 });
}

test('planes: un código caducado se dice ANTES de ir a Stripe, y no se sale a pagar', async ({ page }) => {
  await abrirPlanes(page);
  const comprobaciones: Record<string, unknown>[] = [];
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    comprobaciones.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, motivo: 'Ese código ya ha caducado' }) });
  });
  let checkouts = 0;
  await page.route('**/api/stripe/checkout', (r) => {
    checkouts++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/e2e' }) });
  });

  await page.getByRole('button', { name: '¿Tienes un código de descuento?' }).click();
  await page.getByPlaceholder('Código de descuento').fill('VERANO');
  await page.getByRole('button', { name: 'Contratar' }).first().click();

  await expect.poll(() => comprobaciones.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(comprobaciones[0]).toMatchObject({ studioId: STUDIO_ID, codigo: 'VERANO' });
  await expect(page.getByText('Ese código ya ha caducado. Bórralo para pagar sin descuento o prueba otro.')).toBeVisible({ timeout: 15_000 });
  expect(checkouts).toBe(0);
});

test('planes: con un código válido se va a pagar como siempre', async ({ page }) => {
  await abrirPlanes(page);
  await page.route('**/api/public/validar-codigo-descuento', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, descuento: 15 }) }));
  const checkouts: Record<string, unknown>[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    checkouts.push(r.request().postDataJSON() as Record<string, unknown>);
    // Sin `url`: la página no navega fuera y se puede comprobar que la petición salió.
    return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Stripe de prueba' }) });
  });

  await page.getByRole('button', { name: '¿Tienes un código de descuento?' }).click();
  await page.getByPlaceholder('Código de descuento').fill('VERANO');
  await page.getByRole('button', { name: 'Contratar' }).first().click();

  await expect.poll(() => checkouts.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(checkouts[0].codigoDescuento).toBe('VERANO');
});

test('planes: si el código no se puede comprobar (límite, servidor caído), se va a pagar como antes', async ({ page }) => {
  await abrirPlanes(page);
  let comprobaciones = 0;
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    comprobaciones++;
    return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Demasiadas peticiones' }) });
  });
  const checkouts: Record<string, unknown>[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    checkouts.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Stripe de prueba' }) });
  });

  await page.getByRole('button', { name: '¿Tienes un código de descuento?' }).click();
  await page.getByPlaceholder('Código de descuento').fill('VERANO');
  await page.getByRole('button', { name: 'Contratar' }).first().click();

  await expect.poll(() => comprobaciones, { timeout: 15_000 }).toBeGreaterThan(0);
  // No se bloquea la venta por un fallo que no es de la alumna: el cobro decide, como siempre.
  await expect.poll(() => checkouts.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(checkouts[0].codigoDescuento).toBe('VERANO');
});

test('el importe con céntimos se escribe a la española', async ({ page }) => {
  await hastaElPago(page, { importe: 15.3, descuento: 2.7, codigoAplicado: true, matricula: 0, total: 15.3 });
  await expect(page.getByRole('button', { name: 'Pagar 15,3 € y reservar' })).toBeVisible({ timeout: 15_000 });
});

// ── El «Total a pagar» del paso de datos, con matrícula (seguimiento de P0.4) ──
// Antes decía solo el precio y el botón del paso siguiente (el cargo real) llevaba
// además la matrícula: «18 €» y luego «Pagar 38 €». El código no toca la matrícula.

function conMatricula(matricula: number) {
  const f = fixtureClaseConPlanPuntual();
  const planes = f.planesTarifa.map((p) => ({ ...p, matricula }));
  return { ...f, planesTarifa: planes };
}

test('con matrícula, el «Total a pagar» de tus datos la suma, y un código válido solo rebaja el precio', async ({ page }) => {
  await abrirClaseSinSesion(page, conMatricula(20));
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('linea-matricula')).toContainText('Matrícula de alta');
  await expect(page.getByTestId('linea-matricula')).toContainText('+20 €');
  await expect(page.getByTestId('total-a-pagar')).toHaveText('38 €');
  await expect(page.getByText('Se cobra si aún no has tenido un bono o una cuota en este estudio')).toBeVisible();

  let validaciones = 0;
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    validaciones++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, descuento: 3 }) });
  });
  await page.getByRole('button', { name: '¿Tienes un código promocional?' }).click();
  await page.getByPlaceholder('Código promocional').fill('VERANO');
  await expect.poll(() => validaciones, { timeout: 15_000 }).toBeGreaterThan(0);
  // 18 − 3 + 20: el descuento sale del precio, la matrícula se suma entera.
  await expect(page.getByTestId('total-a-pagar')).toHaveText('35 €');
  await expect(page.getByText('38 €', { exact: true })).toBeVisible();
});

test('sin matrícula, el paso de datos se queda como estaba', async ({ page }) => {
  await abrirClaseSinSesion(page);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('total-a-pagar')).toHaveText('18 €');
  await expect(page.getByTestId('linea-matricula')).toHaveCount(0);
  await expect(page.getByText('Se cobra si aún no has tenido un bono o una cuota')).toHaveCount(0);
});

// ── El botón de pago, con matrícula: dice lo que cobra el PaymentIntent (condición del fundador) ──
// La estimación del paso de datos puede ir por encima (si al final no toca la matrícula), pero el
// botón que inicia el cobro enseña el `total` del servidor, que es el importe del PaymentIntent.
test('con matrícula: el botón de pago es el cargo, al céntimo, toque o no toque la matrícula', async ({ page }) => {
  // Primera vez: precio 18 − código 3 + matrícula 20 = 35, en los dos pasos.
  await hastaElPago(page, { importe: 15, descuento: 3, codigoAplicado: true, matricula: 20, total: 35 }, conMatricula(20));
  await expect(page.getByRole('button', { name: 'Pagar 35 € y reservar' })).toBeVisible({ timeout: 15_000 });
});

test('con matrícula que al final no toca (ya tuvo un bono): el botón dice lo que se cobra, no la estimación', async ({ page }) => {
  await hastaElPago(page, { importe: 15, descuento: 3, codigoAplicado: true, matricula: 0, total: 15 }, conMatricula(20));
  await expect(page.getByRole('button', { name: 'Pagar 15 € y reservar' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Pagar 35/ })).toHaveCount(0);
});

test('con matrícula y céntimos: el botón es el total del servidor (33,76 €)', async ({ page }) => {
  await hastaElPago(page, { importe: 13.77, descuento: 1.53, codigoAplicado: true, matricula: 19.99, total: 33.76 }, conMatricula(19.99));
  await expect(page.getByRole('button', { name: 'Pagar 33,76 € y reservar' })).toBeVisible({ timeout: 15_000 });
});

test('planes: una cuota sin sesión confirma el correo con un código y sigue al cobro con esa sesión (I-033)', async ({ page }) => {
  await abrirPlanes(page, { id: 'plan-cuota', studioId: STUDIO_ID, nombre: 'Cuota mensual', tipo: 'MENSUAL', precio: 49, sesiones: null, activo: true });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(b) });
  const usuario = { id: 'auth-p', email: 'persona@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T10:00:00Z' };
  let envios = 0;
  await page.route('**/auth/v1/otp*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    envios++;
    return r.fulfill(json({}));
  });
  await page.route('**/auth/v1/user*', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill(json(usuario)));
  await page.route('**/api/auth/otp/verificar', (r) => r.fulfill(json({ ok: true, session: { access_token: tokenDeSesion('auth-p'), refresh_token: 'e2e-refresh' } })));
  // Con sesión y sin ficha: no es alumna todavía.
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill(json({ error: 'sin ficha' }, 404)));
  const checkouts: { socioEmail: unknown; conSesion: boolean }[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    const conSesion = !!r.request().headers().authorization;
    checkouts.push({ socioEmail: (r.request().postDataJSON() as Record<string, unknown>).socioEmail, conSesion });
    return r.fulfill(conSesion
      ? json({ codigo: 'cuota-ya-activa', error: 'Ya tienes esta cuota activa. No te hemos cobrado nada.' }, 409)
      : json({ codigo: 'confirma-correo', error: 'Confirma tu correo.' }, 409));
  });

  await page.getByRole('button', { name: 'Contratar' }).first().click();
  const correo = page.getByLabel('Para contratar Cuota mensual, confirma tu correo');
  await expect(correo).toBeVisible({ timeout: 15_000 });
  await correo.fill('persona@example.com');
  await page.getByRole('button', { name: 'Mandarme el código' }).click();
  // Con las seis cifras puestas se comprueba solo.
  await page.getByLabel(/Escribe el código de 6 cifras/).fill('482913');

  await expect.poll(() => checkouts.length, { timeout: 15_000 }).toBe(2);
  expect(envios).toBe(1);
  expect(checkouts[0]).toEqual({ socioEmail: null, conSesion: false });
  expect(checkouts[1]).toEqual({ socioEmail: 'persona@example.com', conSesion: true });
  await expect(page.getByText('Ya tienes esta cuota activa. No te hemos cobrado nada.')).toBeVisible({ timeout: 15_000 });
});

test('planes: un estudio sin menores pide declarar la edad y sigue al pago (I-038)', async ({ page }) => {
  await abrirPlanes(page);
  const checkouts: Record<string, unknown>[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    checkouts.push(body);
    return r.fulfill(body.mayorDeEdad === true
      ? { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Stripe de prueba' }) }
      : { status: 422, contentType: 'application/json', body: JSON.stringify({ codigo: 'EDAD_NO_DECLARADA', error: 'Para darte de alta confirma que tienes 18 años o más.' }) });
  });

  await page.getByRole('button', { name: 'Contratar' }).first().click();
  const casilla = page.getByRole('checkbox', { name: /Tengo 18 años o más/ });
  await expect(casilla).toBeVisible({ timeout: 15_000 });
  expect(checkouts[0].mayorDeEdad).toBeUndefined();

  await casilla.check();
  await page.getByRole('button', { name: 'Continuar al pago' }).click();
  await expect(page.getByText('Stripe de prueba')).toBeVisible({ timeout: 15_000 });
  expect(checkouts[1].mayorDeEdad).toBe(true);
});

// ── «No comprobado» no es «no vale», y nadie confirma un total que no ha visto ──

test('tus datos: con el límite de peticiones se dice que no se ha podido comprobar, no que no valga', async ({ page }) => {
  await abrirClaseSinSesion(page);
  await expect(page.getByRole('heading', { name: 'Tus datos' })).toBeVisible({ timeout: 30_000 });
  let validaciones = 0;
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    validaciones++;
    return r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Demasiadas peticiones' }) });
  });
  await page.getByRole('button', { name: '¿Tienes un código promocional?' }).click();
  await page.getByPlaceholder('Código promocional').fill('VERANO');
  await expect.poll(() => validaciones, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.getByRole('status').filter({ hasText: 'Sin comprobar.' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Ese código no es válido')).toHaveCount(0);
});

test('planes: con el código sin comprobar y otro total, no se sale a pagar hasta confirmarlo', async ({ page }) => {
  await abrirPlanes(page, fixtureClaseConPlanPuntual().planesTarifa[0]);
  let comprobaciones = 0;
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    comprobaciones++;
    return r.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
  });
  const checkouts: Record<string, unknown>[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    checkouts.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(checkouts.length === 1
      ? { status: 409, contentType: 'application/json', body: JSON.stringify({ codigo: 'total-cambiado', totalCentimos: 1500, error: 'El total es ahora 15,00 €. No se te ha cobrado nada: vuelve a pulsar para confirmarlo.' }) }
      : { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Stripe de prueba' }) });
  });

  await page.getByRole('button', { name: '¿Tienes un código de descuento?' }).click();
  await page.getByPlaceholder('Código de descuento').fill('VERANO');
  await page.getByRole('button', { name: 'Contratar' }).first().click();
  await expect(page.getByText('El total es ahora 15,00 €.')).toBeVisible({ timeout: 15_000 });
  expect(comprobaciones).toBeGreaterThan(0);
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]).toMatchObject({ codigoDescuento: 'VERANO', totalMostradoCentimos: 1800 });

  await page.getByRole('button', { name: 'Contratar' }).first().click();
  await expect.poll(() => checkouts.length, { timeout: 15_000 }).toBe(2);
  expect(checkouts[1]).toMatchObject({ codigoDescuento: 'VERANO', totalMostradoCentimos: 1500 });
});

test('planes: sin poder comprobar el código y con el cobro diciendo que no vale, se enseña el motivo y no se sale a pagar', async ({ page }) => {
  await abrirPlanes(page, BONO_10);
  let comprobaciones = 0;
  await page.route('**/api/public/validar-codigo-descuento', (r) => {
    comprobaciones++;
    return r.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
  });
  const motivo = 'Ese código ya ha caducado. Quita el código para pagar sin descuento: no te hemos cobrado nada.';
  const checkouts: Record<string, unknown>[] = [];
  await page.route('**/api/stripe/checkout', (r) => {
    checkouts.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: motivo, codigo: 'codigo-no-valido' }) });
  });
  let salidas = 0;
  await page.route('https://checkout.stripe.com/**', (r) => { salidas++; return r.abort(); });

  await page.getByRole('button', { name: '¿Tienes un código de descuento?' }).click();
  await page.getByPlaceholder('Código de descuento').fill('VERANO');
  await page.getByRole('button', { name: 'Contratar' }).first().click();

  await expect(page.getByText(motivo)).toBeVisible({ timeout: 15_000 });
  expect(comprobaciones).toBeGreaterThan(0);
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]).toMatchObject({ codigoDescuento: 'VERANO', totalMostradoCentimos: 15000 });
  expect(salidas).toBe(0);
});
