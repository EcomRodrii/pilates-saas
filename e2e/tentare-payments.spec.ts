import { test, expect, type Page, type Route } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
// Flujo de cinco vistas con capturas y una mutación confirmada por servidor.
test.setTimeout(90_000);
async function captura(
  page: Page,
  opciones: { path: string; fullPage?: boolean },
) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
  });
  await page.screenshot({ ...opciones, animations: "disabled" });
  if (/-(transacciones|detalle)\.png$/.test(opciones.path)) {
    const datos = await page.evaluate(() => {
      const describir = (el: Element | null) => {
        if (!el) return null;
        const c = getComputedStyle(el),
          b = el.getBoundingClientRect();
        return {
          x: b.x,
          y: b.y,
          ancho: b.width,
          alto: b.height,
          fuente: c.fontFamily,
          tamano: c.fontSize,
          peso: c.fontWeight,
          interlineado: c.lineHeight,
          padding: c.padding,
          margin: c.margin,
          fondo: c.backgroundColor,
          color: c.color,
          radio: c.borderRadius,
          opacidad: c.opacity,
          filtro: c.filter,
          animacion: c.animationDuration,
        };
      };
      const panel = document.querySelector('[data-testid="tentare-payments"]');
      return {
        viewport: { ancho: innerWidth, alto: innerHeight },
        panel: describir(panel),
        titulo: describir(panel?.querySelector("h2") ?? null),
        secciones: [...(panel?.querySelectorAll("nav button") ?? [])].map(
          describir,
        ),
        dialogo: describir(document.querySelector('[role="dialog"]')),
        desborda: document.documentElement.scrollWidth > innerWidth,
      };
    });
    await writeFile(
      opciones.path.replace(/\.png$/, ".json"),
      JSON.stringify(datos, null, 2),
    );
  }
}
const AUTH_UID = "auth-e2e-duena",
  STUDIO_ID = "studio-1",
  STORAGE_KEY = "sb-example-auth-token";
const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(b),
  });
