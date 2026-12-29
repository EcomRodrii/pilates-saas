import { test, expect, type Page } from '@playwright/test';
import { direccionDe } from '../lib/gestion/direcciones';
import { cabeDeLado, clase, enlacesQueSobran, filaAlumna, json, montar, sinDesbordar, UA_IPHONE, type Rol } from './manager-sembrado';

// El panel en un teléfono, que es Tentare Manager en las direcciones del panel. Entero, una vez por rol y también en el motor de
// Safari (`SPECS_WEBKIT`):
//
//   1. Moverse por la barra no cambia de panel ni pasa por una redirección, y ninguna pantalla enlaza a donde su rol no entra.
//   2. Marcar «Ha venido» y deshacerlo, por la ruta de cada uno.
//   3. Dar de alta y editar clientes, y crear y mover clases: el equipo sí, el instructor no.
//   4. Ninguna pantalla ni hoja se sale de lado a 320, 390 y 768.
//
// Lo fino de cada función está en su spec; aquí se mira que no falte ningún rol. El servidor es un mock.

test.use({ userAgent: UA_IPHONE, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 240_000 });

const NOMBRE = 'María de los Ángeles Fernández-Villaverde Santamaría';
const LARGA = { tipo: 'Reformer avanzado con suspensión y movilidad', sala: 'Sala grande de la planta de arriba' };
const COMUNES = ['hoy', 'agenda', 'clase/c-ahora', 'clase/c-futura', 'clientes', 'clientes/s1', 'buscar', 'mas', 'ajustes'];
const DEL_EQUIPO = ['por-aprobar', 'renovar', 'membresias'];

const ROLES: Array<{ rol: Rol; pantallas: string[] }> = [
  { rol: 'PROPIETARIO', pantallas: [...COMUNES, ...DEL_EQUIPO, 'equipo', 'equipo/m1', 'cobros', 'informes'] },
  { rol: 'MANAGER', pantallas: [...COMUNES, ...DEL_EQUIPO, 'equipo', 'equipo/m1'] },
  { rol: 'RECEPCION', pantallas: [...COMUNES, ...DEL_EQUIPO] },
  { rol: 'INSTRUCTOR', pantallas: [...COMUNES, 'fichar', 'ausencias', 'disponibilidad', 'perfil'] },
];

async function sembrar(page: Page, rol: Rol) {
  const futura = clase('c-futura', 180, LARGA);
  const { registro } = await montar(page, { rol, qrAcceso: true, clases: [clase('c-ahora', -10, LARGA), futura] });
  // El andamiaje contesta siempre con la primera clase: la que aún no ha empezado, con la suya.
  for (const ruta of ['/api/gestion/lista', '/api/portal/instructora/lista']) {
    await page.route((u) => u.pathname === ruta, (r) => {
      const b = r.request().postDataJSON() as { accion: string; sesionId?: string };
      return b.accion === 'leer' && b.sesionId === 'c-futura' ? json(r, { clase: futura, alumnas: [] }) : r.fallback();
    });
  }
  await page.route((u) => u.pathname === '/api/gestion/clientes', (r) => json(r, (r.request().postDataJSON() as { id?: string }).id
    ? { ficha: { id: 's1', nombre: NOMBRE, pila: 'María', apellidos: 'Fernández', telefono: '600000000', email: 'una.direccion.de.correo.muy.larga@example.com', proximas: [], planes: [], ultimas: [] } }
    : { clientes: [{ id: 's1', nombre: NOMBRE }] }));
  await page.route((u) => u.pathname === '/api/gestion/cliente', (r) => json(r, { pideApellidos: true, pideMayoriaDeEdad: true }));
  await page.route((u) => u.pathname === '/api/gestion/clase', (r) => json(r, {
    tipos: [{ id: 't1', nombre: LARGA.tipo, duracionMin: 50 }], salas: [{ id: 'sa1', nombre: LARGA.sala }], instructoras: [{ id: 'i1', nombre: NOMBRE }],
  }));
  const suyas: Record<string, unknown> = {
    fichaje: { estado: { abierta: null, proxima: null, ventanaMinutos: 10, hoy: { minutosCerrados: 0, jornadasCerradas: 0 }, relacion: 'CONTRATADA' } },
    ausencias: { items: [] },
    disponibilidad: { celdas: [] },
    'perfil/datos': { nombre: NOMBRE, email: 'cloe@example.com', telefono: '600000000', bio: null, fotoUrl: null },
  };
  for (const [ruta, cuerpo] of Object.entries(suyas)) await page.route((u) => u.pathname === `/api/portal/instructora/${ruta}`, (r) => json(r, cuerpo));
  const suCliente = { socioId: 's1', nombre: NOMBRE, fotoUrl: null, primeraClase: true };
  await page.route((u) => u.pathname === '/api/portal/instructora/alumnas', (r) => json(r, (r.request().postDataJSON() as { accion: string }).accion === 'listar'
    ? { alumnas: [{ ...suCliente, proxima: null }] } : { ...suCliente, tieneCuenta: false, proximas: [], pasadas: [] }));
  return registro;
}

/** Donde se ve una pantalla de Manager en el teléfono: `/clientas/s1`, y no `/manager/clientes/s1`. */
const direccion = (ruta: string) => direccionDe(`/manager/${ruta}`);

