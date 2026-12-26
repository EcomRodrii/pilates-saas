import { test, expect, type Page } from '@playwright/test';
import { clase, filaAlumna, fmtDia, foto, montar, STUDIO, UID, UA_MAC } from './manager-sembrado';
import { instanteDeHoy } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Tentare Manager (Fase 2, 21-dic-2026), a tamaño de iPhone y con el dedo.
//
//   1. Propietaria: el día con las cifras del negocio; abre una clase y marca una llegada.
//   2. Recepción: «Llegadas», reservas en vez de plazas, sin cifras de negocio.
//   3. Instructora: va por SUS rutas (`/api/portal/instructora/*` con el slug), nunca por las del equipo,
//      y en la lista solo toca «Ha venido».
//   4. Equipo con la clase terminada: «No ha venido» desde «⋯», y corregirlo desde la fila.
//   5. Sin red: abre con lo último leído y dice desde cuándo es; marcar no se ofrece.
//   6. Sin sesión → login con vuelta; sin segundo paso → /verificar-acceso con vuelta.
//   7. Cambiar de sede y cerrar sesión vacían lo guardado en el dispositivo.
//   (En un teléfono, en las direcciones del panel: `manager-es-el-panel.spec.ts` y `manager-por-rol.spec.ts`.)
//
// El servidor es un mock con estado. Lo que no está sembrado contesta 404 y se apunta: un test que pasa
// con la pantalla vacía porque «no lo mockeé» no vale (ver e2e/panel-sembrado.ts).
// Capturas solo si se pide (MANAGER_CAPTURAS=<carpeta fuera del repo>). Nunca se versionan.
// ─────────────────────────────────────────────────────────────────────────────

// `MANAGER_PEQUENO=1`: a tamaño de iPhone SE, para las capturas.
const VIEWPORT = process.env.MANAGER_PEQUENO ? { width: 375, height: 667 } : { width: 393, height: 852 };
test.use({ userAgent: UA_MAC, serviceWorkers: 'block', viewport: VIEWPORT, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

/** Las cifras del negocio de la portada, una a una. */
async function cifras(page: Page, esperadas: Record<string, string>) {
  for (const [que, cuanto] of Object.entries(esperadas)) {
    await expect(page.getByTestId('resumen-dia').locator('div').filter({ has: page.locator('dt', { hasText: que }) }).locator('dd')).toHaveText(cuanto);
  }
}
const fondos = (page: Page, pieza: string) => page.evaluate((sel) => {
  const de = (e: Element) => getComputedStyle(e).backgroundColor;
  return { fondo: de(document.querySelector('.gm')!), lienzo: de(document.documentElement), pieza: de(document.querySelector(sel)!) };
}, pieza);

test('propietaria: el día con la línea del negocio, abre la clase de ahora y marca una llegada', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible({ timeout: 60_000 });
  await cifras(page, { Clases: '3', 'Plazas ocupadas': '12 de 24', 'Ocupación': '50 %', 'En espera': '2' });
  await expect(page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('6/8');
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('+2 en espera');
  await expect(page.getByRole('region', { name: 'Terminadas' })).toContainText('Mat');
  await expect(page.getByRole('region', { name: 'Ahora' })).toContainText('Ana Ferrer');
  // La portada va sobre negro y el día, en su lámina blanca.
  const NEGRO = 'rgb(10, 10, 10)';
  const BLANCO = 'rgb(255, 255, 255)';
  expect(await fondos(page, '.gm-lamina')).toEqual({ fondo: NEGRO, lienzo: NEGRO, pieza: BLANCO });
  // Sin control de acceso con QR en el estudio, no se ofrece escanear.
  await expect(page.getByRole('link', { name: 'Escanear QR' })).toHaveCount(0);
  await foto(page, 'm1-hoy-propietaria');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page).toHaveURL(/\/manager\/clase\/c-ahora$/);
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido');
  await expect(page.getByRole('button', { name: 'Escanear QR' })).toHaveCount(0);
  // Fuera de la portada, el marco móvil del panel (fondo negro, <main> sin relleno) no se cuela en Manager.
  await expect.poll(() => fondos(page, 'main.gm-pantalla')).toEqual({ fondo: BLANCO, lienzo: BLANCO, pieza: BLANCO });
  expect(await page.locator('.gm-cabecera').evaluate((e) => getComputedStyle(e).paddingTop)).toBe('12px');
  await foto(page, 'm2-lista');
  await filaAlumna(page, 'Laura M.').getByRole('button', { name: /Laura M\./ }).tap();
  await expect(page.getByTestId('resumen-lista')).toContainText('1 de 3 ha venido');
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
  expect(registro.escrituras).toEqual([{ ruta: 'gestion', accion: 'asistio', reservaId: 'r1', slug: undefined }]);
  // Antes de que termine la clase no se ofrece «No ha venido».
  await expect(page.getByRole('button', { name: /Más opciones/ })).toHaveCount(0);
  expect(registro.sinSembrar).toEqual([]);
});

test('recepción: «Llegadas» con reservas y sin cifras de negocio', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Llegadas', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Llegadas' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('resumen-dia')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Más tarde' })).toContainText('6 reservas');
  await expect(page.getByRole('region', { name: 'Más tarde' })).not.toContainText('6/8');
  await foto(page, 'm3-llegadas');
  expect(registro.llamadas).toContain('agenda:gestion');
  expect(registro.sinSembrar).toEqual([]);
});

