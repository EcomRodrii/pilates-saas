import { test, expect, type Page, type Route } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// La caja no dice «Cobrado» hasta que lo dice el banco.
//
// El TPV anterior tenía dos formas de mentir, y las dos eran un clic:
//   · en Bizum, un botón «Cobro realizado» que registraba la venta como pagada
//     sin preguntarle nada a Stripe (page.frozen.tsx:782);
//   · y un camino de respaldo que hacía lo mismo cuando el checkout ni siquiera
//     respondía (:468).
// Además `finalizarVenta()` no esperaba a que la escritura terminara: el
// overlay de «¡Cobrado!» salía antes de saber si la venta había llegado a la
// base de datos.
//
// ⚠️ Estos tests cuentan las PETICIONES, no solo miran la pantalla. Un test de
// camino de fallo sin contador es hueco: «no mintió» puede ser verdad
// simplemente porque no se intentó nada, y pasaría igual con la pantalla rota.
// Es la lección de #992/#994 que documenta .claude/tentare-os.md.
// ─────────────────────────────────────────────────────────────────────────────

const STUDIO_ID = 'studio-test';
const STORAGE_KEY = 'sb-example-auth-token';
const UID_DUENA = 'auth-e2e-duena';

const STUDIO_ROW = {
  id: STUDIO_ID, nombre: 'Pilates Centro', slug: 'pilates-centro',
  owner_auth_user_id: UID_DUENA, email: 'cloe@example.com', moneda: 'EUR',
  iva_por_defecto: 21,
};

const EQUIPO = [{
  id: 'ins-cloe', studio_id: STUDIO_ID, nombre: 'Cloe', activo: true,
  rol: 'PROPIETARIO', color: '#343825', auth_user_id: UID_DUENA,
}];

const SOCIOS = [
  { id: 'soc-1', studio_id: STUDIO_ID, nombre: 'María', apellidos: 'García',
    email: 'maria@example.com', activo: true, fecha_alta: '2026-01-10T09:00:00+00:00', campos_extra: {} },
];

// Lo que María debe. El contexto los carga por PostgREST, no por /api.
const RECIBOS = [
  { id: 'rec-cuota', studio_id: STUDIO_ID, socio_id: 'soc-1', suscripcion_id: null,
    concepto: 'Cuota de septiembre', importe: 60, estado: 'PENDIENTE',
    fecha_vencimiento: '2026-09-01', fecha_cobro: null, fecha_devolucion: null,
    intentos_reintento: 0, metodo_cobro: null },
];

