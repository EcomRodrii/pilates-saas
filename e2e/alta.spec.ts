import { test, expect, type Page } from '@playwright/test';
import { json } from './onboarding-andamio';
import { ESCRITORIO, FOTOS, JWT, MOVIL, PIXEL, boton, codigo, crearSuEstudio, foto, hastaElCodigo, hastaSuEstudio, nadaSeSale, servidor, titulo } from './alta-andamio';

// ─────────────────────────────────────────────────────────────────────────────
// El alta de un estudio, entera: correo → código → su estudio → su plan → «¿Cómo podemos ayudarte?» → el panel.
// (app/crear-estudio/alta.tsx, 27-dic-2026).
//
// Lo que estas pruebas impiden que vuelva:
//   · prometer un enlace cuando el correo lleva un CÓDIGO (supabase/templates/confirmation.html), sin sitio donde escribirlo;
//   · que un fallo al crear el estudio deje una cuenta sin estudio y sin salida (22-sep: una de cada tres);
//   · decir «revisa tu correo» a quien ya tiene cuenta (gotrue contesta 200 y no manda nada);
//   · que cerrar a mitad obligue a empezar de nuevo.
//
// ⚠️ Los caminos de fallo llevan contador de peticiones (.claude/tentare-os.md).
// ─────────────────────────────────────────────────────────────────────────────

for (const [nombre, tamano] of [['móvil', MOVIL], ['ordenador', ESCRITORIO]] as const) {
  test.describe(`el alta de principio a fin, en ${nombre}`, () => {
    test.use({ viewport: tamano });

    test('del correo al panel, guardando lo que contesta y sin salirse a lo ancho', async ({ page }) => {
      test.setTimeout(150_000);
      const red = await servidor(page);
      const f = (n: string) => foto(page, `${nombre === 'móvil' ? 'movil' : 'ordenador'}-${n}`);

      await page.goto('/crear-estudio');
      await expect(titulo(page, 'Crea tu estudio gratis')).toBeVisible();
      // El correo manda: va antes que Google.
      const correo = page.getByLabel('Correo electrónico');
      await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
      expect((await correo.boundingBox())!.y).toBeLessThan((await page.getByRole('button', { name: 'Continuar con Google' }).boundingBox())!.y);
      await nadaSeSale(page);
      await f('1-correo');

      await correo.fill('ana@example.com');
      await page.keyboard.press('Enter');
      const clave = page.getByLabel('Crea una contraseña');
      await expect(clave).toBeFocused();
      await page.keyboard.type('corta');
      await expect(page.getByText('Debe tener al menos 8 caracteres.')).toBeVisible();
      await expect(boton(page, 'Crear cuenta')).toBeDisabled();
      await page.keyboard.type('-pero-ya-no');
      await expect(page.getByText('¡Genial! Esta contraseña sirve.')).toBeVisible();
      await f('2-contrasena');
      await page.keyboard.press('Enter');

      await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
      await expect(page.getByText('ana@example.com')).toBeVisible();
      expect(await page.locator('body').innerText(), 'el correo lleva un código, no un enlace').not.toMatch(/enlace/i);
      await nadaSeSale(page);
      await f('3-codigo');
      await codigo(page);

      await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
      expect(red.codigos[0]).toMatchObject({ email: 'ana@example.com', token: '123456', contrasena: 'corta-pero-ya-no' });
      await expect(page.getByPlaceholder('Nombre del estudio')).toBeFocused();
      await page.keyboard.type('Estudio Aurora');
      await page.getByLabel('Tu nombre').fill('Ana Vega');
      await page.getByLabel('Adjuntar logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PIXEL });
      await expect(page.getByText('logo.png')).toBeVisible();
      await boton(page, 'Quitar el logo').click();
      await expect(page.getByText('logo.png')).toHaveCount(0);
      await boton(page, 'Añadir la dirección (opcional)').click();
      await page.getByLabel('Calle y número').fill('Calle Mayor 1');
      await page.getByLabel('Código postal').fill('28012');
      await page.getByLabel('Ciudad').fill('Madrid');
      await nadaSeSale(page);
      await f('4-estudio');
      await boton(page, 'Crear mi estudio').click();

      await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 15_000 });
      await expect(boton(page, 'Vamos allá')).toBeVisible();
      await boton(page, 'Qué incluye').click();
      await expect(page.getByText('Clientes sin límite')).toBeVisible();
      await boton(page, 'Qué incluye').click();
      await nadaSeSale(page);
      await f('5-plan');
      await boton(page, 'Vamos allá').click();

      await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
      await expect(page.getByRole('group', { name: 'Elige las que quieras' }).getByRole('button')).toHaveCount(10);
      await boton(page, 'Cobrar sin perseguir a nadie').click();
      await boton(page, 'Tener mi propia app').click();
      await boton(page, 'Jubilar el Excel').click();
      await boton(page, 'Jubilar el Excel').click();
      await expect(boton(page, 'Tener mi propia app')).toHaveAttribute('aria-pressed', 'true');
      await expect(boton(page, 'Jubilar el Excel')).toHaveAttribute('aria-pressed', 'false');
      await nadaSeSale(page);
      await f('6-ayuda');
      await boton(page, 'Continuar').click();

      await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
      if (FOTOS) await page.screenshot({ path: `${FOTOS}/${nombre === 'móvil' ? 'movil' : 'ordenador'}-7-entrada.png` });
      // El dibujo de la entrada se retira solo: nadie se queda detrás de él.
      await expect(page.locator('html[data-entrada]')).toHaveCount(0, { timeout: 45_000 });
      await expect(page.locator('.bz')).toHaveCount(0);

      expect(red.altas).toHaveLength(1);
      expect(red.estudios).toHaveLength(1);
      expect(red.estudios[0]).toMatchObject({ nombre: 'Estudio Aurora', plan: 'BASE' });
      expect(red.correos, '«Tu cuenta está activa», una vez').toBe(1);
      expect(await page.evaluate(() => localStorage.getItem('tentare:alta-nueva-borrador')), 'el borrador se olvida').toBeNull();
      expect(red.cuenta.at(-1)).toMatchObject({ nombre: 'Ana Vega', pending_studio: null });
      expect(red.cambios).toContainEqual(expect.objectContaining({ direccion: 'Calle Mayor 1', codigo_postal: '28012', ciudad: 'Madrid' }));
      const final = red.cambios.find((c) => 'bienvenida_vista_en' in c);
      expect(final).toMatchObject({ onb_prioridad: ['Cobrar sin perseguir a nadie', 'Tener mi propia app'] });
      expect(red.pasos).toContain('config_completada');
    });
  });
}