const pago = {
  id: "pi_ficticio",
  origen: "stripe",
  cliente: "Ana de prueba",
  concepto: "Cuota mensual",
  fecha: 1796112000,
  importe: 5900,
  moneda: "eur",
  metodo: "Tarjeta visa · 4242",
  estado: "succeeded",
  reciboId: "rec_ficticio",
  socioId: "s1",
  reservaId: null,
  comision: 114,
  neto: 5786,
  disponibleEn: 1796371200,
  devuelto: 0,
  reciboUrl: null,
  fallo: null,
  siguientePaso: null,
  movimientoId: "txn_ficticio",
  comisiones: [{ tipo: "stripe_fee", importe: 114, moneda: "eur" }],
};
const ingreso = {
  id: "po_ficticio",
  estado: "paid",
  importe: 8650,
  moneda: "eur",
  llegada: 1796774400,
  fallo: null,
  automatico: true,
};
async function montar(page: Page, rol = "PROPIETARIO", vista = "", interruptores: Record<string, boolean> = {}) {
  let devoluciones = 0;
  await page.addInitScript(
    ([key, uid]) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "e2e-fake-token",
          refresh_token: "e2e-fake-refresh",
          expires_at: 4102444800,
          expires_in: 999999999,
          token_type: "bearer",
          user: {
            id: uid,
            email: "carmen@example.com",
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: {},
            created_at: "2026-01-01T00:00:00Z",
          },
        }),
      );
    },
    [STORAGE_KEY, AUTH_UID] as const,
  );
  // Comodines primero: Playwright resuelve las rutas en orden inverso.
  await page.route("**/api/**", (route) => json(route, {}));
  await page.route("**/api/layout**", (route) =>
    json(route, {
      orden: [],
      ocultos: [],
      menuPosition: "lateral",
      home: { orden: [], ocultos: [] },
    }),
  );
  await page.route("**/api/billing/estado**", (route) =>
    json(route, { bloqueado: false }),
  );
  await page.route("**/api/theme**", (route) =>
    json(route, {
      primary: "#6D28D9",
      secondary: "#7C3AED",
      logoUrl: null,
      radius: 12,
    }),
  );
  // El panel nuevo es el que usa el fundador: las capturas, siempre con él.
  await page.route((u) => u.pathname === "/api/estudio/interruptores", (route) =>
    json(route, { panelNuevo: true, shellNuevo: true, ...interruptores }),
  );
  await page.route("**/rest/v1/**", (route) => json(route, []));
  await page.route("**/rest/v1/studios**", (route) =>
    json(route, {
      id: STUDIO_ID,
      nombre: "Studio Carmen",
      slug: "studio-carmen",
      owner_auth_user_id: rol === "PROPIETARIO" ? AUTH_UID : "otra_propietaria",
      nif: "B00000000",
    }),
  );
  await page.route("**/rest/v1/rpc/current_studio_id", (route) =>
    json(route, STUDIO_ID),
  );
  await page.route("**/rest/v1/socios**", (route) => json(route, []));
  await page.route("**/rest/v1/instructores**", (r) =>
    json(
      r,
      rol === "PROPIETARIO"
        ? []
        : [
            {
              id: "staff_ficticio",
              studio_id: STUDIO_ID,
              nombre: "Recepción ficticia",
              auth_user_id: AUTH_UID,
              rol,
              activo: true,
            },
          ],
    ),
  );
  await page.route("**/rest/v1/recibos**", (route) => json(route, []));
  await page.route("**/api/payments**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/refunds")) {
      devoluciones++;
      return json(route, { estado: "confirmada" });
    }
    if (u.pathname.endsWith("/sandbox"))
      return json(route, {
        estado: JSON.parse(route.request().postData()!).caso,
        importe: 5900,
        moneda: "eur",
      });
    if (u.searchParams.get("section") === "config")
      return json(route, {
        conectada: true,
        cobrosActivos: true,
        ingresosActivos: true,
        faltan: [],
        pendienteVerificacion: [],
        motivo: null,
        metodos: [
          { nombre: "Tarjeta", estado: "active" },
          { nombre: "Bizum", estado: "inactive" },
        ],
        puedeConfigurar: true,
        sandboxDisponible: true,
      });
    if (u.searchParams.has("payout"))
      return json(route, {
        ingreso,
        movimientos: [
          {
            id: "txn_1",
            tipo: "charge",
            importe: 5900,
            comision: 114,
            neto: 5786,
            moneda: "eur",
            pagoId: "pi_ficticio",
          },
          {
            id: "txn_2",
            tipo: "charge",
            importe: 4000,
            comision: 136,
            neto: 3864,
            moneda: "eur",
            pagoId: null,
          },
          {
            id: "txn_3",
            tipo: "refund",
            importe: -1000,
            comision: 0,
            neto: -1000,
            moneda: "eur",
            pagoId: null,
          },
        ],
        completo: true,
        conciliado: true,
        motivo: null,
        cobros: 9900,
        devoluciones: 1000,
        comisiones: 250,
        ajustes: 0,
      });
    if (u.searchParams.get("section") === "ingresos")
      return json(route, {
        ingresos: [ingreso],
        disponible: [{ importe: 8650, moneda: "eur" }],
        pendiente: [{ importe: 5786, moneda: "eur" }],
        after: null,
      });
    if (u.searchParams.has("pago"))
      return json(route, {
        transaccion:
          u.searchParams.get("pago") === "pi_fallido"
            ? {
                ...pago,
                id: "pi_fallido",
                reciboId: "rec_fallido",
                socioId: "s2",
                movimientoId: null,
                disponibleEn: null,
                cliente: "Luis de prueba",
                estado: "failed",
                comision: null,
                neto: null,
                siguientePaso:
                  "Pide al cliente otro método. No se ha confirmado el cobro.",
              }
            : {
                ...pago,
                devuelto: devoluciones ? 1000 : 0,
                estado: devoluciones ? "refund_recorded" : "succeeded",
              },
        ingreso: u.searchParams.get("pago") === "pi_fallido" ? null : ingreso,
        motivo:
          u.searchParams.get("pago") === "pi_fallido"
            ? "Este cobro no está confirmado."
            : null,
        solicitudes: devoluciones
          ? [
              {
                id: "op_ficticia",
                importe_centimos: 1000,
                estado: "confirmada",
                actor_nombre: "Propietario ficticia",
                creado_en: "2026-12-01",
              },
            ]
          : [],
        avisoSolicitudes: null,
      });
    return json(route, {
      transacciones: [
        {
          ...pago,
          devuelto: devoluciones ? 1000 : 0,
          estado: devoluciones ? "refund_recorded" : "succeeded",
        },
        {
          ...pago,
          id: "pi_fallido",
          reciboId: "rec_fallido",
          socioId: "s2",
          movimientoId: null,
          disponibleEn: null,
          cliente: "Luis de prueba",
          estado: "failed",
          comision: null,
          neto: null,
          fallo: "El proveedor no ha aceptado el cobro.",
        },
        {
          ...pago,
          id: "rec_manual",
          reciboId: "rec_manual",
          socioId: "s3",
          movimientoId: null,
          disponibleEn: null,
          estado: "COBRADO",
          cliente: "Eva de prueba",
          origen: "manual",
          metodo: "EFECTIVO",
          comision: null,
          neto: null,
        },
      ],
      stripeAfter: null,
      manualOffset: null,
      aviso: null,
    });
  });
  await page.goto("/configuracion/payments" + vista, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("tentare-payments")).toBeVisible({
    timeout: 30000,
  });
  return () => devoluciones;
}
for (const movil of [false, true])
  test(`Payments: transacciones, devolución, ingresos y configuración ${movil ? "móvil" : "escritorio"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      movil ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    const contador = await montar(page, "PROPIETARIO", "?payments=transacciones");
    await expect(
      page.getByRole("button", { name: "Ana de prueba", exact: !movil }),
    ).toBeVisible();
    await mkdir("docs/evidence/tentare-payments", { recursive: true });
    const prefijo = `docs/evidence/tentare-payments/${movil ? "movil" : "escritorio"}`;
    await captura(page, {
      path: prefijo + "-transacciones.png",
      fullPage: false,
    });
    await page
      .getByRole("button", {
        name: movil ? /Luis de prueba/ : "Luis de prueba",
        exact: !movil,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "No se ha confirmado el cobro.",
    );
    await expect(
      page.getByRole("button", { name: "Devolver total o parcialmente" }),
    ).toHaveCount(0);
    await captura(page, { path: prefijo + "-fallido.png", fullPage: false });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: movil ? /Eva de prueba/ : "Eva de prueba",
        exact: !movil,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText("No incluido");
    await expect(
      page.getByRole("button", { name: "Devolver total o parcialmente" }),
    ).toHaveCount(0);
    await captura(page, { path: prefijo + "-manual.png", fullPage: false });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: movil ? /Ana de prueba/ : "Ana de prueba",
        exact: !movil,
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText("57,86");
    await captura(page, { path: prefijo + "-detalle.png", fullPage: false });
    await page
      .getByRole("button", { name: "Devolver total o parcialmente" })
      .click();
    await page.getByLabel("Importe a devolver (€)").fill("10,001");
    await expect(
      page.getByRole("button", { name: "Introduce un importe válido" }),
    ).toBeDisabled();
    await page.getByLabel("Importe a devolver (€)").fill("10,00");
    await expect(
      page.getByRole("button", { name: /Confirmar devolución de/ }),
    ).toBeDisabled();
    await page.getByRole("checkbox").check();
    await captura(page, {
      path: prefijo + "-devolucion.png",
      fullPage: false,
    });
    await page.getByRole("button", { name: /Confirmar devolución/ }).click();
    await expect.poll(contador).toBe(1);
    await expect(page.getByRole("dialog")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: movil ? /Ana de prueba/ : "Ana de prueba",
        exact: !movil,
      }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Pagos", exact: true }).click();
    await page.getByRole("button", { name: "Ingresos al banco" }).click();
    await expect(page.getByText("86,50").first()).toBeVisible();
    await captura(page, { path: prefijo + "-ingresos.png", fullPage: false });
    await page.getByRole("button", { name: /86,50/ }).click();
    await expect(page.getByRole("dialog")).toContainText("99,00");
    await captura(page, { path: prefijo + "-desglose.png", fullPage: false });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Pagos", exact: true }).click();
    await expect(page.getByText("Más formas de pago")).toBeVisible();
    await captura(page, { path: prefijo + "-config.png", fullPage: false });
    await page.getByRole("button", { name: "Probar un pago" }).click();
    await captura(page, {
      path: prefijo + "-config-banco-prueba.png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Probar aprobado" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Pago de prueba aprobado",
    );
    await expect(page.getByRole("status")).toBeInViewport();
    await captura(page, {
      path: prefijo + "-prueba-aprobada.png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Probar rechazado" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Pago de prueba rechazado",
    );
    await expect(page.getByRole("status")).toBeInViewport();
    await captura(page, {
      path: prefijo + "-prueba-rechazada.png",
      fullPage: false,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("Recepción consulta finanzas pero no modifica la cuenta ni ejecuta pruebas", async ({
  page,
}) => {
  await montar(page, "RECEPCION");
  await expect(
    page.getByText("El propietario puede activar o actualizar esta cuenta."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Probar un pago" }).click();
  await expect(
    page.getByRole("button", { name: "Probar aprobado" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Cuenta bancaria" }),
  ).toHaveCount(0);
});

test("Los formularios integrados abren y cierran sin intercambiar sus sesiones", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await montar(page);
  const tipos: string[] = [];
  await page.route("**/api/payments/account-session", (route) => {
    tipos.push(JSON.parse(route.request().postData()!).tipo);
    return json(route, { clientSecret: "acs_secreto_ficticio" });
  });
  await page.route("https://connect-js.stripe.com/v1.0/connect.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.StripeConnect={init:function(opciones){return {create:function(tipo){var el=document.createElement('div');el.setAttribute('role','region');el.setAttribute('aria-label','Formulario Stripe simulado');el.textContent=tipo;opciones.fetchClientSecret().catch(function(){});return el;},logout:async function(){}};}};`,
    }),
  );
  await page
    .getByRole("button", { name: "Cuenta bancaria" })
    .click();
  await expect(
    page.getByRole("region", { name: "Formulario Stripe simulado" }),
  ).toContainText("account-management");
  await expect.poll(() => tipos).toEqual(["account-management"]);
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Formulario Stripe simulado" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: /Revisar verificación|Continuar verificación/,
    })
    .click();
  await expect(
    page.getByRole("region", { name: "Formulario Stripe simulado" }),
  ).toContainText("account-onboarding");
  await expect
    .poll(() => tipos)
    .toEqual(["account-management", "account-onboarding"]);
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Formulario Stripe simulado" }),
  ).toHaveCount(0);
});

