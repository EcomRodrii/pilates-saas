import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SOCIO_ID, SESION_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// La hoja de reserva, sacada de la ficha para que la fila del horario abra LA MISMA (`HojaReserva` + `useHojaReserva`).
// Las guardas de siempre (student-reserva, student-hoja-confirmar-reserva, student-desenlace-reserva,
// student-lista-espera-por-tipo) prueban el traslado sin tocarse. Aquí, lo que cambia A PROPÓSITO en la ficha:
//
//  1. Tras confirmar no aparece el esqueleto a mitad de la celebración: se relee en silencio.
//  2. Tras «aforo-lleno» no se ofrece una lista de espera que la clase no tiene (el servidor solo lo dice entonces).
//  3. El botón que cierra dice «Volver a la clase» (decía «Volver al horario» y no salía de la ficha).
//  4. La nota de la lista de espera ya no dice «y tú confirmas»: la plaza se da sola.
//  5. Si la clase empieza con la hoja abierta, no se puede confirmar.
//
// Cada camino que escribe lleva su contador: «no se mintió» no vale si no se llegó a pedir nada.

const base = `/portal/${SLUG}`;
const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });

async function montar(page: Page, o: { llena?: boolean; conBono?: boolean; relojMadrid?: boolean } = {}) {
  await sembrarSociaLista(page, { relojMadrid: o.relojMadrid });
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  if (o.conBono) {
    f.planesTarifa = [{ id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 96, activo: true }];
    (f.socia as Record<string, unknown>).suscripciones = [
      { id: 'sus-1', socioId: SOCIO_ID, planId: 'plan-bono', estado: 'ACTIVA', sesionesRestantes: 5, fechaInicio: '2026-08-01', fechaFin: '2026-12-31' },
    ];
  }
  if (o.llena) {
    // El aforo llega por dos vías y las dos dicen lo mismo: el payload y `/api/public/aforo`.
    const ocupado = Array.from({ length: 10 }, () => ({ sesion_id: SESION_ID, estado: 'CONFIRMADA' }));
    f.aforoReservas = ocupado;
    await page.route('**/api/public/aforo**', (r) => r.fulfill(json({ sesionIds: [SESION_ID], aforoReservas: ocupado })));
  }
  let datos = 0;
  await page.route('**/api/public/studio-data', (r) => { datos += 1; return r.fulfill(json(f)); });
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  const reservas: unknown[] = [];
  return {
    f,
    pedidasDatos: () => datos,
    reservas,
    async responder(cuerpo: unknown, status = 200) {
      await page.route('**/api/public/reserva', (r) => {
        if (r.request().method() !== 'POST') return r.continue();
        reservas.push(r.request().postDataJSON());
        return r.fulfill(json(cuerpo, status));
      });
    },
  };
}

async function abrirYConfirmar(page: Page) {
  await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^Reservar ahora$/ }).first().click({ timeout: 45_000 });
  await page.getByRole('button', { name: /^Confirmar/ }).click();
}

