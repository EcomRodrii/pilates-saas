import { test, expect, type Page } from '@playwright/test';
import { SLUG, STUDIO_ID, SOCIO_ID, SESION_ID, fixtureSociaLista, sembrarSociaLista } from './socia-lista';

// La hoja de confirmar: la ÚLTIMA pantalla antes de comprometerse.
//
// ⚠️ Dos cosas fallaban aquí a la vez, y las dos en el peor sitio posible.
//
//  1. Los CUATRO avisos de «cómo se paga» se pintaban con el MISMO adorno:
//     círculo verde y un ✓ sobre fondo de acento. Dos de los cuatro no son una
//     buena noticia sino un MURO («esta clase solo se reserva con bono») y un
//     tercero avisa de que va a pagar. Un ✓ verde encima de «no puedes reservar
//     esto» es literalmente la señal contraria.
//  2. La promesa «Cancelación gratuita hasta N h antes» citaba la ventana del
//     ESTUDIO, no la resuelta — tercera pantalla con el bug de #1802, y la única
//     que lo dice en el momento de confirmar. La misma pantalla YA calculaba la
//     resuelta doce líneas más arriba para decidir; solo no la usaba al
//     escribirla.
//
// Se prueba en la PANTALLA porque el unitario (`lib/student/como-se-paga.ts`)
// solo cubre la decisión: lo que fallaba era el sitio donde se pinta.
//
// En la pantalla «Reserva» lo que la paga va en «Cómo vienes» con su importe, y un muro en un aviso `.note--warn`.

const base = `/portal/${SLUG}`;

