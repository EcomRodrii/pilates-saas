import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SOCIO_ID, AHORA, fixtureSociaLista } from './socia-lista';

// RES-7-f: la hora de una clase se enseña en la zona del ESTUDIO, no en la del
// navegador. Los fixtures llevan la hora sin zona («10:00» del navegador), así que
// el navegador va en Madrid (como en el resto de specs que miran horas) y el reloj
// simulado lleva su offset explícito: sin él lo interpretaba el runner, y en CI
// (UTC) «las 8:00» eran las 10:00 de Madrid.
test.use({ timezoneId: 'Europe/Madrid' });

// ─────────────────────────────────────────────────────────────────────────────
// §3 — «La alumna nunca debería llegar al checkout sin saber exactamente qué
// está reservando».
//
// Cubre los dos defectos reales que había, a través de la UI de verdad (no
// leyendo el JSX):
//
//   1. El precio del listado se calculaba con la cobertura de OTRA clase:
//      `cubierta` se resolvía UNA vez con el tipo de la clase cuya hoja
//      estuviera abierta y se aplicaba a todos los slots. Con un bono SOLO de
//      Reformer, la clase de Mat —que hay que pagar— aparecía sin precio.
//   2. Con plan que cubre, el botón decía "Reservar" a secas: ni de qué bono
//      sale, ni cuántas sesiones quedan después.
//
// Lo que se comprueba es lo que la alumna LEE antes de decidir. Donde se pulsa
// «Reservar» se cuenta además cuántas reservas salen (ninguna).
//
//   3. La ficha decía «Incluida» con la cuota o el bono ya sin sesiones: eso solo
//      lo sabe el servidor (`/api/public/cobertura-reserva`).
// ─────────────────────────────────────────────────────────────────────────────

const SESION_REFORMER = 'ses-ref';
const SESION_MAT = 'ses-mat';

/** La socia tiene un bono de 5 sesiones que SOLO cubre Reformer. */
function fixtureBonoSoloReformer() {
  const base = fixtureSociaLista();
  return {
    ...base,
    tiposClase: [
      ...base.tiposClase,
      { id: 'tc-m', studioId: STUDIO_ID, nombre: 'Mat', color: '#8FC98A', nivel: 'TODOS', ventanaCancelacionHoras: null },
    ],
    planesTarifa: [
      // `tiposClaseIds` acotado: es lo que hace que el bono NO valga para Mat.
      { id: 'p-bono', studioId: STUDIO_ID, nombre: 'Bono 10 Reformer', tipo: 'BONO', precio: 90, sesiones: 10, activo: true, tiposClaseIds: ['tc-r'] },
      // Clase suelta PUNTUAL: de aquí sale el precio que debe seguir viéndose en Mat.
      { id: 'p-suelta', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', precio: 15, sesiones: 1, activo: true },
    ],
    sesiones: [
      { id: SESION_REFORMER, studioId: STUDIO_ID, tipoClaseId: 'tc-r', salaId: 'sala-1', instructorId: 'ins-1', inicio: '2026-08-12T10:00:00', fin: '2026-08-12T10:50:00', aforoMaximo: 10, cancelada: false },
      { id: SESION_MAT, studioId: STUDIO_ID, tipoClaseId: 'tc-m', salaId: 'sala-1', instructorId: 'ins-1', inicio: '2026-08-12T12:00:00', fin: '2026-08-12T12:50:00', aforoMaximo: 10, cancelada: false },
    ],
    socia: {
      ...base.socia,
      suscripciones: [{
        id: 'sus-1', studioId: STUDIO_ID, socioId: SOCIO_ID, planId: 'p-bono',
        estado: 'ACTIVA', fechaInicio: '2026-08-01', fechaFin: null, sesionesRestantes: 5,
        stripeSubscriptionId: null,
      }],
    },
  };
}

const PAGA_EL_BONO = { puede: true, estado: 'CONFIRMADA', paga: { origen: 'bono', nombre: 'Bono 10 Reformer', quedan: 5 } };

/** `respuestas`: lo que contesta el servidor a cada consulta de cobertura; la última se repite. */
async function sembrar(page: Page, ...respuestas: object[]) {
  const cola = respuestas.length ? respuestas : [PAGA_EL_BONO];
  let consultas = 0;
  await page.route('**/api/public/cobertura-reserva**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cola[Math.min(consultas++, cola.length - 1)]) }));
  await page.clock.install({ time: new Date(`${AHORA}+02:00`) });
  await page.addInitScript(() => {
    localStorage.setItem('sb-portal-auth', JSON.stringify({
      access_token: 'e2e-fake-token', refresh_token: 'e2e-fake-refresh',
      expires_at: 4102444800, expires_in: 999999999, token_type: 'bearer',
      user: {
        id: 'auth-e2e', email: 'socia-e2e@test.com', aud: 'authenticated',
        role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
      },
    }));
  });
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: STUDIO_ID }) }));
  await page.route('**/api/theme**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }) }));
  await page.route('**/api/public/studio-data', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtureBonoSoloReformer()) }));
  await page.route((u) => u.pathname === '/api/public/session', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ socioId: SOCIO_ID, nombre: 'Ana Test', email: 'socia-e2e@test.com' }) }));
  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.locator('#horario').waitFor({ timeout: 150_000 });
}

