import { test, expect, type Page } from '@playwright/test';
import { SLUG, SESION_ID, conBono, conSesiones, fixtureSociaLista, sembrarSociaLista } from './socia-lista';
import { sembrarSociaCompleta } from './socia-completa';
import { encenderDisenoNuevo } from './diseno-nuevo';

// La fila del horario, copia de la maqueta de los cuatro iPhones (fundador, 19-oct-2026): la foto de la clase, el
// nombre, la hora, la sala y la instructora y el chip de plazas. La fila lleva a la ficha; cuando algo la paga ya,
// en lugar de la flecha va «Reservar», que abre la misma hoja que la ficha (5-dic-2026).

const base = `/portal/${SLUG}`;
const json = (b: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(b) });
type Fixture = Record<string, unknown>;

/** La clase del fixture a las 10:00 de Madrid (con zona) y el reloj a las 08:00 de Madrid. */
async function montar(page: Page, ajustar: (f: Fixture) => void = () => {}, o: { relectura?: (f: Fixture) => void; aforo?: unknown[] } = {}) {
  await sembrarSociaLista(page, { relojMadrid: true });
  const f = conSesiones(fixtureSociaLista() as unknown as Fixture, [{ id: SESION_ID, hora: '10:00' }]);
  ajustar(f);
  let pedidas = 0;
  await page.route('**/api/public/studio-data', (r) => {
    pedidas += 1;
    // La relectura tras reservar puede traer la reserva o no (el servidor la escribió, la réplica aún no): la fila no
    // puede adelantarse a los datos.
    if (pedidas > 1 && o.relectura) { const g = structuredClone(f); o.relectura(g); return r.fulfill(json(g)); }
    return r.fulfill(json(f));
  });
  if (o.aforo) await page.route('**/api/public/aforo**', (r) => r.fulfill(json({ sesionIds: [SESION_ID], aforoReservas: o.aforo })));
  await page.route((u) => u.pathname === '/api/notifications', (r) => r.fulfill(json({ items: [], unread: 0 })));
  return { pedidas: () => pedidas };
}

const fila = (page: Page) => page.locator(`[data-testid="fila-horario"][data-clase="${SESION_ID}"]`);

async function abrirHorario(page: Page) {
  await page.goto(`${base}/reservar`, { waitUntil: 'domcontentloaded' });
  await expect(fila(page)).toBeVisible({ timeout: 45_000 });
}

