import { test, expect, type Page, type Route } from '@playwright/test';
import { camaraQueEnsena, QR_E2E } from './camara-falsa';
import { clase, filaAlumna, foto, json, montar } from './manager-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// El escáner de Tentare Manager (Fase 2b, 21-dic-2026), a tamaño de iPhone y con el dedo. La cámara
// (falsa) enseña un QR de verdad, lo lee el lector real (jsQR en este Chromium) y la hoja cuenta lo que
// contesta el servidor (mockeado):
//
//   1. Recepción, desde «Llegadas»: contra todas las de ahora, por las rutas del mostrador. Un 🟠
//      pendiente se aprueba y, con Kisi, la puerta espera al botón.
//   2. Propietaria, desde la lista de su clase: un 🟢 apunta la llegada en la lista de detrás, y
//      «Deshacer asistencia» la quita por la ruta de la lista.
//   3. Instructora: por SU ruta y con el slug, siempre contra su clase; decide un 🟠 sin aprobar ni
//      puerta, y fuera de su clase no hay escáner.
//   4. Un código que no es un QR de acceso no va al servidor ni ofrece «Reintentar».
//
// Cada camino lleva contador de peticiones. Solo Chromium, como los otros lectores de QR
// (control-acceso-qr, student-instructora-escanear-qr): la cámara falsa es un lienzo.
// ─────────────────────────────────────────────────────────────────────────────