const CATALOGO = {
  ivaDefecto: 21,
  cobro: { stripeConectado: true, datafonoEmparejado: true },
  productos: [
    { id: 'p-calcetines', nombre: 'Calcetines Pilates', descripcion: null, categoria: 'PRODUCTO',
      precio: 25, activo: true, stock: 10, stockMinimo: 5, ivaPct: 21,
      imagenUrl: null, sku: null, codigoBarras: null },
    { id: 'p-agotado', nombre: 'Botella agotada', descripcion: null, categoria: 'PRODUCTO',
      precio: 12.5, activo: true, stock: 0, stockMinimo: 0, ivaPct: 21,
      imagenUrl: null, sku: null, codigoBarras: null },
  ],
  planes: [
    { id: 'plan-bono', nombre: 'Bono Reformer 10', descripcion: null, precio: 80,
      tipo: 'BONO', sesiones: 10, validezDias: 90, ivaPct: 21 },
  ],
  caja: { id: 'caja-1', fondoInicial: 100, abiertaEn: '2026-09-07T08:00:00Z', abiertaPor: 'Cloe' },
  hoy: { ventas: 0, total: 0, ticketMedio: 0, porMetodo: [], ultimas: [] },
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function seedSesion(page: Page) {
  await page.addInitScript(([key, id]) => {
    localStorage.setItem(key, JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated',
        app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  }, [STORAGE_KEY, UID_DUENA] as const);
}

/** Contadores compartidos: lo que de verdad demuestra que un camino se recorrió. */
type Contadores = { ventas: number; confirmaciones: number; cuerpos: unknown[] };

async function montar(
  page: Page,
  manejarVenta: (route: Route, cuerpo: Record<string, unknown>) => Promise<void> | void,
  manejarConfirmar?: (route: Route, intento: number) => Promise<void> | void,
): Promise<Contadores> {
  const c: Contadores = { ventas: 0, confirmaciones: 0, cuerpos: [] };

  // ⚠️ El ORDEN importa y no es el intuitivo: Playwright da prioridad a la
  // ruta registrada MÁS TARDE. Los comodines van primero y lo específico
  // después, o el `**/api/**` se traga `/api/pos/venta` y todos los contadores
  // se quedan a cero — que es exactamente lo que pasó la primera vez.
  await page.route('**/rest/v1/**', (route) => json(route, []));
  await page.route('**/api/**', (route) => json(route, {}));

  await page.route('**/api/layout**', (route) =>
    json(route, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
  await page.route('**/api/billing/estado**', (route) => json(route, { bloqueado: false }));
  await page.route('**/api/billing/status**', (route) => json(route, { activa: true, plan: 'ESTUDIO', features: {} }));
  await page.route('**/api/theme**', (route) => json(route, { primary: '#343825', secondary: '#D9C29E', logoUrl: null, radius: 12 }));
  await page.route('**/rest/v1/rpc/current_studio_id', (route) => json(route, STUDIO_ID));
  await page.route('**/rest/v1/studios**', (route) => json(route, STUDIO_ROW));
  await page.route('**/rest/v1/instructores**', (route) => json(route, EQUIPO));
  await page.route('**/rest/v1/socios**', (route) => json(route, SOCIOS));
  await page.route('**/rest/v1/recibos**', (route) => json(route, RECIBOS));

  await page.route('**/api/pos/catalogo**', (route) => json(route, CATALOGO));
  await page.route('**/api/pos/caja**', (route) => json(route, { caja: CATALOGO.caja, esperado: 100, movimientos: [] }));
  await page.route('**/api/pos/venta/confirmar', async (route) => {
    c.confirmaciones++;
    if (manejarConfirmar) await manejarConfirmar(route, c.confirmaciones);
    else await json(route, { ventaId: 'v1', numero: 1, estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO', total: 0 });
  });
  // La de venta va la ÚLTIMA porque `**/api/pos/venta/confirmar` también casa
  // con `**/api/pos/venta**`; registrando esta después, la más genérica de las
  // dos gana para la ruta exacta y la de confirmar sigue atendida por la suya.
  await page.route('**/api/pos/venta', async (route) => {
    c.ventas++;
    const cuerpo = JSON.parse(route.request().postData() ?? '{}');
    c.cuerpos.push(cuerpo);
    await manejarVenta(route, cuerpo);
  });

  await seedSesion(page);
  return c;
}

async function abrirCaja(page: Page) {
  await page.goto('/pos');
  await expect(page.getByPlaceholder(/Buscar artículo/i)).toBeVisible({ timeout: 30_000 });
}

async function anadirCalcetines(page: Page) {
  // Ancla al principio del nombre accesible: los botones ± del ticket llevan
  // el artículo en su aria-label («Añadir una unidad de Calcetines Pilates»),
  // que es lo correcto para un lector de pantalla pero casa con un `/…/` suelto.
  await page.getByRole('button', { name: /^Calcetines Pilates/ }).click();
}

// ─── Efectivo ────────────────────────────────────────────────────────────────

test('el cambio que enseña es el correcto, y sale del servidor', async ({ page }) => {
  const c = await montar(page, (route) =>
    json(route, {
      ventaId: 'v1', numero: 1, subtotal: 50, descuento: 0, baseImponible: 41.32,
      ivaTotal: 8.68, total: 50, cambio: 50, estado: 'PAGADA', pagoEstado: 'PAGADO',
      entrega: { bonos: 0, creditos: 0, facturaSellada: true, avisos: [] },
    }));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await anadirCalcetines(page);

  await expect(page.getByRole('button', { name: /Cobrar/ })).toBeVisible();
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();

  // 100 € por un total de 50 € → 50 € de vuelta.
  await page.getByLabel('¿Con cuánto paga?').fill('100');
  await expect(page.getByText('Cambio')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar pago' }).click();

  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Devuelve')).toBeVisible();

  // El contador prueba que la venta se INTENTÓ de verdad, y el cuerpo prueba
  // que se mandaron ids y cantidades, nunca importes.
  expect(c.ventas).toBeGreaterThan(0);
  const cuerpo = c.cuerpos[0] as Record<string, unknown>;
  expect(cuerpo.metodoPago).toBe('EFECTIVO');
  expect(JSON.stringify(cuerpo.lineas)).toContain('p-calcetines');
  expect(JSON.stringify(cuerpo)).not.toContain('"precio":25');
  expect(cuerpo).not.toHaveProperty('total');
  expect(cuerpo).not.toHaveProperty('subtotal');
});

test('no deja confirmar en efectivo si lo entregado no llega', async ({ page }) => {
  const c = await montar(page, (route) => json(route, {}));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();

  await page.getByLabel('¿Con cuánto paga?').fill('10');
  await expect(page.getByText('Falta')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar pago' })).toBeDisabled();

  // Y no se ha llamado al servidor: el ticket sigue vivo, nada se registró.
  expect(c.ventas).toBe(0);
});

// ─── Datáfono: el corazón del asunto ─────────────────────────────────────────

test('mientras espera al datáfono NUNCA dice que se ha cobrado', async ({ page }) => {
  const c = await montar(
    page,
    (route) => json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: 'pi_123', url: null },
    }),
    // El servidor sigue diciendo que no está confirmado.
    (route) => json(route, { ventaId: 'v1', numero: 1, estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO', total: 25 }),
  );

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();

  await expect(page.getByText(/Esperando la confirmación del banco/i)).toBeVisible({ timeout: 15_000 });

  // Se deja correr el polling y se vuelve a mirar: en ningún momento aparece
  // «Cobrado», ni el ticket se vacía.
  await page.waitForTimeout(4_000);
  await expect(page.getByText('Cobrado', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Devuelve')).toHaveCount(0);

  // Y se ha PREGUNTADO de verdad, más de una vez. Sin esto, el test pasaría
  // igual con el polling roto.
  expect(c.ventas).toBe(1);
  expect(c.confirmaciones).toBeGreaterThan(1);
});

test('si el datáfono rechaza la tarjeta, lo dice y no da la venta por buena', async ({ page }) => {
  const c = await montar(
    page,
    (route) => json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: 'pi_123', url: null },
    }),
    (route) => json(route, {
      ventaId: 'v1', numero: 1, estado: 'ANULADA', pagoEstado: 'RECHAZADO',
      total: 25, motivo: 'La tarjeta ha sido rechazada.',
    }),
  );

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();

  await expect(page.getByText(/No se ha completado el cobro/i)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/rechazada/i)).toBeVisible();
  await expect(page.getByText('Cobrado', { exact: true })).toHaveCount(0);

  expect(c.ventas).toBe(1);
  expect(c.confirmaciones).toBeGreaterThan(0);
});

test('⚠️ tras un rechazo, «Probar otra vez» es un intento NUEVO: otra clave, otra venta', async ({ page }) => {
  // La venta rechazada queda ANULADA en el servidor. Con la misma clave, el
  // servidor devolvía esa venta muerta y el segundo intento fallaba al instante
  // («Esta venta ya estaba registrada…»). Solo se estrena intento con la
  // anulación CONFIRMADA: un fallo de red mantiene la clave (test de abajo).
  const c = await montar(
    page,
    (route) => json(route, {
      ventaId: `v${c.ventas}`, numero: c.ventas, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: `pi_${c.ventas}`, url: null },
    }),
    (route) => json(route, {
      ventaId: 'v1', numero: 1, estado: 'ANULADA', pagoEstado: 'RECHAZADO',
      total: 25, motivo: 'El banco ha rechazado la tarjeta. No se ha cobrado nada: prueba con otra.',
    }),
  );

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect(page.getByText(/rechazado la tarjeta/i)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Probar otra vez' }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect.poll(() => c.ventas, { timeout: 15_000 }).toBe(2);

  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(
    a.idempotenciaClave,
    'tras una venta ANULADA, el siguiente intento no puede recibir la venta muerta',
  ).not.toBe(b.idempotenciaClave);
  expect(c.confirmaciones).toBeGreaterThan(0);
});

test('⚠️ venta anulada SIN el cobro cerrado (ERROR): «Probar otra vez» NO estrena intento', async ({ page }) => {
  // Con ERROR el cobro puede seguir vivo (no llegó a guardarse su referencia, o lo
  // anuló el aviso de Stripe sin cerrarlo): un intento nuevo sería un segundo cobro.
  // El servidor devuelve la misma venta y lo dice.
  const c = await montar(
    page,
    (route) => json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: 'pi_1', url: null },
    }),
    (route) => json(route, {
      ventaId: 'v1', numero: 1, estado: 'ANULADA', pagoEstado: 'ERROR', total: 25, motivo: 'El cobro no llegó a iniciarse.',
    }),
  );

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect(page.getByText(/no llegó a iniciarse/i)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Probar otra vez' }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect.poll(() => c.ventas, { timeout: 15_000 }).toBe(2);
  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(a.idempotenciaClave, 'sin el cobro cerrado, el intento se mantiene').toBe(b.idempotenciaClave);
});

test('⚠️ el datáfono no respondía: con el intento CERRADO, «Probar otra vez» estrena clave', async ({ page }) => {
  // El servidor canceló el cobro en Stripe (o no llegó a crearse) y lo dice con
  // `INTENTO_CERRADO`. Con la misma clave devolvía la venta anulada, y con el
  // datáfono ya encendido la Caja seguía diciendo «no responde».
  const c = await montar(page, (route) => (c.ventas === 1
    ? json(route, {
      error: 'El datáfono Mostrador no responde. Comprueba que está encendido y conectado al wifi, y vuelve a intentarlo.',
      codigo: 'INTENTO_CERRADO',
    }, 409)
    : json(route, {
      ventaId: 'v2', numero: 2, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: 'pi_2', url: null },
    })));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect(page.getByText(/no responde/i)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Probar otra vez' }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect.poll(() => c.ventas, { timeout: 15_000 }).toBe(2);
  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(a.idempotenciaClave, 'con el intento cerrado, el siguiente es nuevo').not.toBe(b.idempotenciaClave);
});

test('⚠️ el envío al datáfono falló SIN el intento cerrado: «Probar otra vez» mantiene la clave', async ({ page }) => {
  // Sin `INTENTO_CERRADO` el cobro podría seguir vivo (no se pudo cancelar):
  // otra clave sería otro cobro.
  const c = await montar(page, (route) => json(route, { error: 'No se pudo enviar el importe al datáfono.' }, 409));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect(page.getByText(/No se pudo enviar el importe/i)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Probar otra vez' }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect.poll(() => c.ventas, { timeout: 15_000 }).toBe(2);
  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(a.idempotenciaClave, 'sin el intento cerrado, se mantiene').toBe(b.idempotenciaClave);
});

test('⚠️ «Cancelar el cobro» sin la cancelación confirmada: sigue esperando y NO ofrece otro método', async ({ page }) => {
  // El servidor no ha podido cancelar (el datáfono sigue con el cobro, p. ej.
  // pidiendo el PIN): volver a elegir método invitaba a cobrar dos veces.
  let cancelaciones = 0;
  const c = await montar(
    page,
    (route) => json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: null,
      estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO',
      pago: { referencia: 'pi_1', url: null },
    }),
    async (route) => {
      const cuerpo = JSON.parse(route.request().postData() ?? '{}') as { accion?: string };
      if (cuerpo.accion === 'cancelar') cancelaciones++;
      await json(route, { ventaId: 'v1', numero: 1, estado: 'PENDIENTE_PAGO', pagoEstado: 'PROCESANDO', total: 25 });
    },
  );

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Datáfono/ }).click();
  await expect(page.getByText(/Esperando la confirmación del banco/i)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Cancelar el cobro' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /No se ha podido cancelar/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Esperando la confirmación del banco/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Efectivo/ })).toHaveCount(0);
  expect(cancelaciones).toBeGreaterThan(0);
  expect(c.ventas).toBe(1);
});

test('si el servidor responde 409 al registrar, el mostrador se entera', async ({ page }) => {
  // Un 4xx del servidor: sin stock. El TPV anterior se lo tragaba y enseñaba
  // el overlay de éxito igualmente.
  const c = await montar(page, (route) =>
    json(route, { error: 'Solo queda 1 de «Calcetines Pilates».', codigo: 'SIN_STOCK' }, 409));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('50');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();

  await expect(page.getByText(/No se ha completado el cobro/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Solo queda 1/)).toBeVisible();
  await expect(page.getByText('Cobrado', { exact: true })).toHaveCount(0);
  expect(c.ventas).toBe(1);
});

// ─── Reglas del catálogo ─────────────────────────────────────────────────────

test('un artículo agotado no se puede meter en el ticket', async ({ page }) => {
  const c = await montar(page, (route) => json(route, {}));
  await abrirCaja(page);

  const agotado = page.getByRole('button', { name: /Botella agotada/ });
  await expect(agotado).toBeDisabled();
  await expect(page.getByText('Agotado')).toBeVisible();

  // El ticket sigue vacío y no se ha llamado a nadie.
  await expect(page.getByText('Ticket vacío')).toBeVisible();
  expect(c.ventas).toBe(0);
});

test('un bono SÍ se puede cobrar sin ficha, avisando de que queda por asignar', async ({ page }) => {
  // Alguien entra de la calle a pagar una clase de prueba y no da sus datos.
  // Antes esto bloqueaba el botón de cobrar, y el mostrador acababa
  // tecleándolo como importe libre con el concepto a mano: el dinero entraba
  // igual, pero la clase no quedaba registrada como clase en ningún sitio.
  //
  // La regla nueva es «avisa, no impide»: se cobra, y el bono queda sin
  // entregar hasta que alguien le ponga ficha desde Ventas.
  const c = await montar(page, (route) =>
    json(route, {
      ventaId: 'v1', numero: 1, subtotal: 80, descuento: 0, baseImponible: 66.12,
      ivaTotal: 13.88, total: 80, cambio: 20, estado: 'PAGADA', pagoEstado: 'PAGADO',
      entrega: { bonos: 0, creditos: 0, facturaSellada: true, avisos: [] },
    }));
  await abrirCaja(page);

  await page.getByRole('button', { name: /Bono Reformer 10/ }).click();

  // Avisa...
  await expect(page.getByText('Sin ficha: el bono quedará por asignar')).toBeVisible();
  // ...pero NO impide.
  await page.getByRole('button', { name: /^Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('100');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });

  // Sin contador esto sería un test hueco: «no bloqueó» puede ser verdad por
  // no haber intentado nada.
  expect(c.ventas).toBe(1);
  const cuerpo = c.cuerpos[0] as { socioId: string | null };
  expect(
    cuerpo.socioId,
    'la venta sin ficha viaja SIN cliente; inventar una sería peor que no tenerla',
  ).toBeNull();
});

test('una CUOTA no se puede cobrar sin ficha: se bloquea, se explica, y no sale ninguna venta', async ({ page }) => {
  // A diferencia del bono, una cuota se renueva cada ciclo y tiene que ser de
  // alguien. Vendida sin clienta quedaba sin entregar a nadie; en el caso real
  // (10-sep) se volvió a dar de alta desde el panel y quedaron dos recibos
  // cobrados por un solo pago. El bono de arriba sigue siendo la contraprueba:
  // sin ficha se cobra.
  const c = await montar(page, (route) => json(route, {}));
  // Registrada DESPUÉS de montar(): gana sobre su catálogo, solo en este test.
  await page.route('**/api/pos/catalogo**', (route) => json(route, {
    ...CATALOGO,
    planes: [...CATALOGO.planes, {
      id: 'plan-cuota', nombre: 'Cuota mensual ilimitada', descripcion: null, precio: 89,
      tipo: 'MENSUAL', sesiones: null, validezDias: null, ivaPct: 21,
    }],
  }));
  await abrirCaja(page);

  await page.getByRole('button', { name: /Cuota mensual ilimitada/ }).click();

  await expect(page.getByText('Una cuota necesita cliente: búscala arriba')).toBeVisible();
  await expect(page.getByText('Sin ficha: el bono quedará por asignar')).toHaveCount(0);
  const cobrar = page.getByRole('button', { name: /^Cobrar/ });
  await expect(cobrar).toBeDisabled();
  await cobrar.click({ force: true });
  await expect(page.getByRole('button', { name: /^Efectivo/ })).toHaveCount(0);
  expect(c.ventas, 'con una cuota sin cliente no puede salir ninguna venta').toBe(0);
});

test('desde «Cobrado» se puede sacar la factura, sin salir del mostrador', async ({ page }) => {
  // «¿Me das la factura?» es la pregunta más normal del mostrador. La factura
  // se sellaba desde el primer día, pero había que salir del TPV, entrar en
  // Cobros → Facturas y buscar el número, con la clienta esperando.
  const c = await montar(page, (route) =>
    json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: 0, estado: 'PAGADA', pagoEstado: 'PAGADO',
      entrega: { bonos: 0, creditos: 0, facturaSellada: true, avisos: [] },
    }));

  await page.route('**/api/pos/factura**', (route) =>
    json(route, {
      factura: {
        id: 'fac-1', studioId: STUDIO_ID, reciboId: 'rec-1', numeroCompleto: 'A-2026-0049',
        fechaEmision: '2026-09-07', receptorNombre: 'Cliente de mostrador', receptorNIF: null,
        baseImponible: 20.66, tipoIVA: 21, cuotaIVA: 4.34, total: 25,
        verifactuHash: 'abc', verifactuPrevHash: null, verifactuTs: null, verifactuSeq: 1,
        verifactuEstado: 'PENDIENTE', verifactuCsv: null, serie: 'A', tipo: 'F2',
        rectificaA: null, tipoRectificativa: null, importeRectificacion: null,
      },
      receptor: null,
      numeroVenta: 1,
    }));

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /^Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('25');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });

  // El número real, no un botón genérico: si dice «Factura A-2026-0049» es que
  // el documento existe de verdad y se ha leído.
  await expect(page.getByRole('button', { name: /Factura A-2026-0049/ })).toBeEnabled({ timeout: 15_000 });
  expect(c.ventas).toBe(1);
});

