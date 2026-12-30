import { test, expect, type Page } from '@playwright/test';
import { montar, ir, EQUIPO, STUDIO_ID, STUDIO_ROW } from './panel-sembrado';
import { retratar } from './manager-sembrado';

// La ficha completa del cliente en el teléfono (piloto): la nueva en el estudio piloto, la de siempre en los demás (es
// la foto del «antes»). Las mismas funciones a mano; abrir y recorrerla no escribe nada. Datos inventados.

const CAPTURAS = 'test-results/capturas-rendimiento/manager-movil';

test.use({
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
});

async function abrir(page: Page, studioId: string, rol = 'PROPIETARIO', shellNuevo = true) {
  await montar(page);
  const escrituras: string[] = [];
  const json = (b: unknown) => ({ contentType: 'application/json', body: JSON.stringify(b) });
  await page.route('**/rest/v1/rpc/current_studio_id', (r) => r.fulfill(json(studioId)));
  await page.route('**/rest/v1/studios**', (r) => r.fulfill(json({ ...STUDIO_ROW, id: studioId })));
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => r.fulfill(json({ panelNuevo: true, shellNuevo, panelMovil: true })));
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/rest\/v1\/(socios|reservas|suscripciones|recibos|notas)/.test(r.url())) escrituras.push(`${r.method()} ${r.url()}`);
  });
  await page.route('**/rest/v1/instructores**', (r) => r.fulfill(json(EQUIPO.map((e) => (e.id === 'ins-cloe' ? { ...e, rol } : e)))));
  // El simulador contesta `{}` a lo que no conoce; la sección Documentos espera sus listas, como las da la ruta real.
  await page.route((u) => u.pathname === '/api/documentos-socio', (r) => r.fulfill(json({ documentos: [] })));
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos', (r) => r.fulfill(json({ acuerdos: [] })));
  await ir(page, 'clientas/soc-1?completo=1');
  await expect(page.getByRole('heading', { name: /María García Fernández/ }).first()).toBeVisible({ timeout: 60_000 });
  return escrituras;
}

async function fotos(page: Page, nombre: string) {
  for (const ancho of [390, 320]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await retratar(page, `${CAPTURAS}/${nombre}-${ancho}.png`);
  }
}

test('estudio piloto: la ficha nueva, con todo a mano, a 390 y 320', async ({ page }) => {
  const escrituras = await abrir(page, 'studio-1');
  const ficha = page.getByTestId('ficha-movil');
  await expect(ficha).toBeVisible();
  await fotos(page, 'despues-ficha');

  for (const b of await page.getByTestId('acciones-ficha-movil').locator('a, button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('link', { name: 'WhatsApp', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Gestionar bono o cuota' })).toHaveAttribute('href', '/clientas/soc-1?vista=bonos');

  // Lo que antes estaba en «Más acciones»: sigue, agrupado en una hoja.
  await page.getByRole('button', { name: 'Más acciones' }).tap();
  const hoja = page.getByRole('menu', { name: /María García/ });
  for (const texto of ['Apuntar un contacto', 'Editar sus datos', 'Enviarle el acceso a la app', 'Verificación en dos pasos', 'Anotar un cobro', 'Cambiar su foto', 'Dar de baja']) {
    await expect(hoja.getByRole('menuitem', { name: texto })).toBeVisible();
  }
  await retratar(page, `${CAPTURAS}/despues-hoja-320.png`);
  await page.keyboard.press('Escape');
  await expect(hoja).toHaveCount(0);

  // Las secciones de siempre, cada una con su vuelta.
  const secciones = page.getByRole('navigation', { name: 'Secciones de la ficha' });
  for (const nombre of ['Historial y notas', 'Reservas y asistencia', 'Pagos', 'Salud', 'Documentos', 'Datos y permisos']) {
    await secciones.getByRole('button', { name: nombre }).tap();
    await expect(page.getByRole('heading', { level: 1, name: nombre })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await retratar(page, `${CAPTURAS}/despues-${nombre.split(' ')[0].toLowerCase()}-320.png`);
    await page.getByRole('button', { name: 'Atrás' }).tap();
  }

  await page.getByText('Contacto, etiquetas y notas').tap();
  await expect(page.getByRole('button', { name: 'Añadir etiqueta' })).toBeVisible();
  expect(escrituras).toEqual([]);
});

