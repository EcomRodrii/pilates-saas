import { test, expect, type Page } from '@playwright/test';
import { clase, filaAlumna, json, montar, sinDesbordar, UA_MAC, type Rol } from './manager-sembrado';
import { instanteDeHoy } from './panel-sembrado';

// Lo que el equipo decide de una clase sin salir de Tentare Manager.
//
//   1. Quitar a alguien antes de empezar: pide confirmar, manda cómo se vio la reserva y dice lo que contesta el
//      servidor (nunca «la sesión vuelve» por su cuenta). Si alguien la cambió a la vez, lo dice y vuelve a leer.
//   2. Por aprobar y lista de espera: se deciden tocando la fila, con las rutas del panel.
//   3. Quién da la clase: se elige, se confirma y queda como sustitución.
//   4. «Por aprobar» desde Llegadas (recepción), sin pasar por el calendario del panel.
//   5. La instructora, y una clase ya empezada, no ofrecen nada de esto.
//   6. Un 401 suelto con la sesión viva no saca de Manager, y una búsqueda sigue ahí al volver de una ficha.
//
// El servidor es un mock. Permisos, política de cancelación y promoción de la espera son del servidor y tienen
// sus propias pruebas.

test.use({ userAgent: UA_MAC, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 120_000 });

// Con la lista ya abierta (una hora antes) tocar la fila marca, y lo demás va en «⋯».
const FUTURA = clase('c-futura', 40);

async function abrirClase(page: Page, rol: Rol = 'RECEPCION') {
  const { registro } = await montar(page, { rol, clases: [FUTURA] });
  const lista = {
    clase: FUTURA,
    alumnas: [
      { reservaId: 'r1', socioId: 's1', nombre: 'Laura M.', estado: 'por-marcar', origen: null },
      { reservaId: 'r2', socioId: 's2', nombre: 'Carmen R.', estado: 'por-marcar', origen: null, plataforma: 'CLASSPASS' },
    ] as Array<Record<string, unknown>>,
    instructora: { id: 'm1', nombre: 'Ana Ferrer' } as { id: string; nombre: string; cubierta?: true } | null,
    espera: [{ reservaId: 'e1', socioId: 's3', nombre: 'Noa P.' }, { reservaId: 'e2', socioId: 's4', nombre: 'Inés V.' }],
    porAprobar: [{ reservaId: 'p1', socioId: 's5', nombre: 'Marta L.' }],
    hueco: true,
  };
  const enviado: Array<{ ruta: string; cuerpo: Record<string, unknown> }> = [];
  let lecturas = 0;
  await page.route((u) => u.pathname === '/api/gestion/lista', (r) => {
    if ((r.request().postDataJSON() as { accion: string }).accion !== 'leer') return r.fallback();
    lecturas++;
    return json(r, lista);
  });
  const contesta = async (ruta: string, hacer: (cuerpo: Record<string, unknown>) => { cuerpo: unknown; estado?: number }) => {
    await page.route((u) => u.pathname === ruta, (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      const cuerpo = r.request().postDataJSON() as Record<string, unknown>;
      enviado.push({ ruta, cuerpo });
      const res = hacer(cuerpo);
      return json(r, res.cuerpo, res.estado);
    });
  };
  return { registro, lista, enviado, contesta, lecturas: () => lecturas };
}

test('quitar a alguien: se confirma, manda cómo se vio y dice lo que contesta el servidor', async ({ page }) => {
  const { registro, lista, enviado, contesta } = await abrirClase(page);
  await contesta('/api/reservas/cancelar', ({ reservaId }) => {
    lista.alumnas = lista.alumnas.filter((a) => a.reservaId !== reservaId);
    return { cuerpo: { ok: true, bonoDevuelto: false, tardia: true } };
  });
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap({ timeout: 60_000 });
  await page.getByRole('dialog', { name: 'Laura M.' }).getByRole('button', { name: 'Quitar de la clase' }).tap();
  const pregunta = page.getByRole('dialog', { name: '¿Quitar a Laura M.?' });
  await expect(pregunta).toContainText('Se aplica tu política de cancelación.');
  // Arrepentirse no manda nada.
  await pregunta.getByRole('button', { name: 'Mantener' }).tap();
  await expect(pregunta).toHaveCount(0);
  expect(enviado).toEqual([]);

  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap();
  await page.getByRole('dialog', { name: 'Laura M.' }).getByRole('button', { name: 'Quitar de la clase' }).tap();
  await pregunta.getByRole('button', { name: 'Quitar', exact: true }).tap();
  await expect(page.getByText('Quitada de la clase · fuera de plazo: se aplica tu política de cancelación.')).toBeVisible();
  await expect(filaAlumna(page, 'Laura M.')).toHaveCount(0);
  expect(enviado).toEqual([{ ruta: '/api/reservas/cancelar', cuerpo: { reservaId: 'r1', siSigue: 'CONFIRMADA' } }]);

  // De una plataforma: hay que cancelarla también allí, y se dice antes.
  await page.getByRole('button', { name: 'Más opciones para Carmen R.' }).tap();
  await page.getByRole('dialog', { name: 'Carmen R.' }).getByRole('button', { name: 'Quitar de la clase' }).tap();
  await expect(page.getByRole('dialog', { name: '¿Quitar a Carmen R.?' })).toContainText('ClassPass');
  expect(registro.sinSembrar).toEqual([]);
});

