import { test, expect, type Route } from '@playwright/test';
import { clase, fmtDia, json, montar } from './manager-sembrado';

// ───────────────────────────────────────────────────────�
// Tentare Manager (Fase 3a-1): crear una clase puntual y mover la hora o la sala, a tamaño de iPhone.
//
//   1. Propietaria: «+» en la agenda → hoja con los campos justos → «Crear clase» manda lo elegido y dice lo que
//      contesta el servidor.
//   2. Un rechazo del servidor (choque de sala) se enseña tal cual y la hoja sigue abierta con lo escrito.
//   3. Mover una clase futura: sin cambios no manda hora; cambiando la hora manda día y hora; dice cuántas avisadas.
//   4. Si el aviso falló, lo dice (el cambio está guardado).
//   5. Instructora: ni «+» ni «Mover»; una clase ya empezada tampoco se mueve.
//
// El servidor es un mock con estado (e2e/manager-sembrado.ts). El reparto de permisos y de sedes es del servidor y
// lo prueba `supabase/tests/gestion-clase-puntual.test.ts` contra la base real.
// ───────────────────────────────────────────────────────�

test.use({ serviceWorkers: 'block', viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

const OPCIONES = {
  tipos: [{ id: 't1', nombre: 'Reformer', duracionMin: 55 }, { id: 't2', nombre: 'Mat', duracionMin: 50 }],
  salas: [{ id: 's1', nombre: 'Sala 1' }, { id: 's2', nombre: 'Sala 2' }],
  instructoras: [{ id: 'i1', nombre: 'Ana Ferrer' }],
};

type Cuerpo = Record<string, unknown>;

async function sembrarClase(page: import('@playwright/test').Page, contestar: (b: Cuerpo) => { status?: number; body: unknown }) {
  const peticiones: Cuerpo[] = [];
  await page.route((u) => u.pathname === '/api/gestion/clase', (r: Route) => {
    const b = r.request().postDataJSON() as Cuerpo;
    if (b.accion === 'opciones') return json(r, OPCIONES);
    peticiones.push(b);
    const c = contestar(b);
    return json(r, c.body, c.status ?? 200);
  });
  return peticiones;
}

test('propietaria: «+» crea una clase puntual con lo elegido y dice lo que contesta el servidor', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-hoy', 30)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'ses-nueva', inicio: new Date().toISOString() } }));
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await expect(hoja).toBeVisible();
  const crear = hoja.getByRole('button', { name: 'Crear clase' });
  await expect(crear, 'sin elegir nada no se puede crear').toBeDisabled();

  await hoja.getByLabel('Clase', { exact: true }).selectOption('t1');
  await hoja.getByLabel('Instructora').selectOption('i1');
  await hoja.getByLabel('Sala').selectOption('s2');
  await hoja.getByLabel('Hora').fill('10:30');
  await expect(crear).toBeEnabled();
  await crear.tap();

  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toBeVisible();
  await expect(hoja).toBeHidden();
  expect(peticiones).toHaveLength(1);
  expect(peticiones[0]).toMatchObject({ accion: 'crear', tipoClaseId: 't1', salaId: 's2', instructorId: 'i1', hora: '10:30' });
  expect(peticiones[0].fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(registro.sinSembrar).toEqual([]);
});

test('un choque de sala se enseña tal cual y la hoja sigue abierta con lo escrito', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-hoy', 30)] });
  await sembrarClase(page, () => ({ status: 409, body: { error: 'La sala está ocupada a esa hora. Elige otra sala u otra hora.' } }));
  await page.goto('/manager/agenda');
  await page.getByRole('button', { name: 'Nueva clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Nueva clase' });
  await hoja.getByLabel('Clase', { exact: true }).selectOption('t1');
  await hoja.getByLabel('Instructora').selectOption('i1');
  await hoja.getByLabel('Sala').selectOption('s1');
  await hoja.getByLabel('Hora').fill('09:00');
  await hoja.getByRole('button', { name: 'Crear clase' }).tap();
  await expect(hoja.getByRole('alert')).toContainText('La sala está ocupada');
  await expect(hoja).toBeVisible();
  await expect(hoja.getByLabel('Hora')).toHaveValue('09:00');
  await expect(page.getByRole('status').filter({ hasText: 'Clase creada.' })).toHaveCount(0);
});

test('mover una clase futura: la hora se manda solo si cambia y se dice cuántas clientas se avisaron', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 180)] });
  const peticiones = await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'c-futura', avisadas: 3, avisoFallido: false } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s2');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Clase movida · 3 clientas avisadas' })).toBeVisible();
  expect(peticiones[0]).toEqual({ accion: 'mover', sesionId: 'c-futura', salaId: 's2' });

  await page.getByRole('button', { name: 'Mover clase' }).tap();
  const manana = fmtDia.format(new Date(Date.now() + 2 * 86_400_000));
  await hoja.getByLabel('Día').fill(manana);
  await hoja.getByLabel('Hora').fill('18:15');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect.poll(() => peticiones.length).toBe(2);
  expect(peticiones[1]).toEqual({ accion: 'mover', sesionId: 'c-futura', fecha: manana, hora: '18:15' });
});

test('si el aviso falló, lo dice: el cambio está guardado pero las clientas no lo saben', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-futura', 180)] });
  await sembrarClase(page, () => ({ body: { ok: true, sesionId: 'c-futura', avisadas: 0, avisoFallido: true } }));
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Mover clase' }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Mover clase' });
  await hoja.getByLabel('Sala').selectOption('s1');
  await hoja.getByRole('button', { name: 'Guardar' }).tap();
  await expect(page.getByRole('status')).toContainText('No se ha podido avisar a las clientas');
});

test('instructora: ni «+» ni «Mover»; una clase ya empezada tampoco se mueve', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR', clases: [clase('c-futura', 180)] });
  await page.goto('/manager/agenda');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Nueva clase' })).toHaveCount(0);
  await page.getByTestId('clase-manager').tap();
  await expect(page.getByTestId('resumen-lista').or(page.getByText('Nadie ha reservado'))).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Mover clase' })).toHaveCount(0);
});

test('equipo con la clase ya empezada: no se ofrece mover', async ({ page }) => {
  await montar(page, { rol: 'PROPIETARIO', clases: [clase('c-ahora', -10)] });
  await page.goto('/manager/clase/c-ahora');
  await expect(page.getByTestId('resumen-lista')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Mover clase' })).toHaveCount(0);
});
