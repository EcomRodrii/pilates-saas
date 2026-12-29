import { test, expect, type Page } from '@playwright/test';
import { clase, foto, json, montar, STUDIO, type Rol } from './manager-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager: la barra flotante, el menú, buscar, los avisos y las hojas, por rol y a tamaño de iPhone.
//
//   1. La barra con las secciones de cada rol; buscar en «Hoy» y escanear SOLO si el estudio usa el control de acceso.
//      En la portada y en el menú, escanear sale una vez.
//   2. El menú: pocas y las de cada rol; lo del instructor, solo a él; la sección de la que se viene, marcada.
//   3. Buscar: el equipo, por su ruta; el instructor, por la suya, nunca por la del equipo; sin texto no se pide nada.
//   4. La campana: cuántos hay sin leer y marcarlos; un fallo del servidor no se da por leído.
//   5. La cuenta y las sedes desde la portada.
//   6. Una hoja se cierra tirando de ella, tocando fuera o con Escape; un tirón corto la deja abierta.
//   7. Todo lo que se toca mide 44 px o más, y con «reducir movimiento» nada se desplaza.
// ─────────────────────────────────────────────────────────────────────────────

test.use({ serviceWorkers: 'block', viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const secciones = (page: Page) => page.getByRole('navigation', { name: 'Secciones' });
const enlaces = async (page: Page) => (await secciones(page).getByRole('link').allTextContents()).map((t) => t.trim());

/** `menu`: lo que hay además de la barra. Es la lista cerrada que pidió Marcos (26-dic-2026): añadir una sección es decisión suya. */
const POR_ROL: Array<{ rol: Rol; barra: string[]; menu: string[] }> = [
  { rol: 'PROPIETARIO', barra: ['Hoy', 'Calendario', 'Clientes', 'Cobros', 'Más'], menu: ['Equipo', 'Membresías', 'Informes', 'Configuración', 'Modo kiosco'] },
  { rol: 'MANAGER', barra: ['Hoy', 'Calendario', 'Clientes', 'Más'], menu: ['Equipo', 'Membresías', 'Configuración', 'Modo kiosco'] },
  { rol: 'RECEPCION', barra: ['Llegadas', 'Calendario', 'Clientes', 'Cobros', 'Más'], menu: ['Membresías', 'Configuración', 'Modo kiosco'] },
  { rol: 'INSTRUCTOR', barra: ['Hoy', 'Agenda', 'Clientes', 'Más'], menu: [] },
];

for (const { rol, barra, menu } of POR_ROL) {
  test(`${rol}: la barra y el menú enseñan lo suyo, y escanear solo con control de acceso`, async ({ page }) => {
    const { registro } = await montar(page, { rol, qrAcceso: true });
    await page.goto('/manager/hoy');
    await expect(secciones(page)).toBeVisible({ timeout: 60_000 });
    expect(await enlaces(page)).toEqual(barra);
    await expect(page.getByRole('link', { name: 'Buscar' })).toHaveAttribute('href', '/manager/buscar');
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toHaveCount(1);

    await secciones(page).getByRole('link', { name: 'Más' }).tap();
    await expect(page.getByRole('heading', { name: 'Más', level: 1 })).toBeAttached();
    expect(await enlaces(page), 'las de la barra, sin la del propio menú, y las suyas').toEqual([...barra.slice(0, -1), ...menu]);
    await expect(secciones(page).locator('[aria-current]'), 'de dónde se viene').toHaveText([barra[0]]);
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toHaveCount(1);
    await expect(page.locator('a[href^="/dashboard"]'), 'no manda al panel').toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Fichar' })).toHaveCount(rol === 'INSTRUCTOR' ? 1 : 0);
    await expect(page.getByRole('region', { name: 'Sede' }), 'con una sola sede no se ofrece cambiar').toHaveCount(0);
    await foto(page, `n1-menu-${rol.toLowerCase()}`);

    await page.getByRole('button', { name: 'Cerrar el menú' }).tap();
    await expect(page).toHaveURL(/\/manager\/hoy$/);
    expect(registro.sinSembrar).toEqual([]);
  });
}

test('sin control de acceso con QR no se ofrece escanear en ningún sitio', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  for (const ruta of ['hoy', 'mas']) {
    await page.goto(`/manager/${ruta}`);
    await expect(page.getByRole('link', { name: 'Buscar' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('link', { name: 'Escanear QR' })).toHaveCount(0);
  }
});

test('buscar, equipo: clientes y clases de la semana; sin texto no se pide nada ni se guarda nada', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 60, { tipo: 'Reformer', confirmadas: 6 }), clase('c-antes', -240, { tipo: 'Reformer' })] });
  const buscado: string[] = [];
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => {
    const q = String((r.request().postDataJSON() as { q?: string }).q ?? '');
    buscado.push(q);
    return json(r, { clientes: q.startsWith('ref') ? [{ id: 's1', nombre: 'Refugio Alonso' }] : [] });
  });
  await page.goto('/manager/buscar');
  const campo = page.getByRole('searchbox', { name: 'Buscar' });
  await expect(page.getByText('Busca clientes y clases')).toBeVisible({ timeout: 60_000 });
  expect(buscado).toEqual([]);
  expect(registro.llamadas.filter((l) => l.startsWith('agenda'))).toEqual([]);

  await campo.fill('ref');
  await expect(page.getByRole('region', { name: 'Clientes' }).getByRole('link', { name: 'Refugio Alonso' })).toHaveAttribute('href', '/manager/clientes/s1');
  const clases = page.getByRole('region', { name: 'Clases' }).getByTestId('clase-manager');
  await expect(clases, 'la que ya ha terminado no sale').toHaveCount(1);
  await expect(clases, 'recepción ve reservas, no plazas').toContainText('6 reservas');
  await foto(page, 'n2-buscar');

  await page.getByRole('button', { name: 'Clases', exact: true }).tap();
  await expect(page.getByRole('region', { name: 'Clientes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Vaciar la búsqueda' }).tap();
  await expect(campo).toHaveValue('');
  await expect(page.getByText('Busca clientes y clases')).toBeVisible();

  await campo.fill('zzz');
  await expect(page.getByText('Sin resultados')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('Refugio');
  expect(registro.sinSembrar).toEqual([]);
});