test('el nombre de su estudio sigue a la vista mientras carga la página siguiente', async ({ page }) => {
  // 27-dic: el lienzo pasaba a la página nueva pero el nombre no, y quedaba un hueco vacío de segundo y medio.
  await page.addInitScript(() => sessionStorage.setItem('tentare-entrada-panel', JSON.stringify({ n: 'Estudio "Aurora"', t: Date.now() })));
  await page.goto('/ayuda', { waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => (document.body ? getComputedStyle(document.body, '::after').content : ''))).toBe('"Estudio \\"Aurora\\""');
});

test.describe('el código del correo', () => {
  test('si no es correcto lo dice, borra las casillas y deja escribir otro', async ({ page }) => {
    const red = await servidor(page, {
      verificar: (r, n) => (n === 1
        ? json(r, { error: 'El código no es correcto o ha caducado.', errorCode: 'INVALIDO' }, 400)
        : json(r, { ok: true, session: { access_token: JWT, refresh_token: 'refresco' } })),
    });
    await hastaElCodigo(page);
    await codigo(page, '000000');
    await expect.poll(() => red.codigos.length).toBe(1);
    await expect(page.getByText(/no es correcto o ha caducado/)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Dígito 1 de 6' })).toHaveValue('');
    await expect(page.getByRole('textbox', { name: 'Dígito 1 de 6' })).toBeFocused();
    await codigo(page);
    await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
  });

  test('con demasiados intentos para, y dice cuánto queda', async ({ page }) => {
    const red = await servidor(page, { verificar: (r) => json(r, { error: 'Demasiados intentos.', errorCode: 'DEMASIADOS_INTENTOS' }, 429) });
    await hastaElCodigo(page);
    await codigo(page, '111111');
    await expect(page.getByText(/Demasiados intentos/)).toBeVisible();
    await expect(page.getByRole('timer')).toBeVisible();
    await expect(boton(page, 'Continuar')).toBeDisabled();
    expect(red.codigos).toHaveLength(1);
  });

  test('pedir otro código lo pide de verdad y arranca la cuenta atrás', async ({ page }) => {
    const red = await servidor(page);
    await hastaElCodigo(page);
    await boton(page, 'pide otro código').click();
    await expect.poll(() => red.reenvios).toBe(1);
    await expect(page.getByRole('button', { name: /pide otro en/ })).toBeDisabled();
  });

  test('volver atrás para cambiar el correo conserva lo escrito', async ({ page }) => {
    await servidor(page);
    await hastaElCodigo(page, 'mal@example.com');
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    await boton(page, 'Volver').click();
    await expect(page.getByLabel('Correo electrónico')).toHaveValue('mal@example.com');
  });

  test('recargar no devuelve al principio, y sin contraseña de 8 no comprueba', async ({ page }) => {
    const red = await servidor(page);
    await hastaElCodigo(page);
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    await page.reload();
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    await expect(page.getByText('ana@example.com')).toBeVisible();
    // La contraseña no se guarda en el navegador: se pide otra vez.
    const clave = page.getByLabel('Tu contraseña');
    await clave.fill('corta12');
    await codigo(page);
    await expect(boton(page, 'Continuar')).toBeDisabled();
    expect(red.codigos).toHaveLength(0);
    await clave.fill('otra-frase-nueva');
    await boton(page, 'Continuar').click();
    await expect.poll(() => red.codigos.length).toBe(1);
    expect(red.codigos[0]).toMatchObject({ token: '123456', contrasena: 'otra-frase-nueva' });
  });

  test('un correo que ya tiene cuenta: lo dice y no promete ningún código', async ({ page }) => {
    await servidor(page, { yaRegistrado: true });
    await hastaElCodigo(page);
    await expect(page.getByText(/Ya hay una cuenta con este correo/)).toBeVisible();
    await expect(page.locator('.bz-aviso').getByRole('link', { name: 'Inicia sesión' })).toHaveAttribute('href', /\/login/);
    await expect(page.getByRole('textbox', { name: 'Dígito 1 de 6' })).toHaveCount(0);
  });
});

test.describe('su estudio', () => {
  test('sin nombre no se crea nada y se dice qué falta', async ({ page }) => {
    const red = await servidor(page);
    await hastaSuEstudio(page);
    await boton(page, 'Crear mi estudio').click();
    await expect(page.getByPlaceholder('Nombre del estudio')).toHaveAttribute('aria-invalid', 'true');
    await page.getByPlaceholder('Nombre del estudio').fill('Estudio Aurora');
    await boton(page, 'Crear mi estudio').click();
    await expect(page.getByLabel('Tu nombre')).toHaveAttribute('aria-invalid', 'true');
    expect(red.estudios).toHaveLength(0);
  });

  test('si falla al crearlo lo dice, y volver a pulsar lo crea UNA vez', async ({ page }) => {
    const red = await servidor(page, { crearFalla: 1 });
    await hastaSuEstudio(page);
    await crearSuEstudio(page);
    await expect(page.getByText(/No hemos podido crear tu estudio todavía/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByPlaceholder('Nombre del estudio')).toHaveValue('Estudio Aurora');
    await boton(page, 'Crear mi estudio').click();
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 20_000 });
    expect(red.estudios).toHaveLength(1);
  });

  test('si no se puede guardar el final, lo dice y deja repetir', async ({ page }) => {
    const red = await servidor(page, { selloFalla: 1 });
    await hastaSuEstudio(page);
    await crearSuEstudio(page);
    await boton(page, 'Omitir').click({ timeout: 20_000 });
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
    await boton(page, 'Continuar').click();
    await expect(page.getByText(/No hemos podido guardarlo/)).toBeVisible({ timeout: 20_000 });
    expect(red.pasos).not.toContain('config_completada');
    await boton(page, 'Continuar').click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  });
});