test.describe('Student PWA · la hoja de reserva, sacada de la ficha', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 } });

  test('tras confirmar, la celebración se queda y los datos se releen sin esqueleto', async ({ page }) => {
    const m = await montar(page, { conBono: true });
    await m.responder({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' });
    await abrirYConfirmar(page);
    await expect(page.getByText('Reserva confirmada')).toBeVisible({ timeout: 30_000 });
    expect(m.reservas.length, 'la reserva no llegó a pedirse').toBeGreaterThan(0);
    // Se relee (la reserva invalida el catálogo) y la hoja sigue celebrando: con el esqueleto de antes, desaparecía.
    await expect.poll(() => m.pedidasDatos(), { timeout: 15_000 }).toBeGreaterThan(1);
    await page.waitForTimeout(800);
    await expect(page.getByText('Reserva confirmada')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver mis reservas' })).toBeVisible();
  });

  test('reservando con la última clase, la confirmación sigue hasta que la cierra ella', async ({ page }) => {
    // Con pago online, al quedarse sin clases la ficha pasa a «directa a pagar» y desmontaba la hoja con la confirmación.
    const m = await montar(page, { conBono: true });
    Object.assign(m.f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
    const bono = (m.f.socia as { suscripciones: { sesionesRestantes: number }[] }).suscripciones[0];
    bono.sesionesRestantes = 1;
    let reservas = 0;
    let releidaSinSaldo = 0;
    await page.route('**/api/public/reserva', (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      reservas += 1;
      bono.sesionesRestantes = 0;
      releidaSinSaldo = m.pedidasDatos();
      return r.fulfill(json({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' }));
    });
    await abrirYConfirmar(page);
    await expect(page.getByText('Reserva confirmada')).toBeVisible({ timeout: 30_000 });
    // Solo vale si ya se ha releído con el saldo a cero: es entonces cuando desaparecía.
    await expect.poll(() => m.pedidasDatos(), { timeout: 15_000 }).toBeGreaterThan(releidaSinSaldo);
    // Y la ficha de detrás ya no cuenta con ningún bono: es el estado en el que la hoja se desmontaba.
    await expect(page.getByTestId('como-vienes')).toHaveCount(0, { timeout: 15_000 });
    await page.waitForTimeout(800);
    await expect(page.getByText('Reserva confirmada')).toBeVisible();
    expect(reservas).toBe(1);
    await page.getByRole('button', { name: 'Ver mis reservas' }).click();
    await expect(page).toHaveURL(/\/mis-reservas/);
  });

  test('con la reserva enviándose, gastar la última clase en vivo no abre la hoja de pago encima', async ({ page }) => {
    const m = await montar(page, { conBono: true });
    Object.assign(m.f.studio as Record<string, unknown>, { reservaExigirPlan: true, stripeAccountId: 'acct_test_123' });
    const bono = (m.f.socia as { suscripciones: { sesionesRestantes: number }[] }).suscripciones[0];
    bono.sesionesRestantes = 1;
    // El canal en vivo, fingido: contesta a las suscripciones y deja avisar de que el aforo ha cambiado.
    const canal: { avisar?: () => void } = {};
    await page.routeWebSocket(/\/realtime\/v1\//, (ws) => {
      ws.onMessage((msg) => {
        if (typeof msg !== 'string') return;
        const [joinRef, ref, topic, evento] = JSON.parse(msg) as [string | null, string | null, string, string];
        if (evento !== 'phx_join' && evento !== 'heartbeat') return;
        ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
        if (topic !== `realtime:aforo:${STUDIO_ID}`) return;
        canal.avisar = () => ws.send(JSON.stringify([null, null, topic, 'broadcast', { type: 'broadcast', event: 'aforo', payload: { sesionId: SESION_ID } }]));
      });
    });
    let reservas = 0;
    let contestar = () => {};
    const respuesta = new Promise<void>((ok) => { contestar = ok; });
    await page.route('**/api/public/reserva', async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      reservas += 1;
      await respuesta;
      return r.fulfill(json({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' }));
    });
    await abrirYConfirmar(page);
    await expect.poll(() => reservas).toBe(1);
    await expect.poll(() => !!canal.avisar, { timeout: 15_000 }).toBe(true);
    // El servidor ya ha gastado la clase y el aviso en vivo llega antes que la respuesta.
    bono.sesionesRestantes = 0;
    canal.avisar!();
    // Solo vale si la hoja, aún enviando, ya ofrece pagar: es desde ahí desde donde se abría la otra.
    const verOpciones = page.getByTestId('ver-como-venir');
    await expect(verOpciones).toBeVisible({ timeout: 15_000 });
    await verOpciones.click();
    await page.waitForTimeout(800);
    await expect(page.getByRole('dialog', { name: /^Pagar y reservar / })).toHaveCount(0);
    contestar();
    await expect(page.getByText('Reserva confirmada')).toBeVisible({ timeout: 30_000 });
    expect(reservas).toBe(1);
  });

  test('tras reservar se ofrece avisar antes de la clase (si hay permiso por decidir), y activarlo manda la suscripción', async ({ page }) => {
    // Permiso por decidir y un navegador que concede: la frontera se finge (el Chromium de Playwright no tiene push real).
    await page.addInitScript(() => {
      let sub: unknown = null;
      const reg = {
        active: {}, scope: `${location.origin}/portal/tentare/`,
        pushManager: {
          getSubscription: async () => sub,
          subscribe: async () => { const s: { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> } = { endpoint: 'https://push.e2e.test/reserva', toJSON: () => ({ endpoint: s.endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => true }; sub = s; return s; },
        },
      };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) } });
      if (!('PushManager' in window)) (window as unknown as Record<string, unknown>).PushManager = function PushManager() { /* finge */ };
      const N = { permission: 'default', requestPermission: async () => { N.permission = 'granted'; return 'granted'; } };
      Object.defineProperty(window, 'Notification', { configurable: true, value: N });
    });
    const suscripciones: unknown[] = [];
    await page.route((u) => u.pathname === '/api/notifications/subscribe', (r) => {
      if (r.request().method() === 'POST') suscripciones.push(r.request().postDataJSON());
      return r.fulfill(json({ ok: true, endpoint: 'https://push.e2e.test/reserva' }));
    });
    const m = await montar(page, { conBono: true });
    await m.responder({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' });
    await abrirYConfirmar(page);
    await expect(page.getByText('Reserva confirmada')).toBeVisible({ timeout: 30_000 });
    const oferta = page.getByTestId('oferta-avisos-reserva');
    await expect(oferta).toBeVisible({ timeout: 15_000 });
    await oferta.getByRole('button', { name: 'Avisarme' }).click();
    await expect(oferta).toHaveAttribute('data-fase', 'hecho');
    expect(suscripciones.length, 'la suscripción no llegó a enviarse').toBeGreaterThan(0);
  });

  test('«aforo-lleno»: la clase no tiene lista de espera, y la hoja no la ofrece', async ({ page }) => {
    const m = await montar(page, { conBono: true });
    await m.responder({ error: 'Esta clase está completa', codigo: 'aforo-lleno' }, 400);
    await abrirYConfirmar(page);
    await expect(page.getByText('Se ha llenado mientras reservabas')).toBeVisible({ timeout: 30_000 });
    expect(m.reservas.length, 'la reserva no llegó a pedirse').toBeGreaterThan(0);
    await expect(page.getByText(/esta clase no tiene lista de espera/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Unirme a la lista de espera/ })).toHaveCount(0);
    await expect(page.getByText('Reserva confirmada')).toHaveCount(0);
  });

  test('tras un rechazo, «Volver a la clase» cierra la hoja y deja en la ficha', async ({ page }) => {
    const m = await montar(page, { conBono: true });
    await m.responder({ error: 'Ya tienes una clase a esa hora', codigo: 'conflicto-horario' }, 409);
    await abrirYConfirmar(page);
    await expect(page.getByText('Ya tienes una clase a esa hora')).toBeVisible({ timeout: 30_000 });
    expect(m.reservas.length, 'la reserva no llegó a pedirse').toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Volver al horario' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Volver a la clase' }).click();
    await expect(page).toHaveURL(new RegExp(`/reservar/${SESION_ID}$`));
    await expect(page.getByText('Ya tienes una clase a esa hora')).not.toBeInViewport();
  });

  test('la lista de espera: sin coste al apuntarse, y sin prometer que ella confirma nada', async ({ page }) => {
    await montar(page, { conBono: true, llena: true });
    await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /lista de espera/i }).first().click({ timeout: 45_000 });
    const hoja = page.locator('[role="dialog"]').last();
    await expect(hoja).toContainText('Sin coste al apuntarte. Si se libera una plaza, te avisamos; al entrar cuenta como una reserva normal.');
    expect(await hoja.innerText()).not.toContain('tú confirmas');
  });

  test('si la clase empieza con la hoja abierta, ya no se puede confirmar', async ({ page }) => {
    const m = await montar(page, { conBono: true, relojMadrid: true });
    await m.responder({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' });
    await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /^Reservar ahora$/ }).first().click({ timeout: 45_000 });
    await expect(page.getByRole('button', { name: /^Confirmar/ })).toBeVisible();
    // La clase del fixture es a las 10:00 (sin zona: hora de la máquina) y el reloj, a las 08:00 de Madrid. Cinco horas
    // después ha empezado (y terminado) tanto con la máquina en Madrid como en UTC (el CI).
    await page.clock.fastForward('05:00:00');
    // Dentro de la HOJA: la barra fija de abajo dice lo mismo.
    const hoja = page.locator('[role="dialog"]').last();
    await expect(hoja.getByRole('button', { name: 'La clase ya ha empezado' })).toBeDisabled({ timeout: 30_000 });
    await expect(hoja.getByRole('button', { name: /^Confirmar/ })).toHaveCount(0);
    expect(m.reservas, 'se mandó una reserva de una clase ya empezada').toHaveLength(0);
  });
});