async function abrir(page: Page, ruta: string) {
  await page.goto(direccion(ruta));
  await expect(page.getByRole('heading', { level: 1 }).first(), ruta).toBeAttached({ timeout: 60_000 });
  // Solo lo que se ve: una hoja cerrada guarda lo último que pintó y se pone al día al abrirse (`Quieto`, en hojas.tsx).
  await expect(page.locator('.gm-esqueleto:visible'), `${ruta} ha terminado de cargar`).toHaveCount(0, { timeout: 30_000 });
  await expect(page, `${ruta} no devuelve a otra pantalla`).toHaveURL(new RegExp(`${direccion(ruta)}$`));
  await expect(page.locator('[data-panel-contenido]'), 'el panel de antes').toHaveCount(0);
}

for (const { rol, pantallas } of ROLES) {
  test(`${rol}: el panel es Manager en sus direcciones, marca y deshace, y nada se sale de lado`, async ({ page }, info) => {
    const equipo = rol !== 'INSTRUCTOR';
    // Las fotos, solo las de Safari: van al artefacto del CI.
    const fotos = (donde: string) => info.project.name !== 'webkit-publico' ? undefined
      : (ancho: number) => page.screenshot({ path: `test-results/seo-evidencia/manager/safari-${rol.toLowerCase()}-${donde.replace(/\W+/g, '-')}-${ancho}.png` });
    const registro = await sembrar(page, rol);
    const visitadas: string[] = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) visitadas.push(new URL(f.url()).pathname); });

    // 1. La barra, con el dedo.
    await abrir(page, 'hoy');
    for (const [seccion, ruta] of [[equipo ? 'Calendario' : 'Agenda', 'agenda'], ['Clientes', 'clientes'], ['Más', 'mas']] as const) {
      await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: seccion }).tap();
      await expect(page).toHaveURL(new RegExp(`${direccion(ruta)}$`));
    }

    // 2. Marcar y deshacer.
    await abrir(page, 'clase/c-ahora');
    const laura = filaAlumna(page, 'Laura M.');
    const tocar = laura.getByRole('button', { name: 'Laura M.', exact: true });
    await tocar.tap();
    await expect(laura).toHaveAttribute('data-fila', 'vino');
    await expect(page.getByTestId('resumen-lista')).toContainText('1 de 3 ha venido');
    await expect(tocar).toBeEnabled();
    await tocar.tap();
    await expect(laura).toHaveAttribute('data-fila', 'por-marcar');
    await expect(page.getByTestId('resumen-lista')).toContainText('0 de 3 han venido');
    const por = { ruta: equipo ? 'gestion' : 'instructora', reservaId: 'r1', slug: equipo ? undefined : 'pilates-centro' };
    expect(registro.escrituras).toEqual([{ ...por, accion: 'asistio' }, { ...por, accion: 'deshacer' }]);

    // 3. Lo que cada uno puede crear y cambiar.
    for (const [ruta, boton] of [['clientes', 'Nuevo cliente'], ['clientes/s1', 'Editar'], ['agenda', 'Nueva clase'], ['clase/c-futura', 'Editar clase']] as const) {
      await abrir(page, ruta);
      const abre = page.getByRole('button', { name: boton, exact: true });
      if (!equipo) { await expect(abre, `${boton} es del equipo`).toHaveCount(0); continue; }
      await abre.tap();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await sinDesbordar(page, boton, fotos(boton));
    }

    // 4. Todas sus pantallas.
    for (const ruta of pantallas) {
      await abrir(page, ruta);
      expect(await enlacesQueSobran(page, rol), `${ruta} enlaza a donde ${rol} no entra`).toEqual([]);
      await sinDesbordar(page, ruta, fotos(ruta));
    }
    // Ningún salto por `/manager/…` de una pantalla que tiene su dirección en el panel.
    expect(visitadas.filter((r) => direccionDe(r) !== r)).toEqual([]);
    expect(registro.sinSembrar).toEqual([]);
  });
}

test('al girar el móvil, las gráficas vuelven a caber', async ({ page }) => {
  await sembrar(page, 'PROPIETARIO');
  for (const ruta of ['informes', 'cobros']) {
    await page.setViewportSize({ width: 844, height: 390 });
    await abrir(page, ruta);
    const grafica = page.locator('.gm-grafica').first();
    await expect(grafica.locator('svg')).toBeVisible();
    for (const [width, height] of [[390, 844], [844, 390], [320, 568], [768, 1024], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await cabeDeLado(page, `${ruta} girado a ${width}`);
      // Y el dibujo se rehace al ancho nuevo: ni cortado ni encogido.
      await expect.poll(() => grafica.evaluate((g) => Math.round(g.getBoundingClientRect().width - g.querySelector('svg')!.getBoundingClientRect().width)),
        { message: `${ruta}: la gráfica llena su caja a ${width}` }).toBe(0);
    }
  }
});

// Cualquiera del equipo puede encender los avisos de SU dispositivo desde el navegador; elegir los tipos, solo quien ya podía.
for (const [rol, tipos] of [['PROPIETARIO', 1], ['RECEPCION', 0], ['INSTRUCTOR', 0]] as const) {
  test(`${rol}: avisos de este dispositivo en Ajustes, sin activar nada al entrar`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'El WebKit de pruebas no tiene PushManager: no se ofrece.');
    await sembrar(page, rol);
    const altas: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/notifications/subscribe') && r.method() === 'POST') altas.push(r.url()); });
    // Como un iPhone con Manager en la pantalla de inicio: sin instalar no se ofrece.
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
    await abrir(page, 'ajustes');
    await expect(page.getByRole('switch', { name: 'Avisos en este dispositivo' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tipos de aviso' })).toHaveCount(tipos);
    expect(altas).toEqual([]);
  });
}