test('instructora: sus rutas de siempre con el slug, y en la lista solo «Ha venido»', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Hoy', level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('resumen-dia')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Ahora' })).not.toContainText('Ana Ferrer');
  expect(registro.llamadas).toContain('agenda:instructora:pilates-centro');
  expect(registro.llamadas).not.toContain('agenda:gestion');
  await foto(page, 'm4-hoy-instructora');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 30_000 });
  expect(registro.llamadas).toContain('leer:instructora');
  // «No vino» es del estudio: la fila no es un botón y se dice quién lo corrige.
  await expect(filaAlumna(page, 'Sofía G.').getByRole('button')).toHaveCount(0);
  await expect(page.getByText('«No vino» y «Sin comprobar» los corrige el estudio.')).toBeVisible();
  await filaAlumna(page, 'Carmen R.').getByRole('button', { name: /Carmen R\./ }).tap();
  await expect(filaAlumna(page, 'Carmen R.')).toHaveAttribute('data-fila', 'vino');
  expect(registro.escrituras).toEqual([{ ruta: 'instructora', accion: 'asistio', reservaId: 'r2', slug: 'pilates-centro' }]);
  await foto(page, 'm5-lista-instructora');
  expect(registro.sinSembrar).toEqual([]);
});

test('equipo con la clase terminada: «No ha venido» desde «⋯» y corregirlo desde la fila', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'MANAGER',
    clases: [clase('c-ahora', -120)],
    avisoAlQuitar: 'No-show quitado. Su penalización ya tenía un recibo: avisa a la propietaria para que lo revise.',
  });
  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 vinieron', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Laura M.' });
  await expect(hoja.getByRole('button', { name: 'No ha venido' })).toBeVisible();
  // Es de cristal: no blanco del todo, pero con su propio fondo, separado de las opciones.
  await expect(hoja.getByRole('button', { name: 'Cancelar' })).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await foto(page, 'm6-hoja');
  await hoja.getByRole('button', { name: 'No ha venido' }).tap();
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'no-vino');

  // Una fila «No vino» se corrige tocándola.
  await filaAlumna(page, 'Sofía G.').getByRole('button', { name: /Sofía G\./ }).tap();
  const hoja2 = page.getByRole('dialog', { name: 'Sofía G.' });
  await expect(hoja2.getByRole('button', { name: 'Ha venido' })).toBeVisible();
  await hoja2.getByRole('button', { name: 'Quitar «No vino»' }).tap();
  await expect(filaAlumna(page, 'Sofía G.')).toHaveAttribute('data-fila', 'por-marcar');
  // La gerencia no ve importes: el aviso habla de la propietaria, sin cifras.
  await expect(filaAlumna(page, 'Sofía G.').getByRole('status')).toContainText('avisa a la propietaria');
  expect(registro.escrituras.map((e) => `${e.accion}:${e.reservaId}`)).toEqual(['no-vino:r1', 'quitar-no-vino:r3']);
  expect(registro.sinSembrar).toEqual([]);
});