// Sin esto el límite de 30 s del test entero recorta las esperas largas de dentro (la primera carga de /reservar
// bajo CI las pasa) y el caso falla a ratos. Las comprobaciones no cambian.
test.describe.configure({ timeout: 180_000 });

test('la clase cubierta dice de qué bono sale y cuánto queda después', async ({ page }) => {
  await sembrar(page);
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();

  // Lo que antes no existía: el botón decía "Reservar" y nada más.
  // Se afirma sobre la FRASE COMPLETA, no sobre el nombre del bono a secas: ese
  // aparece también en la lista de "Bonos y membresías" más abajo en la misma
  // página, y `getByText(/Bono 10 Reformer/)` casaría con las dos cosas.
  // 5 sesiones antes → 4 DESPUÉS de reservar; el saldo útil es el de después.
  await expect(page.getByText(/Descuenta 1 sesión de tu Bono 10 Reformer · te quedarán 4/))
    .toBeVisible({ timeout: 30_000 });
});

test('la clase que el bono NO cubre conserva su precio (el bug de la cobertura compartida)', async ({ page }) => {
  await sembrar(page);

  // Se abre PRIMERO el Reformer cubierto: es justo lo que envenenaba el cálculo
  // antiguo, porque fijaba `cubierta = true` para todo el listado.
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await expect(page.getByText(/te quedarán 4/)).toBeVisible({ timeout: 30_000 });
  // ⚠️ Rediseño "sin popup": la ficha ya no tiene una X flotante con
  // `aria-label="Cerrar"` — la sustituye la cabecera "‹ Volver a las clases"
  // (BookingSheet en modo 'vista', components/reserva/reserva-calendario.tsx).
  await page.getByRole('button', { name: 'Volver a las clases' }).click();

  // Y ahora la de Mat, que su bono no cubre.
  await page.getByRole('button', { name: /Mat a las 12:00/ }).click();
  // Se le dice POR QUÉ, no solo que no está incluida: con el mensaje genérico,
  // quien tiene 5 sesiones de Reformer no entiende por qué Mat le cuesta.
  await expect(page.getByText(/no cubre esta clase/i)).toBeVisible({ timeout: 30_000 });
  // Y el precio sigue ahí. Antes desaparecía por el Reformer abierto antes.
  await expect(page.getByRole('button', { name: /^Reservar por 15 €$/ })).toBeVisible();
});

test('si el servidor dice que no quedan sesiones, se dice antes de pulsar y no se puede reservar', async ({ page }) => {
  const motivo = 'Tu cuota no tiene sesiones disponibles para esta clase';
  await sembrar(page, { puede: false, codigo: 'limite-mensual', error: motivo });
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();

  await expect(page.getByText(motivo)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Reservar$/ })).toBeDisabled();
  await expect(page.getByText(/Descuenta 1 sesión/)).toHaveCount(0);
  await expect(page.getByText('Con tu bono · 1 sesión', { exact: true })).toHaveCount(0);
});