const VIEWPORT = process.env.MANAGER_PEQUENO ? { width: 375, height: 667 } : { width: 393, height: 852 };
test.use({ serviceWorkers: 'block', viewport: VIEWPORT, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

type Cuerpo = Record<string, unknown>;

function respuesta(c: { id: string; inicio: string; fin: string }, p: Cuerpo) {
  return {
    escaneoId: 11, alumna: { nombre: 'María García', foto: null },
    clase: { id: c.id, inicio: c.inicio, fin: c.fin, cancelada: false, nombre: 'Reformer', sala: 'Sala 1', instructora: 'Ana Ferrer' },
    otraClase: null, candidatas: [], tipoAcceso: 'RESERVA', plazaFija: null, estadoReserva: 'CONFIRMADA', reservaId: 'r1',
    avisos: [], yaEntroEn: null, asistenciaMarcada: false, asistenciaAlTerminar: false, errorAsistencia: null,
    puerta: 'sin-kisi', acciones: [], claseEmpezada: true, ...p,
  };
}

/** Las rutas del escáner, con contador. `escanear`/`decidir` dicen qué contesta cada una. */
async function sembrarEscaner(page: Page, r: { escanear: Cuerpo; decidir?: Cuerpo; alEscanear?: () => void }) {
  const cuenta = { mostrador: [] as Cuerpo[], decidir: [] as Cuerpo[], puerta: 0, instructora: [] as Cuerpo[] };
  const cuerpo = (route: Route) => JSON.parse(route.request().postData() || '{}') as Cuerpo;
  await page.route((u) => u.pathname === '/api/acceso/escanear', (route) => {
    cuenta.mostrador.push(cuerpo(route));
    r.alEscanear?.();
    return json(route, r.escanear);
  });
  await page.route((u) => u.pathname === '/api/acceso/decidir', (route) => {
    cuenta.decidir.push(cuerpo(route));
    return json(route, r.decidir ?? {});
  });
  await page.route((u) => u.pathname === '/api/acceso/puerta', (route) => {
    cuenta.puerta++;
    return json(route, { puerta: 'abierta' });
  });
  await page.route((u) => u.pathname === '/api/portal/instructora/escanear', (route) => {
    const b = cuerpo(route);
    cuenta.instructora.push(b);
    if (b.accion === 'decidir') return json(route, r.decidir ?? {});
    r.alEscanear?.();
    return json(route, r.escanear);
  });
  return cuenta;
}

/** Manager en un estudio que usa el control de acceso con QR. */
const montarConQr = (page: Page, opciones: Parameters<typeof montar>[1]) => montar(page, { ...opciones, qrAcceso: true });

test('recepción: desde «Llegadas», contra todas las de ahora; un 🟠 se aprueba y la puerta espera al botón', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const { registro } = await montarConQr(page, { rol: 'RECEPCION', clases: [ahora] });
  const cuenta = await sembrarEscaner(page, {
    escanear: respuesta(ahora, {
      veredicto: 'REVISAR', motivo: 'PENDIENTE_APROBACION', estadoReserva: 'PENDIENTE_APROBACION', acciones: ['APROBAR', 'NO_PERMITIR'], claseEmpezada: false,
    }),
    decidir: { escaneoId: 12, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: true, asistenciaAlTerminar: false, errorAsistencia: null, puerta: 'disponible' },
  });
  await camaraQueEnsena(page, QR_E2E);

  await page.goto('/manager/hoy');
  await expect(page.getByRole('heading', { name: 'Llegadas', level: 1 })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Escanear QR' }).tap();
  await expect(page).toHaveURL(/\/manager\/escanear$/);
  // Pantalla completa: sin pestañas debajo de la hoja.
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toHaveCount(0);

  const resultado = page.getByTestId('resultado-acceso');
  await expect(resultado).toHaveAttribute('data-veredicto', 'REVISAR', { timeout: 30_000 });
  await expect(resultado).toContainText('Revisar');
  await expect(resultado).toContainText('María García');
  await expect(resultado).toContainText('Esta reserva está pendiente de aprobación.');
  // Contra «todas las de ahora» se dice a qué clase va.
  await expect(resultado).toContainText(`Reformer · ${ahora.hora} · Sala 1`);
  await foto(page, 'e1-pendiente');
  expect(cuenta.mostrador[0]).toEqual({ lectura: QR_E2E, sesionId: null });

  await resultado.getByRole('button', { name: 'Aprobar y dejar pasar' }).tap();
  await expect(resultado).toHaveAttribute('data-veredicto', 'PERMITIDO');
  await expect(resultado).toContainText('Asistencia registrada.');
  expect(cuenta.decidir).toEqual([{ escaneoId: 11, decision: 'APROBAR' }]);
  // Con la puerta por abrir no se cierra sola: espera al botón.
  await page.waitForTimeout(4500);
  await expect(resultado).toBeVisible();
  await resultado.getByRole('button', { name: 'Abrir la puerta' }).tap();
  await expect(resultado).toContainText('Puerta abierta.');
  expect(cuenta.puerta).toBe(1);
  await foto(page, 'e2-puerta');

  expect(cuenta.instructora).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

test('propietaria: desde la lista de su clase, un 🟢 apunta la llegada y «Deshacer asistencia» la quita', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const { registro, alumnas } = await montarConQr(page, { rol: 'PROPIETARIO', clases: [ahora] });
  const cuenta = await sembrarEscaner(page, {
    escanear: respuesta(ahora, { veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: true, estadoReserva: 'ASISTIDA' }),
    // Lo que haría el servidor: el escaneo la marca.
    alEscanear: () => { alumnas[0].estado = 'asistio'; alumnas[0].origen = 'PERSONA'; },
  });
  await camaraQueEnsena(page, QR_E2E);

  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Escanear QR' }).tap();
  const escaner = page.getByRole('dialog', { name: 'Escanear QR' });
  await expect(escaner).toContainText(`Reformer · `);

  const resultado = escaner.getByTestId('resultado-acceso');
  await expect(resultado).toHaveAttribute('data-veredicto', 'PERMITIDO', { timeout: 30_000 });
  await expect(resultado).toContainText('Acceso permitido');
  await expect(resultado).toContainText('Reserva confirmada.');
  // La clase ya se sabe: no se repite.
  await expect(resultado).not.toContainText('Sala 1');
  // La lista de detrás se entera sin esperar a releer.
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
  expect(cuenta.mostrador[0]).toEqual({ lectura: QR_E2E, sesionId: 'c-ahora' });
  await foto(page, 'e3-permitido');

  await resultado.getByRole('button', { name: 'Deshacer asistencia' }).tap();
  await expect(resultado).not.toContainText('Asistencia registrada.');
  // Tocado «Deshacer», la tarjeta ya no se cierra sola: lo que pasó se tiene que poder leer.
  await expect(resultado).toContainText('Asistencia quitada.');
  await page.waitForTimeout(4500);
  await expect(resultado).toBeVisible();
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'por-marcar');
  expect(registro.escrituras).toEqual([{ ruta: 'gestion', accion: 'deshacer', reservaId: 'r1', slug: undefined }]);

  await escaner.getByRole('button', { name: 'Cerrar' }).tap();
  await expect(escaner).toHaveCount(0);
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido');
  expect(registro.sinSembrar).toEqual([]);
});

test('instructora: por su ruta y con el slug, contra su clase; decide un 🟠 sin aprobar ni puerta', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const { registro } = await montarConQr(page, { rol: 'INSTRUCTOR', clases: [ahora] });
  const cuenta = await sembrarEscaner(page, {
    escanear: respuesta(ahora, {
      veredicto: 'REVISAR', motivo: 'ESTADO_A_REVISAR', alumna: { nombre: 'María G.', foto: null }, acciones: ['DEJAR_PASAR', 'NO_PERMITIR'],
    }),
    decidir: { escaneoId: 12, veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', asistenciaMarcada: true, asistenciaAlTerminar: false, errorAsistencia: null, puerta: 'sin-kisi' },
  });
  await camaraQueEnsena(page, QR_E2E);

  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Escanear QR' }).tap();
  const resultado = page.getByRole('dialog', { name: 'Escanear QR' }).getByTestId('resultado-acceso');
  await expect(resultado).toHaveAttribute('data-veredicto', 'REVISAR', { timeout: 30_000 });
  await expect(resultado).toContainText('Este cliente tiene un estado que requiere revisión.');
  await expect(resultado).not.toContainText(/impag|recibo/i);
  await expect(resultado.getByRole('button', { name: 'Aprobar y dejar pasar' })).toHaveCount(0);
  await foto(page, 'e4-instructora');

  await resultado.getByRole('button', { name: 'Dejar pasar' }).tap();
  await expect(resultado).toHaveAttribute('data-veredicto', 'PERMITIDO');
  await expect(resultado.getByRole('button', { name: 'Abrir la puerta' })).toHaveCount(0);
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');

  expect(cuenta.instructora.slice(0, 2)).toEqual([
    { slug: 'pilates-centro', sesionId: 'c-ahora', accion: 'escanear', lectura: QR_E2E },
    { slug: 'pilates-centro', sesionId: 'c-ahora', accion: 'decidir', escaneoId: 11, decision: 'DEJAR_PASAR' },
  ]);
  expect(cuenta.mostrador).toEqual([]);
  expect(cuenta.decidir).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructora: el botón de «Hoy» abre el escáner contra su clase de ahora', async ({ page }) => {
  const ahora = clase('c-ahora', -10);
  const { registro } = await montarConQr(page, { rol: 'INSTRUCTOR', clases: [ahora] });
  const cuenta = await sembrarEscaner(page, { escanear: respuesta(ahora, { veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA' }) });
  await camaraQueEnsena(page, QR_E2E);

  await page.goto('/manager/hoy');
  await page.getByRole('link', { name: 'Escanear QR' }).tap();
  await expect(page.getByTestId('clase-del-escaner')).toContainText('Reformer', { timeout: 60_000 });
  await expect(page.getByTestId('resultado-acceso')).toHaveAttribute('data-veredicto', 'PERMITIDO', { timeout: 30_000 });
  expect(cuenta.instructora[0]).toEqual({ slug: 'pilates-centro', sesionId: 'c-ahora', accion: 'escanear', lectura: QR_E2E });
  expect(cuenta.mostrador).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

test('instructora sin ninguna clase abierta: se le dice cuándo se abre, sin encender la cámara', async ({ page }) => {
  const { registro } = await montarConQr(page, { rol: 'INSTRUCTOR', clases: [clase('c-luego', 360)] });
  const cuenta = await sembrarEscaner(page, { escanear: {} });

  await page.goto('/manager/escanear');
  await expect(page.getByText(/El escáner se abre a las \d{2}:\d{2}, para tu clase de las/)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('video')).toHaveCount(0);
  expect(cuenta.instructora).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

test('un código que no es un QR de acceso no va al servidor ni ofrece «Reintentar»', async ({ page }) => {
  const { registro } = await montarConQr(page, { rol: 'MANAGER' });
  const cuenta = await sembrarEscaner(page, { escanear: {} });
  await camaraQueEnsena(page, 'https://example.com/clases');

  await page.goto('/manager/escanear');
  const aviso = page.getByRole('alert').filter({ hasText: 'Ese código no es un QR de acceso.' });
  await expect(aviso).toBeVisible({ timeout: 60_000 });
  await expect(aviso.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await expect(aviso.getByRole('button', { name: 'Escanear otra' })).toBeVisible();
  expect(cuenta.mostrador).toEqual([]);
  expect(registro.sinSembrar).toEqual([]);
});

for (const rol of ['RECEPCION', 'INSTRUCTOR'] as const) {
  test(`asistencia quitada (${rol}): el QR no la marca solo; «Marcar asistencia» pide confirmar y va por la lista`, async ({ page }) => {
    const ahora = clase('c-ahora', -10);
    const equipo = rol === 'RECEPCION';
    const { registro } = await montarConQr(page, { rol, clases: [ahora] });
    const cuenta = await sembrarEscaner(page, {
      escanear: respuesta(ahora, { veredicto: 'PERMITIDO', motivo: 'YA_ENTRO', porMarcar: true, puerta: equipo ? 'disponible' : 'sin-kisi', yaEntroEn: ahora.inicio }),
    });
    await camaraQueEnsena(page, QR_E2E);
    await page.goto('/manager/clase/c-ahora');
    await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Escanear QR' }).tap();

    const resultado = page.getByRole('dialog', { name: 'Escanear QR' }).getByTestId('resultado-acceso');
    await expect(resultado).toContainText('Se le quitó la asistencia', { timeout: 30_000 });
    // La cámara sigue viendo el mismo QR y la tarjeta no se cierra: nada se marca solo.
    await page.waitForTimeout(4500);
    expect(registro.escrituras).toEqual([]);
    expect(equipo ? cuenta.mostrador : cuenta.instructora).toHaveLength(1);

    await resultado.getByRole('button', { name: 'Marcar asistencia' }).tap();
    await expect(resultado).toContainText('¿Marcar la asistencia de María García?');
    await resultado.getByRole('button', { name: 'Cancelar' }).tap();
    expect(registro.escrituras).toEqual([]);

    await resultado.getByRole('button', { name: 'Marcar asistencia' }).tap();
    await resultado.getByRole('button', { name: 'Sí, marcar' }).tap();
    await expect(resultado).toContainText('Asistencia registrada.');
    await expect(resultado.getByRole('button', { name: 'Marcar asistencia' })).toHaveCount(0);
    await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
    expect(registro.escrituras).toEqual([equipo
      ? { ruta: 'gestion', accion: 'asistio', reservaId: 'r1', slug: undefined }
      : { ruta: 'instructora', accion: 'asistio', reservaId: 'r1', slug: 'pilates-centro' }]);
    // Marcar no abre la puerta: sigue esperando su botón (quien da clases no la tiene).
    expect(cuenta.puerta).toBe(0);
    await expect(resultado.getByRole('button', { name: 'Abrir la puerta' })).toHaveCount(equipo ? 1 : 0);
  });
}
