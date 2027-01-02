import { test, expect } from '@playwright/test';
import { bundleEditorReal, cssEditorReal } from './editor-real-aislado';
let bundle: string, css: string;
test.beforeAll(async () => { bundle = await bundleEditorReal({ constructorCompleto: true }); css = await cssEditorReal(); });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { (window as any).__copiado = s; } } }));
  await page.route('http://editor.local/**', r => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/estudio/widget-pieza') return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'Ab3dE5gH9k', config: r.request().postDataJSON().config, actualizadoEn: '2026-12-28T10:00:00Z' }) });
    if (path.startsWith('/reservar/') || path.startsWith('/portal/')) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<div class="student-app">Sin clases este día</div><script>window.__borradores=[];addEventListener("message",e=>{if(e.data&&e.data.tipo==="tentare:contenido")window.__borradores.push(e.data.contenido)});parent.postMessage({tipo:"tentare:contenido-listo"},location.origin)</script>' });
    return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<style>'+css+'</style><div class="panel-app"><div id="root"></div></div><script>'+bundle+'</script>' });
  });
});
const abrirPliegue = async (page: import('@playwright/test').Page, titulo: string) => {
  const pliegue = page.locator('details').filter({ has: page.locator('summary').getByText(titulo, { exact: true }) }).first();
  if (!(await pliegue.evaluate(d => (d as HTMLDetailsElement).open))) await pliegue.locator('summary').first().click();
};
for (const variante of ['anterior', 'nueva']) test(`constructor ${variante} real conserva controles y copia dentro del editor`, async ({ page }) => {
  await page.goto(`http://editor.local/configuracion/editor-web?pagina=widgets&volver=web&variante=${variante}`);
  await expect(page.getByLabel('Página que editas')).toHaveValue('widgets');
  await expect(page.locator('#widgets')).toBeVisible();
  if (variante === 'nueva') {
    await page.getByRole('button', { name: 'Poner mi horario en mi web', exact: true }).click();
    // Una sola pantalla: el código se crea con un clic y después se copia.
    await page.getByRole('button', { name: 'Crear mi código', exact: true }).click();
  } else {
    await page.getByRole('navigation', { name: 'Pasos' }).or(page.getByRole('list', { name: 'Pasos' })).getByRole('button', { name: 'Ponlo en tu web', exact: true }).click();
  }
  const copiar = page.getByRole('button', { name: /^Copiar código$/ });
  await expect(copiar).toBeEnabled();
  await copiar.click();
  await expect.poll(() => page.evaluate(() => (window as any).__copiado ?? '')).toContain('Ab3dE5gH9k');
  await expect(page.getByTestId('editor-web')).toHaveCount(1);
  await page.getByLabel('Página que editas').selectOption('app');
  await page.getByLabel('Página que editas').selectOption('widgets');
  if (variante === 'nueva') await abrirPliegue(page, 'Ver el código y cómo pegarlo');
  await expect(page.locator('pre').filter({ hasText: 'Ab3dE5gH9k' }).first()).toBeVisible();
});