async function montar(page: Page, o: {
  precioPuntual?: number | null;
  ventanaTipo?: number | null;
  ventanaEstudio?: number;
  conBono?: boolean;
  /** Una cuota mensual viva que cubre la clase. */
  conCuota?: boolean;
  /** Lo que contesta `/api/public/cobertura-reserva` (`null` = falla). Sin darlo, lo mismo que ya enseña la app. */
  cobertura?: Record<string, unknown> | null;
  llena?: boolean;
  /** La sala tiene mapa: hay que elegir reformer. */
  plazas?: boolean;
  /** Lo que la reserva dice que ha gastado. */
  gastado?: { nombre: string; quedan: number };
  /** `studio.reservaExigirPlan` (la fixture trae `true`, como producción). */
  exigirPlan?: boolean | null;
  /** Hay un bono a la venta (con el plan exigido, ya hay «algo que contratar» y bloquea). */
  bonoALaVenta?: boolean;
} = {}) {
  const { precioPuntual = null, ventanaTipo = null, ventanaEstudio = 12, conBono = false, llena = false, exigirPlan, bonoALaVenta = false } = o;
  // Reloj y navegador en hora de MADRID: con `TZ=UTC` (el CI) las 08:00 sin zona eran las 10:00 de Madrid, la clase ya
  // había empezado y el botón se llamaba de otra manera. Verde en local, rojo en CI ([[e2e-nuevos-repetir-con-tz-utc]]).
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = fixtureSociaLista() as unknown as Record<string, unknown>;
  (f.studio as Record<string, unknown>).cancelacionVentanaHoras = ventanaEstudio;
  if (exigirPlan !== undefined) (f.studio as Record<string, unknown>).reservaExigirPlan = exigirPlan;
  (f.tiposClase as Record<string, unknown>[])[0].ventanaCancelacionHoras = ventanaTipo;
  // Sin precio puntual NI plan PUNTUAL, `precioDeSesion` devuelve null y la
  // clase es «solo con bono» — que es el caso por defecto de este fixture.
  (f.sesiones as Record<string, unknown>[])[0].precioPuntual = precioPuntual;
  if (precioPuntual !== null) {
    f.planesTarifa = [{ id: 'plan-suelta', studioId: STUDIO_ID, nombre: 'Clase suelta', tipo: 'PUNTUAL', sesiones: 1, precio: precioPuntual, activo: true }];
  }
  if (bonoALaVenta) {
    f.planesTarifa = [
      ...(f.planesTarifa as unknown[] ?? []),
      { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 96, activo: true },
    ];
  }
  if (conBono) {
    f.planesTarifa = [
      ...(f.planesTarifa as unknown[] ?? []),
      { id: 'plan-bono', studioId: STUDIO_ID, nombre: 'Bono 8 sesiones', tipo: 'BONO', sesiones: 8, precio: 96, activo: true },
    ];
    (f.socia as Record<string, unknown>).suscripciones = [
      { id: 'sus-1', socioId: SOCIO_ID, planId: 'plan-bono', estado: 'ACTIVA', sesionesRestantes: 5, fechaInicio: '2026-08-01', fechaFin: '2026-12-31' },
    ];
  }
  if (o.conCuota) {
    f.planesTarifa = [
      ...(f.planesTarifa as unknown[] ?? []),
      { id: 'plan-cuota', studioId: STUDIO_ID, nombre: 'Mix 4', tipo: 'MENSUAL', sesiones: null, precio: 69, activo: true },
    ];
    (f.socia as Record<string, unknown>).suscripciones = [
      { id: 'sus-cuota', socioId: SOCIO_ID, planId: 'plan-cuota', estado: 'ACTIVA', sesionesRestantes: null, fechaInicio: '2026-08-01', fechaFin: '2026-12-31' },
    ];
  }
  const json = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
  if (o.cobertura !== undefined) {
    const c = o.cobertura;
    await page.route('**/api/public/cobertura-reserva', (r) => r.fulfill(c ? json(c) : { status: 500, contentType: 'application/json', body: '{}' }));
  }
  if (llena) {
    // El aforo llega por dos vías y las dos tienen que decir lo mismo: el
    // payload (`aforoReservas`) y `/api/public/aforo`, que la ficha pide aparte.
    // ⚠️ `sesion_id`, en snake_case: `proyectarClases` cuenta el aforo con el
    // nombre crudo de la fila, no con el camelCase del resto de proyecciones.
    const ocupado = Array.from({ length: 10 }, () => ({ sesion_id: SESION_ID, estado: 'CONFIRMADA' }));
    f.aforoReservas = ocupado;
    await page.route('**/api/public/aforo**', (r) => r.fulfill(json({ sesionIds: [SESION_ID], aforoReservas: ocupado })));
  }
  if (o.plazas) {
    f.spots = [1, 2].map((n) => ({ id: `sp-${n}`, studioId: STUDIO_ID, salaId: 'sala-1', nombre: `Reformer ${n}`, fila: 1, columna: n, activo: true }));
  }
  await page.route('**/api/public/studio-data', (r) => r.fulfill(json(f)));
  let reservas = 0;
  const enviadas: Record<string, unknown>[] = [];
  await page.route('**/api/public/reserva', (r) => { reservas++; enviadas.push((r.request().postDataJSON() ?? {}) as Record<string, unknown>); return r.fulfill(json({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1', ...(o.gastado ? { gastado: o.gastado } : {}) })); });
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  return { reservas: () => reservas, enviadas };
}

/** Abre la hoja de confirmar de la clase del fixture y la devuelve. */
async function abrirHoja(page: Page) {
  await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
  const reservar = page.getByRole('button', { name: /^Reservar ahora$/ }).first();
  await expect(reservar).toBeVisible({ timeout: 30_000 });
  await reservar.click();
  await expect(page.getByText('Confirma tu plaza')).toBeVisible({ timeout: 15_000 });
  return page.locator('[role="dialog"]').last();
}

test.describe('Student PWA · hoja de confirmar la reserva', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid' });

  test('el estudio exige plan y no tiene nada que la cubra: un MURO, no un ✓ verde, y sin botón de reservar', async ({ page }) => {
    // Lo que llega en producción: `reservaExigirPlan` siempre viaja, y con un bono a la venta la clase lo exige. Sin
    // pagos online (la fixture no tiene Stripe), «pídelo en recepción».
    await montar(page, { bonoALaVenta: true });
    const hoja = await abrirHoja(page);
    await expect(hoja.locator('.note--warn')).toContainText('necesitas un bono');
    await expect(hoja.locator('.note--ok, .reserva__chip'), 'vestido de buena noticia').toHaveCount(0);
    await expect(hoja.getByRole('button', { name: /^Confirmar/ })).toHaveCount(0);
  });

  test('sin el dato de «exigir plan» (respaldo): sigue el muro con «Ver opciones» y «Confirmar … igualmente»', async ({ page }) => {
    // El payload de producción siempre lo trae; esta es la red por si un día no llega: decide el servidor.
    await montar(page, { exigirPlan: null });
    const hoja = await abrirHoja(page);
    await expect(hoja).toContainText('solo se reserva con una membresía');
    await expect(page.getByTestId('ver-opciones')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar 10:00 igualmente' })).toBeVisible();
  });

  test('el estudio NO exige plan y no hay precio: dice la verdad («sin pagar nada») y deja confirmar', async ({ page }) => {
    // Decía «Esta clase solo se reserva con bono o cuota» encima de «Confirmar 10:00», y el servidor la reservaba
    // sin cobrar. `planesTarifa: []` → no hay nada que contratar → no bloquea (`exigePlanAlReservar`).
    const { reservas } = await montar(page);
    const hoja = await abrirHoja(page);
    // Ni la ficha de detrás: «Solo con bono» en la fila corta mentía igual. La tarjeta lo dice con sus palabras.
    await expect(page.getByTestId('pago-corto')).toHaveCount(0);
    await expect(page.getByTestId('como-vienes')).toContainText('Esta clase no necesita membresía');
    await expect(hoja.locator('.reserva__chip')).toContainText('Sin pagar ahora');
    await expect(hoja).toContainText('Reservas sin pagar nada');
    await expect(hoja.getByLabel('A pagar hoy: 0,00 €')).toBeVisible();
    expect(await hoja.innerText()).not.toContain('solo se reserva con una membresía');
    await hoja.getByRole('button', { name: 'Confirmar 10:00', exact: true }).click();
    // La hoja promete que se puede: tiene que haberlo intentado de verdad.
    await expect.poll(reservas).toBeGreaterThan(0);
  });

  test('«vas a pagar 18 €» avisa, no felicita', async ({ page }) => {
    // Sin plan exigido y con clase suelta: se reserva y se paga en el estudio (`PAGA_EN_ESTUDIO`).
    await montar(page, { precioPuntual: 18, exigirPlan: false });
    const hoja = await abrirHoja(page);
    await expect(hoja.locator('.reserva__chip')).toContainText('En el estudio');
    await expect(hoja).toContainText(/Pagas 18,00 € al llegar/);
    await expect(hoja.getByLabel(/^A pagar en el estudio: 18/)).toBeVisible();
    await expect(hoja.getByLabel(/^A pagar hoy/), 'no es gratis').toHaveCount(0);
  });

  test('y con bono que cubre sí es buena noticia, con su ✓', async ({ page }) => {
    await montar(page, { conBono: true });
    const hoja = await abrirHoja(page);
    await expect(hoja.locator('.reserva__chip')).toContainText('Bono 8 sesiones');
    await expect(hoja).toContainText('Te quedan 5 clases; esta gasta 1');
    await expect(hoja.getByLabel('A pagar hoy: 0,00 €')).toBeVisible();
  });

  test('con bono y sala con mapa: la plaza se elige aquí mismo, hace falta para confirmar y viaja con la reserva', async ({ page }) => {
    const { reservas, enviadas } = await montar(page, { conBono: true, plazas: true });
    await abrirHoja(page);
    const plaza = page.getByTestId('plaza-en-la-reserva');
    await expect(plaza.getByRole('button')).toHaveText(/Selecciona una plaza/);
    const confirmar = page.getByRole('button', { name: 'Confirmar 10:00 con bono', exact: true });
    await confirmar.click();
    await expect(page.locator('[data-pide="plaza"][data-falta]'), 'dice qué falta').toBeVisible();
    expect(reservas()).toBe(0);
    await plaza.getByRole('button').click();
    const sala = page.getByRole('dialog', { name: 'Plazas' });
    await sala.getByRole('button', { name: 'Reformer 2', exact: true }).click();
    // Doble toque justo donde queda «Confirmar» al cerrarse el mapa: el segundo no reserva (gastaría una clase del bono).
    const usar = (await sala.getByRole('button', { name: 'Usar esta plaza' }).boundingBox())!;
    const debajo = (await confirmar.boundingBox())!;
    const y = usar.y + usar.height / 2;
    expect(y > debajo.y && y < debajo.y + debajo.height, 'uno encima del otro').toBe(true);
    await page.mouse.dblclick(debajo.x + debajo.width / 2, y);
    await page.waitForTimeout(700);
    expect(reservas()).toBe(0);
    await expect(plaza.getByRole('button')).toHaveText(/Reformer 2/);
    await confirmar.click();
    await expect.poll(reservas).toBe(1);
    expect(enviadas[0]).toMatchObject({ sesionId: SESION_ID, spotId: 'sp-2' });
  });

  test('la promesa de cancelación cita la ventana DEL TIPO de clase', async ({ page }) => {
    // Estudio 12 h, tipo 2 h: prometer 12 aquí es prometer diez horas que no
    // existen, en el momento exacto de comprometerse.
    await montar(page, { ventanaTipo: 2, ventanaEstudio: 12 });
    await abrirHoja(page);
    const hoja = page.locator('[role="dialog"]').last();
    await expect(hoja).toContainText('Cancelación gratuita hasta 2 h antes');
    expect(await hoja.textContent(), 'sigue prometiendo la ventana del estudio').not.toContain('hasta 12 h antes');
  });

  test('en lista de espera NO se habla de cómo se paga', async ({ page }) => {
    // ⚠️ Con la clase llena, la hoja pasa `bono={null}` a propósito: apuntarse a
    // la lista no consume nada todavía. Pero eso hacía que el aviso de pago
    // leyera «no tiene bono» y soltara «Esta clase solo se reserva con bono» a
    // quien SÍ lo tiene — daba igual antes, porque los cuatro mensajes salían
    // con el mismo ✓ verde y nadie lo leía como una negativa. Al darle a cada
    // tono su cara, ese mismo texto se convierte en un × rojo delante de una
    // alumna con bono de sobra. La respuesta no es fingir un tono: es que en
    // una lista de espera esa pregunta todavía no toca.
    await montar(page, { conBono: true, llena: true });
    await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
    const espera = page.getByRole('button', { name: /lista de espera/i }).first();
    await expect(espera).toBeVisible({ timeout: 30_000 });
    await espera.click();
    const hoja = page.locator('[role="dialog"]').last();
    await expect(hoja).toContainText('Sin coste');
    await expect(hoja.locator('.note--warn, .note--danger'), 'la lista de espera no cobra nada: ni aviso de coste ni muro').toHaveCount(0);
    expect(await hoja.innerText(), 'le niega la clase a quien tiene bono').not.toContain('solo se reserva con una membresía');
  });

  test('tope agotado: el motivo antes de confirmar, sin «0 €» ni un botón que va a fallar', async ({ page }) => {
    await montar(page, { conCuota: true, cobertura: { puede: false, codigo: 'limite-mensual', error: 'Ya has usado las 4 clases de este mes de tu cuota' } });
    const hoja = await abrirHoja(page);
    await expect(hoja.getByTestId('reserva-no-puede')).toContainText('las 4 clases de este mes');
    await expect(hoja.locator('.reserva__chip')).toHaveCount(0);
    await expect(hoja.getByRole('button', { name: /^Confirmar/ })).toHaveCount(0);
    await expect(hoja.getByRole('button', { name: 'Cerrar' }).last()).toBeVisible();
  });

  test('la ficha no dice «Incluida en tu cuota» si el servidor dice que no, ni la hoja invita a la espera', async ({ page }) => {
    // Con la clase llena los topes no rechazan (dan aviso); la cuota de baja sí.
    await montar(page, { conCuota: true, llena: true, cobertura: { puede: false, codigo: 'sin-plan', error: 'Tu cuota termina antes de esta clase' } });
    await page.goto(`${base}/reservar/${SESION_ID}`, { waitUntil: 'domcontentloaded' });
    const tarjeta = page.getByTestId('como-vienes');
    await expect(tarjeta).toContainText('termina antes', { timeout: 30_000 });
    await expect(tarjeta).not.toContainText('Incluida en tu cuota');
    await expect(page.getByTestId('pago-corto')).toHaveCount(0);
    await page.getByRole('button', { name: /lista de espera/i }).first().click();
    const hoja = page.locator('[role="dialog"]').last();
    await expect(hoja.getByTestId('reserva-no-puede')).toContainText('termina antes');
    await expect(hoja.getByTestId('reserva-espera')).toHaveText('Esta clase está llena.');
  });

  test('cuota que no llega a ese día: el motivo y, como al confirmar, la puerta para comprar', async ({ page }) => {
    await montar(page, { conCuota: true, cobertura: { puede: false, codigo: 'sin-plan', error: 'Tu cuota termina antes del día de esta clase' } });
    const hoja = await abrirHoja(page);
    await expect(hoja.getByTestId('reserva-no-puede')).toContainText('termina antes');
    await expect(hoja.getByTestId('ver-opciones')).toBeVisible();
    await expect(hoja.getByRole('button', { name: /^Confirmar/ })).toHaveCount(0);
  });

  test('paga un bono y no la cuota: se nombra, y la confirmación dice lo gastado', async ({ page }) => {
    const { reservas } = await montar(page, {
      conCuota: true,
      cobertura: { puede: true, estado: 'CONFIRMADA', paga: { origen: 'bono', nombre: 'Bono 4', quedan: 4 } },
      gastado: { nombre: 'Bono 4', quedan: 3 },
    });
    const hoja = await abrirHoja(page);
    await expect(hoja.locator('.reserva__chip')).toContainText('Bono 4');
    await expect(hoja).toContainText('Tu cuota no paga esta clase. Gastas 1 clase de este bono: te quedarán 3 clases.');
    await hoja.getByRole('button', { name: 'Confirmar y gastar 1 de tu Bono 4' }).click();
    await expect(page.getByText('Has gastado 1 clase de Bono 4. Te quedan 3 clases.')).toBeVisible({ timeout: 15_000 });
    expect(reservas()).toBe(1);
  });

  test('el pagador cambia entre abrir y confirmar (otra pestaña): se enseña y no se envía hasta volver a confirmar', async ({ page }) => {
    const { reservas } = await montar(page, { conCuota: true });
    // Preguntan la ficha y la hoja: el cambio se marca a mano, no contando consultas.
    let enOtraPestana = false;
    await page.route('**/api/public/cobertura-reserva', (r) => {
      const paga = !enOtraPestana ? { origen: 'cuota', nombre: 'Mix 4' } : { origen: 'bono', nombre: 'Bono 4', quedan: 4 };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ puede: true, estado: 'CONFIRMADA', paga }) });
    });
    const hoja = await abrirHoja(page);
    await expect(hoja.getByRole('button', { name: 'Confirmar 10:00 con tu cuota' })).toBeVisible();
    enOtraPestana = true;
    await hoja.getByRole('button', { name: 'Confirmar 10:00 con tu cuota' }).click();
    await expect(hoja.getByTestId('reserva-pago-cambiado')).toBeVisible();
    await expect(hoja).toContainText('Tu cuota no paga esta clase');
    expect(reservas()).toBe(0);
    await hoja.getByRole('button', { name: 'Confirmar y gastar 1 de tu Bono 4' }).click();
    await expect.poll(reservas).toBe(1);
  });

  test('si no se puede comprobar, se dice y no se promete que salga gratis', async ({ page }) => {
    await montar(page, { conCuota: true, cobertura: null });
    const hoja = await abrirHoja(page);
    await expect(hoja).toContainText('Se comprobará al confirmar.');
    await expect(hoja.getByLabel(/^A pagar hoy/)).toHaveCount(0);
    await expect(hoja.locator('.reserva__chip-precio')).toHaveCount(0);
    await expect(hoja.getByRole('button', { name: 'Confirmar 10:00', exact: true })).toBeEnabled();
  });
});
