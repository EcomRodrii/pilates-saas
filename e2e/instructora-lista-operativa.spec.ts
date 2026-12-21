import { test, expect, type Page, type Route } from '@playwright/test';
import { montarPortal, SLUG } from './portal-mock';

// ─────────────────────────────────────────────────────────────────────────────
// «Pasar lista» como herramienta de puerta (Fase 1 de Manager, 21-dic-2026),
// a tamaño de iPhone y con el dedo:
//   1. Clase terminada: «Automático», «Sin comprobar», «No vino» y la máquina
//      se distinguen, y solo se toca lo que es de la instructora.
//   2. Ocho alumnas marcadas en menos de 20 s, una a una contra el servidor.
//   3. Una reserva de última hora aparece al volver a la app.
//   4. Recepción la marcó a la vez: el «Asistió» repetido no es un error.
//   5. El estudio la marcó «no vino» mientras tanto: el 409 se explica y la
//      fila pasa a lo que hay de verdad.
//   6. Nada optimista, una lectura posterior manda sobre lo marcado, y sin
//      canal en vivo la lista se pone al día sola cada 30 s.
//   7. Fuera de la ventana o sin red no hay nada que tocar, y se dice por qué.
//
// El servidor es un mock con estado: lo que devuelve «leer» es lo que han ido
// dejando las escrituras, como la base de datos real.
//
// Capturas: solo si se pide (LISTA_CAPTURAS=<carpeta fuera del repo>). Nunca
// se versionan.
// ─────────────────────────────────────────────────────────────────────────────

type Estado = 'por-marcar' | 'asistio' | 'no-vino';
type Alumna = { reservaId: string; nombre: string; estado: Estado; origen?: 'PERSONA' | 'SISTEMA' | null; maquina?: string | null };

const INSTRUCTORA = { instructorId: 'ins-1', nombre: 'Ana Ferrer', fotoUrl: null };
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const fmtHora = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
const CAPTURAS = process.env.LISTA_CAPTURAS;

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function franja(inicioMs: number, minutos: number) {
  const inicio = new Date(inicioMs).toISOString();
  const fin = new Date(inicioMs + minutos * 60_000).toISOString();
  return {
    inicio, fin, fecha: fmtDia.format(new Date(inicio)),
    hora: fmtHora.format(new Date(inicio)), horaFin: fmtHora.format(new Date(fin)),
  };
}

/** El servidor de la lista, con estado. `antesDeEscribir` deja simular lo que otra persona hizo a la vez. */
async function montarServidor(page: Page, opciones: {
  alumnas: Alumna[];
  inicioMs: number;
  antesDeEscribir?: (accion: string, reservaId: string, alumnas: Alumna[]) => { status: number; error: string } | null;
  /** Si se da, cada escritura espera a esta promesa antes de contestar. */
  retener?: Promise<void>;
}) {
  const alumnas = opciones.alumnas.map((a) => ({ ...a }));
  const registro = { lecturas: 0, escrituras: [] as { accion: string; reservaId: string }[] };
  await montarPortal(page, { conSesion: true, sinSocia: true });
  await page.route('**/api/public/session**', (route) => json(route, { error: 'No hay ningún cliente' }, 404));
  await page.route('**/api/portal/instructora/sesion', (route) => json(route, { instructora: INSTRUCTORA }));
  await page.route('**/api/portal/instructora/agenda', (route) => json(route, { clases: [], bajas: [] }));
  await page.route('**/api/portal/instructora/lista', async (route) => {
    const cuerpo = JSON.parse(route.request().postData() || '{}') as { accion?: string; reservaId?: string };
    if (cuerpo.accion === 'leer') {
      registro.lecturas++;
      return json(route, {
        clase: { id: 'ses-ana', tipo: 'Reformer Flow', cancelada: false, ...franja(opciones.inicioMs, 55) },
        alumnas: alumnas.map((a) => ({ ...a })),
      });
    }
    const accion = cuerpo.accion ?? '';
    const reservaId = cuerpo.reservaId ?? '';
    registro.escrituras.push({ accion, reservaId });
    if (opciones.retener) await opciones.retener;
    const fallo = opciones.antesDeEscribir?.(accion, reservaId, alumnas);
    if (fallo) return json(route, { error: fallo.error }, fallo.status);
    const a = alumnas.find((x) => x.reservaId === reservaId);
    if (!a) return json(route, { error: 'Esta reserva ya no está en la clase.' }, 404);
    if (accion === 'asistio' && a.estado !== 'asistio') Object.assign(a, { estado: 'asistio', origen: 'PERSONA' });
    if (accion === 'deshacer' && a.estado === 'asistio') Object.assign(a, { estado: 'por-marcar', origen: null });
    return json(route, { ok: true, estado: a.estado });
  });
  return { alumnas, registro };
}