// Con el reloj del CI, la clase «de hoy» (ahora + 30 min) caía en mañana entre las 23:30 y las 24:00 de Madrid y el
// test fallaba cada noche sin que Manager tuviera nada mal. El reloj va FIJO, y se prueban los bordes: la medianoche del
// estudio, que en UTC es otro día, y el domingo, en que «otro día de esta semana» es el anterior.
const CASOS_AGENDA = [
  { cuando: 'martes a mediodía', ahora: '2026-12-22T12:00:00+01:00', claseHoyEn: 30 },
  { cuando: 'martes 23:45, con la clase ya empezada', ahora: '2026-12-22T23:45:00+01:00', claseHoyEn: -30 },
  { cuando: 'miércoles 00:05, que en UTC aún es martes', ahora: '2026-12-23T00:05:00+01:00', claseHoyEn: 30 },
  { cuando: 'domingo a mediodía', ahora: '2026-12-27T12:00:00+01:00', claseHoyEn: 30 },
];

for (const caso of CASOS_AGENDA) test(`agenda: la semana de lunes a domingo, puntos en los días con clase y tocar un día enseña las suyas (${caso.cuando})`, async ({ page }) => {
  const ahoraMs = Date.parse(caso.ahora);
  await page.clock.setFixedTime(ahoraMs);
  // Otro día de ESTA semana (de lunes a domingo, en la hora del estudio): mañana, o ayer si hoy es domingo.
  const hoy = fmtDia.format(new Date(ahoraMs));
  const diaSemana = (new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lunes
  const salto = diaSemana === 6 ? -1 : 1;
  const { registro } = await montar(page, {
    rol: 'PROPIETARIO',
    clases: [clase('c-hoy', caso.claseHoyEn, {}, ahoraMs), clase('c-otro', salto * 24 * 60, { tipo: 'Mat' }, ahoraMs)],
  });
  expect(clase('c-hoy', caso.claseHoyEn, {}, ahoraMs).fecha, 'la clase de hoy tiene que ser de hoy').toBe(hoy);
  await page.goto('/manager/agenda');
  const semana = page.getByRole('group', { name: 'Semana' });
  await expect(semana.getByRole('button')).toHaveCount(7, { timeout: 60_000 });
  await expect(semana.getByRole('button').nth(diaSemana)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByTestId('clase-manager')).toContainText('Reformer');
  await expect(semana.locator('[data-visible]')).toHaveCount(2);
  await foto(page, 'm9-agenda');

  // Una semana, de lunes a domingo: lo que el servidor acepta para el equipo.
  const { desde, hasta } = registro.rangos[0];
  expect(new Date(`${desde}T12:00:00Z`).getUTCDay()).toBe(1);
  expect((Date.parse(hasta) - Date.parse(desde)) / 86_400_000).toBe(6);

  await semana.getByRole('button').nth(diaSemana + salto).tap();
  await expect(page.getByTestId('clase-manager')).toHaveCount(1);
  await expect(page.getByTestId('clase-manager')).toContainText('Mat');
  expect(registro.rangos).toHaveLength(1);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: su agenda y, aparte, el calendario de todo el estudio en solo lectura', async ({ page }) => {
  // Reloj fijo a mediodía: con el del CI, de 23:30 a 24:00 la clase «dentro de 30 min» ya era de mañana.
  const ahoraMs = instanteDeHoy(12).getTime();
  await page.clock.setFixedTime(ahoraMs);
  const { registro } = await montar(page, { rol: 'INSTRUCTOR', clases: [clase('c-hoy', 30, {}, ahoraMs)] });
  await page.goto('/manager/agenda');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId('clase-manager')).toHaveAttribute('href', '/manager/clase/c-hoy');
  expect(registro.llamadas).not.toContain('agenda:gestion');

  await page.getByRole('button', { name: 'Todo el estudio' }).tap();
  await expect.poll(() => registro.llamadas).toContain('agenda:gestion');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1);
  // Se ve, pero no se abre: puede no ser suya.
  await expect(page.getByTestId('clase-manager')).not.toHaveAttribute('href', /.*/);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: sus clientes, la ficha y la salud solo cuando la pide', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  const acciones: string[] = [];
  await page.route('**/api/portal/instructora/alumnas', (r) => {
    const b = r.request().postDataJSON() as { accion: string; slug: string };
    acciones.push(`${b.accion}:${b.slug}`);
    const json = (body: unknown) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (b.accion === 'listar') return json({ alumnas: [{ socioId: 's1', nombre: 'Laura M.', fotoUrl: null, primeraClase: true, proxima: null }] });
    if (b.accion === 'ficha') return json({ socioId: 's1', nombre: 'Laura M.', fotoUrl: null, primeraClase: true, tieneCuenta: false, proximas: [], pasadas: [] });
    return json({ consentimiento: 'VIGENTE', semaforo: 'AMBAR', avisos: [{ etiqueta: 'Lumbalgia', zona: null, severidad: 'MEDIA', restricciones: [] }], notas: [] });
  });
  await page.goto('/manager/clientes');
  await page.getByTestId('mi-cliente').tap({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Laura M.', level: 1 })).toBeVisible();
  expect(acciones).not.toContain('salud:pilates-centro');

  await page.getByRole('button', { name: 'Ver sus avisos de salud' }).tap();
  await expect(page.getByTestId('aviso-salud')).toContainText('Lumbalgia');
  expect(acciones).toContain('salud:pilates-centro');
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: si el estudio exige la verificación en dos pasos, la salud pide activarla', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  await page.route('**/api/portal/instructora/alumnas', (r) => {
    const b = r.request().postDataJSON() as { accion: string };
    const json = (body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (b.accion === 'listar') return json({ alumnas: [{ socioId: 's1', nombre: 'Laura M.', fotoUrl: null, primeraClase: false, proxima: null }] });
    if (b.accion === 'ficha') return json({ socioId: 's1', nombre: 'Laura M.', fotoUrl: null, primeraClase: false, tieneCuenta: false, proximas: [], pasadas: [] });
    return json({ error: 'Tu estudio pide la verificación en dos pasos.', codigo: 'doble_factor_requerido' }, 403);
  });
  await page.goto('/manager/clientes');
  await page.getByTestId('mi-cliente').tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Ver sus avisos de salud' }).tap();

  const seccion = page.getByTestId('salud-cliente');
  await expect(seccion.getByRole('alert')).toContainText('verificación en dos pasos');
  await expect(seccion.getByRole('link', { name: 'Activar la verificación' }))
    .toHaveAttribute('href', '/verificar-acceso?activar=1&volver=/manager/clientes/s1');
  await expect(page.getByTestId('aviso-salud')).toHaveCount(0);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: desde «Más» ficha, apunta una ausencia y marca su disponibilidad', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  const escrito: string[] = [];
  const responder = (ruta: string, respuesta: (accion: string) => unknown) =>
    page.route(`**/api/portal/instructora/${ruta}`, (r) => {
      const { accion } = r.request().postDataJSON() as { accion: string };
      escrito.push(`${ruta}:${accion}`);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respuesta(accion)) });
    });
  await responder('fichaje', (accion) => ({
    estado: { abierta: accion === 'entrada' ? { id: 'j1', checkInAt: new Date().toISOString(), requiereRevision: false } : null, proxima: null, ventanaMinutos: 10, hoy: { minutosCerrados: 0, jornadasCerradas: 0 }, relacion: 'CONTRATADA' },
  }));
  await responder('ausencias', (accion) => (accion === 'leer' ? { items: [] } : { ok: true, clasesAfectadas: 0 }));
  await responder('disponibilidad', (accion) => (accion === 'leer' ? { celdas: [] } : { ok: true, guardadas: 1 }));

  await page.goto('/manager/mas');
  await page.getByRole('link', { name: 'Fichar' }).tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Fichar entrada' }).tap();
  await expect(page.getByTestId('fichaje-estado')).toHaveAttribute('data-abierta', 'true');

  await page.goto('/manager/ausencias');
  await page.getByRole('button', { name: 'Guardar ausencia' }).tap({ timeout: 60_000 });
  await expect.poll(() => escrito).toContain('ausencias:crear');

  await page.goto('/manager/disponibilidad');
  await page.locator('[data-celda]').first().tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Guardar disponibilidad' }).tap();
  await expect.poll(() => escrito).toContain('disponibilidad:guardar');
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: contesta en Hoy a una clase que le piden cubrir', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'INSTRUCTOR' });
  const pedido: string[] = [];
  await page.route('**/api/portal/instructora/ofertas', (r) => {
    const b = r.request().postDataJSON() as { accion: string; slug: string; sustitucionId?: string };
    pedido.push(`${b.accion}:${b.slug}:${b.sustitucionId ?? ''}`);
    const ofertas = pedido.some((p) => p.startsWith('aceptar')) ? [] : [{
      sustitucionId: 'su1', sesionId: 'x1', inicio: '2030-01-07T09:00:00Z', fin: '2030-01-07T10:00:00Z',
      fecha: '2030-01-07', hora: '10:00', horaFin: '11:00', tipo: 'Reformer', sala: 'Sala 1',
    }];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b.accion === 'listar' ? { ofertas } : { ok: true }) });
  });
  await page.goto('/manager/hoy');
  await expect(page.getByTestId('oferta')).toContainText('Reformer', { timeout: 60_000 });
  await page.getByRole('button', { name: 'La cubro' }).tap();
  await expect(page.getByText('La clase es tuya. Ya está en tu agenda.')).toBeVisible();
  expect(pedido).toContain('aceptar:pilates-centro:su1');
  await expect(page.getByTestId('oferta')).toHaveCount(0);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructor: desde la clase avisa de que no puede darla', async ({ page }) => {
  const { registro, clases } = await montar(page, { rol: 'INSTRUCTOR' });
  const pedido: { slug?: string; sesionId?: string; categoria?: string | null }[] = [];
  await page.route('**/api/portal/instructora/baja', (r) => {
    pedido.push(r.request().postDataJSON() as (typeof pedido)[number]);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, yaAvisada: false }) });
  });
  // La clase sembrada es la de ahora; aquí hace falta una que no haya empezado.
  await page.route('**/api/portal/instructora/lista', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ clase: { ...clases[0], inicio: '2030-01-07T09:00:00Z', fin: '2030-01-07T10:00:00Z', fecha: '2030-01-07' }, alumnas: [] }),
  }));
  await page.goto(`/manager/clase/${clases[0].id}`);
  await page.getByRole('button', { name: 'No puedo dar esta clase' }).tap({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Asunto personal' }).tap();
  await expect(page.getByText('La clase sigue a tu nombre hasta que alguien la cubra.')).toBeVisible();
  expect(pedido).toEqual([{ slug: 'pilates-centro', sesionId: clases[0].id, categoria: 'PERSONAL' }]);
  expect(registro.sinSembrar).toEqual([]);
});