test('antes de que se abra la lista, tocar la fila enseña lo que se puede hacer', async ({ page }) => {
  const { lista } = await abrirClase(page);
  lista.clase = clase('c-futura', 180);
  await page.goto('/manager/clase/c-futura');
  await filaAlumna(page, 'Laura M.').getByRole('button').tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Laura M.' });
  await expect(hoja.getByRole('button', { name: 'Ver ficha' })).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Quitar de la clase' })).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Ha venido' })).toHaveCount(0);
});

test('si alguien la marcó a la vez, no se da por quitada y la lista se vuelve a leer', async ({ page }) => {
  const { lista, contesta, lecturas } = await abrirClase(page);
  await contesta('/api/reservas/cancelar', () => {
    lista.alumnas[0] = { ...lista.alumnas[0], estado: 'asistio', origen: 'PERSONA' };
    return { cuerpo: { error: 'Alguien la ha cambiado a la vez. Ya ves cómo está ahora.' }, estado: 409 };
  });
  await page.goto('/manager/clase/c-futura');
  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap({ timeout: 60_000 });
  const antes = lecturas();
  await page.getByRole('dialog', { name: 'Laura M.' }).getByRole('button', { name: 'Quitar de la clase' }).tap();
  await page.getByRole('dialog', { name: '¿Quitar a Laura M.?' }).getByRole('button', { name: 'Quitar', exact: true }).tap();
  await expect(page.getByRole('alert').filter({ hasText: 'Alguien la ha cambiado a la vez' })).toBeVisible();
  await expect(filaAlumna(page, 'Laura M.')).toHaveAttribute('data-fila', 'vino');
  expect(lecturas()).toBeGreaterThan(antes);
});

test('por aprobar, lista de espera y ofrecer la plaza libre', async ({ page }) => {
  const { registro, lista, enviado, contesta } = await abrirClase(page);
  await contesta('/api/reservas/resolver-pendiente', () => { lista.porAprobar = []; return { cuerpo: { ok: true, estado: 'CONFIRMADA' } }; });
  await contesta('/api/reservas/ofrecer-plaza', () => { lista.hueco = false; return { cuerpo: { ok: true, resultado: 'ofertada' } }; });
  await contesta('/api/reservas/cancelar', () => { lista.espera = lista.espera.slice(0, 1); return { cuerpo: { ok: true } }; });
  await page.goto('/manager/clase/c-futura');
  await expect(page.getByTestId('en-espera')).toHaveText([/Noa P\./, /Inés V\./], { timeout: 60_000 });
  await sinDesbordar(page, 'lista con espera');

  await page.getByTestId('por-aprobar').getByRole('button', { name: 'Marta L.' }).tap();
  await page.getByRole('dialog', { name: 'Marta L.' }).getByRole('button', { name: 'Aprobar' }).tap();
  await expect(page.getByTestId('por-aprobar')).toHaveCount(0);

  await page.getByRole('button', { name: 'Ofrecer plaza' }).tap();
  await expect(page.getByText('Plaza ofrecida: esperamos a que la acepte.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ofrecer plaza' })).toHaveCount(0);

  await page.getByTestId('en-espera').getByRole('button', { name: /Inés V\./ }).tap();
  await page.getByRole('dialog', { name: 'Inés V.' }).getByRole('button', { name: 'Quitar de la espera' }).tap();
  await expect(page.getByText('Fuera de la lista de espera.')).toBeVisible();
  await expect(page.getByTestId('en-espera')).toHaveCount(1);
  expect(enviado.map((e) => e.cuerpo)).toEqual([
    { reservaId: 'p1', aprobar: true }, { sesionId: 'c-futura' }, { reservaId: 'e2', siSigue: 'LISTA_ESPERA' },
  ]);
  expect(registro.sinSembrar).toEqual([]);
});

