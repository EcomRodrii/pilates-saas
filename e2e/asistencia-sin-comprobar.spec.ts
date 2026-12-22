import { test, expect, type Route } from '@playwright/test';
import { montar, ir, STUDIO_ID } from './panel-sembrado';

// ─────────────────────────────────────────────────────────────────────────────
// Asistencia segura (migr 20261221130000): «Sin comprobar» no es «No vino».
//
// Cuando nadie pasa lista, el barrido deja la reserva en NO_ASISTIO con
// `asistencia_origen = 'SISTEMA'`. Eso NO es una falta: no penaliza de serie y
// el panel no puede pintarlo en rojo como si la alumna hubiera faltado. Si lo
// pintara igual, la recepción «corregiría» a mano faltas que nadie comprobó.
//
// Este spec fija, en la lista de una clase ya dada y en los tamaños reales de
// iPhone desde los que se pasa lista:
//   1. la reserva SISTEMA sale como «Sin comprobar», con su explicación;
//   2. la reserva que una persona marcó sigue saliendo como «No vino»;
//   3. el menú de la SISTEMA ofrece «Quitar «sin comprobar»», no «Deshacer «no vino»»;
//   4. la venida automática (ASISTIDA de SISTEMA) se nombra «Automático»;
//   5. la cifra de la ficha cuenta a quien no vino en el total (antes «1 de 1 vino»)
//      y nombra aparte «sin comprobar» y «no vino» (Fase 1, mismo núcleo que la app).
//
// Con `CAPTURA_DIR` guarda además una captura por tamaño (para revisarla a ojo).
// ─────────────────────────────────────────────────────────────────────────────

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

const ahora = Date.now();
const SESION = {
  id: 'ses-sin-comprobar', studio_id: STUDIO_ID, tipo_clase_id: 'tc-reformer', sala_id: 'sala-1', instructor_id: 'ins-marta',
  // Ya terminada: empezó hace 3 h y duró 50 min.
  inicio: new Date(ahora - 3 * 60 * 60_000).toISOString(),
  fin: new Date(ahora - (3 * 60 - 50) * 60_000).toISOString(),
  aforo_maximo: 6, cancelada: false, notas: null, google_event_id: null, serie_id: null,
  incidencia_texto: null, precio_puntual: null, zoom_meeting_id: null, zoom_join_url: null,
};

type Origen = 'PERSONA' | 'SISTEMA' | null;
const reserva = (id: string, socioId: string, estado: string, origen: Origen) => ({
  id, studio_id: STUDIO_ID, sesion_id: SESION.id, socio_id: socioId,
  estado, asistencia_origen: origen, spot_id: null, posicion_espera: null, oferta_expira_en: null,
  check_in_en: estado === 'ASISTIDA' ? SESION.inicio : null,
  creado_en: new Date(ahora - 3 * 24 * 60 * 60_000).toISOString(), confirmacion_pedida_en: null,
  confirmado_en: null, recordatorio_confirmacion_en: null, valoracion_experiencia: null, cancelada_tardia: false,
});
// María vino; Laura no vino (lo marcó la instructora); de Carmen nadie pasó lista; a Bea
// se la dio por venida sola (clase que no pasa lista).
const RESERVAS = [
  reserva('res-vino', 'soc-1', 'ASISTIDA', 'PERSONA'),
  reserva('res-auto', 'soc-4', 'ASISTIDA', 'SISTEMA'),
  reserva('res-no-vino', 'soc-2', 'NO_ASISTIO', 'PERSONA'),
  reserva('res-sin-comprobar', 'soc-3', 'NO_ASISTIO', 'SISTEMA'),
];

const TAMANOS = [
  { nombre: 'iphone-se', viewport: { width: 375, height: 667 } },
  { nombre: 'iphone-15', viewport: { width: 393, height: 852 } },
  { nombre: 'iphone-15-pro-max', viewport: { width: 430, height: 932 } },
] as const;

