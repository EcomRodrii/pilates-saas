import { test, expect, type Page } from '@playwright/test';
import { enlacesQueSobran, json, montar, sinDesbordar, UA_MAC } from './manager-sembrado';

// Lo que antes obligaba a salir de Tentare Manager: dar de alta y corregir a un cliente, las peticiones de clase fija,
// renovar una clase que se acaba y el control de acceso con QR. Y que ninguna pantalla lleve ya al panel.
//
// El servidor es un mock. Lo que se guarda de verdad tiene sus pruebas: `lib/gestion/ruta-cliente.test.ts` y las del panel.

test.use({ userAgent: UA_MAC, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

/** Clientes en memoria: el alta y la edición se ven al volver a leer. */
async function conClientes(page: Page) {
  const fichas = [{ id: 's1', nombre: 'Noa Prieto', pila: 'Noa', apellidos: 'Prieto', telefono: '600000000', email: 'noa@example.com', proximas: [], planes: [], ultimas: [] }];
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => {
    const { id } = r.request().postDataJSON() as { id?: string };
    if (!id) return json(r, { clientes: fichas.map((f) => ({ id: f.id, nombre: f.nombre })) });
    const ficha = fichas.find((f) => f.id === id);
    return ficha ? json(r, { ficha }) : json(r, { error: 'No encontrada' }, 404);
  });
  return fichas;
}

test('dar de alta: un corte no crea dos fichas, y al guardar se abre la suya', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION' });
  const fichas = await conClientes(page);
  const altas: Array<Record<string, unknown>> = [];
  const bienvenidas: unknown[] = [];
  await page.route((u) => u.pathname === '/api/emails/send', (r) => { bienvenidas.push(r.request().postDataJSON()); return json(r, { ok: true }); });
  await page.route((u) => u.pathname === '/api/gestion/cliente', (r) => {
    const b = r.request().postDataJSON() as Record<string, string>;
    if (b.accion === 'opciones') return json(r, { pideApellidos: true, pideMayoriaDeEdad: false });
    altas.push(b);
    if (altas.length === 1) return r.abort();
    fichas.push({ id: b.id, nombre: `${b.nombre} ${b.apellidos}`, pila: b.nombre, apellidos: b.apellidos, telefono: b.telefono, email: b.email, proximas: [], planes: [], ultimas: [] });
    return json(r, { ok: true });
  });
  await page.goto('/manager/clientes');
  await page.getByRole('button', { name: 'Nuevo cliente' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nuevo cliente' });
  const crear = hoja.getByRole('button', { name: 'Crear cliente' });
  await hoja.getByLabel('Nombre', { exact: true }).fill('Clara');
  await crear.tap();
  await expect(hoja.getByRole('alert'), 'este estudio pide apellidos').toHaveText('Faltan los apellidos.');
  expect(altas).toEqual([]);
  await hoja.getByLabel('Apellidos').fill('Nueva');
  await hoja.getByLabel('Correo').fill('clara@');
  await crear.tap();
  await expect(hoja.getByRole('alert'), 'un correo a medias no se guarda').toHaveText('Revisa el correo: le falta algo.');
  await hoja.getByLabel('Correo').fill('clara@example.com');
  await hoja.getByLabel('Teléfono').fill('611111111');
  await sinDesbordar(page, 'nuevo cliente');
  await crear.tap();
  await expect(hoja.getByRole('alert')).toContainText('no se repetirá');
  expect(bienvenidas, 'sin confirmar no se da la bienvenida').toEqual([]);
  await crear.tap();
  await expect(page.getByRole('heading', { name: 'Clara Nueva', level: 1 })).toBeAttached();
  expect(altas).toHaveLength(2);
  expect(altas[1], 'el mismo alta, con el mismo id').toEqual(altas[0]);
  await expect(page).toHaveURL(new RegExp(`/manager/clientes/${String(altas[0].id)}$`));
  await expect.poll(() => bienvenidas.length).toBe(1);
});

test('editar: sale con lo suyo, dice de quién es un correo repetido y la ficha se pone al día', async ({ page }) => {
  await montar(page, { rol: 'MANAGER' });
  const fichas = await conClientes(page);
  let repetido = true;
  const mandado: unknown[] = [];
  await page.route((u) => u.pathname === '/api/gestion/cliente', (r) => {
    const b = { ...fichas[0], nombre: fichas[0].pila, ...r.request().postDataJSON() } as Record<string, string>;
    mandado.push(r.request().postDataJSON());
    if (repetido) { repetido = false; return json(r, { error: 'Ese correo ya está en la ficha de Ada Prueba.' }, 409); }
    Object.assign(fichas[0], { nombre: `${b.nombre} ${b.apellidos}`, pila: b.nombre, apellidos: b.apellidos, telefono: b.telefono, email: b.email });
    return json(r, { ok: true });
  });
  await page.goto('/manager/clientes/s1');
  await page.getByRole('button', { name: 'Editar' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Editar cliente' });
  await expect(hoja.getByLabel('Correo')).toHaveValue('noa@example.com');
  await hoja.getByLabel('Apellidos').fill('Prieto Sanz');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(hoja.getByRole('alert')).toHaveText('Ese correo ya está en la ficha de Ada Prueba.');
  await expect(hoja.getByLabel('Apellidos'), 'lo escrito no se pierde').toHaveValue('Prieto Sanz');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Noa Prieto Sanz', level: 1 })).toBeAttached();
  expect(mandado.at(-1), 'solo viaja lo tocado').toEqual({ accion: 'editar', id: 's1', apellidos: 'Prieto Sanz' });
});

test('peticiones de clase fija: se deciden aquí; pasar del límite se vuelve a preguntar y quitarla, se confirma', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION' });
  const base = { superaLimite: false, desde: null, hasta: null, motivoSistema: null, creadaEn: '2026-01-10T10:00:00Z' };
  let pendientes: Array<Record<string, unknown>> = [
    { ...base, id: 'p1', tipo: 'CREAR', socioId: 's1', socia: 'Noa Prieto', franja: 'Reformer · Martes 18:00' },
    { ...base, id: 'p2', tipo: 'REANUDAR', socioId: 's2', socia: 'Eva Sanz', franja: 'Mat · Jueves 10:00', hasta: '2026-02-01', motivoSistema: 'SIN_CUPO' },
  ];
  const decididas: Array<Record<string, unknown>> = [];
  await page.route((u) => u.pathname === '/api/plazas-fijas/solicitudes', (r) => {
    if (r.request().method() === 'GET') return json(r, { peticiones: pendientes });
    const b = r.request().postDataJSON() as Record<string, unknown>;
    decididas.push(b);
    if (b.id === 'p1' && !b.confirmarLimite) return json(r, { error: 'Pasaría del límite de su cuota.', codigo: 'SUPERA_LIMITE' }, 409);
    pendientes = pendientes.filter((p) => p.id !== b.id);
    return json(r, { ok: true, mensaje: b.aprobar ? 'Clase fija dada' : 'Clase fija quitada' });
  });
  await page.goto('/manager/hoy');
  await page.getByRole('link', { name: '2 peticiones de clase fija' }).tap({ timeout: 60_000 });
  await expect(page.getByTestId('peticion-clase-fija')).toHaveCount(2);

  await page.getByRole('button', { name: /Noa Prieto/ }).tap();
  const noa = page.getByRole('dialog', { name: 'Noa Prieto' });
  await sinDesbordar(page, 'petición de clase fija');
  await noa.getByRole('button', { name: 'Dar la plaza', exact: true }).tap();
  await expect(noa.getByRole('alert')).toContainText('límite');
  await noa.getByRole('button', { name: 'Dar la plaza igualmente' }).tap();
  await expect(page.getByText('Clase fija dada')).toBeVisible();
  await expect(page.getByTestId('peticion-clase-fija')).toHaveCount(1);

  await page.getByRole('button', { name: /Eva Sanz/ }).tap();
  await page.getByRole('dialog', { name: 'Eva Sanz', exact: true }).getByRole('button', { name: 'Quitar la plaza' }).tap();
  const pregunta = page.getByRole('dialog', { name: '¿Quitar la clase fija a Eva Sanz?' });
  await expect(pregunta).toContainText('se cancelan las clases');
  expect(decididas).toHaveLength(2);
  await pregunta.getByRole('button', { name: 'Quitar' }).tap();
  await expect(page.getByText('Nada por aprobar')).toBeVisible();
  expect(decididas.map(({ id, aprobar, confirmarLimite }) => ({ id, aprobar, confirmarLimite }))).toEqual([
    { id: 'p1', aprobar: true, confirmarLimite: false }, { id: 'p1', aprobar: true, confirmarLimite: true }, { id: 'p2', aprobar: false, confirmarLimite: false },
  ]);
  expect(registro.sinSembrar).toEqual([]);
});

test('si las peticiones no se pueden leer, no se dice «nada por aprobar»', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION' });
  await page.route((u) => u.pathname === '/api/plazas-fijas/solicitudes', (r) => json(r, { error: 'x' }, 500));
  await page.goto('/manager/por-aprobar');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Nada por aprobar')).toHaveCount(0);
});

test('renovar: se ve qué se crearía antes de hacerlo, y se renueva lo que se ha visto', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', decidir: [{ id: 'seriesPorRenovar', n: 1, texto: '1 clase que se repite termina pronto', href: null }] });
  const pedidas: Array<Record<string, unknown>> = [];
  let series: unknown[] = [{
    serieId: 'serie-1', ultimaFecha: '2026-01-27', diaSemana: 2, hora: '18:00', salaId: 'sa1', tipoClaseId: 't1', instructorId: 'i1', aforo: 8,
    periodo: 1, semanasPeriodo: 12, plazasFijas: 3, terminada: true, renovacionAutomatica: false, avisoTramo: null, avisoFin: null,
  }];
  await page.route((u) => u.pathname === '/api/gestion/clase', (r) => json(r, {
    tipos: [{ id: 't1', nombre: 'Reformer', duracionMin: 55 }], salas: [{ id: 'sa1', nombre: 'Sala 1' }], instructoras: [{ id: 'i1', nombre: 'Ana Ferrer' }],
  }));
  let soltar = () => {};
  const ocho = new Promise<void>((ok) => { soltar = ok; });
  await page.route((u) => u.pathname === '/api/series/renovar', async (r) => {
    if (r.request().method() === 'GET') return json(r, { ok: true, series });
    const b = r.request().postDataJSON() as { accion: string; semanas: number | null };
    pedidas.push(b);
    const semanas = b.semanas ?? 12;
    if (b.accion === 'simular' && semanas === 8) await ocho;
    if (b.accion === 'renovar') series = [];
    return json(r, { ok: true, resultado: {
      estado: b.accion === 'renovar' ? 'renovada' : 'simulacion', periodo: 2, periodoActual: 1, semanas, desde: '2026-02-03', hasta: '2026-04-21', creadas: semanas - 1,
      omitidas: [{ fecha: '2026-03-10', motivo: 'sala_ocupada' }], sinInstructora: [], instructoraInactiva: false, plazasFijas: 3, renovacionAutomatica: false,
    } });
  });
  await page.goto('/manager/hoy');
  await page.getByRole('region', { name: 'Para decidir' }).getByRole('link', { name: '1 clase que se repite termina pronto' }).tap({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/manager\/renovar$/);
  await page.getByRole('button', { name: /Reformer · Martes 18:00 · Sala 1/ }).tap();
  const hoja = page.getByRole('dialog', { name: 'Renovar clase' });
  await expect(hoja.getByTestId('renovar-resumen')).toContainText('Se crean 11 clases.');
  await expect(hoja.getByTestId('renovar-resumen')).toContainText('la sala está ocupada a esa hora');
  await sinDesbordar(page, 'renovar');
  // Echarse atrás en la pregunta no cierra la hoja ni guarda nada.
  await hoja.getByRole('button', { name: 'No renovar' }).tap();
  await page.getByRole('dialog', { name: '¿No renovar esta clase?' }).getByRole('button', { name: 'Cancelar' }).tap();
  await expect(page.getByRole('dialog', { name: '¿No renovar esta clase?' })).toBeHidden();
  await expect(hoja.getByTestId('renovar-resumen')).toBeVisible();
  await hoja.getByLabel('Semanas más').fill('8');
  await expect(hoja.getByRole('button', { name: /^Renovar$/ }), 'mientras no se ve lo nuevo, no se renueva').toBeDisabled();
  soltar();
  await hoja.getByRole('button', { name: 'Renovar 8 semanas' }).tap();
  await expect(page.getByText(/Clase renovada: 7 clases más/)).toBeVisible();
  await expect(page.getByText('Ninguna se acaba pronto')).toBeVisible();
  expect(pedidas).toEqual([
    { serieId: 'serie-1', accion: 'simular', semanas: null }, { serieId: 'serie-1', accion: 'simular', semanas: 8 },
    { serieId: 'serie-1', accion: 'renovar', semanas: 8, periodoVisto: 1 },
  ]);
});

test('el control de acceso con QR: solo la propietaria, y se mueve cuando ya está guardado', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', qrAcceso: false });
  const guardado: unknown[] = [];
  await page.route('**/rest/v1/studios**', (r) => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    guardado.push(r.request().postDataJSON());
    // La primera vez, cero filas: la base no lo ha dejado, aunque conteste 200.
    return json(r, guardado.length === 1 ? [] : [{ id: 'studio-centro' }]);
  });
  await page.goto('/manager/ajustes');
  const qr = page.getByRole('switch', { name: 'Control de acceso con QR' });
  await qr.tap({ timeout: 60_000 });
  await expect(page.getByText('No se ha guardado. Vuelve a intentarlo.')).toBeVisible();
  await expect(qr).toHaveAttribute('aria-checked', 'false');
  await qr.tap();
  await expect(qr).toHaveAttribute('aria-checked', 'true');
  expect(guardado).toEqual([{ control_acceso_qr: true }, { control_acceso_qr: true }]);

  await montar(page, { rol: 'MANAGER' });
  await page.goto('/manager/ajustes');
  await expect(page.getByText('Borrar mi cuenta')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('switch', { name: 'Control de acceso con QR' })).toHaveCount(0);
});

test('lo que Manager no tiene se abre en su pantalla del panel; nada manda al Inicio de antes', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', decidir: [{ id: 'devolucionesPorRevisar', n: 1, texto: '1 devolución por revisar', href: null }] });
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { panelNuevo: true, shellNuevo: false }));
  await page.goto('/manager/hoy');
  const caja = page.getByRole('region', { name: 'Para decidir' });
  await expect(caja.getByRole('link', { name: '1 devolución por revisar' })).toHaveAttribute('href', '/cobros?decidir=1#decidir-devoluciones', { timeout: 60_000 });
  for (const ruta of ['hoy', 'agenda', 'clientes', 'mas', 'ajustes', 'equipo', 'cobros', 'informes']) {
    await page.goto(`/manager/${ruta}`);
    await expect(page.getByRole('main')).toBeVisible({ timeout: 60_000 });
    expect(await enlacesQueSobran(page, 'PROPIETARIO'), ruta).toEqual([]);
    // En «Más» va el menú entero del panel, con su Inicio (el nuevo del teléfono); en lo demás, nada.
    await expect(page.locator('a[href^="/dashboard"]'), ruta).toHaveCount(ruta === 'mas' ? 1 : 0);
  }
});