const fila = (page: Page, nombre: string) => page.getByTestId('alumna-en-lista').filter({ hasText: nombre });

async function sinDesbordeHorizontal(page: Page) {
  const { ancho, contenido } = await page.evaluate(() => ({
    ancho: window.innerWidth, contenido: document.documentElement.scrollWidth,
  }));
  expect(contenido).toBeLessThanOrEqual(ancho);
}

async function capturar(page: Page, nombre: string) {
  // Solo la pantalla visible: a página completa Chromium pinta la versión de ratón, no la táctil.
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/${nombre}.png` });
}

test.describe('Pasar lista en la puerta, a tamaño de iPhone', () => {
  test.describe('iPhone SE (375×667)', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test('clase terminada: cada estado se distingue y solo se toca lo de la instructora', async ({ page }) => {
      const { registro } = await montarServidor(page, {
        // Terminó hace media hora: la lista sigue abierta (cierra 12 h después del final).
        inicioMs: Date.now() - 85 * 60_000,
        alumnas: [
          { reservaId: 'r1', nombre: 'Aina P.', estado: 'asistio', origen: 'SISTEMA', maquina: 'Reformer 3' },
          { reservaId: 'r2', nombre: 'Laura M.', estado: 'asistio', origen: 'PERSONA', maquina: 'Reformer 1' },
          { reservaId: 'r3', nombre: 'Carmen S.', estado: 'no-vino', origen: 'SISTEMA', maquina: 'Reformer 2' },
          { reservaId: 'r4', nombre: 'Nuria T.', estado: 'no-vino', origen: 'PERSONA' },
          { reservaId: 'r5', nombre: 'Eva R.', estado: 'por-marcar' },
          // Lo más largo que cabe en una fila: nombre, máquina y «Automático».
          {
            reservaId: 'r6', nombre: 'María Asunción Fernández-Villaverde de la Torre', estado: 'asistio', origen: 'SISTEMA',
            maquina: 'Reformer Allegro 2 de la fila del fondo',
          },
        ],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);

      const cabecera = page.getByTestId('cabecera-lista');
      await expect(page.getByTestId('resumen-lista')).toHaveText('3 de 6 vinieron', { timeout: 30_000 });
      await expect(cabecera).toContainText('1 sin comprobar');
      await expect(cabecera).toContainText('1 no vino');

      // Automático: se dio por venida sola. Se ve como venida, con la máquina, y se puede quitar.
      await expect(fila(page, 'Aina P.')).toHaveAttribute('data-fila', 'vino-auto');
      await expect(fila(page, 'Aina P.')).toContainText('Reformer 3 · Automático');
      await expect(fila(page, 'Aina P.').getByRole('button')).toHaveAttribute('aria-pressed', 'true');
      await expect(fila(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
      await expect(fila(page, 'Laura M.')).not.toContainText('Automático');

      // Lo que corrige el estudio se ve con su nombre, sin nada que tocar.
      await expect(fila(page, 'Carmen S.')).toContainText('Sin comprobar');
      await expect(fila(page, 'Carmen S.').getByRole('button')).toHaveCount(0);
      await expect(fila(page, 'Nuria T.')).toContainText('No vino');
      await expect(fila(page, 'Nuria T.').getByRole('button')).toHaveCount(0);
      await expect(page.getByText('«No vino» y «Sin comprobar» los corrige el estudio.')).toBeVisible();

      // Una sola jerarquía: nada de avisos de estado de la lista si está abierta.
      await expect(page.getByTestId('aviso-lista')).toHaveCount(0);
      // Filas de al menos 44 pt para el dedo.
      const alto = await fila(page, 'Eva R.').getByRole('button').evaluate((b) => b.getBoundingClientRect().height);
      expect(alto).toBeGreaterThanOrEqual(44);
      await sinDesbordeHorizontal(page);
      // Cada fila cabe entera, también la larga: el nombre se corta, la marca no se sale.
      for (const li of await page.getByTestId('alumna-en-lista').all()) {
        const caja = await li.boundingBox();
        expect(caja && caja.x + caja.width).toBeLessThanOrEqual(375);
      }
      const larga = fila(page, 'María Asunción').getByRole('button');
      expect(await larga.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
      await capturar(page, 'lista-terminada-375');

      // Marcar a quien faltaba sigue funcionando después de la clase.
      await fila(page, 'Eva R.').getByRole('button').tap();
      await expect(fila(page, 'Eva R.').getByRole('button')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
      await expect(page.getByTestId('resumen-lista')).toHaveText('4 de 6 vinieron');
      expect(registro.escrituras).toEqual([{ accion: 'asistio', reservaId: 'r5' }]);
    });

    test('el estudio la marcó «no vino» a la vez: el 409 se explica y la fila enseña lo que hay', async ({ page }) => {
      const NO_VINO = 'El estudio la ha marcado como que no vino. Si sí ha venido, díselo al estudio.';
      const { registro } = await montarServidor(page, {
        inicioMs: Date.now() - 10 * 60_000,
        alumnas: [
          { reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' },
          { reservaId: 'r2', nombre: 'Laura M.', estado: 'asistio', origen: 'PERSONA' },
        ],
        antesDeEscribir: (accion, reservaId, alumnas) => {
          if (accion !== 'deshacer' || reservaId !== 'r2') return null;
          // Recepción la pasó a «no vino» justo antes del toque.
          Object.assign(alumnas.find((a) => a.reservaId === 'r2')!, { estado: 'no-vino', origen: 'PERSONA' });
          return { status: 409, error: NO_VINO };
        },
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('1 de 2 ha venido', { timeout: 30_000 });
      const lecturasAntes = registro.lecturas;

      await fila(page, 'Laura M.').getByRole('button').tap();

      await expect(fila(page, 'Laura M.').getByRole('alert')).toHaveText(NO_VINO, { timeout: 15_000 });
      // Se recargó sola: ya no es suya, así que no hay botón.
      await expect(fila(page, 'Laura M.')).toHaveAttribute('data-fila', 'no-vino');
      await expect(fila(page, 'Laura M.').getByRole('button')).toHaveCount(0);
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 2 han venido');
      expect(registro.lecturas).toBeGreaterThan(lecturasAntes);
      await capturar(page, 'lista-409-375');
    });
  });

  test.describe('iPhone 15 (393×852)', () => {
    test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

    test('ocho alumnas marcadas en menos de 20 s, cada una confirmada por el servidor', async ({ page }) => {
      const nombres = ['Aina P.', 'Bea C.', 'Carmen S.', 'Diana L.', 'Eva R.', 'Fátima O.', 'Gloria V.', 'Helena J.'];
      const { registro } = await montarServidor(page, {
        inicioMs: Date.now() - 5 * 60_000,
        alumnas: nombres.map((nombre, i) => ({ reservaId: `r${i + 1}`, nombre, estado: 'por-marcar' as const, maquina: `Reformer ${i + 1}` })),
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 8 han venido', { timeout: 30_000 });
      await sinDesbordeHorizontal(page);
      await capturar(page, 'lista-en-curso-393');

      const t0 = Date.now();
      for (const nombre of nombres) {
        const boton = fila(page, nombre).getByRole('button');
        await boton.tap();
        await expect(boton).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
      }
      const ms = Date.now() - t0;

      await expect(page.getByTestId('resumen-lista')).toHaveText('8 de 8 han venido');
      expect(ms).toBeLessThan(20_000);
      expect(registro.escrituras.map((e) => e.reservaId)).toEqual(nombres.map((_, i) => `r${i + 1}`));
      expect(registro.escrituras.every((e) => e.accion === 'asistio')).toBe(true);
      await capturar(page, 'lista-marcada-393');
    });

    test('una reserva de última hora aparece al volver a la app', async ({ page }) => {
      const { alumnas } = await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [
          { reservaId: 'r1', nombre: 'Aina P.', estado: 'asistio', origen: 'PERSONA' },
          { reservaId: 'r2', nombre: 'Laura M.', estado: 'por-marcar' },
        ],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('1 de 2 ha venido', { timeout: 30_000 });
      await expect(fila(page, 'Marta N.')).toHaveCount(0);

      // Reserva desde la app mientras la instructora tenía el móvil en el bolsillo.
      alumnas.push({ reservaId: 'r3', nombre: 'Marta N.', estado: 'por-marcar', maquina: 'Reformer 6' });
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

      await expect(fila(page, 'Marta N.')).toContainText('Reformer 6', { timeout: 15_000 });
      await expect(page.getByTestId('resumen-lista')).toHaveText('1 de 3 ha venido');
      await fila(page, 'Marta N.').getByRole('button').tap();
      await expect(fila(page, 'Marta N.').getByRole('button')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    });

    test('recepción la marcó a la vez: el «Asistió» repetido no es un error', async ({ page }) => {
      const { alumnas, registro } = await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [{ reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' }],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 1 han venido', { timeout: 30_000 });

      // Recepción la marca desde el panel; aquí aún no se ha enterado.
      Object.assign(alumnas[0], { estado: 'asistio', origen: 'PERSONA' });
      const boton = fila(page, 'Aina P.').getByRole('button');
      await boton.tap();

      await expect(boton).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
      await expect(fila(page, 'Aina P.').getByRole('alert')).toHaveCount(0);
      await expect(page.getByTestId('resumen-lista')).toHaveText('1 de 1 ha venido');
      expect(registro.escrituras).toEqual([{ accion: 'asistio', reservaId: 'r1' }]);
    });

    test('nada optimista: mientras el servidor no contesta, la fila no se da por marcada', async ({ page }) => {
      let soltar = () => {};
      const retener = new Promise<void>((r) => { soltar = r; });
      await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [{ reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' }],
        retener,
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      const boton = fila(page, 'Aina P.').getByRole('button');
      await expect(boton).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 });

      await boton.tap();
      await expect(boton).toHaveAttribute('aria-busy', 'true');
      await expect(boton).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 1 han venido');

      soltar();
      await expect(boton).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
      await expect(boton).not.toHaveAttribute('aria-busy', 'true');
    });

    test('lo que se lee después manda sobre lo marcado: si el estudio la cambia, se ve', async ({ page }) => {
      const { alumnas } = await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [{ reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' }],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      const boton = fila(page, 'Aina P.').getByRole('button');
      await boton.tap({ timeout: 30_000 });
      await expect(boton).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });

      // Recepción la corrige a «no vino» desde el panel.
      Object.assign(alumnas[0], { estado: 'no-vino', origen: 'PERSONA' });
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

      await expect(fila(page, 'Aina P.')).toHaveAttribute('data-fila', 'no-vino', { timeout: 15_000 });
      await expect(fila(page, 'Aina P.').getByRole('button')).toHaveCount(0);
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 1 han venido');
    });

    test('sin canal en vivo, la lista se pone al día sola cada 30 s mientras está abierta', async ({ page }) => {
      // El canal no conecta en e2e (Supabase de mentira): es justo el caso del respaldo.
      await page.clock.install();
      const { alumnas, registro } = await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [{ reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' }],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 1 han venido', { timeout: 30_000 });
      const lecturasAntes = registro.lecturas;

      alumnas.push({ reservaId: 'r2', nombre: 'Marta N.', estado: 'por-marcar' });
      await page.clock.fastForward('00:31');

      await expect(fila(page, 'Marta N.')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.getByTestId('resumen-lista')).toHaveText('0 de 2 han venido');
      expect(registro.lecturas).toBeGreaterThan(lecturasAntes);
    });

    test('sin red se ve lo último, pero no se puede marcar, y se dice por qué', async ({ page, context }) => {
      await montarServidor(page, {
        inicioMs: Date.now() - 2 * 60_000,
        alumnas: [
          { reservaId: 'r1', nombre: 'Aina P.', estado: 'asistio', origen: 'PERSONA' },
          { reservaId: 'r2', nombre: 'Laura M.', estado: 'por-marcar' },
        ],
      });
      await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
      await expect(page.getByTestId('resumen-lista')).toHaveText('1 de 2 ha venido', { timeout: 30_000 });

      await context.setOffline(true);
      await expect(page.getByTestId('aviso-lista')).toHaveText('Sin conexión: para marcar necesitas red.');
      await expect(page.getByTestId('alumna-en-lista')).toHaveCount(2);
      await expect(page.getByTestId('cabecera-lista').getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Escanear QR' })).toHaveCount(0);

      await context.setOffline(false);
      await expect(fila(page, 'Laura M.').getByRole('button')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByTestId('aviso-lista')).toHaveCount(0);
    });

    for (const caso of [
      { nombre: 'antes de abrir', inicioMs: () => Date.now() + 3 * 3_600_000, aviso: /^La lista se abre a las \d{2}:\d{2}, una hora antes de la clase\.$/ },
      { nombre: 'ya cerrada', inicioMs: () => Date.now() - 14 * 3_600_000, aviso: /^La lista ya está cerrada\. Si falta alguien por marcar, díselo al estudio\.$/ },
    ]) {
      test(`fuera de la ventana (${caso.nombre}): se ve, no se toca, y se dice por qué`, async ({ page }) => {
        await montarServidor(page, {
          inicioMs: caso.inicioMs(),
          alumnas: [{ reservaId: 'r1', nombre: 'Aina P.', estado: 'por-marcar' }],
        });
        await page.goto(`/portal/${SLUG}/equipo/clase/ses-ana/lista`);
        await expect(page.getByTestId('aviso-lista')).toHaveText(caso.aviso, { timeout: 30_000 });
        await expect(fila(page, 'Aina P.')).toHaveCount(1);
        await expect(page.getByTestId('cabecera-lista').getByRole('button')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Escanear QR' })).toHaveCount(0);
      });
    }
  });
});