test('buscar, instructor: solo entre los suyos, sin tildes, y nunca por la ruta del equipo', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR', clases: [clase('c-futura', 60)] });
  const pedido: string[] = [];
  page.on('request', (p) => { pedido.push(new URL(p.url()).pathname); });
  await page.route('**/api/portal/instructora/alumnas', (r) => json(r, { alumnas: [
    { socioId: 's1', nombre: 'Ángeles Ruiz', fotoUrl: null, primeraClase: false, proxima: null },
    { socioId: 's2', nombre: 'Noa P.', fotoUrl: null, primeraClase: false, proxima: null },
  ] }));
  await page.goto('/manager/buscar');
  await page.getByRole('searchbox', { name: 'Buscar' }).fill('angeles', { timeout: 60_000 });
  await expect(page.getByRole('region', { name: 'Clientes' }).getByRole('link')).toHaveText([/Ángeles Ruiz/]);
  expect(pedido.filter((ruta) => ruta.startsWith('/api/gestion/clientes') || ruta === '/api/gestion/agenda')).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

test('buscar: un fallo del servidor se dice y se puede reintentar; no parece «sin resultados»', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  let falla = true;
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => (falla ? json(r, { error: 'x' }, 500) : json(r, { clientes: [{ id: 's1', nombre: 'Noa P.' }] })));
  await page.goto('/manager/buscar');
  await page.getByRole('searchbox', { name: 'Buscar' }).fill('noa', { timeout: 60_000 });
  await expect(page.getByText('No hemos podido cargarlo')).toBeVisible();
  await expect(page.getByText('Sin resultados')).toHaveCount(0);
  falla = false;
  await page.getByRole('button', { name: 'Reintentar' }).tap();
  await expect(page.getByRole('link', { name: 'Noa P.' })).toBeVisible();
});

