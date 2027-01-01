import { test, expect, type Page } from '@playwright/test';
import { cabeDeLado, json, montar, UA_IPHONE, type Rol } from './manager-sembrado';

// La Configuración corta y las Membresías de Tentare Manager:
//
//   1. Cada rol ve lo suyo: los datos y el QR, la propietaria; el horario, las salas y cerrar unos días, también la gerencia.
//   2. Guardan lo que se ha tocado y nada más; si la base no lo ha guardado, se dice y no se da por hecho.
//   3. Cerrar el centro avisa de lo que pasa, pregunta y se puede quitar.
//   4. Las tarifas las ve todo el equipo; ponerlas a la venta, quien mueve dinero.
//   5. Lo que aquí no está lo sigue teniendo el panel en su dirección, y ningún formulario se sale de lado.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 180_000 });

const estudio = (page: Page) => page.getByRole('region', { name: 'Tu estudio' });
const abrirConfiguracion = async (page: Page) => {
  await page.goto('/configuracion');
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeVisible({ timeout: 60_000 });
};

const FILAS: Record<Exclude<Rol, 'INSTRUCTOR'>, string[]> = {
  PROPIETARIO: ['Datos del estudio', 'Horario', 'Salas', 'Cerrar el centro', 'Control de acceso con QR', 'Modo kiosco'],
  MANAGER: ['Horario', 'Salas', 'Cerrar el centro'],
  RECEPCION: [],
};
for (const [rol, filas] of Object.entries(FILAS) as Array<[Exclude<Rol, 'INSTRUCTOR'>, string[]]>) {
  test(`${rol}: su Configuración, y sus formularios caben a 320`, async ({ page }) => {
    const { registro } = await montar(page, { rol });
    await abrirConfiguracion(page);
    await expect(page).toHaveURL(/\/configuracion$/);
    await expect(estudio(page).getByRole('listitem')).toHaveText(filas);
    await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
    for (const texto of filas.filter((f) => !/QR|kiosco/.test(f))) {
      await estudio(page).getByRole('button', { name: texto }).tap();
      const hoja = page.getByRole('dialog', { name: texto });
      // Salas abre su lista: el formulario es el de la sala que se toca.
      if (texto === 'Salas') await hoja.getByRole('list', { name: 'Salas' }).getByRole('button').first().tap();
      await expect(hoja.locator('form')).toBeVisible();
      if (texto === 'Salas') {
        await expect(hoja.getByLabel('Nombre')).not.toHaveValue('');
        await expect(hoja.getByLabel('Plazas')).toHaveValue(/^[1-9]\d*$/);
      }
      for (const ancho of [768, 390, 320]) {
        await page.setViewportSize({ width: ancho, height: 844 });
        await cabeDeLado(page, `${texto} a ${ancho}`);
        const [titulo, boton] = await Promise.all(['.gm-hoja-titulo', '.gm-hoja-barra-accion'].map((q) => hoja.locator(q).first().boundingBox()));
        expect(titulo!.x + titulo!.width, `${texto} a ${ancho}: el botón no tapa el título`).toBeLessThanOrEqual(boton!.x);
      }
      await hoja.getByRole('button', { name: /^(Cancelar|Cerrar)$/ }).tap();
      await expect(hoja).toBeHidden();
    }
    expect(registro.delEstudio).toEqual([]);
    expect(registro.sinSembrar).toEqual([]);
  });
}

test('datos del estudio: se guarda solo lo tocado; con cero filas no se dice que está guardado', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await abrirConfiguracion(page);
  await estudio(page).getByRole('button', { name: 'Datos del estudio' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Datos del estudio' });
  await expect(hoja.getByLabel('Teléfono')).toHaveValue('910000000');
  const guardar = hoja.getByRole('button', { name: 'Guardar' });
  // Sin tocar nada, guardar es cerrar: no se escribe ni se dice que se ha guardado.
  await guardar.tap();
  await expect(hoja).toBeHidden();
  await expect(page.getByText('Datos guardados')).toHaveCount(0);
  expect(registro.delEstudio).toEqual([]);

  await estudio(page).getByRole('button', { name: 'Datos del estudio' }).tap();
  await hoja.getByLabel('Teléfono').fill('911111111');
  await page.route('**/rest/v1/studios**', (r) => (r.request().method() === 'PATCH' ? json(r, []) : r.fallback()), { times: 1 });
  await guardar.tap();
  await expect(hoja.getByRole('alert')).toBeVisible();
  await expect(page.getByText('Datos guardados')).toHaveCount(0);

  await guardar.tap();
  await expect(page.getByText('Datos guardados')).toBeVisible();
  await expect(hoja).toBeHidden();
  expect(registro.delEstudio).toEqual([{ que: 'studios', cuerpo: { telefono: '911111111' } }]);
  // Vuelve a leer: enseña lo guardado, no lo de antes.
  await estudio(page).getByRole('button', { name: 'Datos del estudio' }).tap();
  await expect(hoja.getByLabel('Teléfono')).toHaveValue('911111111');
});

test('horario: un día se cierra y otro cambia de hora; un día sin hora no se puede guardar', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'MANAGER' });
  await abrirConfiguracion(page);
  await estudio(page).getByRole('button', { name: 'Horario' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Horario' });
  await expect(hoja.getByRole('listitem')).toHaveCount(7);
  await hoja.getByRole('switch', { name: 'Abierto el sábado' }).tap();
  await hoja.getByLabel('Lunes: abre a las').fill('');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(hoja.getByRole('alert')).toBeVisible();
  expect(registro.delEstudio).toEqual([]);
  await hoja.getByLabel('Lunes: abre a las').fill('07:00');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByText('Horario guardado')).toBeVisible();
  const [{ que, cuerpo }] = registro.delEstudio as Array<{ que: string; cuerpo: Array<Record<string, unknown>> }>;
  expect(que).toBe('studio_horario');
  expect(cuerpo).toHaveLength(7);
  expect(cuerpo.find((d) => d.dia_semana === 6)).toMatchObject({ abierto: false });
  expect(cuerpo.find((d) => d.dia_semana === 1)).toMatchObject({ abierto: true, hora_apertura: '07:00:00', hora_cierre: '21:00:00' });
});

