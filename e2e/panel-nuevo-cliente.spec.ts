import { test, expect, type Page, type Route } from '@playwright/test';

// «Nuevo cliente» y la ficha de cliente del panel nuevo (17-dic-2026). Datos ficticios y todo mockeado.
// Lo que se fija: se da de alta sin correo, el alta con plan deja el recibo PENDIENTE, el NIF y los pagos siguen
// los permisos de siempre, y «Grupos» sale de las plazas fijas reales (no de las etiquetas).
// Con CAPTURAS=<carpeta> deja además las capturas de escritorio y móvil.

test.setTimeout(120_000);

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const json = (r: Route, b: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

const dia = (n: number, hora = '19:30') => {
  const d = new Date(Date.now() + n * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T${hora}:00+01:00`;
};

const SOCIA = {
  id: 'soc-1', studio_id: STUDIO_ID, nombre: 'Lucía', apellidos: 'Ferrer Soler', email: 'lucia.ferrer@example.com',
  telefono: '+34600112233', nif: '12345678Z', activo: true, fecha_alta: dia(-140), tags: ['Mañanas', 'Embajadora'], campos_extra: {},
};
const PLAN = { id: 'plan-1', studio_id: STUDIO_ID, nombre: 'Cuota 2 días', descripcion: null, precio: 79, tipo: 'MENSUAL', sesiones: null, validez_dias: null, limite_semanal: 2, activo: true };
const TABLAS: Record<string, unknown[]> = {
  socios: [SOCIA],
  planes_tarifa: [PLAN],
  salas: [{ id: 'sala-1', studio_id: STUDIO_ID, nombre: 'Sala grande', capacidad: 8, activo: true }],
  tipos_clase: [{ id: 'tc-1', studio_id: STUDIO_ID, nombre: 'Reformer', color: '#8b5cf6', duracion_min: 55, activo: true }],
  plazas_fijas: [
    { id: 'pf-1', studio_id: STUDIO_ID, socio_id: 'soc-1', dia_semana: 1, hora_inicio: '19:30:00', sala_id: 'sala-1', tipo_clase_id: 'tc-1', vigencia_desde: '2026-01-01', vigencia_hasta: null, estado: 'ACTIVA', creada_en: dia(-100) },
    { id: 'pf-2', studio_id: STUDIO_ID, socio_id: 'soc-1', dia_semana: 4, hora_inicio: '09:00:00', sala_id: 'sala-1', tipo_clase_id: 'tc-1', vigencia_desde: '2026-01-01', vigencia_hasta: null, estado: 'BAJA', creada_en: dia(-100) },
  ],
  suscripciones: [{ id: 'sus-1', studio_id: STUDIO_ID, socio_id: 'soc-1', plan_id: 'plan-1', estado: 'ACTIVA', fecha_inicio: dia(-120).slice(0, 10), fecha_fin: dia(18).slice(0, 10), sesiones_restantes: null }],
  recibos: [{ id: 'rec-1', studio_id: STUDIO_ID, socio_id: 'soc-1', suscripcion_id: 'sus-1', concepto: 'Cuota de diciembre', importe: 79, estado: 'PENDIENTE', fecha_vencimiento: dia(-3).slice(0, 10), intentos_reintento: 0 }],
  sesiones: [
    { id: 'ses-1', studio_id: STUDIO_ID, tipo_clase_id: 'tc-1', sala_id: 'sala-1', inicio: dia(3), fin: dia(3, '20:25'), aforo_maximo: 8, cancelada: false },
    { id: 'ses-2', studio_id: STUDIO_ID, tipo_clase_id: 'tc-1', sala_id: 'sala-1', inicio: dia(-4), fin: dia(-4, '20:25'), aforo_maximo: 8, cancelada: false },
    { id: 'ses-3', studio_id: STUDIO_ID, tipo_clase_id: 'tc-1', sala_id: 'sala-1', inicio: dia(6, '10:00'), fin: dia(6, '10:55'), aforo_maximo: 8, cancelada: false },
  ],
  reservas: [
    { id: 'res-1', studio_id: STUDIO_ID, socio_id: 'soc-1', sesion_id: 'ses-1', estado: 'CONFIRMADA', creado_en: dia(-2) },
    { id: 'res-2', studio_id: STUDIO_ID, socio_id: 'soc-1', sesion_id: 'ses-2', estado: 'ASISTIDA', creado_en: dia(-9) },
    { id: 'res-3', studio_id: STUDIO_ID, socio_id: 'soc-1', sesion_id: 'ses-3', estado: 'LISTA_ESPERA', creado_en: dia(-1) },
  ],
  notas_internas: [{ id: 'nota-1', studio_id: STUDIO_ID, socio_id: 'soc-1', texto: 'Prefiere el reformer junto a la ventana.', tipo: 'NOTA', creado_en: dia(-6), autor_uid: AUTH_UID, visibilidad: 'EQUIPO', fijada: false }],
};

async function montar(page: Page, rol: 'PROPIETARIO' | 'MANAGER' = 'PROPIETARIO') {
  const escrituras: { tabla: string; metodo: string; cuerpo: string }[] = [];
  await page.route('**/api/**', r => json(r, {}));
  await page.route('**/api/layout**', r => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', r => json(r, { bloqueado: false }));
  await page.route('**/api/theme**', r => json(r, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route(u => u.pathname === '/api/estudio/interruptores', r => json(r, { panelNuevo: true, shellNuevo: true }));
  await page.route('**/rest/v1/**', r => json(r, []));
  await page.route('**/rest/v1/studios**', r => json(r, {
    id: STUDIO_ID, nombre: 'Estudio Brisa', slug: 'estudio-brisa', email: 'hola@example.com', moneda: 'EUR', nif: 'B00000000',
    owner_auth_user_id: rol === 'PROPIETARIO' ? AUTH_UID : 'otra-propietaria',
  }));
  await page.route('**/rest/v1/rpc/current_studio_id', r => json(r, STUDIO_ID));
  const tablas: Record<string, unknown[]> = {
    ...TABLAS,
    instructores: rol === 'PROPIETARIO' ? [] : [{ id: 'staff-1', studio_id: STUDIO_ID, nombre: 'Equipo ficticio', auth_user_id: AUTH_UID, rol, activo: true }],
  };
  for (const tabla of new Set([...Object.keys(tablas), 'etiquetas'])) {
    await page.route(u => u.pathname === `/rest/v1/${tabla}`, r => {
      const metodo = r.request().method();
      if (metodo === 'GET' || metodo === 'HEAD') return json(r, tablas[tabla] ?? []);
      const cuerpo = r.request().postData() ?? '';
      escrituras.push({ tabla, metodo, cuerpo });
      if (tabla === 'notas_internas') {
        const fila = JSON.parse(cuerpo);
        return json(r, Array.isArray(fila) ? fila : fila, 201);
      }
      return json(r, []);
    });
  }
  // El plan del alta va por el servidor (20-dic): suscripción y recibos PENDIENTES en una transacción.
  await page.route(u => u.pathname === '/api/suscripciones/asignar', r => {
    escrituras.push({ tabla: 'asignar', metodo: 'POST', cuerpo: r.request().postData() ?? '' });
    return json(r, { yaHecho: false, reciboCuota: null, reciboMatricula: null, matriculaEximida: false });
  });
  await page.route(u => u.pathname === '/api/cobros/marcar-cobrado', r => {
    escrituras.push({ tabla: 'cobro', metodo: 'POST', cuerpo: r.request().postData() ?? '' });
    return json(r, { resultados: [] });
  });
  await page.addInitScript(uid => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh', expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'duena@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, AUTH_UID);
  return escrituras;
}

async function abrirAlta(page: Page) {
  await page.goto('/clientas?nuevo=1');
  await expect(page.getByTestId('nuevo-cliente')).toBeVisible({ timeout: 90_000 });
}

test.describe('Nuevo cliente (panel nuevo)', () => {
  test('se da de alta sin correo, sin plan y sin firma', async ({ page }) => {
    const escrituras = await montar(page);
    await abrirAlta(page);
    await page.getByLabel('Nombre', { exact: true }).fill('Marta');
    await page.getByLabel('Apellidos', { exact: true }).fill('Vidal');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Crear cliente' }).click();
    await expect.poll(() => escrituras.filter(e => e.tabla === 'socios' && e.metodo === 'POST').length).toBe(1);
    const alta = escrituras.find(e => e.tabla === 'socios' && e.metodo === 'POST')!;
    expect(alta.cuerpo).toContain('Marta');
    expect(alta.cuerpo).not.toContain('MOSTRADOR');
    expect(escrituras.some(e => e.tabla === 'suscripciones' || e.tabla === 'recibos' || e.tabla === 'asignar')).toBe(false);
  });

  test('con plan y sin marcarlo cobrado, el primer recibo queda pendiente', async ({ page }) => {
    const escrituras = await montar(page);
    await abrirAlta(page);
    await page.getByLabel('Nombre', { exact: true }).fill('Marta');
    await page.getByLabel('Apellidos', { exact: true }).fill('Vidal');
    await page.getByRole('button', { name: 'Asignar plan o bono' }).click();
    const ventana = page.getByRole('dialog');
    await ventana.getByRole('combobox').selectOption('plan-1');
    await expect(ventana.getByRole('radio', { name: /Pendiente de cobro/ })).toBeChecked();
    await ventana.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByTestId('nuevo-cliente')).toContainText('Pendiente de cobro');
    expect(escrituras).toHaveLength(0);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Crear cliente' }).click();
    // El plan sale al servidor (que crea los recibos PENDIENTES) y, sin marcarlo cobrado, no se pide cobro.
    await expect.poll(() => escrituras.filter(e => e.tabla === 'asignar').length).toBe(1);
    expect(JSON.parse(escrituras.find(e => e.tabla === 'asignar')!.cuerpo)).toMatchObject({ planId: 'plan-1', modo: 'NORMAL' });
    expect(escrituras.filter(e => e.tabla === 'recibos' || e.tabla === 'suscripciones')).toHaveLength(0);
    // Y después, la opción de ponerle en un grupo, sin obligar.
    await expect(page.getByRole('button', { name: 'Asignar a un grupo' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Ahora no' })).toBeVisible();
    expect(escrituras.filter(e => e.tabla === 'cobro')).toHaveLength(0);
  });

  test('la nota y las etiquetas se guardan después, con el id creado', async ({ page }) => {
    const escrituras = await montar(page);
    await abrirAlta(page);
    await page.getByLabel('Nombre', { exact: true }).fill('Marta');
    await page.getByLabel('Apellidos', { exact: true }).fill('Vidal');
    await page.getByRole('button', { name: 'Editar notas' }).click();
    await page.getByRole('textbox', { name: 'Nota' }).fill('Viene con su hermana');
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
    await page.getByRole('button', { name: 'Agregar etiquetas' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Embajadora' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Listo' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Crear cliente' }).click();
    await expect.poll(() => escrituras.some(e => e.tabla === 'notas_internas')).toBe(true);
    const alta = escrituras.find(e => e.tabla === 'socios' && e.metodo === 'POST')!;
    const id = /soc-[^"]+/.exec(alta.cuerpo)![0];
    expect(escrituras.find(e => e.tabla === 'notas_internas')!.cuerpo).toContain(id);
    await expect.poll(() => escrituras.some(e => e.tabla === 'socios' && e.metodo === 'PATCH' && e.cuerpo.includes('Embajadora'))).toBe(true);
    expect(escrituras.filter(e => e.tabla === 'socios' && e.metodo === 'POST')).toHaveLength(1);
  });

  test('sin permiso no hay NIF, firma ni plan', async ({ page }) => {
    await montar(page, 'MANAGER');
    await abrirAlta(page);
    await expect(page.getByText('Datos de facturación')).toHaveCount(0);
    await expect(page.getByText('Firma del cliente (opcional)')).toHaveCount(0);
    await expect(page.getByText('Asignar plan o bono')).toHaveCount(0);
  });
});

test.describe('Ficha de cliente (panel nuevo)', () => {
  test('franja, plan, próxima clase con su estado y grupos de plazas fijas', async ({ page }) => {
    await montar(page);
    await page.goto('/clientas/soc-1');
    const ficha = page.getByTestId('ficha-cliente');
    await expect(ficha.getByRole('heading', { name: 'Lucía Ferrer Soler' })).toBeVisible({ timeout: 90_000 });
    for (const t of ['Plan', 'Próxima clase', 'Última asistencia', 'Pendiente de cobro']) {
      await expect(ficha.locator('dt', { hasText: t }).first()).toBeVisible();
    }
    await expect(ficha.getByText('Plan y próxima clase')).toBeVisible();
    await expect(ficha.getByText('Confirmada')).toBeVisible();
    await expect(ficha.getByText('En lista de espera')).toBeVisible();
    await expect(ficha.getByText('Reformer · lunes 19:30 · Plaza fija')).toBeVisible();
    // La plaza dada de baja no es un grupo, y una etiqueta tampoco.
    await expect(ficha.getByText(/jueves 09:00/)).toHaveCount(0);
    await expect(ficha.getByText(/Mañanas · .*Plaza fija/)).toHaveCount(0);
    await expect(ficha.getByText('NIF: 12345678Z')).toBeVisible();
    await expect(ficha.getByRole('tab')).toHaveCount(0);
    await ficha.getByRole('button', { name: 'Más acciones' }).click();
    for (const s of ['Reservas', 'Pagos', 'Salud', 'Documentos', 'Datos y permisos']) {
      await expect(page.getByRole('menuitem', { name: s, exact: true })).toBeVisible();
    }
    await page.getByRole('menuitem', { name: 'Pagos', exact: true }).click();
    await expect(page).toHaveURL(/pestana=pagos/);
    await ficha.getByRole('button', { name: 'Volver a su ficha' }).click();
    await expect(ficha.getByText('Actividad')).toBeVisible();
  });

  test('sin permiso financiero ni de datos privados', async ({ page }) => {
    await montar(page, 'MANAGER');
    await page.goto('/clientas/soc-1');
    const ficha = page.getByTestId('ficha-cliente');
    await expect(ficha.getByRole('heading', { name: 'Lucía Ferrer Soler' })).toBeVisible({ timeout: 90_000 });
    await expect(ficha.locator('dt', { hasText: 'Clases este mes' })).toBeVisible();
    await expect(ficha.getByText('Pendiente de cobro')).toHaveCount(0);
    await expect(ficha.getByText('Datos de facturación')).toHaveCount(0);
    await expect(ficha.getByText(/NIF/)).toHaveCount(0);
    const mas = ficha.getByRole('button', { name: 'Más acciones' });
    if (await mas.count()) {
      await mas.click();
      await expect(page.getByRole('menuitem', { name: 'Pagos', exact: true })).toHaveCount(0);
    }
  });
});

const CAPTURAS = process.env.CAPTURAS;
test.describe('capturas', () => {
  test.skip(!CAPTURAS, 'solo con CAPTURAS=<carpeta>');
  for (const v of [{ n: 'escritorio', width: 1440, height: 1000 }, { n: 'movil', width: 390, height: 844 }]) {
    test(v.n, async ({ page }) => {
      // Ventana alta en vez de `fullPage`: el panel desplaza por dentro y la captura salía cortada.
      await page.setViewportSize({ width: v.width, height: v.n === 'movil' ? 1560 : 1240 });
      await montar(page);
      await page.addInitScript(() => localStorage.setItem('tentare-cookies', 'rechazadas'));
      await abrirAlta(page);
      await page.getByLabel('Nombre', { exact: true }).fill('Marta');
      await page.getByLabel('Apellidos', { exact: true }).fill('Vidal Roig');
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${CAPTURAS}/nuevo-cliente-${v.n}.png`, animations: 'disabled' });
      await page.goto('/clientas/soc-1');
      await expect(page.getByTestId('ficha-cliente').getByRole('heading', { name: 'Lucía Ferrer Soler' })).toBeVisible({ timeout: 90_000 });
      if (v.n === 'movil') await page.setViewportSize({ width: v.width, height: 2020 });
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `${CAPTURAS}/ficha-cliente-${v.n}.png`, animations: 'disabled' });
    });
  }
});