for (const tam of TAMANOS) {
  test.describe(`en un ${tam.nombre}`, () => {
    test.use({ timezoneId: 'Europe/Madrid', viewport: tam.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

    test('«Sin comprobar» se distingue de «No vino» en la lista de la clase', async ({ page }) => {
      await montar(page);
      // DESPUÉS de `montar`: ganan a sus comodines.
      await page.route('**/rest/v1/sesiones**', (r) => json(r, r.request().method() === 'GET' ? [SESION] : []));
      await page.route('**/rest/v1/reservas**', (r) => json(r, r.request().method() === 'GET' ? RESERVAS : []));
      await page.route((u) => u.pathname === '/api/calendario', (r) => json(r, {
        sesiones: [{
          id: SESION.id, studioId: STUDIO_ID, tipoClaseId: SESION.tipo_clase_id, salaId: SESION.sala_id, instructorId: SESION.instructor_id,
          inicio: SESION.inicio, fin: SESION.fin, aforoMaximo: SESION.aforo_maximo, cancelada: false, notas: null, precioPuntual: null,
          serieId: null, sustitucionAbierta: false, motivoBaja: null, sustitucionId: null,
        }],
        reservas: RESERVAS.map((x) => ({
          id: x.id, studioId: STUDIO_ID, sesionId: x.sesion_id, socioId: x.socio_id, estado: x.estado,
          asistenciaOrigen: x.asistencia_origen, spotId: null, posicionEspera: null, ofertaExpiraEn: null,
          checkInEn: x.check_in_en, creadoEn: x.creado_en, confirmacionPedidaEn: null, confirmadoEn: null,
          recordatorioConfirmacionEn: null, valoracionExperiencia: null, canceladaTardia: false,
        })),
        sustituciones: [],
        salas: [{ id: 'sala-1', studioId: STUDIO_ID, nombre: 'Sala Reformer', capacidad: 6 }],
        instructores: [{ id: 'ins-marta', studioId: STUDIO_ID, nombre: 'Marta Ruiz', rol: 'INSTRUCTOR', color: '#D9C29E', activo: true }],
        horaApertura: '00:00', horaCierre: '23:59', horarioSemana: [], rol: 'PROPIETARIO',
      }));

      await ir(page, `calendario?sesion=${SESION.id}`);

      const filaCarmen = page.locator('li[data-reserva-id="res-sin-comprobar"]');
      await expect(filaCarmen.getByText('Sin comprobar', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(filaCarmen.getByTitle('Nadie pasó lista: no cuenta como falta')).toBeVisible();
      await expect(filaCarmen.getByText('No vino')).toHaveCount(0);

      const filaLaura = page.locator('li[data-reserva-id="res-no-vino"]');
      await expect(filaLaura.getByText('No vino')).toBeVisible();
      await expect(filaLaura.getByText('Sin comprobar')).toHaveCount(0);

      await expect(page.locator('li[data-reserva-id="res-vino"]').getByText('Vino', { exact: true })).toBeVisible();
      await expect(page.locator('li[data-reserva-id="res-vino"] [data-automatica]')).toHaveCount(0);
      await expect(page.locator('li[data-reserva-id="res-auto"] [data-automatica]')).toHaveText('Automático');

      // La cifra de la ficha: cuatro en la lista, dos vinieron, y lo demás con su nombre.
      await expect(page.getByText('2 de 4 vinieron · 1 sin comprobar · 1 no vino', { exact: true })).toBeVisible();

      if (process.env.CAPTURA_DIR) {
        await filaCarmen.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${process.env.CAPTURA_DIR}/sin-comprobar-${tam.nombre}.png` });
      }

      // El menú de la fila SISTEMA no habla de «no vino»: quita el «sin comprobar».
      await filaCarmen.getByRole('button', { name: /^Más acciones de Carmen/ }).click();
      await expect(page.getByRole('menuitem', { name: 'Quitar «sin comprobar»' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Deshacer «no vino»' })).toHaveCount(0);
    });
  });
}