test('estudio piloto: volver y «Más acciones» van en la misma línea', async ({ page }) => {
  await abrir(page, 'studio-1');
  const cabecera = page.locator('header').filter({ has: page.getByRole('button', { name: 'Atrás' }) });
  await expect(cabecera.getByRole('button', { name: 'Más acciones' })).toBeVisible();
  expect((await cabecera.boundingBox())!.height).toBeLessThanOrEqual(72);
});

test('estudio piloto sin el marco nuevo (SHELL_NUEVO apagado): la ficha de siempre, entera y con sus acciones', async ({ page }) => {
  await abrir(page, 'studio-1', 'PROPIETARIO', false);
  await expect(page.locator('[data-panel-movil]')).toHaveCount(0);
  await expect(page.getByTestId('ficha-movil')).toHaveCount(0);
  await expect(page.getByTestId('ficha-cliente')).toBeVisible();
  await page.getByRole('button', { name: 'Más acciones' }).first().tap();
  for (const texto of ['Editar sus datos', 'Anotar un cobro', 'Dar de baja']) await expect(page.getByText(texto, { exact: true }).first()).toBeVisible();
  await fotos(page, 'piloto-sin-shell-ficha');
});

// Por dentro, con la maqueta aprobada: lo que se hacía con botones sueltos vive en «…». Nada se ha quedado por el camino.
test('estudio piloto: dentro de cada sección siguen todas sus acciones', async ({ page }) => {
  const suya = { studio_id: 'studio-1', socio_id: 'soc-1' };
  const tabla = (nombre: string, filas: unknown[]) => page.route((u) => u.pathname === `/rest/v1/${nombre}`, (r) => (r.request().method() === 'GET'
    ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(filas) }) : r.fallback()));
  const escrituras = await abrir(page, 'studio-1');
  await tabla('plazas_fijas', [{ id: 'pf-1', ...suya, dia_semana: 2, hora_inicio: '18:00:00', sala_id: 'sala-1', tipo_clase_id: 'tc-reformer', spot_id: null, vigencia_desde: '2026-01-01', vigencia_hasta: null, estado: 'ACTIVA' }]);
  await tabla('recuperaciones', [{ id: 're-1', ...suya, motivo: 'Avisó', caduca_el: '2099-01-01', estado: 'DISPONIBLE', creada_en: '2026-01-01T10:00:00Z' }]);
  await tabla('mandatos_sepa', [{ id: 'ma-1', ...suya, iban_ultimos4: '1332', ref_mandato: 'MND-001', fecha_firma: '2026-01-02', estado: 'VIGENTE' }]);
  await tabla('condiciones_salud', [{ id: 'co-1', ...suya, categoria: 'LESION', etiqueta: 'Molestia lumbar', zona: 'COLUMNA', restricciones: [], severidad: 'ALTA', estado: 'ACTIVA', inicio: '2026-01-02', fin: null, revisar_en: null, notas: null }]);
  await tabla('notas_internas', [{ id: 'n-1', ...suya, texto: 'Prefiere la primera fila.', tipo: 'NOTA', creado_en: '2026-01-02T10:00:00Z', autor_uid: EQUIPO[0].auth_user_id, visibilidad: 'EQUIPO', fijada: false }]);
  await page.route((u) => u.pathname === '/api/documentos-socio', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ documentos: [{ id: 'd-1', titulo: 'Contrato', categoria: 'CONTRATO', creado_en: '2026-01-02T10:00:00Z', caduca_en: null }] }) }));

  const casos: [string, string, string[], string[]][] = [
    ['reservas', 'Acciones: Martes · 18:00', ['Cambiar de clase, sitio o fechas', 'Pausar unas fechas', 'Quitar la clase fija'], ['Añadir clase fija', 'Dar recuperación']],
    ['reservas', 'Acciones: Disponible · caduca 01/01/2099', ['Anular recuperación'], []],
    ['pagos', 'Acciones: Mandato SEPA', ['Editar', 'Quitar'], ['Nuevo cobro']],
    ['salud', 'Acciones: Molestia lumbar', ['Dar de alta', 'Editar', 'Eliminar'], ['Añadir condición', 'Adaptar ejercicios con IA', 'Generar nota IA']],
    ['documentos', 'Acciones: Contrato', ['Ver documento', 'Borrar documento'], ['Subir documento']],
    ['datos', '', [], ['Registrar consentimiento', 'Descargar sus datos']],
  ];
  for (const [pestana, boton, acciones, alaVista] of casos) {
    await ir(page, `clientas/soc-1?pestana=${pestana}`);
    for (const n of alaVista) await expect(page.getByRole('button', { name: n, exact: true })).toBeVisible({ timeout: 60_000 });
    if (!boton) continue;
    await page.getByRole('button', { name: boton }).tap();
    const hoja = page.getByRole('dialog');
    for (const n of acciones) await expect(hoja.getByRole('menuitem', { name: new RegExp(`^${n}`) })).toBeVisible();
  }
  await ir(page, 'clientas/soc-1?pestana=historia');
  await expect(page.getByRole('textbox', { name: 'Añadir nota interna' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Registrar contacto' })).toBeVisible();
  await page.getByRole('button', { name: /Notas del equipo/ }).tap();
  await page.getByRole('button', { name: 'Acciones: Nota' }).tap();
  for (const n of ['Editar', 'Fijar arriba', 'Hacerla privada', 'Borrar']) await expect(page.getByRole('menuitem', { name: n, exact: true })).toBeVisible();
  expect(escrituras).toEqual([]);
});

// La ficha nueva no reparte permisos: cada rol ve lo que ya veía.
for (const c of [
  { rol: 'RECEPCION', secciones: ['Pagos'], sin: ['Salud'], acciones: ['Anotar un cobro', 'Dar de baja'], nunca: ['Borrar sus datos'] },
  { rol: 'MANAGER', secciones: ['Documentos'], sin: ['Pagos', 'Salud'], acciones: ['Editar sus datos', 'Dar de baja'], nunca: ['Anotar un cobro', 'Borrar sus datos'] },
]) {
  test(`por rol (${c.rol}): ni más ni menos que antes`, async ({ page }) => {
    await abrir(page, 'studio-1', c.rol);
    const secciones = page.getByRole('navigation', { name: 'Secciones de la ficha' });
    for (const n of c.secciones) await expect(secciones.getByRole('button', { name: n })).toBeVisible();
    for (const n of c.sin) await expect(secciones.getByRole('button', { name: n })).toHaveCount(0);
    if (c.rol === 'MANAGER') await expect(page.getByRole('link', { name: 'Gestionar bono o cuota' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Más acciones' }).tap();
    const hoja = page.getByRole('menu', { name: /María García/ });
    for (const n of c.acciones) await expect(hoja.getByRole('menuitem', { name: n })).toBeVisible();
    for (const n of c.nunca) await expect(hoja.getByRole('menuitem', { name: n })).toHaveCount(0);
  });
}

for (const rol of ['PROPIETARIO', 'RECEPCION']) {
  test(`otro estudio (${rol}): la ficha nueva, sin escribir nada`, async ({ page }) => {
    const escrituras = await abrir(page, STUDIO_ID, rol);
    await expect(page.getByTestId('ficha-movil')).toBeVisible();
    await expect(page.locator('.panel-app[data-panel-movil]')).toBeVisible();
    await page.getByRole('button', { name: 'Más acciones' }).tap();
    await expect(page.getByRole('menu', { name: /María García/ }).getByRole('menuitem', { name: 'Editar sus datos' })).toBeVisible();
    expect(escrituras).toEqual([]);
  });
}
