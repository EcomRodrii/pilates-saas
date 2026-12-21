import { test, expect, type Page, type Route } from '@playwright/test';
import { montar, ir, PLANES, STUDIO_ID } from './panel-sembrado';

// ROOM 58 · Membresías → Editar una cuota con capacidad compartida: el panel enseña si está completa y POR QUÉ (con las cifras
// del calendario por actividad), la lista de espera con su estado y el aviso, y los dos ajustes (preaviso y «vender solo si
// caben»). Red simulada con datos ficticios: esto prueba lo que pinta el panel con lo que le contesta el servidor, NO el cálculo
// (ese lo prueban las pruebas SQL de CI) ni ninguna entrega real de avisos.

test.use({ timezoneId: 'Europe/Madrid' });

const json = (r: Route, b: unknown, status = 200) =>
  r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });

const MIX = {
  id: 'pl-mix4', studio_id: STUDIO_ID, nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', sesiones: null, validez_dias: null, activo: true,
  reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: ['t-ref'] }, { id: 'g2', sesiones: 2, tipos: ['t-yoga', 't-fuerza'] }],
  controla_capacidad: true, baja_preaviso_dias: 7,
};

const DISPONIBILIDAD = {
  existe: true, cerradaAMano: false, completa: true,
  motivo: 'sin plazas en el calendario: La renovación (2027-02-01 a 2027-02-28): Reformer: hacen falta 6 sesiones y hay 4 plazas',
  cupo: { maximo: null, ocupadas: null, reservadas: null, quedan: null },
  capacidad: { controlada: true, cabe: false, verificable: true, bloqueo: 'Reformer: hacen falta 6 sesiones y hay 4 plazas' },
  periodos: [
    { n: 2, desde: '2027-02-01', hasta: '2027-02-28', actividades: [
      { tipo_clase_id: 't-ref', tipo_nombre: 'Reformer', sesiones: 3, plazas_aforo: 9, plazas_fijas: 2, margen: 1, oferta: 4, hay_calendario: true },
    ] },
  ],
  espera: [
    { id: 'e1', socio_id: 'soc-a', estado: 'OFRECIDA', creada_en: '2027-01-10T09:00:00Z', oferta_expira_en: '2027-01-12T09:00:00Z', avisada_en: '2027-01-10T09:05:00Z', sin_cobro_automatico: true, socios: { nombre: 'Ana', apellidos: 'Ficticia' } },
    { id: 'e2', socio_id: 'soc-b', estado: 'ESPERANDO', creada_en: '2027-01-11T09:00:00Z', oferta_expira_en: null, avisada_en: null, sin_cobro_automatico: true, socios: { nombre: 'Berta', apellidos: 'Inventada' } },
  ],
};

async function abrirEdicion(page: Page, disponibilidad: unknown, peticiones: string[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('tentare-primeros-pasos-plegado', '1'); } catch { /* sin almacenamiento */ } });
  await montar(page);
  await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, {
    filtrosClientas: false, importarPegando: false, invitarWhatsApp: false, horarioDesdeImagen: false,
    nivelesConRitmo: false, tarjetaClase: false, panelNuevo: true,
  }));
  await page.route('**/rest/v1/planes_tarifa**', (r) => json(r, [...PLANES, MIX]));
  await page.route((u) => u.pathname === '/api/planes/disponibilidad', (r) => {
    peticiones.push(`${r.request().method()} ${new URL(r.request().url()).search}`);
    return json(r, disponibilidad);
  });
  await ir(page, 'productos');
  const fila = page.getByTestId('fila-plan').filter({ hasText: 'Mix 4' });
  await expect(fila).toBeVisible({ timeout: 30_000 });
  await fila.getByRole('button', { name: 'Acciones de Mix 4' }).click({ timeout: 30_000 });
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  return page.getByRole('dialog');
}

test('Editar una cuota completa: dice que está completa, por qué (cifras del calendario) y quién espera, sin escribir nada', async ({ page }) => {
  const peticiones: string[] = [];
  const dialogo = await abrirEdicion(page, DISPONIBILIDAD, peticiones);

  const estado = dialogo.getByLabel('Estado de la tarifa');
  await expect(estado).toContainText('Completa', { timeout: 30_000 });
  await expect(estado).toContainText('Por qué: sin plazas en el calendario');
  await expect(estado).toContainText('hacen falta 6 sesiones y hay 4 plazas');
  // La cuenta que decide se puede comprobar a mano: actividad, sesiones, plazas, fijas, margen y oferta.
  const fila = estado.getByRole('row', { name: /Reformer/ });
  await expect(fila).toContainText('3');
  await expect(fila).toContainText('9');
  await expect(fila).toContainText('1/clase');
  await expect(fila).toContainText('4');
  // Lista de espera con su estado y el aviso (aviso pendiente / avisada).
  await expect(estado).toContainText('Lista de espera (2)');
  await expect(estado).toContainText('1. Ana Ficticia');
  await expect(estado).toContainText('avisada');
  await expect(estado).toContainText('2. Berta Inventada');
  await expect(estado).toContainText('Esperando');
  // Abrir el diálogo solo LEE: todas las peticiones a esa ruta son GET de esta tarifa (en dev el
  // efecto puede repetirse; lo que importa es que ninguna escribe).
  expect(peticiones.length).toBeGreaterThan(0);
  for (const p of peticiones) expect(p).toMatch(/^GET \?planId=pl-mix4$/);
});

test('los dos ajustes salen con lo guardado: preaviso de 7 días y «vender solo si caben»', async ({ page }) => {
  const dialogo = await abrirEdicion(page, DISPONIBILIDAD, []);
  await expect(dialogo.getByRole('switch', { name: 'Pedir preaviso para darse de baja' })).toBeChecked({ timeout: 30_000 });
  await expect(dialogo.getByLabel('Días antes del siguiente cobro')).toHaveValue('7');
  await expect(dialogo.getByRole('switch', { name: 'Vender solo si caben en el calendario' })).toBeChecked();
});

test('si el servidor contesta algo sin la forma esperada, el diálogo sigue usable (sin bloque de estado)', async ({ page }) => {
  const dialogo = await abrirEdicion(page, {}, []);
  await expect(dialogo.getByRole('switch', { name: 'Pedir preaviso para darse de baja' })).toBeVisible({ timeout: 30_000 });
  await expect(dialogo.getByLabel('Estado de la tarifa')).toHaveCount(0);
});