test('la campana: cuántos hay sin leer, marcar uno y todos; si el servidor falla no se dan por leídos', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'PROPIETARIO',
    avisos: [{ id: 'n1', title: 'Se ha llenado Reformer', body: 'Hay 2 personas en espera.' }, { id: 'n2', title: 'Clase cancelada', studioId: 'studio-norte' }, { id: 'n3', title: 'Ya leído', readAt: '2026-01-01T00:00:00Z' }],
  });
  await page.goto('/manager/hoy');
  await page.getByRole('button', { name: 'Avisos, 2 sin leer' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Avisos' });
  await expect(hoja.getByTestId('aviso-manager')).toHaveCount(3);
  await expect(hoja.getByTestId('aviso-manager').filter({ hasText: 'Clase cancelada' })).toContainText('Otra sede');
  await foto(page, 'n3-avisos');

  await hoja.getByRole('button', { name: 'Marcar como leído' }).first().tap();
  await expect(hoja.getByRole('button', { name: 'Marcar como leído' })).toHaveCount(1);

  await page.route((u) => u.pathname === '/api/notifications', (r) => (r.request().method() === 'PATCH' ? json(r, { error: 'x' }, 500) : r.fallback()));
  await hoja.getByRole('button', { name: 'Marcar todo como leído' }).tap();
  await expect(hoja.getByRole('alert')).toContainText('No hemos podido guardarlo');
  await expect(hoja.getByRole('button', { name: 'Marcar como leído' })).toHaveCount(1);

  await hoja.getByRole('button', { name: 'Cerrar' }).tap();
  await expect(page.getByRole('button', { name: 'Avisos, 1 sin leer' })).toBeVisible();
  expect(registro.avisos).toEqual([{ action: 'read', id: 'n1', ambito: 'staff' }]);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })), 'los avisos no se guardan en el dispositivo').not.toContain('Se ha llenado');
});

test('la campana sin red dice que no ha podido cargar, no que estás al día', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION' });
  await page.route((u) => u.pathname === '/api/notifications', (r) => json(r, { error: 'x' }, 500));
  await page.goto('/manager/hoy');
  await page.getByRole('button', { name: 'Avisos' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Avisos' });
  await expect(hoja.getByRole('alert')).toContainText('No hemos podido cargar tus avisos');
  await expect(hoja.getByText('Estás al día')).toHaveCount(0);
});

test('desde la portada: tu cuenta y cambiar de sede', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'MANAGER',
    sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'MANAGER' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'MANAGER' }],
  });
  await page.goto('/manager/hoy');
  await page.getByRole('button', { name: 'Tu cuenta' }).tap({ timeout: 60_000 });
  const cuenta = page.getByRole('dialog', { name: 'Tu cuenta' });
  await expect(cuenta).toContainText('Cloe Martín');
  await foto(page, 'n4-cuenta');
  await page.keyboard.press('Escape');
  await expect(cuenta).toBeHidden();

  await page.getByRole('button', { name: /Cambiar de sede/ }).tap();
  const sedes = page.getByRole('dialog', { name: 'Cambiar de sede' });
  await expect(sedes.getByRole('button', { name: 'Pilates Centro' })).toHaveAttribute('aria-pressed', 'true');
  await foto(page, 'n5-sede');
  await sedes.getByRole('button', { name: 'Pilates Norte' }).tap();
  await expect.poll(() => registro.sedeGuardada.length).toBe(1);
  expect(registro.sedeGuardada[0]).toMatchObject({ studio_id: 'studio-norte' });
});