test('quién da la clase: se elige, se confirma y se dice lo que ha pasado con los avisos', async ({ page }) => {
  const { lista, enviado, contesta } = await abrirClase(page, 'MANAGER');
  // Con la clase delante: así el servidor deja fuera a quien ese día está de vacaciones o de baja.
  const opciones: unknown[] = [];
  await page.route((u) => u.pathname === '/api/gestion/clase', (r) => {
    opciones.push(r.request().postDataJSON());
    return json(r, { puedeCrear: true, tipos: [], salas: [], instructoras: [{ id: 'm1', nombre: 'Ana Ferrer' }, { id: 'm2', nombre: 'Noa Prieto' }] });
  });
  await contesta('/api/sustituciones', () => {
    lista.instructora = { id: 'm2', nombre: 'Noa Prieto', cubierta: true };
    return { cuerpo: { ok: true, alumnas: { total: 2, avisadas: 2 } } };
  });
  await page.goto('/manager/clase/c-futura');
  const quien = page.getByRole('region', { name: 'Quién da la clase' });
  await quien.getByRole('button', { name: /Ana Ferrer/ }).tap({ timeout: 60_000 });
  const hoja = page.getByRole('dialog', { name: 'Quién la da' });
  // Quien ya la da no se ofrece.
  await expect(hoja.getByRole('button', { name: /Ana Ferrer/ })).toHaveCount(0);
  await hoja.getByRole('button', { name: /Noa Prieto/ }).tap();
  const pregunta = page.getByRole('dialog', { name: '¿La da Noa Prieto?' });
  await expect(pregunta).toContainText('sustitución de Ana Ferrer');
  expect(enviado).toEqual([]);
  await pregunta.getByRole('button', { name: 'Confirmar' }).tap();
  await expect(page.getByText('La clase la da Noa Prieto · avisados 2 de 2 clientes.')).toBeVisible();
  // Solo cabe una sustitución por clase: ya no se ofrece otra que el servidor rechazaría.
  await expect(quien).toContainText('Noa Prieto');
  await expect(quien.getByRole('button')).toHaveCount(0);
  expect(opciones).toEqual([{ accion: 'opciones', sesionId: 'c-futura' }]);
  expect(enviado).toEqual([{ ruta: '/api/sustituciones', cuerpo: { sesionId: 'c-futura', asignarA: 'm2' } }]);
});

