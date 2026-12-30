import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Membresías › Contratadas (dic-2026): lo que tiene cada cliente, con los MISMOS
// flujos que su ficha (`components/membresias/gestion-membresia.tsx`).
//
// Lo que fija este spec, con datos ficticios y Supabase simulado (nunca contra
// producción, sin cobros reales):
//  - La lista: estado, saldo y próximo cobro; «Requieren atención» con la deuda.
//  - ⚠️ Decisión de producto (Marcos, 20-dic-2026): un bono complementario CONVIVE
//    con la cuota, sea manual o de Stripe. Se prueba con el CUERPO de la petición
//    al servidor (`cancelar: []`) y con el contador de escrituras directas a
//    `suscripciones` (cero): un test que solo mirase la pantalla pasaría igual con
//    el bug delante. Sustituir la cuota es elegir otra cuota: `cancelar` la lleva.
//  - Permisos: propietaria y recepción ven «Contratadas»; gerencia no (saldos y
//    recibos son finanzas, como la pestaña «Pagos» de la ficha).
//  - Móvil (390 px): la lista se lee como lista, no como tabla cortada.
//  - El enlace viejo /membresias lleva a la misma pantalla.
// ─────────────────────────────────────────────────────────────────────────────

const AUTH_UID = 'auth-e2e-duena';
const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';

const STUDIO_ROW = {
  id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro',
  owner_auth_user_id: AUTH_UID, email: 'cloe@example.com', moneda: 'EUR',
};

const socio = (id: string, nombre: string, apellidos: string) => ({
  id, studio_id: STUDIO_ID, nombre, apellidos, email: `${nombre.toLowerCase()}@example.com`, telefono: null,
  activo: true, fecha_alta: '2026-01-10T09:00:00+00:00', campos_extra: {},
});
const SOCIOS = [socio('soc-ana', 'Ana', 'Gil'), socio('soc-bea', 'Bea', 'Ruiz'), socio('soc-carla', 'Carla', 'Soto'), socio('soc-dora', 'Dora', 'Vidal'), socio('soc-eva', 'Eva', 'Mora')];

const PLANES = [
  { id: 'plan-cuota', studio_id: STUDIO_ID, nombre: 'Cuota 2 clases', descripcion: null, precio: 59, tipo: 'MENSUAL', sesiones: null, validez_dias: null, limite_semanal: 2, activo: true },
  { id: 'plan-cuota-plus', studio_id: STUDIO_ID, nombre: 'Cuota ilimitada', descripcion: null, precio: 89, tipo: 'MENSUAL', sesiones: null, validez_dias: null, limite_semanal: null, activo: true },
  { id: 'plan-bono', studio_id: STUDIO_ID, nombre: 'Bono 5 Reformer', descripcion: null, precio: 70, tipo: 'BONO', sesiones: 5, validez_dias: 60, limite_semanal: null, activo: true },
];

// Fechas lejos de hoy para que el estado no dependa del día en que corre el test.
const SUSCRIPCIONES = [
  // Cuota MANUAL (la renueva Tentare): Ana.
  { id: 'sus-ana', studio_id: STUDIO_ID, socio_id: 'soc-ana', plan_id: 'plan-cuota', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: '2099-01-31', sesiones_restantes: null, stripe_subscription_id: null },
  // Cuota de STRIPE: Bea.
  { id: 'sus-bea', studio_id: STUDIO_ID, socio_id: 'soc-bea', plan_id: 'plan-cuota', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: '2099-01-31', sesiones_restantes: null, stripe_subscription_id: 'sub_ficticia_e2e' },
  // Bono con un recibo pendiente: Carla (requiere atención).
  { id: 'sus-carla', studio_id: STUDIO_ID, socio_id: 'soc-carla', plan_id: 'plan-bono', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: '2099-03-01', sesiones_restantes: 3, stripe_subscription_id: null },
  // Cuota EN PAUSA: Dora (no sale en «En vigor»).
  { id: 'sus-dora', studio_id: STUDIO_ID, socio_id: 'soc-dora', plan_id: 'plan-cuota', estado: 'PAUSADA', fecha_inicio: '2026-01-01', fecha_fin: '2099-01-31', sesiones_restantes: null, stripe_subscription_id: null },
  // Cuota CANCELADA: Eva (se reactiva con el importe que diga el servidor).
  { id: 'sus-eva', studio_id: STUDIO_ID, socio_id: 'soc-eva', plan_id: 'plan-cuota', estado: 'CANCELADA', fecha_inicio: '2026-01-01', fecha_fin: '2026-02-01', sesiones_restantes: null, stripe_subscription_id: null },
];
const RECIBOS = [
  { id: 'rec-carla', studio_id: STUDIO_ID, socio_id: 'soc-carla', suscripcion_id: 'sus-carla', concepto: 'Bono 5 Reformer', importe: 70, estado: 'PENDIENTE', fecha_vencimiento: '2026-01-01', fecha_cobro: null, fecha_devolucion: null, intentos_reintento: 0 },
];