test('el ticket enseña el IVA desglosado, no una cifra suelta', async ({ page }) => {
  await montar(page, (route) => json(route, {}));
  await abrirCaja(page);
  await anadirCalcetines(page);

  await expect(page.getByText('Subtotal')).toBeVisible();
  // Exacto: la línea del ticket también dice «25,00 € · IVA 21%». Lo que se
  // comprueba aquí es la fila del desglose de totales.
  await expect(page.getByText('IVA 21%', { exact: true })).toBeVisible();
  await expect(page.getByText('Total', { exact: true })).toBeVisible();
});

test('dos ventas iguales seguidas son DOS ventas, no una repetida', async ({ page }) => {
  // ⚠️ Este test nació al revés y fijaba un bug como si fuera la protección.
  //
  // La clave de idempotencia se ataba solo al CONTENIDO del ticket, así que dos
  // clientas comprando lo mismo —una botella en efectivo, el caso más común de
  // un mostrador— producían la misma clave: el servidor devolvía la venta de la
  // primera, la segunda no se registraba nunca, el stock no bajaba y la
  // pantalla decía «Cobrado» igual. A partir de la primera venta de una forma
  // dada, ninguna igual volvía a existir en ese estudio.
  //
  // Lo que la clave tiene que identificar es ESTE INTENTO DE COBRO, no la forma
  // del carrito.
  const c = await montar(page, (route) =>
    json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: 0, estado: 'PAGADA', pagoEstado: 'PAGADO',
    }));

  const cobrarEnEfectivo = async () => {
    await page.getByRole('button', { name: /Cobrar/ }).click();
    await page.getByRole('button', { name: /^Efectivo/ }).click();
    await page.getByLabel('¿Con cuánto paga?').fill('25');
    await page.getByRole('button', { name: 'Confirmar pago' }).click();
    await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });
  };

  await abrirCaja(page);
  await anadirCalcetines(page);
  await cobrarEnEfectivo();
  await page.getByRole('button', { name: 'Nueva venta' }).click();
  await anadirCalcetines(page);
  await cobrarEnEfectivo();

  expect(c.ventas).toBe(2);
  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(
    a.idempotenciaClave,
    'dos ventas distintas con el mismo carrito NO pueden compartir clave',
  ).not.toBe(b.idempotenciaClave);
});