test('la publicación real confirma encima del editor y solo cambia el estilo de widgets', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets&variante=nueva');
  await page.getByRole('button', { name: 'Poner mi horario en mi web', exact: true }).click();
  await abrirPliegue(page, 'Cómo se ve');
  await page.getByRole('radiogroup', { name: 'Cómo se ven tus widgets' }).getByRole('radio', { name: /Un estilo solo para tu web/ }).click();
  await page.getByRole('radiogroup', { name: 'Estilo de tus widgets' }).getByRole('radio', { name: 'Arena', exact: true }).click();
  const guardar = page.getByTestId('editor-web').locator('header').getByRole('button', { name: 'Guardar', exact: true });
  await expect(guardar).toBeEnabled();
  await guardar.click();
  const dialogo = page.getByRole('dialog', { name: '¿Publicar este estilo en tu web?' });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(guardar).toBeDisabled();
  const resultado = await page.evaluate(() => ({ pedidos: (window as any).__estilos, tema: (window as any).__tema, envios: (window as any).__envios }));
  expect(resultado.pedidos).toHaveLength(1);
  expect(resultado.pedidos[0]).toMatchObject({ motivo: 'aplicar', estilo: { estilo: 'arena' }, esperado: { estilo: 'bosque' } });
  expect(resultado.tema.primary).toBe('#FF0048');
  expect(resultado.tema.logoUrl).toBe('/logo-del-estudio.svg');
  expect(resultado.envios).toEqual([]);
  expect(await page.getByTestId('editor-web').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('contenido móvil real: preview inline, deshacer y confirmación sin escritura al cancelar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('http://editor.local/configuracion/editor-web?pagina=app&seccion=inicio');
  const contenido = page.getByTestId('contenido-de-tu-app-v2');
  // La vista es la app de verdad, en el centro: no se dibuja otro móvil.
  await expect(page.locator('iframe[title="Vista previa de la app de tus clientes"]')).toBeVisible();
  await expect(page.getByTestId('vista-app-movil')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ver cómo queda en su app' })).toHaveCount(0);
  await contenido.getByRole('button', { name: 'Mensaje destacado', exact: true }).click();
  await expect(contenido.getByLabel('Mensaje destacado')).toHaveValue('Bienvenidas');
  await contenido.getByRole('button', { name: 'Pasar a mensaje destacado' }).click();
  await expect(contenido.getByLabel('Mensaje destacado')).toHaveValue('Cerramos el lunes');
  // Sin guardar, la app del marco ya lo tiene.
  const enLaApp = async () => page.frames().find((f) => f.url().includes('/portal/'))?.evaluate(() => (window as any).__borradores.at(-1)?.mensaje);
  await expect.poll(enLaApp).toBe('Cerramos el lunes');
  await contenido.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await expect(contenido.getByLabel('Mensaje destacado')).toHaveValue('Bienvenidas');
  await expect.poll(enLaApp).toBe('Bienvenidas');
  expect(await page.evaluate(() => (window as any).__mensajes)).toEqual([]);
  await contenido.getByRole('button', { name: 'Quitar el mensaje' }).click();
  const dialogo = page.getByRole('dialog').filter({ hasText: '¿Quitar el mensaje?' });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('button', { name: 'Volver', exact: true }).click();
  await expect(dialogo).toBeHidden();
  expect(await page.evaluate(() => (window as any).__mensajes)).toEqual([]);
  await contenido.getByRole('button', { name: 'Quitar el mensaje' }).click();
  await dialogo.getByRole('button', { name: 'Quitar el mensaje', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__mensajes)).toEqual([null]);
  await expect(contenido.getByLabel('Mensaje destacado')).toHaveValue('');
  expect(await page.getByTestId('editor-web').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

for (const panel of ['anterior', 'nuevo']) test(`scroll del preview real bajo la cabecera (${panel})`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto(`http://editor.local/configuracion/editor-web?pagina=widgets&variante=anterior&panel=${panel}`);
  const titulo = page.getByRole('heading', { name: 'Así lo verá tu cliente' });
  await expect(titulo).toBeVisible();
  const marco = page.locator('[data-vista-previa]');
  await expect.poll(async () => {
    const frame = page.frames().find(f => f.url().includes('/reservar/estudio'));
    await frame?.evaluate(() => window.parent.postMessage({ tentareSlug: 'estudio', tentareEmbedAltura: 3000 }, location.origin));
    return marco.evaluate(el => el.scrollHeight);
  }).toBeGreaterThan(1500);
  const scroll = page.getByTestId('editor-web').locator('main > div');
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(300);
  const cabecera = await page.getByTestId('editor-web').locator('header').boundingBox();
  const posicion = await titulo.evaluate(el => {
    let p: Element | null = el;
    while (p && getComputedStyle(p).position !== 'sticky') p = p.parentElement;
    const r = el.getBoundingClientRect();
    const encima = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
    return { top: p?.getBoundingClientRect().top, visible: !!encima && (el === encima || el.contains(encima)) };
  });
  expect(posicion.top).toBeGreaterThanOrEqual(cabecera!.y + cabecera!.height);
  expect(posicion.visible).toBe(true);
});

test('la página oculta se avisa; visible o lectura fallida no inventan un cierre', async ({ page }) => {
  for (const oculta of ['si', 'no', 'error']) {
    await page.goto(`http://editor.local/configuracion/editor-web?pagina=widgets&variante=anterior&oculta=${oculta}`);
    await expect(page.getByRole('heading', { name: 'Así lo verá tu cliente' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__lecturasOculta)).toBeGreaterThan(0);
    const aviso = page.getByTestId('aviso-pagina-oculta');
    if (oculta === 'si') {
      await expect(aviso).toContainText('Tu página está oculta');
      await expect(aviso).toContainText('Estamos preparando esta página');
      await expect(aviso.getByRole('link', { name: 'Cambiarlo' })).toHaveAttribute('href', /pagina-publica/);
    } else await expect(aviso).toHaveCount(0);
  }
});

test('entrar y salir del editor conserva el destino web y devuelve el foco a su fila', async ({ page }) => {
  for (const modo of ['widgets', 'app']) {
    await page.goto(`http://editor.local/configuracion/editor-web?pagina=${modo}&volver=web&seccion=inicio`);
    const selector = page.getByLabel('Página que editas');
    await expect(selector).toHaveValue(modo);
    await expect(page.getByRole('navigation', { name: 'Qué editas' }).getByRole('button', { name: modo === 'widgets' ? 'Widget' : 'Aplicación', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Salir del editor' }).click();
    await expect(page).toHaveURL('http://editor.local/configuracion?tab=web');
    await expect(page.locator(modo === 'widgets' ? '#fila-herramienta-widgets' : '#fila-herramienta-contenido-de-tu-app')).toBeFocused();
  }
});

test('la UI completa retira la confirmación y bloquea publicar al perder el rol', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets&variante=nueva');
  await page.getByRole('button', { name: 'Poner mi horario en mi web', exact: true }).click();
  await abrirPliegue(page, 'Cómo se ve');
  await page.getByRole('radiogroup', { name: 'Cómo se ven tus widgets' }).getByRole('radio', { name: /Un estilo solo para tu web/ }).click();
  await page.getByRole('radiogroup', { name: 'Estilo de tus widgets' }).getByRole('radio', { name: 'Arena', exact: true }).click();
  const guardar = page.getByTestId('editor-web').locator('header').getByRole('button', { name: 'Guardar', exact: true });
  await guardar.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => { (window as any).__rol = 'MANAGER'; dispatchEvent(new Event('estudio-cambiado')); });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(guardar).toBeDisabled();
  await expect(page.getByRole('option', { name: 'Página de reservas' })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__envios)).toEqual([]);
});

const pasosAnteriores = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Pasos' }).or(page.getByRole('list', { name: 'Pasos' }));
const guardarComun = (page: import('@playwright/test').Page) => page.getByTestId('editor-web').locator('header').getByRole('button', { name: /^(Guardar|Guardando…)$/ });
async function abrirPiezaPendiente(page: import('@playwright/test').Page, fuera = false) {
  await page.goto(`http://editor.local/configuracion/editor-web?pagina=widgets&variante=anterior&copiada=si${fuera ? '&fueraEditor=si' : ''}`);
  await page.getByRole('button', { name: 'Cambiar Horario y reservas', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true })).toBeVisible();
}

test('Widgets anterior: Guardar es la única vía, doble clic no duplica y rechazo conserva pieza y permisos', async ({ page }) => {
  const pedidos: Record<string, unknown>[] = [];
  let rechazar = true;
  await page.route('http://editor.local/api/estudio/widget-pieza', r => {
    const pedido = r.request().postDataJSON(); pedidos.push(pedido);
    return r.fulfill({ status: rechazar ? 500 : 200, contentType: 'application/json', body: JSON.stringify(rechazar ? { error: 'Publicación rechazada.' } : { id: 'Ab3dE5gH9k', config: pedido.config, actualizadoEn: '2026-12-28T10:00:00Z' }) });
  });
  await abrirPiezaPendiente(page);
  await pasosAnteriores(page).getByRole('button', { name: 'Cómo se ve', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Aplicar en mi web', exact: true, includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true })).toContainText('Usa Guardar');
  const guardar = guardarComun(page);
  await guardar.evaluate(b => { (b as HTMLButtonElement).click(); (b as HTMLButtonElement).click(); });
  await expect(page.getByRole('alert')).toContainText('Publicación rechazada.');
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ widget: 'horario', config: { soloHorario: true }, esperado: '2026-12-28T09:00:00Z' });
  await expect(guardar).toBeEnabled();
  await expect(page.locator('[data-modo-editor=widgets]')).toHaveAttribute('data-cambios-pendientes', 'true');
  await page.evaluate(() => { (window as any).__rol = 'MANAGER'; dispatchEvent(new Event('estudio-cambiado')); });
  await expect(guardar).toBeDisabled();
  await pasosAnteriores(page).getByRole('button', { name: 'Ponlo en tu web', exact: true }).click();
  await page.getByRole('button', { name: /^Copiar.*código/ }).first().click();
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true })).toBeVisible();
  expect(pedidos).toHaveLength(1);
  await page.evaluate(() => { (window as any).__rol = 'PROPIETARIO'; dispatchEvent(new Event('estudio-cambiado')); });
  await expect(guardar).toBeEnabled();
  rechazar = false;
  await guardar.evaluate(b => { (b as HTMLButtonElement).click(); (b as HTMLButtonElement).click(); });
  await expect(guardar).toBeDisabled();
  await expect(page.locator('[data-modo-editor=widgets]')).toHaveAttribute('data-cambios-pendientes', 'false');
  expect(pedidos).toHaveLength(2);
  expect(pedidos[1]).toEqual(pedidos[0]);
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
});

test('copiar la pieza anterior comparte cerrojo con Guardar y no publica el estilo pendiente', async ({ page }) => {
  const pedidos: Record<string, unknown>[] = [];
  let soltar!: () => void;
  const retenida = new Promise<void>(r => { soltar = r; });
  await page.route('http://editor.local/api/estudio/widget-pieza', async r => {
    const pedido = r.request().postDataJSON(); pedidos.push(pedido);
    await retenida;
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'Ab3dE5gH9k', config: pedido.config, actualizadoEn: '2026-12-28T10:00:00Z' }) });
  });
  await abrirPiezaPendiente(page);
  await pasosAnteriores(page).getByRole('button', { name: 'Cómo se ve', exact: true }).click();
  await page.getByRole('radiogroup', { name: 'Estilo de tus widgets' }).getByRole('radio', { name: 'Arena', exact: true }).click();
  await pasosAnteriores(page).getByRole('button', { name: 'Ponlo en tu web', exact: true }).click();
  const copiar = page.getByRole('button', { name: /^Copiar.*código/ }).first();
  await copiar.evaluate(b => { (b as HTMLButtonElement).click(); (b as HTMLButtonElement).click(); });
  await expect.poll(() => pedidos.length).toBe(1);
  await expect(guardarComun(page)).toBeDisabled();
  await guardarComun(page).evaluate(b => (b as HTMLButtonElement).click());
  expect(pedidos).toHaveLength(1);
  expect(pedidos[0]).toMatchObject({ widget: 'horario', config: { soloHorario: true }, esperado: '2026-12-28T09:00:00Z' });
  expect(await page.evaluate(() => (window as any).__copiado)).toContain('Ab3dE5gH9k');
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
  soltar();
  await expect(guardarComun(page)).toBeEnabled(); // Queda solo el estilo pendiente.
  await expect(page.getByRole('region', { name: 'Publicar en tu web', exact: true })).toContainText('el estilo');
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true })).toHaveCount(0);
  expect(pedidos).toHaveLength(1);
});