test('una hoja se cierra tirando de ella o tocando fuera; un tirón corto la deja donde estaba', async ({ page }) => {
  await montar(page, { rol: 'MANAGER', clases: [clase('c-ahora', -120)] });
  await page.goto('/manager/clase/c-ahora');
  const abrir = page.getByRole('button', { name: 'Más opciones para Laura M.' });
  await abrir.tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Laura M.' });
  const quieta = () => hoja.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)).then(() => d.getBoundingClientRect().top));
  const arriba = await quieta();

  const tirar = async (px: number, pasos: number) => {
    const caja = (await hoja.locator('.gm-agarre').boundingBox())!;
    const x = caja.x + caja.width / 2;
    await page.mouse.move(x, caja.y + 8);
    await page.mouse.down();
    for (let i = 1; i <= pasos; i++) { await page.mouse.move(x, caja.y + 8 + (px * i) / pasos); await page.waitForTimeout(20); }
    await page.mouse.up();
  };
  await tirar(40, 12);
  await expect(hoja).toBeVisible();
  expect(Math.abs(await quieta() - arriba)).toBeLessThan(1);
  await tirar(160, 12);
  await expect(hoja).toBeHidden();

  await abrir.tap();
  await quieta();
  await page.touchscreen.tap(200, 80);
  await expect(hoja).toBeHidden();
});

test('lo que se toca mide 44 px o más, también en las hojas', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: true, clases: [clase('c-ahora', -10), clase('c-futura', 180)], avisos: [{ id: 'n1', title: 'Aviso' }] });
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, { clientes: [{ id: 's1', nombre: 'Noa P.' }], ficha: { id: 's1', nombre: 'Noa P.', telefono: '600000000', email: 'n@example.com', proximas: [] } }));
  // El tamaño que se toca: el de la caja, o el del `::before` que la agranda (los chips).
  const pequenos = () => page.evaluate(() => {
    const donde = document.querySelector('dialog[open]') ?? document;
    return [...donde.querySelectorAll<HTMLElement>('a[href], button, input, select')].flatMap((e) => {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden' || e.closest('dialog:not([open])')) return [];
      const extra = getComputedStyle(e, '::before');
      const alto = Math.max(r.height, extra.content !== 'none' ? parseFloat(extra.height) || 0 : 0, e.closest('label')?.getBoundingClientRect().height ?? 0);
      return alto < 43.5 || Math.max(r.width, e.closest('label')?.getBoundingClientRect().width ?? 0) < 43.5
        ? [`${e.tagName} «${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)}» ${Math.round(r.width)}×${Math.round(alto)}`] : [];
    });
  });
  for (const [ruta, listo] of [['hoy', 'Más tarde'], ['agenda', 'Buscar'], ['clientes', 'Noa P.'], ['clientes/s1', 'Llamar'], ['mas', 'Configuración'], ['ajustes', 'Borrar mi cuenta'], ['membresias', 'Cuota 2 días'], ['buscar', 'Busca clientes'], ['clase/c-ahora', 'Laura M.'], ['cobros', 'Laura Mena'], ['informes', 'Cobrado por mes'], ['equipo', 'Ana Ferrer'], ['equipo/m1', 'Llamar']] as const) {
    await page.goto(`/manager/${ruta}`);
    await expect(page.getByText(listo).or(page.getByLabel(listo)).first()).toBeVisible({ timeout: 60_000 });
    expect(await pequenos(), ruta).toEqual([]);
  }
  await page.goto('/manager/hoy');
  await page.getByRole('button', { name: /Avisos/ }).tap({ timeout: 60_000 });
  await expect(page.getByTestId('aviso-manager')).toBeVisible();
  expect(await pequenos(), 'avisos').toEqual([]);
});

test('con «reducir movimiento» las hojas y las pantallas no se desplazan', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  await page.getByRole('button', { name: 'Avisos' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Avisos' });
  await expect(hoja).toBeVisible();
  expect(await hoja.evaluate((d) => d.getAnimations({ subtree: true }).length)).toBe(0);
  await hoja.getByRole('button', { name: 'Cerrar' }).tap();
  await expect(hoja).toBeHidden();
});