test("Las APIs de Payments no aceptan un estudio enviado sin sesión", async ({
  request,
}) => {
  for (const endpoint of [
    "/api/payments?section=config&studio_id=otro",
    "/api/payments/refunds",
    "/api/payments/account-session",
    "/api/payments/sandbox",
  ]) {
    const r = endpoint.includes("?")
      ? await request.get(endpoint)
      : await request.post(endpoint, {
          data: {
            studioId: "otro",
            caso: "aprobado",
            tipo: "account-management",
          },
        });
    expect(r.status()).toBe(401);
  }
});

for (const movil of [false, true])
  test(`Políticas: lista, ventana y guardar un texto propio ${movil ? "móvil" : "escritorio"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      movil ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    );
    await montar(page);
    const escrituras: string[] = [];
    await page.route("**/rest/v1/studios**", (route) => {
      if (route.request().method() === "PATCH") {
        escrituras.push(route.request().postData() ?? "");
        return json(route, [{ id: STUDIO_ID }]);
      }
      return json(route, {
        id: STUDIO_ID,
        nombre: "Studio Carmen",
        slug: "studio-carmen",
        owner_auth_user_id: AUTH_UID,
        nif: "B00000000",
      });
    });
    await page.goto("/configuracion/politicas", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Políticas", exact: true }),
    ).toBeVisible({ timeout: 30000 });
    if (!movil) {
      const menu = page.getByRole("navigation", {
        name: "Secciones de Configuración",
      });
      await expect(menu.getByRole("link", { name: "Tentare Payments" })).toBeVisible();
      await expect(
        menu.getByRole("link", { name: "Políticas" }),
      ).toHaveAttribute("aria-current", "page");
    }
    await mkdir("docs/evidence/tentare-payments", { recursive: true });
    const prefijo = `docs/evidence/tentare-payments/${movil ? "movil" : "escritorio"}`;
    await captura(page, { path: prefijo + "-politicas.png" });
    await page.getByRole("button", { name: /Términos del servicio/ }).click();
    const ventana = page.getByRole("dialog");
    await expect(ventana.getByRole("button", { name: "Guardar" })).toBeDisabled();
    await ventana.getByRole("switch").click();
    await ventana
      .getByRole("textbox", { name: "Términos del servicio" })
      .fill("Condiciones de prueba de mi estudio.");
    await captura(page, { path: prefijo + "-politicas-ventana.png" });
    expect(escrituras).toHaveLength(0);
    await ventana.getByRole("button", { name: "Guardar" }).click();
    await expect.poll(() => escrituras.length).toBe(1);
    expect(escrituras[0]).toContain("Condiciones de prueba de mi estudio.");
    await expect(ventana).toBeHidden();
    await page.getByRole("button", { name: /^Aviso legal/ }).click();
    await ventana
      .getByRole("textbox", { name: "Aviso legal" })
      .fill("Titular: Studio Carmen.");
    await ventana.getByRole("button", { name: "Guardar" }).click();
    await expect.poll(() => escrituras.length).toBe(2);
    expect(JSON.parse(escrituras[1])).toEqual({
      aviso_legal: "Titular: Studio Carmen.",
    });
  });

// La forma nueva del teléfono: mismas funciones, cifras enteras a 320 y 390 también con importes grandes.
for (const ancho of [390, 320])
  test(`Payments en el teléfono a ${ancho}: listas, detalle, volver y filtros`, async ({ browser }) => {
    const contexto = await browser.newContext({ viewport: { width: ancho, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    const page = await contexto.newPage();
    await montar(page, "PROPIETARIO", "?payments=transacciones", { panelMovil: true });
    // Registradas después: mandan sobre las de `montar`.
    await page.route((u) => u.pathname === "/api/payments" && u.search === "", (r) =>
      json(r, { transacciones: [{ ...pago, cliente: "María de los Ángeles Fernández-Villaverde", concepto: "Bono anual de cien sesiones", importe: 1234567 }], stripeAfter: null, manualOffset: null, aviso: null }));
    await page.route((u) => u.pathname === "/api/payments" && u.search === "?section=ingresos", (r) =>
      json(r, { ingresos: [{ ...ingreso, importe: 9876543 }], disponible: [{ importe: 9876543, moneda: "eur" }], pendiente: [], after: null }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await mkdir("test-results/capturas-rendimiento/manager-movil", { recursive: true });
    const prefijo = `test-results/capturas-rendimiento/manager-movil/payments-${ancho}`;
    const enteras = async () => {
      for (const cifra of await page.locator(".mv-cifra-entera").all()) {
        const m = await cifra.evaluate((e) => ({ lineas: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), cabe: e.scrollWidth <= e.clientWidth, dentro: e.getBoundingClientRect().right <= innerWidth }));
        expect(m).toEqual({ lineas: 1, cabe: true, dentro: true });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    };
    const fila = page.getByRole("button", { name: /Fernández-Villaverde/ });
    await expect(fila).toContainText("12.345,67", { timeout: 30000 });
    await expect(page.getByRole("link", { name: "Cobros y facturas" })).toBeHidden();
    await enteras();
    // La lista empieza arriba, no una pantalla por debajo de la cabecera.
    expect((await fila.boundingBox())!.y).toBeLessThan(420);
    await captura(page, { path: `${prefijo}-transacciones.png`, fullPage: true });
    await fila.tap();
    await expect(page.getByRole("dialog")).toContainText("57,86");
    // La comisión queda a la derecha de su etiqueta, como las demás filas.
    const comision = page.getByTestId("payments-fee");
    const caja = (await comision.locator("xpath=ancestor-or-self::div[dt]").last().boundingBox())!;
    const dato = (await comision.locator("xpath=ancestor-or-self::dd").boundingBox())!;
    expect(dato.x + dato.width).toBeGreaterThan(caja.x + caja.width - 2);
    // La única comisión de Stripe se dice una vez.
    await expect(page.getByRole("dialog").getByText("Comisión de Stripe", { exact: true })).toHaveCount(0);
    await captura(page, { path: `${prefijo}-detalle.png` });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Mes como cabecera y filtros por estado sobre lo cargado.
    await expect(page.getByRole("heading", { name: "Diciembre de 2026" })).toBeVisible();
    await page.getByRole("radiogroup", { name: "Estado" }).getByRole("radio", { name: "Fallidos" }).tap();
    await expect(page.getByText("Ningún cobro de los cargados está en este estado.")).toBeVisible();
    await page.getByRole("radiogroup", { name: "Estado" }).getByRole("radio", { name: "Todos" }).tap();
    await page.getByRole("searchbox", { name: "Buscar en los cobros cargados" }).fill("nadie");
    await expect(page.getByText("No hay transacciones para mostrar")).toBeVisible();
    await captura(page, { path: `${prefijo}-vacio.png`, fullPage: true });
    await page.getByRole("button", { name: "Atrás" }).tap();
    await page.getByRole("button", { name: "Ingresos al banco" }).tap();
    await expect(page.getByRole("button", { name: /98\.765,43/ })).toBeVisible();
    // La tarjeta de saldo lleva sus reglas, no las de las cifras sueltas (`.mv-saldo`).
    await expect(page.locator(".mv-saldo-stripe").first()).toHaveCSS("flex-wrap", "wrap");
    await expect(page.locator(".mv-saldo-stripe").first()).not.toHaveCSS("font-size", "24px");
    await enteras();
    await captura(page, { path: `${prefijo}-ingresos.png`, fullPage: true });
    const filtros = page.getByRole("radiogroup", { name: "Mostrar" }).getByRole("radio");
    await expect(filtros).toHaveCount(4);
    for (const filtro of await filtros.all()) await expect(filtro).toBeInViewport({ ratio: 1 });
    await page.getByRole("radiogroup", { name: "Mostrar" }).getByRole("radio", { name: "Fallidos" }).tap();
    await expect(page.getByText("Ningún ingreso de los cargados está en este estado.")).toBeVisible();
    await page.getByRole("button", { name: "Atrás" }).tap();
    await expect(page.getByText("Más formas de pago")).toBeVisible();
    // En la portada queda un solo «volver».
    await expect(page.getByRole("link", { name: "Cobros y facturas" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Atrás" })).toHaveCount(1);
    await captura(page, { path: `${prefijo}-portada.png` });
    await contexto.close();
  });