test('constructor fuera del editor conserva sus acciones legacy y el contrato de copiar', async ({ page }) => {
  const pedidos: Record<string, unknown>[] = [];
  await page.route('http://editor.local/api/estudio/widget-pieza', r => {
    const pedido = r.request().postDataJSON(); pedidos.push(pedido);
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'Ab3dE5gH9k', config: pedido.config, actualizadoEn: '2026-12-28T10:00:00Z' }) });
  });
  await abrirPiezaPendiente(page, true);
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true }).getByRole('button', { name: 'Aplicar en mi web' })).toBeVisible();
  await pasosAnteriores(page).getByRole('button', { name: 'Cómo se ve', exact: true }).click();
  await page.getByRole('radiogroup', { name: 'Estilo de tus widgets' }).getByRole('radio', { name: 'Arena', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Aplicar en mi web', exact: true })).toHaveCount(2);
  await pasosAnteriores(page).getByRole('button', { name: 'Ponlo en tu web', exact: true }).click();
  await page.getByRole('button', { name: /^Copiar.*código/ }).first().click();
  await expect.poll(() => pedidos.length).toBe(1);
  await expect(page.getByRole('region', { name: 'Cambios sin aplicar', exact: true })).toHaveCount(0);
  expect(pedidos[0]).toMatchObject({ widget: 'horario', config: { soloHorario: true } });
  expect(await page.evaluate(() => (window as any).__estilos)).toEqual([]);
});

test('el retorno diferido cancela el foco cuando se navega fuera de Configuración', async ({ page }) => {
  await page.goto('http://editor.local/configuracion/editor-web?pagina=widgets&volver=web');
  await expect(page.getByLabel('Página que editas')).toBeVisible();
  await page.evaluate(() => { (window as any).__retrasarRetorno = true; });
  await page.getByRole('button', { name: 'Salir del editor' }).click();
  await expect(page.getByText('Cargando sección', { exact: true })).toBeVisible();
  await page.evaluate(() => history.pushState({}, '', '/otra-pantalla'));
  await expect(page.locator('#fuera-del-editor')).toBeFocused();
  await page.waitForTimeout(200); // Supera varios ticks del retorno diferido de 50 ms.
  await expect(page.locator('#fuera-del-editor')).toBeFocused();
  await expect(page.locator('#fila-herramienta-widgets')).not.toBeFocused();
});