test('las pantallas del instructor no son para el resto: vuelven a Hoy', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/fichar');
  await expect(page).toHaveURL(/\/manager\/hoy/, { timeout: 60_000 });
});

test('sin red: abre con lo último leído, dice desde cuándo y no ofrece marcar', async ({ page, context }) => {
  await montar(page, { rol: 'PROPIETARIO' });
  await page.goto('/manager/hoy');
  // Con los datos, no solo el hueco: las rayas salen antes, y sin haber leído nada no hay nada guardado.
  await expect(page.getByTestId('resumen-dia')).toContainText('12 de 24', { timeout: 60_000 });

  // Se cae la red: la sesión y la agenda no contestan.
  await page.route((u) => u.pathname === '/api/gestion/sesion' || u.pathname === '/api/gestion/agenda', (r) => r.abort('internetdisconnected'));
  await page.reload();
  await expect(page.getByTestId('resumen-dia')).toContainText('12 de 24', { timeout: 60_000 });
  await expect(page.getByRole('status').filter({ hasText: /^Sin conexión · datos de las \d\d:\d\d/ })).toBeVisible();
  await foto(page, 'm7-sin-red');

  await page.getByRole('region', { name: 'Ahora' }).getByTestId('clase-manager').tap();
  await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await expect(page.getByTestId('aviso-lista')).toHaveText('Sin conexión: para marcar necesitas red.');
  await expect(filaAlumna(page, 'Laura M.').getByRole('button')).toHaveCount(0);
  await context.setOffline(false);
});