test('cerrar el centro: dice qué pasa, pregunta, lo hace una vez, y se puede quitar', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await abrirConfiguracion(page);
  await estudio(page).getByRole('button', { name: 'Cerrar el centro' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Cerrar el centro', exact: true });
  await hoja.getByLabel('Primer día').fill('2099-08-10');
  await hoja.getByLabel('Último día').fill('2099-08-11');
  await expect(hoja.getByText(/^Del /)).toBeVisible();
  await hoja.getByRole('button', { name: 'Cerrar esos días', exact: true }).tap();
  const pregunta = page.getByRole('dialog', { name: /¿Cerrar el centro del/ });
  await pregunta.getByRole('button', { name: 'Cancelar' }).tap();
  expect(registro.delEstudio).toEqual([]);

  await hoja.getByRole('button', { name: 'Cerrar esos días', exact: true }).tap();
  await pregunta.getByRole('button', { name: 'Sí, cerrar esos días' }).tap();
  await expect(hoja.getByRole('status')).toBeVisible();
  const cierres = hoja.getByRole('list', { name: 'Cierres que vienen' });
  await expect(cierres.getByRole('listitem')).toHaveCount(1);
  expect(registro.delEstudio).toEqual([{ que: 'cierres:POST', cuerpo: { desde: '2099-08-10', hasta: '2099-08-11', motivo: '', studioId: 'studio-centro' } }]);

  await cierres.getByRole('button', { name: /^Quitar/ }).tap();
  await page.locator('dialog[open]').last().getByRole('button', { name: /^(Quitar|Sí)/ }).last().tap();
  await expect(cierres).toHaveCount(0);
  expect(registro.delEstudio.at(-1)).toEqual({ que: 'cierres:DELETE', cuerpo: { id: 'ci-1', desde: '2099-08-10', hasta: '2099-08-11' } });
});

for (const [rol, vende] of [['PROPIETARIO', true], ['RECEPCION', true], ['MANAGER', false]] as const) {
  test(`Membresías (${rol}): qué se vende y a cuánto${vende ? ', y poner una a la venta y quitarla' : ', sin tocarlo'}`, async ({ page }) => {
    const { registro } = await montar(page, { rol });
    await page.goto('/productos');
    const filas = page.getByTestId('membresia-manager');
    await expect(filas).toHaveCount(4, { timeout: 60_000 });
    await expect(page).toHaveURL(/\/productos$/);
    await expect(filas.first()).toContainText('Cuota 2 días');
    await expect(filas.first()).toContainText('79 € / mes');
    await cabeDeLado(page, 'membresías');

    await page.getByRole('button', { name: 'Bonos', exact: true }).tap();
    await expect(filas).toHaveCount(2);
    const verano = filas.filter({ hasText: 'Bono de verano' });
    await expect(verano).toContainText('No a la venta');
    await verano.tap();
    const hoja = page.getByRole('dialog', { name: 'Bono de verano' });
    await expect(hoja).toContainText('Nadie la tiene');
    // Lo que hay que saber antes de venderla.
    await expect(hoja).toContainText('Mat · Reformer');
    await expect(hoja).toContainText('31 ago 2099');
    const poner = hoja.getByRole('button', { name: 'Poner a la venta' });
    await expect(poner).toHaveCount(vende ? 1 : 0);
    if (vende) {
      await poner.tap();
      await expect(verano).not.toContainText('No a la venta');
      expect(registro.delEstudio).toEqual([{ que: 'planes_tarifa', cuerpo: { activo: true } }]);
      await verano.tap();
      await hoja.getByRole('button', { name: 'Quitar de la venta' }).tap();
      await expect(verano).toContainText('No a la venta');
      expect(registro.delEstudio.at(-1)).toEqual({ que: 'planes_tarifa', cuerpo: { activo: false } });
    } else expect(registro.delEstudio).toEqual([]);
    expect(registro.sinSembrar).toEqual([]);
  });
}

test('el instructor no entra en Membresías ni ve la configuración del estudio', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR' });
  await page.goto('/manager/membresias');
  await expect(page).toHaveURL(/\/(manager\/hoy|dashboard)$/, { timeout: 60_000 });
  await page.goto('/manager/ajustes');
  await expect(page.getByRole('heading', { name: 'Ajustes', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(estudio(page)).toHaveCount(0);
});

// «Atrás» (el gesto o el botón del navegador) con algo escrito y sin guardar.
// En el teléfono «Hoy» conserva la dirección del panel.
const HOY = /\/dashboard$/;
// El aviso se pone un instante después de escribir: un dedo no llega antes, el test sí.
const avisoPuesto = (page: Page) => page.waitForFunction(() => !!window.history.state?.editorConCambios);
const atrasDesdeHoy = async (page: Page, rol: Rol) => {
  const sembrado = await montar(page, { rol });
  await page.goto('/manager/hoy');
  await abrirConfiguracion(page);
  return sembrado;
};

test('atrás con cambios en el horario: pregunta, «Seguir editando» los conserva y «Salir sin guardar» cierra la hoja', async ({ page }) => {
  const { registro } = await atrasDesdeHoy(page, 'MANAGER');
  await estudio(page).getByRole('button', { name: 'Horario' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Horario' });
  const sabado = hoja.getByRole('switch', { name: 'Abierto el sábado' });
  const antes = await sabado.getAttribute('aria-checked');
  await sabado.tap();
  const pregunta = page.getByRole('dialog', { name: '¿Salir sin guardar?' });
  await avisoPuesto(page);
  await page.goBack();
  await pregunta.getByRole('button', { name: 'Seguir editando' }).tap();
  await expect(sabado).not.toHaveAttribute('aria-checked', antes!);
  // Vuelve a preguntar la segunda vez.
  await page.goBack();
  await pregunta.getByRole('button', { name: 'Salir sin guardar' }).tap();
  await expect(hoja).toBeHidden();
  await expect(page).toHaveURL(/\/configuracion$/);
  expect(registro.delEstudio).toEqual([]);
  // Sin nada pendiente, un solo «atrás» sale de Configuración.
  await page.goBack();
  await expect(page).toHaveURL(HOY);
});

test('datos del estudio: atrás pregunta, y después de guardar no hace falta atrás dos veces', async ({ page }) => {
  await atrasDesdeHoy(page, 'PROPIETARIO');
  await estudio(page).getByRole('button', { name: 'Datos del estudio' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Datos del estudio' });
  await expect(hoja.getByLabel('Teléfono')).toHaveValue('910000000');
  await hoja.getByLabel('Teléfono').fill('911111111');
  const pregunta = page.getByRole('dialog', { name: '¿Salir sin guardar?' });
  await avisoPuesto(page);
  await page.goBack();
  await pregunta.getByRole('button', { name: 'Seguir editando' }).tap();
  await expect(hoja.getByLabel('Teléfono')).toHaveValue('911111111');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByText('Datos guardados')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(HOY);
});

test('atrás sin haber tocado nada: se va como siempre', async ({ page }) => {
  await atrasDesdeHoy(page, 'MANAGER');
  await estudio(page).getByRole('button', { name: 'Horario' }).tap();
  await expect(page.getByRole('dialog', { name: 'Horario' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(HOY);
});

test('cerrar la hoja con cambios (✕, Escape o deslizando) pregunta una vez, y seguir conserva lo escrito', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await abrirConfiguracion(page);
  await estudio(page).getByRole('button', { name: 'Datos del estudio' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Datos del estudio' });
  const telefono = hoja.getByLabel('Teléfono');
  await expect(telefono).toHaveValue('910000000');
  await telefono.fill('911111111');
  const pregunta = page.getByRole('dialog', { name: '¿Salir sin guardar?' });
  const seguir = async () => {
    await expect(pregunta).toHaveCount(1);
    await pregunta.getByRole('button', { name: 'Seguir editando' }).tap();
    await expect(pregunta).toBeHidden();
    await expect(hoja).toBeVisible();
    await expect(telefono).toHaveValue('911111111');
  };
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await seguir();
  // Dos veces: la segunda, el navegador ya no deja frenar el cierre si no hubo un toque en medio.
  await page.keyboard.press('Escape');
  await seguir();
  const tirador = (await hoja.locator('.gm-tirador').boundingBox())!;
  const x = tirador.x + tirador.width / 2;
  await page.mouse.move(x, tirador.y + 2);
  await page.mouse.down();
  await page.mouse.move(x, tirador.y + 300, { steps: 8 });
  await page.mouse.up();
  await seguir();
  await hoja.getByRole('button', { name: 'Cancelar' }).tap();
  await pregunta.getByRole('button', { name: 'Salir sin guardar' }).tap();
  await expect(hoja).toBeHidden();
  await expect(pregunta).toBeHidden();
  expect(registro.delEstudio).toEqual([]);
});