// Reservas de Carla (bono `sus-carla`): una futura que gasta de su bono, otra sin bono registrado y una pasada.
const TIPOS_CLASE = [{ id: 'tc-ref', studio_id: STUDIO_ID, nombre: 'Reformer', duracion_min: 50, color: '#F7A6C4' }];
const sesionRow = (id: string, inicio: string) => ({
  id, studio_id: STUDIO_ID, tipo_clase_id: 'tc-ref', sala_id: null, instructor_id: null, inicio, fin: inicio.replace('T09:', 'T10:'),
  aforo_maximo: 10, cancelada: false, notas: null,
});
const SESIONES = [sesionRow('ses-fut-1', '2099-01-10T09:00:00+00:00'), sesionRow('ses-fut-2', '2099-01-12T09:00:00+00:00'), sesionRow('ses-pas', '2026-12-01T09:00:00+00:00')];
const reservaRow = (id: string, sesion: string, estado: string, bono: string | null) => ({
  id, studio_id: STUDIO_ID, sesion_id: sesion, socio_id: 'soc-carla', estado, bono_suscripcion_id: bono, creado_en: '2026-11-30T08:00:00+00:00',
});
const RESERVAS = [reservaRow('res-fut-1', 'ses-fut-1', 'CONFIRMADA', 'sus-carla'), reservaRow('res-fut-2', 'ses-fut-2', 'CONFIRMADA', null), reservaRow('res-pas', 'ses-pas', 'ASISTIDA', 'sus-carla')];
// El libro de su bono, como lo devuelve el servidor (lib/student/mis-bonos-servidor.ts).
const LIBRO = {
  movimientos: [
    { id: '00000000-0000-4000-8000-000000000002', clase: 'consumo', delta: -1, saldoDespues: 4, fecha: '2026-12-01T09:00:00Z', estadoReserva: 'ASISTIDA', claseInfo: { nombre: 'Reformer', inicio: '2026-12-01T09:00:00Z', fecha: '2026-12-01' } },
    { id: '00000000-0000-4000-8000-000000000001', clase: 'compra', delta: 5, saldoDespues: 5, fecha: '2026-11-30T08:00:00Z' },
  ],
  hayMas: false, cuadra: false, historialCompleto: true, desde: '2026-11-30T08:00:00Z',
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

type Rol = 'PROPIETARIO' | 'RECEPCION' | 'MANAGER';

async function montar(page: Page, opciones: { rol?: Rol; ruta?: string; alRenovarPosible?: boolean } = {}) {
  const rol = opciones.rol ?? 'PROPIETARIO';
  await page.addInitScript(([key, uid]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: { id: uid, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [STORAGE_KEY, AUTH_UID] as const);

  const altas: { planId: string; cancelar: string[]; socioId: string }[] = [];
  const escrituras: { metodo: string; url: string }[] = [];

  // Playwright resuelve en orden INVERSO al de registro: lo general, primero.
  await page.route('**/api/**', route => json(route, {}));
  await page.route('**/rest/v1/**', route => json(route, []));
  await page.route('**/api/layout**', route => json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', route => json(route, { bloqueado: false }));
  await page.route('**/api/theme**', route => json(route, { primary: '#6D28D9', secondary: '#7C3AED', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/studios**', route => json(route, rol === 'PROPIETARIO' ? STUDIO_ROW : { ...STUDIO_ROW, owner_auth_user_id: 'otra-cuenta' }));
  if (rol !== 'PROPIETARIO') {
    await page.route('**/rest/v1/instructores**', route => json(route, [
      { id: 'ins-e2e', studio_id: STUDIO_ID, nombre: 'Equipo E2E', activo: true, rol, color: '#8B7355', auth_user_id: AUTH_UID },
    ]));
  }
  await page.route('**/rest/v1/rpc/current_studio_id', route => json(route, STUDIO_ID));
  await page.route('**/rest/v1/socios**', route => json(route, SOCIOS));
  await page.route('**/rest/v1/planes_tarifa**', route => json(route, PLANES));
  await page.route('**/rest/v1/recibos**', route => json(route, route.request().method() === 'GET' ? RECIBOS : []));
  await page.route('**/rest/v1/suscripciones**', route => {
    const req = route.request();
    if (req.method() !== 'GET') { escrituras.push({ metodo: req.method(), url: req.url() }); return json(route, [], 204); }
    return json(route, SUSCRIPCIONES);
  });
  await page.route('**/api/suscripciones/asignar', route => {
    const cuerpo = JSON.parse(route.request().postData() || '{}') as { planId: string; cancelar: string[]; socioId: string; suscripcion: { id: string }; reciboCuota: { id: string; concepto: string; importe: number; fechaVencimiento: string } | null };
    altas.push({ planId: cuerpo.planId, cancelar: cuerpo.cancelar, socioId: cuerpo.socioId });
    const cuota = cuerpo.reciboCuota ? { ...cuerpo.reciboCuota, suscripcionId: cuerpo.suscripcion.id } : null;
    return json(route, { yaHecho: false, reciboCuota: cuota, reciboMatricula: null, matriculaEximida: false });
  });

  // Reactivar: sin `confirmar` el servidor solo dice el caso y el importe; con él, reactiva.
  const reactivaciones: { suscripcionId: string; confirmar: boolean; importeEsperado?: number; casoEsperado?: string }[] = [];
  await page.route('**/api/suscripciones/reactivar', route => {
    const cuerpo = JSON.parse(route.request().postData() || '{}') as { suscripcionId: string; confirmar: boolean; importeEsperado?: number; casoEsperado?: string };
    reactivaciones.push(cuerpo);
    return json(route, {
      confirmado: cuerpo.confirmar, caso: 'NUEVO_CICLO', frase: 'Su periodo acabó: empieza un ciclo nuevo con su recibo.', importe: 59,
      reciboId: cuerpo.confirmar ? 'rec-eva' : null, fechaFin: cuerpo.confirmar ? '2099-02-01' : null, sesionesRestantes: null, recibo: null,
    });
  });

  // Cambiar de cuota sin ciclo nuevo: el panel lo pregunta al servidor (contrato §4, solo lectura)
  // y aquí el servidor dice que no se puede (subida de precio, ajuste apagado), así que no hay diálogo.
  const simulacionesCambio: { url: string; body: Record<string, unknown> }[] = [];
  const cambiosAlRenovar: Record<string, unknown>[] = [];
  await page.route(/\/api\/suscripciones\/cambiar-(con-diferencia|al-renovar)$/, route => {
    const body = JSON.parse(route.request().postData() || '{}') as Record<string, unknown>;
    const alRenovar = route.request().url().endsWith('al-renovar');
    if (body.simular !== true) {
      if (alRenovar && opciones.alRenovarPosible) {
        cambiosAlRenovar.push(body);
        return json(route, { suscripcionId: 'sus-ana-nueva', fechaRenovacion: '2099-01-31', yaHecho: false });
      }
      escrituras.push({ metodo: route.request().method(), url: route.request().url() });
      return json(route, {}, 500);
    }
    simulacionesCambio.push({ url: route.request().url(), body });
    if (alRenovar && opciones.alRenovarPosible) {
      // Lo que devolvería `simulacionCambioAlRenovar` (lib/membresias/simulacion.ts) con fin 2099-01-31.
      return json(route, {
        version_contrato: 1, accion: 'cambio', modo: 'al_renovar', posible: true, importe_ahora: { total: 0, desglose: [] },
        ultimo_cargo: null, proximo_cargo: { fecha: '2099-02-01', importe: 89 }, ultimo_acceso: null, ancla: '2099-01-31',
        saldo: null, reservas: null, motivos: [],
        no_predecible: [{ campo: 'reservas', codigo: 'RESERVAS_NO_SE_REVISAN_AL_CAMBIAR' }],
        confirmar: { fechaRenovacionEsperada: '2099-01-31', precioNuevoEsperado: 89 },
      });
    }
    const motivo = alRenovar ? 'SUBIDA_AL_RENOVAR' : 'AJUSTE_APAGADO';
    return json(route, {
      version_contrato: 1, accion: 'cambio', modo: 'ahora', posible: false, importe_ahora: null,
      ultimo_cargo: null, proximo_cargo: null, ultimo_acceso: null, ancla: null, saldo: null, reservas: null,
      motivos: [{ codigo: motivo }], no_predecible: [], confirmar: {},
    });
  });

  await page.route('**/rest/v1/tipos_clase**', route => json(route, TIPOS_CLASE));
  await page.route('**/rest/v1/sesiones**', route => json(route, route.request().method() === 'GET' ? SESIONES : []));
  await page.route('**/rest/v1/reservas**', route => json(route, route.request().method() === 'GET' ? RESERVAS : []));
  const lecturasLibro: { suscripcionId: string }[] = [];
  await page.route('**/api/membresias/movimientos', route => {
    lecturasLibro.push(JSON.parse(route.request().postData() || '{}'));
    return json(route, LIBRO);
  });

  await page.goto(opciones.ruta ?? '/productos?tab=contratadas');
  return { altas, escrituras, reactivaciones, lecturasLibro, simulacionesCambio, cambiosAlRenovar };
}

async function asignarDesdeContratadas(page: Page, cliente: string, tarifa: string) {
  await page.getByTestId('asignar-membresia').click();
  await page.getByTestId('selector-cliente').getByRole('button', { name: new RegExp(cliente) }).click();
  const dialogo = page.getByTestId('dialogo-asignar-plan');
  await expect(dialogo).toBeVisible();
  return { dialogo, elegir: () => dialogo.getByRole('button', { name: new RegExp(tarifa) }).click() };
}

test.describe('Membresías › Clientas con plan', () => {
  test('lista estado, saldo y próximo cobro; «Requieren atención» enseña la deuda', async ({ page }) => {
    await montar(page);
    const lista = page.getByTestId('membresias-contratadas');
    await expect(lista).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Clientas con plan', level: 1 })).toBeVisible();

    const filas = page.getByTestId('fila-contratada');
    await expect(filas).toHaveCount(3);
    // La de Stripe dice que la cobra Stripe, sin inventar el importe (cupones, impuestos: lo decide Stripe).
    await expect(filas.filter({ hasText: 'Bea Ruiz' })).toContainText('Lo cobra Stripe');
    await expect(filas.filter({ hasText: 'Bea Ruiz' })).not.toContainText('59,00');
    await expect(filas.filter({ hasText: 'Ana Gil' })).toContainText('59');

    await page.getByTestId('filtro-atencion').click();
    await expect(filas).toHaveCount(1);
    await expect(filas.first()).toContainText('Carla Soto');
    await expect(lista).toContainText('70,00 € pendientes de cobro');

    // El detalle: datos, recibos y las acciones de la ficha.
    await filas.first().click();
    const detalle = page.getByTestId('detalle-membresia');
    await expect(detalle).toBeVisible();
    await expect(detalle.getByTestId('recibos-membresia')).toContainText('70');
    await expect(detalle.getByTestId('acciones-membresia').getByRole('button', { name: 'Dar de baja' })).toBeVisible();
    await expect(detalle.getByRole('link', { name: /Cobrar o ver todos sus pagos/ })).toHaveAttribute('href', '/clientas/soc-carla?pestana=pagos');

    // Ayuda contextual a la vista.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cómo funciona esta lista' }).click();
    await expect(page.getByTestId('ayuda-contratadas')).toContainText('Próximo cobro');
  });

  test('⚠️ un bono a quien tiene cuota MANUAL se suma: no la cancela ni la toca', async ({ page }) => {
    const { altas, escrituras } = await montar(page);
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    const { dialogo, elegir } = await asignarDesdeContratadas(page, 'Ana Gil', 'Bono 5 Reformer');

    // Antes de elegir, cada opción dice lo que hace con su cuota.
    await expect(dialogo.getByRole('button', { name: /Bono 5 Reformer/ }).getByTestId('efecto-en-cuota'))
      .toHaveText('Se suma a su cuota «Cuota 2 clases»: no la cambia ni cambia su próximo cobro');
    await expect(dialogo.getByRole('button', { name: /Cuota ilimitada/ }).getByTestId('efecto-en-cuota'))
      .toHaveText('Sustituye a su cuota «Cuota 2 clases»');

    await elegir();
    await expect.poll(() => altas.length, { timeout: 10_000 }).toBe(1);
    expect(altas[0]).toEqual({ planId: 'plan-bono', cancelar: [], socioId: 'soc-ana' });
    // Ninguna escritura directa a suscripciones: la cuota no se pausa, cancela ni mueve.
    expect(escrituras).toEqual([]);
  });

  test('⚠️ un bono a quien tiene cuota de STRIPE se suma igual (sin cobros reales)', async ({ page }) => {
    const { altas, escrituras } = await montar(page);
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    const { dialogo, elegir } = await asignarDesdeContratadas(page, 'Bea Ruiz', 'Bono 5 Reformer');

    // Sustituir una cuota de Stripe desde aquí la dejaría cobrando en Stripe: la opción no se puede elegir.
    const otraCuota = dialogo.getByRole('button', { name: /Cuota ilimitada/ });
    await expect(otraCuota).toBeDisabled();
    await expect(otraCuota.getByTestId('efecto-en-cuota')).toHaveText('Sustituiría a su cuota «Cuota 2 clases»');
    await expect(otraCuota.getByTestId('bloqueo-plan')).toHaveText('Su cuota la cobra Stripe: cancélala antes en Stripe para cambiarla por otra cuota');

    await elegir();
    await expect.poll(() => altas.length, { timeout: 10_000 }).toBe(1);
    expect(altas[0]).toEqual({ planId: 'plan-bono', cancelar: [], socioId: 'soc-bea' });
    expect(escrituras).toEqual([]);
  });

  test('sustituir la cuota es explícito: elegir otra cuota la manda cancelar', async ({ page }) => {
    const { altas, escrituras, simulacionesCambio } = await montar(page);
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    const { elegir } = await asignarDesdeContratadas(page, 'Ana Gil', 'Cuota ilimitada');
    await elegir();
    await expect.poll(() => altas.length, { timeout: 10_000 }).toBe(1);
    expect(altas[0]).toEqual({ planId: 'plan-cuota-plus', cancelar: ['sus-ana'], socioId: 'soc-ana' });
    // Antes se preguntó al servidor si cabía cambiar sin ciclo nuevo; solo se simuló, no se escribió nada por ahí.
    expect(simulacionesCambio.length).toBeGreaterThan(0);
    expect(simulacionesCambio.every(s => s.body.simular === true && s.body.planNuevoId === 'plan-cuota-plus')).toBe(true);
    expect(escrituras).toEqual([]);
  });

  test('cambiar al renovar enseña lo que simula el servidor y lo confirma con su fecha', async ({ page }) => {
    const { altas, escrituras, cambiosAlRenovar } = await montar(page, { alRenovarPosible: true });
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    const { elegir } = await asignarDesdeContratadas(page, 'Ana Gil', 'Cuota ilimitada');
    await elegir();
    const opcion = page.getByTestId('cambiar-al-renovar');
    await expect(opcion).toBeVisible({ timeout: 10_000 });
    // Fechas e importe salen de la simulación, no de una cuenta del navegador.
    await expect(opcion).toContainText('Hoy no se cobra ni se devuelve nada');
    await expect(opcion).toContainText('sigue hasta el 31 de enero con el plan nuevo: el 1 de febrero se cobra (89,00 €)');
    // Sin la diferencia simulada como posible no se ofrece cobrarla.
    await expect(page.getByTestId('cambiar-con-diferencia')).toHaveCount(0);
    expect(altas).toEqual([]);

    await opcion.click();
    await expect.poll(() => cambiosAlRenovar.length, { timeout: 10_000 }).toBe(1);
    expect(cambiosAlRenovar[0]).toEqual({
      socioId: 'soc-ana', suscripcionActualId: 'sus-ana', planNuevoId: 'plan-cuota-plus', fechaRenovacionEsperada: '2099-01-31', precioNuevoEsperado: 89,
    });
    expect(altas).toEqual([]);
    expect(escrituras).toEqual([]);
  });

  test('con la cuota en pausa no se le asigna otra cuota (volverían dos al terminar la pausa)', async ({ page }) => {
    const { altas } = await montar(page);
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('filtro-pausadas').click();
    await expect(page.getByTestId('fila-contratada')).toHaveCount(1);
    await expect(page.getByTestId('fila-contratada').first()).toContainText('Dora Vidal');
    const { dialogo } = await asignarDesdeContratadas(page, 'Dora Vidal', 'Cuota ilimitada');
    const cuota = dialogo.getByRole('button', { name: /Cuota ilimitada/ });
    await expect(cuota).toBeDisabled();
    await expect(cuota.getByTestId('bloqueo-plan')).toContainText('Tiene su cuota en pausa');
    // Un bono sí: convive.
    await expect(dialogo.getByRole('button', { name: /Bono 5 Reformer/ })).toBeEnabled();
    expect(altas).toEqual([]);
  });

  test('reactivar enseña antes el importe que dice el servidor y lo confirma tal cual', async ({ page }) => {
    const { reactivaciones } = await montar(page);
    await page.getByTestId('filtro-bajas').click();
    await page.getByTestId('fila-contratada').filter({ hasText: 'Eva Mora' }).click();
    await page.getByTestId('detalle-membresia').getByRole('button', { name: 'Reactivar' }).click();
    const dialogo = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: '¿Reactivar la suscripción?' });
    await expect(dialogo).toContainText('Su periodo acabó');
    await expect(dialogo).toContainText(/Importe: 59/);
    // Solo se ha consultado: nada reactivado aún.
    expect(reactivaciones).toEqual([{ suscripcionId: 'sus-eva', confirmar: false }]);
    await dialogo.getByRole('button', { name: /Reactivar · 59/ }).click();
    await expect.poll(() => reactivaciones.length).toBe(2);
    expect(reactivaciones[1]).toEqual({ suscripcionId: 'sus-eva', confirmar: true, importeEsperado: 59, casoEsperado: 'NUEVO_CICLO' });
  });

  test('en la ficha, reactivar enseña el mismo importe antes de confirmar', async ({ page }) => {
    const { reactivaciones } = await montar(page, { ruta: '/clientas/soc-eva' });
    await page.getByRole('button', { name: 'Reactivar', exact: true }).first().click();
    const dialogo = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: '¿Reactivar la suscripción?' });
    await expect(dialogo).toContainText(/Importe: 59/);
    expect(reactivaciones).toEqual([{ suscripcionId: 'sus-eva', confirmar: false }]);
    await dialogo.getByRole('button', { name: /Reactivar · 59/ }).click();
    await expect.poll(() => reactivaciones.length).toBe(2);
    expect(reactivaciones[1]).toMatchObject({ confirmar: true, importeEsperado: 59, casoEsperado: 'NUEVO_CICLO' });
  });

  test('el detalle enseña sus reservas, qué las cubre y el libro del saldo, sin escribir nada', async ({ page }) => {
    const { lecturasLibro, escrituras } = await montar(page);
    await page.getByTestId('fila-contratada').filter({ hasText: 'Carla Soto' }).click();
    const detalle = page.getByTestId('detalle-membresia');
    const reservas = detalle.getByTestId('reservas-de-membresia');
    await expect(reservas.getByTestId('reserva-membresia')).toHaveCount(3);
    await expect(reservas).toContainText('Gasta de esta membresía');
    await expect(reservas).toContainText('Cobertura no identificada');
    await expect(reservas).not.toContainText('Sin gastar saldo');
    await expect(reservas).toContainText('Clases recientes con gasto confirmado');
    // La lista no promete ser completa: lo dice.
    await expect(reservas.getByTestId('gastadas-no-exhaustiva')).toContainText('fuera de plazo');
    const libro = detalle.getByTestId('libro-saldo');
    await expect(libro.getByTestId('movimiento-saldo')).toHaveCount(2);
    await expect(libro).toContainText('Bono activado');
    await expect(libro).toContainText('Asistió');
    // Saldo vigente (contrato: 3) y el historial van por separado; el historial no lo explica entero y lo dice.
    await expect(libro.getByTestId('saldo-vigente')).toContainText('3 sesiones');
    await expect(libro.getByTestId('historial-no-explica')).toBeVisible();
    await expect(libro).toContainText('Quedaban 4');
    // En desarrollo React monta dos veces (StrictMode): lo que importa es que solo pide su libro.
    expect(lecturasLibro.length).toBeGreaterThan(0);
    for (const cuerpo of lecturasLibro) expect(cuerpo).toEqual({ suscripcionId: 'sus-carla', limite: 10 });
    expect(escrituras).toEqual([]);
  });

  test('un bono con saldo y sin movimientos registrados no se enseña como cero', async ({ page }) => {
    await montar(page);
    // Bono anterior al registro: saldo vigente 3 y ningún movimiento (ledger_conciliacion con fila → cuadra false).
    await page.route('**/api/membresias/movimientos', route => json(route, { movimientos: [], hayMas: false, cuadra: false, historialCompleto: true, desde: null }));
    await page.getByTestId('fila-contratada').filter({ hasText: 'Carla Soto' }).click();
    const libro = page.getByTestId('detalle-membresia').getByTestId('libro-saldo');
    await expect(libro.getByTestId('saldo-vigente')).toContainText('3 sesiones');
    await expect(libro.getByTestId('historial-sin-registro')).toContainText('no cero');
    await expect(libro.getByTestId('movimiento-saldo')).toHaveCount(0);
    await expect(libro.getByTestId('historial-no-explica')).toHaveCount(0);
    await expect(libro.getByTestId('saldo-vigente')).not.toContainText(/\b0 sesiones/);
  });

  test('una cuota no tiene libro de saldo: no se pide', async ({ page }) => {
    const { lecturasLibro } = await montar(page);
    await page.getByTestId('fila-contratada').filter({ hasText: 'Ana Gil' }).click();
    await expect(page.getByTestId('detalle-membresia').getByTestId('reservas-de-membresia')).toBeVisible();
    await expect(page.getByTestId('libro-saldo')).toHaveCount(0);
    expect(lecturasLibro).toEqual([]);
  });

  test('recepción ve «Clientas con plan», puede asignar y ve el libro del saldo', async ({ page }) => {
    await montar(page, { rol: 'RECEPCION' });
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('asignar-membresia')).toBeVisible();
    // Recepción también lleva el saldo: ve el libro del bono.
    await page.getByTestId('fila-contratada').filter({ hasText: 'Carla Soto' }).click();
    await expect(page.getByTestId('libro-saldo').getByTestId('movimiento-saldo')).toHaveCount(2);
  });

  test('gerencia no ve «Clientas con plan»: saldos y recibos son finanzas', async ({ page }) => {
    await montar(page, { rol: 'MANAGER' });
    await expect(page.getByRole('heading', { name: 'Membresías', level: 1 })).toBeVisible({ timeout: 30_000 });
    // Con una sola vista (el catálogo) no hay barra de pestañas: la URL ?tab=contratadas cae en el catálogo.
    await expect(page.getByText('Cuota 2 clases').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clientas con plan', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('membresias-contratadas')).toHaveCount(0);
  });

  test('el enlace viejo /membresias abre la misma pantalla', async ({ page }) => {
    await montar(page, { ruta: '/membresias?tab=contratadas' });
    await expect(page).toHaveURL(/\/productos\?tab=contratadas/, { timeout: 30_000 });
    await expect(page.getByTestId('membresias-contratadas')).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('Membresías › Clientas con plan en el móvil', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('se lee como lista y abre el detalle', async ({ page }) => {
    await montar(page);
    const filas = page.getByTestId('fila-contratada-movil');
    await expect(filas).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByTestId('fila-contratada').first()).toBeHidden();
    await filas.filter({ hasText: 'Ana Gil' }).click();
    await expect(page.getByTestId('detalle-membresia')).toBeVisible();
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(ancho, 'nada se sale por la derecha').toBeLessThanOrEqual(390);
  });
});

// Con la pausa en marcha no se puede «pausar» ni «reanudar»: aun así se tiene que poder cambiar, terminar y anular.
for (const rol of ['PROPIETARIO', 'RECEPCION'] as const) {
  for (const [estado, boton, confirmar] of [['ACTIVA', 'Terminar pausa', 'Terminar'], ['PROGRAMADA', 'Anular pausa', 'Anular']] as const) {
    test(`${rol}: una pausa ${estado.toLowerCase()} se puede cambiar y «${boton}» desde Contratadas`, async ({ page }) => {
      await montar(page, { rol });
      // Registrado después que el comodín del arnés (Playwright resuelve al revés) y antes de abrir la fila que lo pide.
      const escrituras: string[] = [];
      await page.route('**/api/socios/soc-dora/pausa', (r) => {
        if (r.request().method() !== 'GET') { escrituras.push(r.request().method()); return json(r, { ok: true }); }
        return json(r, {
          pausas: escrituras.length ? [] : [{ id: 'pau-dora', estado, desde: estado === 'ACTIVA' ? '2026-01-01' : '2098-01-01', vuelveEl: null, finalizadaEl: null, cuotaMensual: null, cobroAutomatico: false, cobrarDesde: '2026-01-01', creadaEn: '2026-01-01T08:00:00Z' }],
          cuotaPorDefecto: null, conMetodo: false,
        });
      });
      await page.getByTestId('filtro-pausadas').click({ timeout: 30_000 });
      await page.getByTestId('fila-contratada').filter({ hasText: 'Dora Vidal' }).click();
      const pausa = page.getByTestId('detalle-membresia').getByTestId('estado-pausa');
      await pausa.getByRole('button', { name: 'Cambiar' }).click({ timeout: 30_000 });
      const dialogo = page.getByTestId('dialogo-pausa');
      await expect(dialogo).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialogo).toBeHidden();
      await pausa.getByRole('button', { name: boton }).click();
      await page.getByRole('button', { name: confirmar, exact: true }).click();
      await expect(pausa).toHaveCount(0, { timeout: 15_000 });
      expect(escrituras).toEqual(['DELETE']);
    });
  }
}