test('si al confirmar ha cambiado cómo se paga, lo enseña y no reserva sin un segundo toque', async ({ page }) => {
  let reservas = 0;
  await sembrar(page, PAGA_EL_BONO, { ...PAGA_EL_BONO, paga: { ...PAGA_EL_BONO.paga, quedan: 1 } });
  await page.route('**/api/public/reserva**', (r) => { reservas += 1; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'CONFIRMADA' }) }); });
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await expect(page.getByText(/te quedarán 4/)).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /^Reservar$/ }).click();

  await expect(page.getByText('Revisa cómo vienes y vuelve a confirmar.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Confirmar y gastar 1 de tu Bono 10 Reformer' })).toBeEnabled();
  expect(reservas).toBe(0);
});

test('sin sesión no se afirma nada sobre el saldo de nadie', async ({ page }) => {
  await page.clock.install({ time: new Date(`${AHORA}+02:00`) });
  await page.route('**/rest/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: STUDIO_ID }) }));
  await page.route('**/api/theme**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: '#2C352C', secondary: '#6B7A64', logoUrl: null, radius: 12 }) }));
  // Misma fixture pero SIN socia: nadie ha entrado.
  await page.route('**/api/public/studio-data', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...fixtureBonoSoloReformer(), socia: null }),
  }));
  await page.goto(`/reservar/${SLUG}?tab=clases`);
  await page.locator('#horario').waitFor({ timeout: 150_000 });

  // Petición explícita del fundador (2026-08-30, "no quiero que se coma 3
  // pantallas seguidas"): una invitada sin sesión salta la ficha de
  // detalle — esta fixture no cumple el gate de checkout-sin-login, así
  // que aterriza en 'login' ("Entra para reservar"), no en "Tus datos". Esa
  // pantalla no enseña NINGÚN precio ni saldo — más estricto todavía que lo
  // que este test protegía originalmente (el precio público sí, el saldo
  // de un bono no): aquí no se afirma nada sobre dinero de nadie hasta que
  // se identifica.
  await page.getByRole('button', { name: /Reformer a las 10:00/ }).click();
  await expect(page.getByRole('heading', { name: /entra para reservar/i })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/te quedarán/)).toHaveCount(0);
  await expect(page.getByText(/tu Bono/)).toHaveCount(0);
  await expect(page.getByText(/15\s?€/)).toHaveCount(0);
});

// «Confirma tu plaza»: la otra puerta (enlace directo, alta recién aceptada), que no pasa por la ficha.
async function abrirConfirmar(page: Page) {
  await page.goto(`/reservar/${SLUG}?sesion=${SESION_REFORMER}&directo=1`);
  await expect(page.getByText('Confirma tu plaza')).toBeVisible({ timeout: 150_000 });
}

test('confirmar: si el servidor dice que no, se lee el motivo antes de pulsar y no se puede reservar', async ({ page }) => {
  const motivo = 'Tu cuota no tiene sesiones disponibles para esta clase';
  await sembrar(page, { puede: false, codigo: 'limite-mensual', error: motivo });
  await abrirConfirmar(page);

  await expect(page.getByTestId('confirmar-no-puede')).toContainText(motivo, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Confirmar reserva' })).toBeDisabled();
});

test('lista de espera con la cuota agotada: se avisa antes de apuntarse y no se promete después', async ({ page }) => {
  const aviso = 'Tu cuota no tiene clases disponibles para esta: si se libera una plaza, no se te asignará.';
  await sembrar(page, { puede: true, estado: 'LISTA_ESPERA', paga: { origen: 'ninguno' }, avisoEspera: aviso });
  await page.route('**/api/public/reserva**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ estado: 'LISTA_ESPERA' }) }));
  await abrirConfirmar(page);
  await expect(page.getByText(aviso)).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Confirmar reserva' }).click();

  await expect(page.getByText(/Eres la nº 1 en la lista/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(aviso)).toBeVisible();
  await expect(page.getByText(/te avisaremos/i)).toHaveCount(0);
});