test('sin sesión va al login con vuelta; sin segundo paso, a verificarlo con vuelta', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', sesion: 'doble-factor' });
  await page.goto('/manager/agenda');
  await expect(page).toHaveURL(/\/verificar-acceso\?volver=%2Fmanager%2Fagenda$/, { timeout: 60_000 });

  await page.evaluate(() => { localStorage.clear(); sessionStorage.setItem('e2e-sin-sesion', '1'); });
  await page.goto('/manager/hoy');
  await expect(page).toHaveURL(/\/login\?destino=%2Fmanager%2Fhoy$/, { timeout: 60_000 });
});

test('cambiar de sede guarda la nueva, vacía lo guardado y vuelve a Hoy; cerrar sesión también lo vacía', async ({ page }) => {
  const { registro } = await montar(page, {
    rol: 'PROPIETARIO',
    sedes: [{ id: STUDIO, nombre: 'Pilates Centro', rol: 'PROPIETARIO' }, { id: 'studio-norte', nombre: 'Pilates Norte', rol: 'PROPIETARIO' }],
  });
  await page.goto('/manager/hoy');
  await expect(page.getByTestId('resumen-dia')).toBeVisible({ timeout: 60_000 });
  const guardadas = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tentare-manager:')).length);
  expect(await guardadas()).toBeGreaterThan(0);

  await page.getByRole('button', { name: /Cambiar de sede/ }).tap();
  // Manager se vuelve a cargar entero en la nueva: hasta entonces, lo que se ve es la página de antes.
  const recargado = page.waitForEvent('domcontentloaded');
  await page.getByRole('dialog', { name: 'Cambiar de sede' }).getByRole('button', { name: 'Pilates Norte' }).tap();
  await recargado;
  await expect(page).toHaveURL(/\/manager\/hoy$/);
  await expect.poll(() => registro.sedeGuardada.length).toBe(1);
  expect(registro.sedeGuardada[0]).toMatchObject({ auth_user_id: UID, studio_id: 'studio-norte' });

  await expect(page.getByTestId('resumen-dia')).toBeVisible({ timeout: 60_000 });
  await page.goto('/manager/ajustes');
  await page.route('**/auth/v1/logout**', (r) => r.fulfill({ status: 204 }));
  await page.getByRole('button', { name: 'Cerrar sesión' }).tap();
  // Pide confirmación: «Cancelar» no cierra nada.
  const salir = page.getByRole('dialog', { name: '¿Cerrar sesión?' });
  await salir.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(salir).toBeHidden();
  expect(await guardadas()).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Cerrar sesión' }).tap();
  await salir.getByRole('button', { name: 'Salir' }).tap();
  await expect(page).toHaveURL(/\/login\?destino=%2Fmanager%2Fhoy$/, { timeout: 60_000 });
  expect(await guardadas()).toBe(0);
});