test.describe('la ayuda', () => {
  test('en cualquier pantalla se puede hablar con una persona, sin perder lo escrito', async ({ page }) => {
    await servidor(page);
    await page.goto('/crear-estudio');
    await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
    await page.getByLabel('Correo electrónico').fill('ana@example.com');
    await boton(page, '¿Necesitas ayuda?').click();
    const hoja = page.getByRole('dialog', { name: '¿Te echamos una mano?' });
    await expect(hoja.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', /wa\.me\/34603556580/);
    await page.keyboard.press('Escape');
    await expect(hoja).toBeHidden();
    await expect(page.getByLabel('Correo electrónico')).toHaveValue('ana@example.com');
  });
});

test.describe('con «reducir movimiento»', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('el alta avanza igual', async ({ page }) => {
    await servidor(page);
    await hastaSuEstudio(page);
    await expect(page.getByPlaceholder('Nombre del estudio')).toBeVisible();
  });
});


// ── El registro por dentro ──────────────────────────────────────────────────

/** Retiene el JavaScript: hasta soltarlo, lo que hay es el HTML del servidor (un móvil lento). */
async function retenerJs(page: Page) {
  let soltar = () => {};
  const puerta = new Promise<void>((ok) => { soltar = ok; });
  await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, async (r) => { await puerta; await r.continue(); });
  return () => soltar();
}