test('el importe libre se cobra, y va como línea LIBRE con su concepto', async ({ page }) => {
  // Es el ÚNICO sitio donde el precio lo pone el cliente. Se comprueba que
  // viaja etiquetado como LIBRE —el servidor lo acota aparte— y no disfrazado
  // de artículo de catálogo.
  const c = await montar(page, (route) =>
    json(route, {
      ventaId: 'v1', numero: 1, subtotal: 12, descuento: 0, baseImponible: 9.92,
      ivaTotal: 2.08, total: 12, cambio: 0, estado: 'PAGADA', pagoEstado: 'PAGADO',
    }));

  await abrirCaja(page);
  await page.getByRole('button', { name: /Importe libre/ }).click();
  await page.getByLabel('Concepto del importe libre').fill('Arreglo de cinta');
  // Exacto: «Concepto del importe libre» contiene esta misma cadena.
  await page.getByLabel('Importe libre', { exact: true }).fill('12');
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();

  await expect(page.getByText('Arreglo de cinta')).toBeVisible();
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('12');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });

  expect(c.ventas).toBe(1);
  const cuerpo = c.cuerpos[0] as { lineas: { tipo: string; nombre?: string; precio?: number }[] };
  expect(cuerpo.lineas[0].tipo).toBe('LIBRE');
  expect(cuerpo.lineas[0].nombre).toBe('Arreglo de cinta');
  expect(cuerpo.lineas[0].precio).toBe(12);
});

