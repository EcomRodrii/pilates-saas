import { test, expect, type Route } from '@playwright/test';
import { montar, ir } from './panel-sembrado';

// Ficha de la clienta · «Acuerdos»: qué documentos tiene firmados y la firma EN RECEPCIÓN (fase 3b). Todo
// mockeado, sin datos reales. Los `page.route` propios van DESPUÉS de `montar()`.

const json = (r: Route, b: unknown, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });

const DOC = (estado: string, extra: Record<string, unknown> = {}) => ({
  plantillaId: 'p1', nombre: 'Normas Reformer', obligatoria: true, modo: 'una_vez', tiposClaseIds: null,
  estado, firmadoEn: estado === 'firmado' ? '2026-12-10T10:00:00Z' : null, texto: 'Uso correcto de las máquinas.', hash: 'h1', ...extra,
});

test('la propietaria registra la firma de una clienta en recepción', async ({ page }) => {
  await montar(page);
  await page.route((u) => u.pathname === '/api/documentos-socio', (r) => json(r, { documentos: [] }));
  let firmado = false;
  const envios: Record<string, unknown>[] = [];
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos', (r) => json(r, { acuerdos: [DOC(firmado ? 'firmado' : 'pendiente'), DOC('pendiente', { plantillaId: 'p2', nombre: 'Por reserva', modo: 'cada_vez', hash: 'h2' })] }));
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos/firmar', (r) => { envios.push(r.request().postDataJSON()); firmado = true; return json(r, { ok: true }, 201); });

  await ir(page, 'clientas/soc-1?pestana=documentos');
  await expect(page.getByText('Normas Reformer')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Pendiente').first()).toBeVisible();
  // Solo los de «una sola vez» se firman aquí: el de cada reserva se firma al reservar.
  await expect(page.getByRole('button', { name: 'Firmar en recepción' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Firmar en recepción' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Normas Reformer' });
  await expect(dialogo.getByText('Uso correcto de las máquinas.')).toBeVisible();
  const guardar = dialogo.getByRole('button', { name: 'Guardar firma' });
  await expect(guardar).toBeDisabled();
  expect(envios).toEqual([]);

  const lienzo = dialogo.getByTestId('firma-recepcion-lienzo');
  const caja = (await lienzo.boundingBox())!;
  await page.mouse.move(caja.x + caja.width * 0.1, caja.y + caja.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width * 0.4, caja.y + caja.height * 0.2, { steps: 8 });
  await page.mouse.move(caja.x + caja.width * 0.8, caja.y + caja.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await expect(guardar).toBeEnabled();
  await guardar.click();

  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0]).toMatchObject({ plantillaId: 'p1', hashVisto: 'h1' });
  expect(Array.isArray(envios[0].trazo)).toBe(true);
  await expect(dialogo).toBeHidden();
  await expect(page.getByText('Firmado', { exact: true })).toBeVisible();
});

test('⚠️ si el servidor rechaza la firma, lo dice y no la da por guardada', async ({ page }) => {
  await montar(page);
  await page.route((u) => u.pathname === '/api/documentos-socio', (r) => json(r, { documentos: [] }));
  let intentos = 0;
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos', (r) => json(r, { acuerdos: [DOC('pendiente')] }));
  await page.route((u) => u.pathname === '/api/socios/soc-1/acuerdos/firmar', (r) => { intentos++; return json(r, { error: 'El texto ha cambiado mientras firmaba. Léelo de nuevo y firma otra vez.' }, 409); });

  await ir(page, 'clientas/soc-1?pestana=documentos');
  await page.getByRole('button', { name: 'Firmar en recepción' }).click({ timeout: 30_000 });
  const dialogo = page.getByRole('dialog', { name: 'Normas Reformer' });
  const caja = (await dialogo.getByTestId('firma-recepcion-lienzo').boundingBox())!;
  await page.mouse.move(caja.x + caja.width * 0.1, caja.y + caja.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width * 0.5, caja.y + caja.height * 0.2, { steps: 8 });
  await page.mouse.move(caja.x + caja.width * 0.9, caja.y + caja.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await dialogo.getByRole('button', { name: 'Guardar firma' }).click();

  await expect(dialogo.getByRole('alert')).toContainText('El texto ha cambiado');
  expect(intentos).toBe(1);
  await expect(dialogo).toBeVisible();
});