test.describe('con el móvil lento, antes de que la página responda', () => {
  test('lo escrito no se borra, e Intro no recarga', async ({ page }) => {
    await servidor(page);
    const soltar = await retenerJs(page);
    await page.goto('/crear-estudio?desde=hero', { waitUntil: 'commit' });
    const correo = page.getByLabel('Correo electrónico');
    await correo.fill('ana@example.com');
    await expect(boton(page, 'Continuar con el correo')).toBeDisabled();
    // Una recarga se llevaría esta marca.
    await page.evaluate(() => { (window as unknown as { sinRecarga?: boolean }).sinRecarga = true; });
    await correo.press('Enter');
    soltar();
    await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
    await expect(correo).toHaveValue('ana@example.com');
    expect(await page.evaluate(() => (window as unknown as { sinRecarga?: boolean }).sinRecarga)).toBe(true);
    // React la tiene de verdad: deja pasar a la contraseña.
    await boton(page, 'Continuar con el correo').click();
    await expect(page.getByLabel('Crea una contraseña')).toBeFocused();
  });

  test('si el JavaScript no llega nunca, lo dice y deja recargar sin perder de dónde vino', async ({ page }) => {
    test.setTimeout(60_000);
    await page.route(/\/_next\/static\/.*\.js(\?.*)?$/, (r) => r.abort('failed'));
    await page.goto('/crear-estudio?desde=hero');
    const recargar = page.getByRole('link', { name: 'recárgala' });
    await expect(recargar).toBeVisible({ timeout: 25_000 });
    const recarga = page.waitForRequest((r) => r.isNavigationRequest() && r.url().includes('desde=hero'));
    await recargar.click();
    await recarga;
  });
});

test.describe('lo que escribe', () => {
  test('un correo mal escrito se dice sin enviar nada, y «¿Querías decir…?» solo lo cambia si se pide', async ({ page }) => {
    const red = await servidor(page);
    await page.goto('/crear-estudio');
    const seguir = boton(page, 'Continuar con el correo');
    await expect(seguir).toBeEnabled({ timeout: 60_000 });
    const correo = page.getByLabel('Correo electrónico');
    await correo.fill('ana@');
    await seguir.click();
    await expect(correo).toHaveAttribute('aria-invalid', 'true');
    await expect(correo).toBeFocused();
    await correo.fill('ana@gmial.com');
    await correo.blur();
    const sugerencia = boton(page, 'ana@gmail.com');
    await expect(sugerencia).toBeVisible();
    await expect(correo).toHaveValue('ana@gmial.com');
    await sugerencia.click();
    await expect(correo).toHaveValue('ana@gmail.com');
    expect(red.altas).toHaveLength(0);
  });

  test('puede ver la contraseña, y las Condiciones y la Privacidad están a la vista', async ({ page }) => {
    await servidor(page);
    await page.goto('/crear-estudio');
    await expect(page.getByRole('link', { name: 'Condiciones' })).toHaveAttribute('href', '/terminos');
    await expect(page.getByRole('link', { name: 'Política de privacidad' })).toHaveAttribute('href', '/privacidad');
    await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', /\/login/);
    await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
    await page.getByLabel('Correo electrónico').fill('ana@example.com');
    await boton(page, 'Continuar con el correo').click();
    const clave = page.getByLabel('Crea una contraseña');
    await clave.fill('una-frase-larga');
    await expect(clave).toHaveAttribute('type', 'password');
    await boton(page, 'Ver la contraseña').click();
    await expect(clave).toHaveAttribute('type', 'text');
    await expect(clave).toHaveValue('una-frase-larga');
  });
});

