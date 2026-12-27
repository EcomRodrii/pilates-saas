import { test, expect, type Page, type Route } from "@playwright/test";
import { mkdir } from "node:fs/promises";

// Los cuatro estados de Configuración › Pagos en un estudio que no es el piloto. Datos inventados.
test.setTimeout(240_000);
test.use({ viewport: { width: 390, height: 844 } });
const AUTH_UID = "auth-e2e-duena", STORAGE_KEY = "sb-example-auth-token";
// Cada prueba elige su estudio: el piloto de Payments o uno de fuera.
let STUDIO_ID = "studio-1";
const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(b),
  });
async function arnes(page: Page, rol: string) {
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
    json(route, { panelNuevo: true, shellNuevo: true }),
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
}

const BASE = { ingresosActivos: false, faltan: [] as string[], pendienteVerificacion: [] as string[], motivo: null as string | null,
  metodos: [] as { nombre: string; estado: string }[], puedeConfigurar: true, sandboxDisponible: true };
const ACTIVA = { ...BASE, conectada: true, cobrosActivos: true, ingresosActivos: true, metodos: [{ nombre: "Tarjeta", estado: "active" }] };
const ESTADOS = {
  "sin-conexion": { cuenta: { ...BASE, conectada: false, cobrosActivos: false }, prueba: false },
  "pendiente": { cuenta: { ...BASE, conectada: true, cobrosActivos: false, faltan: ["external_account"], motivo: "requirements.past_due" }, prueba: false },
  "activo": { cuenta: ACTIVA, prueba: false },
  "prueba": { cuenta: ACTIVA, prueba: true },
};

async function montar(page: Page, estado: keyof typeof ESTADOS, rol = "PROPIETARIO") {
  await arnes(page, rol);
  const e = ESTADOS[estado];
  await page.route("**/api/payments**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/modo-prueba"))
      return json(route, { activo: e.prueba, motivo: null, puedeCambiar: rol === "PROPIETARIO" });
    if (u.pathname.endsWith("/sandbox/pedido")) return json(route, { tarifas: [{ id: "p1", nombre: "Bono de prueba", precio: 59 }], pedidos: [] });
    return json(route, { ...e.cuenta, modoPrueba: e.prueba });
  });
  await page.goto("/configuracion/payments", { waitUntil: "domcontentloaded" });
}

const CARPETA = process.env.CAPTURAS ?? "test-results/payments-estados";
async function foto(page: Page, nombre: string) {
  await mkdir(CARPETA, { recursive: true });
  await page.screenshot({ path: `${CARPETA}/movil-${nombre}.png`, fullPage: true, animations: "disabled" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
const aviso = (page: Page) => page.getByRole("link", { name: "Desactivar en Tentare Payments" });

test("piloto en el móvil: real activo, sin aviso de prueba", async ({ page }) => {
  STUDIO_ID = "studio-1";
  await montar(page, "activo");
  await expect(page.getByTestId("estado-cuenta")).toContainText("Aceptas pagos", { timeout: 200000 });
  await expect(page.getByRole("heading", { name: "Probar sin cobrar" })).toBeVisible();
  await expect(aviso(page)).toHaveCount(0);
  await foto(page, "activo");
});

test("piloto en el móvil: prueba activa, con aviso fijo y sin anunciar cobros", async ({ page }) => {
  STUDIO_ID = "studio-1";
  await montar(page, "prueba");
  await expect(page.getByTestId("estado-cuenta")).toContainText("Cobros en pausa por el modo de prueba", { timeout: 200000 });
  await expect(page.getByTestId("estado-cuenta")).not.toContainText("Aceptas pagos");
  await expect(aviso(page)).toBeVisible();
  await foto(page, "prueba");
  await page.mouse.wheel(0, 4000);
  await expect(aviso(page)).toBeInViewport();
});

test("Founding en el móvil: el acceso lleva a donde se conecta Stripe", async ({ page }) => {
  STUDIO_ID = "studio-founding-e2e";
  await montar(page, "sin-conexion");
  await expect(page.getByTestId("sin-payments")).toContainText("Stripe sin conectar", { timeout: 200000 });
  await foto(page, "founding");
  await page.getByRole("link", { name: "Conectar Stripe" }).click();
  await expect(page).toHaveURL(/tab=conexiones/, { timeout: 200000 });
  await expect(page.locator("#integracion-stripe")).toContainText("Conectar", { timeout: 200000 });
  await foto(page, "founding-destino");
});