test.describe('Student PWA · horario: la fila de una clase', () => {
  test.describe.configure({ timeout: 120_000 });
  // ⚠️ Sin service worker: en el build de producción la app registra `/sw.js`, y en WebKit sus `fetch` pasan por él y
  // `page.route` no los ve.
  test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

  test('sin nada que la pague, la fila no ofrece «Reservar» y lleva entera a la ficha', async ({ page }) => {
    await montar(page);
    await abrirHorario(page);
    // Dos enlaces (la cabecera de la tarjeta y su botón), los dos a la ficha; ninguno reserva desde aquí.
    await expect(fila(page).locator('.tarjeta-clase__arriba')).toHaveAttribute('href', `${base}/reservar/${SESION_ID}`);
    for (const enlace of await fila(page).getByRole('link').all()) {
      await expect(enlace).toHaveAttribute('href', new RegExp(`^${base}/reservar/${SESION_ID}(\\?reservar=1)?$`));
    }
    await expect(fila(page).getByRole('button')).toHaveCount(0);
    await expect(fila(page)).toContainText('10:00');
    await expect(fila(page)).toContainText('50 min');
    await fila(page).locator('.tarjeta-clase__arriba').click();
    await expect(page).toHaveURL(`${base}/reservar/${SESION_ID}`, { timeout: 30_000 });
  });

  test('en el diseño nuevo, sin bono el botón dice «Reservar clase» y abre la ficha con la reserva puesta', async ({ page }) => {
    await encenderDisenoNuevo(page);
    await montar(page);
    await abrirHorario(page);
    await fila(page).getByRole('link', { name: 'Reservar clase: Reformer a las 10:00' }).click();
    // El atajo lleva `?reservar=1`; la ficha lo atiende y lo quita de la URL (recargar no lo repite).
    await page.waitForURL((u) => u.pathname.endsWith(`/reservar/${SESION_ID}`), { timeout: 30_000 });
    // La hoja ya abierta, sin tocar nada más. Reservar sigue siendo un toque suyo.
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });
  });

  // El atajo escribe: se exige que el POST salga y que la pantalla diga lo que dijo el servidor.
  for (const status of [200, 500]) {
    test(`con bono, dos toques mandan una sola reserva (servidor ${status})`, async ({ page }) => {
      await montar(page, (f) => conBono(f));
      let intentos = 0;
      await page.route('**/api/public/reserva', (r) => {
        if (r.request().method() !== 'POST') return r.continue();
        intentos += 1;
        return r.fulfill(status === 200 ? json({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' }) : json({ error: 'No se ha podido' }, 500));
      });
      await abrirHorario(page);
      await fila(page).getByRole('button', { name: /^Reservar Reformer a las 10:00$/ }).click();
      await expect(page).toHaveURL(`${base}/reservar`);
      const confirmar = page.getByRole('dialog').getByRole('button', { name: /^(Reservar|Confirmar)/ });
      await confirmar.click();
      await expect.poll(() => intentos).toBe(1);
      const hecho = page.getByRole('dialog').getByText(/reservada|confirmada/i).first();
      if (status === 200) await expect(hecho).toBeVisible();
      else await expect(page.getByRole('dialog')).toContainText(/no se ha podido|no hemos podido|inténtalo/i);
    });
  }

  // El caso real (10-dic-2026): cuota de N clases por semana ya llena por su clase fija. La fila decía solo «Ver clase»,
  // también a quien tenía una recuperación y podía reservar.
  const semanaLlena = (recuperaciones: number) => (f: Fixture) => {
    conBono(f, { cuota: true });
    (f.planesTarifa as Fixture[]).at(-1)!.limiteSemanal = 1;
    const [primera] = f.sesiones as Fixture[];
    f.sesiones = [primera, { ...primera, id: 'ses-suya', inicio: '2026-08-13T10:00:00+02:00', fin: '2026-08-13T10:50:00+02:00' }];
    const socia = f.socia as Fixture;
    socia.reservas = [{ id: 'res-fija', socioId: (f.socia as { socio: { id: string } }).socio.id, sesionId: 'ses-suya', estado: 'CONFIRMADA' }];
    socia.recuperaciones = Array.from({ length: recuperaciones }, (_, i) => ({ id: `rec-${i}`, estado: 'DISPONIBLE', caducaEl: '2026-12-31' }));
  };

  test('semana llena con recuperación: reserva desde la fila y dice que la usa', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
    await montar(page, semanaLlena(1));
    let intentos = 0;
    await page.route('**/api/public/reserva', (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      intentos += 1;
      return r.fulfill(json({ ok: true, estado: 'CONFIRMADA', reservaId: 'res-1' }));
    });
    await abrirHorario(page);
    const boton = fila(page).getByRole('button', { name: /^Reservar Reformer a las 10:00$/ });
    await expect(boton).toContainText('Usa tu recuperación');
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/lista-con-recuperacion.png` });
    await boton.click();
    await expect(page.getByRole('dialog')).toContainText('Usas una de tus recuperaciones');
    await page.getByRole('dialog').getByRole('button', { name: /^(Reservar|Confirmar)/ }).click();
    await expect.poll(() => intentos).toBe(1);
  });

  test('semana llena sin recuperación: la fila dice por qué', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
    await montar(page, semanaLlena(0));
    await abrirHorario(page);
    await expect(fila(page)).toContainText('Ya tienes tus clases de la semana');
    await expect(fila(page).getByRole('button')).toHaveCount(0);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/lista-semana-llena.png` });
  });

  test('el saludo con su nombre está arriba en Inicio', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('tentare:capa-global', '1'));
    await sembrarSociaCompleta(page, { relojMadrid: true });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: /^(Hola|Buen[oa]s \S+), \S+/ })).toBeVisible({ timeout: 45_000 });
    await page.waitForTimeout(1200);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/inicio-saludo.png` });
  });

  test('el chip dice las ocupadas sobre el total; con una sola libre, en el tono de alerta', async ({ page }) => {
    await montar(page, (f) => { f.aforoReservas = Array.from({ length: 9 }, (_, i) => ({ id: `a-${i}`, sesion_id: SESION_ID, estado: 'CONFIRMADA' })); });
    await abrirHorario(page);
    const chip = fila(page).locator('.badge');
    await expect(chip).toHaveText('9/10 ocupadas');
    await expect(chip).toHaveClass(/badge--ultima/);
  });

  // ── La foto de la clase ──
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  async function fotos(page: Page) {
    await page.route(/\/(tipo|sala)-propia\.png/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  }

  test('foto del tipo de clase en el cuadro, con el logo en una esquina', async ({ page }) => {
    await fotos(page);
    await montar(page, (f) => { const t = (f.tiposClase as Fixture[])[0]; t.fotoUrl = 'https://cdn.example.com/tipo-propia.png'; t.logoUrl = 'https://cdn.example.com/logo.png'; });
    await abrirHorario(page);
    await expect(fila(page).getByTestId('foto-clase').locator('img')).toHaveAttribute('src', /tipo-propia\.png/);
    await expect(fila(page).getByTestId('logo-clase')).toBeVisible();
  });

  test('sin foto del tipo, la de su sala', async ({ page }) => {
    await fotos(page);
    await montar(page, (f) => { (f.salas as Fixture[])[0].fotoUrl = 'https://cdn.example.com/sala-propia.png'; });
    await abrirHorario(page);
    await expect(fila(page).getByTestId('foto-clase').locator('img')).toHaveAttribute('src', /sala-propia\.png/);
  });

  test('sin foto propia, la de por defecto de su disciplina (como en la maqueta, nunca una inicial)', async ({ page }) => {
    await montar(page);
    await abrirHorario(page);
    await expect(fila(page).getByTestId('foto-clase').locator('img')).toHaveAttribute('src', /por-defecto/);
  });

  test('un nombre largo salta de línea y se lee entero', async ({ page }) => {
    await montar(page, (f) => { (f.tiposClase as Fixture[])[0].nombre = 'Reformer avanzado con trabajo de suelo pélvico y respiración'; });
    await abrirHorario(page);
    const nombre = fila(page).locator('.tarjeta-clase__nombre');
    const caja = await nombre.boundingBox();
    const linea = await nombre.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || 20);
    expect(caja!.height, 'el nombre no salta de línea').toBeGreaterThan(linea * 1.5);
    expect(await nombre.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1), 'el nombre sale cortado').toBe(true);
  });

  test('Calendario dice «Cuota» a quien tiene cuota', async ({ page }) => {
    await montar(page, (f) => conBono(f, { cuota: true }));
    await page.goto(`${base}/calendario`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Cuota', { exact: true }).first()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText('1 sesión', { exact: true })).toHaveCount(0);
  });
});