test('dentro del MISMO intento la clave no cambia (doble toque, reintento de red)', async ({ page }) => {
  // La otra mitad: mientras no se vacíe el ticket ni se toque el carrito, dos
  // envíos son el mismo cobro. Aquí el primer intento falla con un error de
  // servidor y se reintenta desde la misma hoja, sin tocar nada.
  let intento = 0;
  const c = await montar(page, (route) => {
    intento++;
    if (intento === 1) return json(route, { error: 'Se ha caído la conexión.' }, 500);
    return json(route, {
      ventaId: 'v1', numero: 1, subtotal: 25, descuento: 0, baseImponible: 20.66,
      ivaTotal: 4.34, total: 25, cambio: 0, estado: 'PAGADA', pagoEstado: 'PAGADO',
    });
  });

  await abrirCaja(page);
  await anadirCalcetines(page);
  await page.getByRole('button', { name: /Cobrar/ }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('25');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();

  await expect(page.getByText(/No se ha completado el cobro/i)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Probar otra vez' }).click();
  await page.getByRole('button', { name: /^Efectivo/ }).click();
  await page.getByLabel('¿Con cuánto paga?').fill('25');
  await page.getByRole('button', { name: 'Confirmar pago' }).click();
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible({ timeout: 15_000 });

  expect(c.ventas).toBe(2);
  const a = c.cuerpos[0] as { idempotenciaClave: string };
  const b = c.cuerpos[1] as { idempotenciaClave: string };
  expect(
    a.idempotenciaClave,
    'reintentar el mismo cobro tiene que llevar la misma clave, o se cobraría dos veces',
  ).toBe(b.idempotenciaClave);
});


test('lo que el cliente debe se ve y se cobra desde el TPV, con el ticket VACÍO', async ({ page }) => {
  // «Vengo a pagar la cuota» es de lo más normal del mostrador, y obligaba a
  // salir a /cobros — donde además ese efectivo no se apuntaba en la caja, así
  // que el arqueo del día salía sobrado sin explicación.
  //
  // ⚠️ El ticket VACÍO es la parte que importa del test. La primera versión
  // metió este panel dentro del pie del ticket, que entero está detrás de
  // `carrito.length > 0`: quien viene solo a pagar la cuota no lleva nada en
  // el ticket, así que no se habría visto NUNCA cuando más falta hace.
  await montar(page, (route) => json(route, {}));
  await abrirCaja(page);

  // Se elige a la socia desde el mismo buscador, sin añadir nada al ticket.
  await page.getByPlaceholder(/Buscar artículo/i).fill('María');
  await page.getByRole('button', { name: /María García/ }).click();

  await expect(page.getByText('Ticket vacío')).toBeVisible();
  await expect(page.getByText(/Debe 60/)).toBeVisible();
  await expect(page.getByText('Cuota de septiembre')).toBeVisible();
  // Los tres caminos del mostrador. La diferencia entre ellos NO es cosmética:
  // el efectivo lo confirma quien cuenta, el datáfono y el Bizum los confirma
  // Stripe. Ninguno marca nada por el hecho de haberse pulsado.
  await expect(page.getByRole('button', { name: 'Efectivo' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Datáfono' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Bizum' })).toBeEnabled();
});


test('un recibo por datáfono NO se da por cobrado hasta que lo confirma Stripe', async ({ page }) => {
  // Es LA regla del rediseño, aplicada al otro flujo de dinero del mostrador.
  // Antes, cobrar una cuota con tarjeta obligaba a salir a /cobros y marcarla a
  // mano: una transacción de tarjeta dada por buena sin que ningún proveedor la
  // hubiera confirmado.
  let consultas = 0;
  const arrancados: Record<string, unknown>[] = [];

  await montar(page, (route) => json(route, {}));

  // Sin `**` al final: `**/api/pos/recibo` no debe tragarse `/confirmar`.
  await page.route('**/api/pos/recibo', async (route) => {
    arrancados.push(JSON.parse(route.request().postData() ?? '{}'));
    return json(route, { reciboId: 'rec-cuota', referencia: 'pi_test', url: null, pagoEstado: 'PROCESANDO', importe: 60 });
  });
  await page.route('**/api/pos/recibo/confirmar', async (route) => {
    consultas++;
    // Las dos primeras vueltas el datáfono sigue esperando. Solo la tercera
    // dice que sí — y hasta entonces la pantalla no puede cantar victoria.
    if (consultas < 3) {
      return json(route, { reciboId: 'rec-cuota', estado: 'PENDIENTE', pagoEstado: 'PROCESANDO', importe: 60 });
    }
    return json(route, { reciboId: 'rec-cuota', estado: 'COBRADO', pagoEstado: 'PAGADO', importe: 60, cobrado: true });
  });

  await abrirCaja(page);
  await page.getByPlaceholder(/Buscar artículo/i).fill('María');
  await page.getByRole('button', { name: /María García/ }).click();
  await expect(page.getByText(/Debe 60/)).toBeVisible();

  await page.getByRole('button', { name: 'Datáfono' }).click();

  // Mientras el proveedor no confirma, la pantalla dice que está esperando —
  // y lo dice explícitamente, para que nadie del mostrador lo interprete mal.
  await expect(page.getByText(/Acerca la tarjeta al datáfono/)).toBeVisible();
  await expect(page.getByText(/No lo damos por cobrado hasta que lo confirme el banco/)).toBeVisible();

  // Y se pregunta de verdad: sin contador, «no mintió» podría ser cierto por no
  // haber intentado nada.
  await expect.poll(() => consultas, { timeout: 15_000 }).toBeGreaterThan(2);

  const arranque = arrancados[0] as { reciboId: string; metodo: string };
  expect(arranque.reciboId).toBe('rec-cuota');
  expect(
    arranque.metodo,
    'el método viaja al servidor: es él quien elige proveedor, no la pantalla',
  ).toBe('DATAFONO');
});

test('⚠️ recibo: pregunta con SU cobro, y si otro camino ya cerró el rechazo, da el motivo de verdad', async ({ page }) => {
  // El aviso de Stripe o el conciliador pueden cerrar el rechazo y soltar el recibo
  // antes que el sondeo de la Caja. Sin la referencia, el servidor contestaba «Ese
  // cobro no llegó a iniciarse», que era falso.
  const cuerpos: Record<string, unknown>[] = [];
  await montar(page, (route) => json(route, {}));
  await page.route('**/api/pos/recibo', (route) =>
    json(route, { reciboId: 'rec-cuota', referencia: 'pi_rechazado', url: null, pagoEstado: 'PENDIENTE', importe: 60 }));
  await page.route('**/api/pos/recibo/confirmar', (route) => {
    cuerpos.push(JSON.parse(route.request().postData() ?? '{}'));
    return json(route, {
      reciboId: 'rec-cuota', estado: 'PENDIENTE', pagoEstado: 'RECHAZADO', importe: 60,
      motivo: 'La tarjeta no tiene saldo suficiente. No se ha cobrado nada: prueba con otra.',
    });
  });

  await abrirCaja(page);
  await page.getByPlaceholder(/Buscar artículo/i).fill('María');
  await page.getByRole('button', { name: /María García/ }).click();
  await page.getByRole('button', { name: 'Datáfono' }).click();

  await expect(page.getByText(/no tiene saldo suficiente/)).toBeVisible({ timeout: 15_000 });
  expect(cuerpos.length).toBeGreaterThan(0);
  expect((cuerpos[0] as { referencia?: string }).referencia, 'el sondeo lleva el cobro que espera').toBe('pi_rechazado');
});

test('⚠️ recibo: no pregunta antes de tener el cobro, ni deja cancelar lo que aún no existe', async ({ page }) => {
  // Si mandar el cobro tardaba más de una vuelta del sondeo (2 s), la primera
  // consulta llegaba sin cobro guardado y la Caja enseñaba «no llegó a iniciarse».
  let arrancado = false;
  let antesDeArrancar = 0;
  let consultas = 0;
  await montar(page, (route) => json(route, {}));
  await page.route('**/api/pos/recibo', async (route) => {
    await new Promise((r) => setTimeout(r, 3_500));
    arrancado = true;
    return json(route, { reciboId: 'rec-cuota', referencia: 'pi_lento', url: null, pagoEstado: 'PENDIENTE', importe: 60 });
  });
  await page.route('**/api/pos/recibo/confirmar', (route) => {
    consultas++;
    if (!arrancado) antesDeArrancar++;
    return json(route, { reciboId: 'rec-cuota', estado: 'PENDIENTE', pagoEstado: 'PENDIENTE', importe: 60 });
  });

  await abrirCaja(page);
  await page.getByPlaceholder(/Buscar artículo/i).fill('María');
  await page.getByRole('button', { name: /María García/ }).click();
  await page.getByRole('button', { name: 'Datáfono' }).click();

  await expect(page.getByRole('button', { name: 'Cancelar el cobro' })).toBeDisabled();
  await expect.poll(() => consultas, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(antesDeArrancar, 'ninguna consulta antes de que vuelva el envío del cobro').toBe(0);
  await expect(page.getByRole('button', { name: 'Cancelar el cobro' })).toBeEnabled();
  await expect(page.getByText(/no llegó a iniciarse/)).toHaveCount(0);
});