test('«Por aprobar» se decide en Manager, y recepción la abre desde Llegadas', async ({ page }) => {
  const { registro } = await montar(page, { rol: 'RECEPCION', clases: [FUTURA] });
  const pendientes = ['Marta L.', 'Eva S.'].map((nombre, i) => ({ reservaId: `p${i}`, sesionId: 'c-futura', nombre, clase: 'Reformer', inicio: FUTURA.inicio }));
  await page.route((u) => u.pathname === '/api/gestion/lista', (r) => (
    (r.request().postDataJSON() as { accion: string }).accion === 'por-aprobar' ? json(r, { porAprobar: pendientes }) : r.fallback()
  ));
  const decididas: unknown[] = [];
  await page.route((u) => u.pathname === '/api/reservas/resolver-pendiente', (r) => {
    decididas.push(r.request().postDataJSON());
    return json(r, { ok: true, estado: decididas.length === 1 ? 'CONFIRMADA' : 'CANCELADA' });
  });
  await page.goto('/manager/hoy');
  await page.getByRole('link', { name: '2 reservas esperan tu visto bueno' }).tap({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/manager\/por-aprobar$/);
  await expect(page.getByTestId('por-aprobar')).toHaveCount(2);
  await sinDesbordar(page, 'por aprobar');
  await page.getByRole('button', { name: 'Aprobar a Marta L.' }).tap();
  await expect(page.getByTestId('por-aprobar')).toHaveCount(1);
  await page.getByRole('button', { name: 'Rechazar a Eva S.' }).tap();
  await expect(page.getByText('Nada por aprobar')).toBeVisible();
  expect(decididas).toEqual([{ reservaId: 'p0', aprobar: true }, { reservaId: 'p1', aprobar: false }]);
  expect(registro.sinSembrar).toEqual([]);
});

test('una clase ya empezada solo enseña quién espera, y a la instructora no le sale nada de esto', async ({ page }) => {
  const { lista } = await abrirClase(page);
  const empezada = clase('c-futura', -10);
  lista.clase = empezada;
  lista.hueco = false;
  await page.goto('/manager/clase/c-futura');
  await expect(page.getByTestId('en-espera')).toHaveCount(2, { timeout: 60_000 });
  await expect(page.getByRole('region', { name: 'Quién da la clase' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Más opciones para Laura M.' }).tap();
  const hoja = page.getByRole('dialog', { name: 'Laura M.' });
  await expect(hoja.getByRole('button', { name: 'Ver ficha' })).toBeVisible();
  await expect(hoja.getByRole('button', { name: 'Quitar de la clase' })).toHaveCount(0);
});

test('instructora: su lista de siempre, sin espera ni decisiones', async ({ page }) => {
  await montar(page, { rol: 'INSTRUCTOR', clases: [FUTURA] });
  await page.goto('/manager/clase/c-futura');
  await expect(filaAlumna(page, 'Laura M.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('en-espera')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Quién da la clase' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Más opciones/ })).toHaveCount(0);
});

test('un 401 suelto con la sesión viva no saca de Manager', async ({ page }) => {
  // Reloj fijo a mediodía: con el del CI, a partir de las 23:20 esa clase ya era de mañana y no salía hoy.
  const ahoraMs = instanteDeHoy(12).getTime();
  await page.clock.setFixedTime(ahoraMs);
  await montar(page, { rol: 'RECEPCION', clases: [clase('c-futura', 40, {}, ahoraMs)] });
  let veces = 0;
  await page.route((u) => u.pathname === '/api/gestion/agenda', (r) => (++veces === 1 ? json(r, { error: 'No autorizado' }, 401) : r.fallback()));
  await page.goto('/manager/agenda');
  await expect(page.getByTestId('clase-manager')).toHaveCount(1, { timeout: 60_000 });
  await expect(page).toHaveURL(/\/manager\/agenda/);
});

test('al volver de una ficha, la búsqueda sigue ahí', async ({ page }) => {
  await montar(page, { rol: 'RECEPCION', clases: [FUTURA] });
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => {
    const b = r.request().postDataJSON() as { id?: string; q?: string };
    if (!b.id) return json(r, { clientes: [{ id: 's1', nombre: 'Laura Mena' }, { id: 's2', nombre: 'Noa Prieto' }].filter((c) => c.nombre.toLowerCase().includes((b.q ?? '').toLowerCase())) });
    return json(r, { ficha: {
      id: b.id, nombre: 'Noa Prieto', email: null, telefono: '600000000', proximas: [],
      planes: [{ id: 'sus1', nombre: 'Bono 10 clases', saldo: '3 sesiones', estado: 'ACTIVA', hasta: '2027-02-01' }],
      ultimas: [{ sesionId: 'x1', inicio: new Date(Date.now() - 86_400_000).toISOString(), clase: 'Reformer', fila: 'no-vino' }],
    } });
  });
  await page.goto('/manager/clientes');
  await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill('noa', { timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'Laura Mena' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Noa Prieto' }).tap();
  await expect(page.getByRole('region', { name: 'Bono o cuota' })).toContainText('3 sesiones');
  await expect(page.getByRole('region', { name: 'Últimas clases' })).toContainText('No vino');
  await sinDesbordar(page, 'ficha con bono e historial');
  await page.getByRole('button', { name: 'Atrás' }).tap();
  await expect(page.getByRole('searchbox', { name: 'Buscar clientes' })).toHaveValue('noa');
  await expect(page.getByRole('link', { name: 'Noa Prieto' })).toBeVisible();
});

test('clase cancelada: a mano solo se explica; por un festivo ya retirado se reabre tras confirmar', async ({ page }) => {
  const cancelada = clase('c-cerrada', 26 * 60, { cancelada: true });
  await montar(page, { rol: 'PROPIETARIO', clases: [cancelada] });
  await page.route((u) => u.pathname === '/api/gestion/lista', (r) => json(r, {
    clase: cancelada, alumnas: [], instructora: null, espera: [], porAprobar: [], hueco: false,
  }));
  let estado = 'manual';
  const enviado: unknown[] = [];
  await page.route((u) => u.pathname === '/api/clases/reabrir', (r) => {
    if (r.request().method() === 'GET') return json(r, { estado });
    enviado.push(r.request().postDataJSON());
    return json(r, { ok: true });
  });
  await page.goto('/manager/clase/c-cerrada');
  const caja = page.getByTestId('reabrir-clase');
  await expect(caja).toContainText('a mano', { timeout: 60_000 });
  await expect(caja.getByRole('button')).toHaveCount(0);
  estado = 'se_puede';
  await page.reload();
  await caja.getByRole('button', { name: 'Reabrir esta clase' }).tap({ timeout: 60_000 });
  expect(enviado).toEqual([]);
  await caja.getByRole('button', { name: 'Sí, reabrir esta clase' }).tap();
  await expect.poll(() => enviado).toEqual([{ sesionId: 'c-cerrada' }]);
});