test.describe('lo que contesta el servidor de cuentas', () => {
  test('la cuenta nace con el alta nueva, los textos aceptados y de dónde vino, sin datos de la persona', async ({ page }) => {
    const red = await servidor(page);
    await hastaElCodigo(page, 'ana@example.com', '/crear-estudio?desde=hero');
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    const data = red.altas[0].data as { pending_studio: Record<string, unknown> };
    // `alta_nueva` PLANA: la lee la plantilla del correo (supabase/templates/confirmation.html).
    expect(data).toMatchObject({ alta_nueva: true, pending_studio: { plan: 'BASE', llegada: 'hero' } });
    expect(data.pending_studio.condiciones_version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(data).not.toHaveProperty('nombre');
    // Sin sesión no hay cuenta a la que apuntar nada: ese tramo lo apunta el servidor.
    expect(red.progreso).toHaveLength(0);
  });

  const FALLOS = [
    ['contraseña filtrada (422)', { code: 422, error_code: 'weak_password', msg: 'Password is known to be weak and easy to guess, please choose a different one.', weak_password: { reasons: ['pwned'] } }, 422, /filtraciones de datos/],
    ['no sale el correo (500)', { code: 500, msg: 'Error sending confirmation email' }, 500, /No hemos podido (crear tu cuenta|mandarte el código)/],
    ['sin conexión', null, 0, /Revisa tu conexión/],
  ] as const;
  for (const [caso, cuerpo, estado, dice] of FALLOS) {
    test(`${caso}: lo dice en castellano, no promete ningún código y deja repetir`, async ({ page }) => {
      const red = await servidor(page, { alta: (r) => (cuerpo ? json(r, cuerpo, estado) : r.abort('failed')) });
      await hastaElCodigo(page);
      await expect.poll(() => red.altas.length).toBeGreaterThan(0);
      await expect(page.locator('.bz-aviso')).toContainText(dice);
      await expect(page.locator('.bz-aviso')).not.toContainText(/Error sending|known to be weak|Failed to fetch|\{\}|demasiado corta/);
      await expect(titulo(page, 'Revisa tu correo')).toHaveCount(0);
      await expect(page.getByLabel('Crea una contraseña')).toHaveValue('una-frase-larga');
      await expect(boton(page, 'Crear cuenta')).toBeEnabled();
    });
  }

  test('un doble clic crea una sola cuenta', async ({ page }) => {
    const red = await servidor(page, {
      alta: async (r) => { await new Promise((s) => setTimeout(s, 1_200)); return json(r, { user: { id: 'u1', email: 'ana@example.com', identities: [{ id: 'i1' }] }, session: null }); },
    });
    await page.goto('/crear-estudio');
    await expect(boton(page, 'Continuar con el correo')).toBeEnabled({ timeout: 60_000 });
    await page.getByLabel('Correo electrónico').fill('ana@example.com');
    await boton(page, 'Continuar con el correo').click();
    await page.getByLabel('Crea una contraseña').fill('una-frase-larga');
    await boton(page, 'Crear cuenta').dblclick();
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible({ timeout: 15_000 });
    expect(red.altas).toHaveLength(1);
  });

  test('la sesión caduca al comprobar el código: lo dice, deja repetir y no crea ningún estudio', async ({ page }) => {
    const red = await servidor(page);
    await hastaElCodigo(page);
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    await page.route('**/auth/v1/**', (r) => json(r, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400));
    await codigo(page);
    await expect(page.getByText(/Tu sesión ha caducado/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('textbox', { name: 'Dígito 1 de 6' })).toBeVisible();
    expect(red.estudios).toHaveLength(0);
  });
});

test.describe('los planes', () => {
  test('un doble clic en «Vamos allá» no contesta por la pantalla siguiente', async ({ page }) => {
    const red = await servidor(page);
    await hastaSuEstudio(page);
    await crearSuEstudio(page);
    await boton(page, 'Vamos allá').dblclick({ timeout: 20_000 });
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
    await page.waitForTimeout(1_200);
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
    expect(red.cambios.some((c) => 'bienvenida_vista_en' in c), 'el alta no se da por terminada sola').toBe(false);
  });

  test('por «Crear estudio» no se elige plan: nace en Founding Studio y se dice dónde se cambia', async ({ page }) => {
    const red = await servidor(page);
    await hastaSuEstudio(page);
    const [creacion] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/rest/v1/studios'),
      crearSuEstudio(page),
    ]);
    const origenStudio = new URL(creacion.url()).origin;
    const idStudio = creacion.postDataJSON().id;
    expect(idStudio).toEqual(expect.any(String));
    await expect(page.getByRole('heading', { name: 'Founding Studio' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.bz-tarjeta').getByRole('button')).toHaveCount(1);
    await expect(page.locator('html')).not.toHaveAttribute('data-vt-alta', /.+/);
    await boton(page, 'Vamos allá').click();
    await expect(page.locator('.bz[data-pantalla="ayuda"]').getByRole('heading', { name: '¿Cómo podemos ayudarte?', exact: true })).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-vt-alta', /.+/);
    const [sello] = await Promise.all([
      page.waitForRequest((r) => {
        const url = new URL(r.url());
        return r.method() === 'PATCH' && url.origin === origenStudio
          && url.pathname === '/rest/v1/studios' && url.searchParams.get('id') === `eq.${idStudio}`
          && typeof r.postDataJSON()?.bienvenida_vista_en === 'string';
      }),
      boton(page, 'Continuar').click(),
    ]);
    expect((await sello.response())?.status()).toBe(200);
    await expect(page.locator('.bz')).toHaveCount(0, { timeout: 60_000 });
    expect(page.url()).not.toContain('/suscripcion');
    expect(red.estudios[0]).toMatchObject({ plan: 'BASE' });
  });

  test('si en la web eligió el Plan Estudio, nace en Founding, se lo dice y al terminar va a confirmarlo', async ({ page }) => {
    const red = await servidor(page);
    await page.goto('/crear-estudio?plan=ESTUDIO&intervalo=anual');
    // Solo cuenta con el alta gratis (`FOUNDING_GRATIS`, en el servidor): con días de prueba no se elige plan al llegar.
    test.skip(await page.getByText(/días gratis\. Sin tarjeta/).isVisible(), 'el servidor no tiene FOUNDING_GRATIS=on');
    await hastaElCodigo(page, 'ana@example.com', '/crear-estudio?plan=ESTUDIO&intervalo=anual');
    await expect(titulo(page, 'Revisa tu correo')).toBeVisible();
    expect((red.altas[0].data as Record<string, unknown>).plan_elegido).toMatchObject({ plan: 'ESTUDIO', intervalo: 'anual' });
    await codigo(page);
    await expect(titulo(page, /Tu estudio/)).toBeVisible({ timeout: 15_000 });
    await crearSuEstudio(page);
    await expect(page.getByRole('heading', { name: 'Plan Estudio' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Todavía no se te cobra nada/)).toBeVisible();
    expect(red.estudios[0], 'no se cobra ni se activa nada en el alta').toMatchObject({ plan: 'BASE' });
    await boton(page, 'Vamos allá').click();
    await boton(page, 'Continuar').click();
    await expect(page).toHaveURL(/\/suscripcion\?elegir=ESTUDIO&intervalo=anual/, { timeout: 60_000 });
  });
});

for (const [ancho, alto] of [[1280, 720], [1024, 768], [820, 1180], [320, 568]] as const) {
  test(`a ${ancho}×${alto}, nada se sale a lo ancho y se llega a todos los botones`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await servidor(page);
    await hastaSuEstudio(page);
    await nadaSeSale(page);
    await crearSuEstudio(page);
    await expect(titulo(page, /está detrás de todo esto/)).toBeVisible({ timeout: 20_000 });
    await nadaSeSale(page);
    await boton(page, 'Vamos allá').click();
    await expect(titulo(page, '¿Cómo podemos ayudarte?')).toBeVisible();
    await nadaSeSale(page);
    await boton(page, 'Continuar').scrollIntoViewIfNeeded();
    await expect(boton(page, 'Continuar')).toBeInViewport();
  });
}
