import type { Page, Route } from '@playwright/test';

// El andamiaje de Tentare Manager para los e2e: una sesión del panel, el mock con estado de
// `/api/gestion/*` y de las rutas de la instructora, y el login y el segundo paso como páginas vacías.
// Lo que no está sembrado contesta 404 y se apunta en `registro.sinSembrar`: un test que pasa con la
// pantalla vacía porque «no lo mockeé» no vale (ver e2e/panel-sembrado.ts).
//
// Lo usan `manager.spec.ts` (también en WebKit) y `manager-escaner.spec.ts` (solo Chromium, como los
// otros lectores de QR: la cámara falsa es un lienzo).

export const STORAGE_KEY = 'sb-example-auth-token';
export const UID = 'u-manager-1';
export const STUDIO = 'studio-centro';
const CAPTURAS = process.env.MANAGER_CAPTURAS;

export type Rol = 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR';
type Estado = 'por-marcar' | 'asistio' | 'no-vino';
export type Alumna = { reservaId: string; nombre: string; estado: Estado; origen?: 'PERSONA' | 'SISTEMA' | null };

export const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const fmtHora = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false });
export const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** `ahoraMs`: el «ahora» del que cuelga la clase; por defecto, el reloj real. Con el reloj del navegador fijo, el mismo. */
export function clase(id: string, desdeAhoraMin: number, extra: Record<string, unknown> = {}, ahoraMs: number = Date.now()) {
  const ini = ahoraMs + desdeAhoraMin * 60_000;
  const inicio = new Date(ini).toISOString();
  const fin = new Date(ini + 55 * 60_000).toISOString();
  return {
    id, inicio, fin, fecha: fmtDia.format(new Date(inicio)), hora: fmtHora.format(new Date(inicio)), horaFin: fmtHora.format(new Date(fin)),
    tipo: 'Reformer', color: '#7c9a6d', sala: 'Sala 1', aforo: 8, confirmadas: 3, enEspera: 0, cancelada: false,
    instructora: 'Ana Ferrer', ...extra,
  };
}

function capacidades(rol: Rol) {
  const equipo = rol !== 'INSTRUCTOR';
  return { equipo, noVino: equipo, clientes: equipo, verDinero: rol === 'PROPIETARIO' || rol === 'RECEPCION', abrirPanel: equipo, llegadas: rol === 'RECEPCION' };
}

export async function foto(page: Page, nombre: string) {
  if (!CAPTURAS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${CAPTURAS}/${nombre}.png` });
}

/** Monta Manager para un rol. Devuelve el registro de lo que se pidió. */
export async function montar(page: Page, opciones: {
  rol: Rol;
  clases?: ReturnType<typeof clase>[];
  alumnas?: Alumna[];
  sesion?: 'ok' | 'sin-sesion' | 'doble-factor';
  sedes?: Array<{ id: string; nombre: string; rol: string }>;
  avisoAlQuitar?: string;
  /** El estudio usa el control de acceso con QR (se ofrece «Escanear»). */
  qrAcceso?: boolean;
  /** Los avisos del equipo (la campana de «Hoy»). Por defecto, ninguno. */
  avisos?: Array<{ id: string; title: string; body?: string; readAt?: string | null; studioId?: string }>;
}) {
  const registro = { sinSembrar: [] as string[], llamadas: [] as string[], rangos: [] as Array<{ desde: string; hasta: string }>, escrituras: [] as Array<{ ruta: string; accion: string; reservaId?: string; slug?: string }>, sedeGuardada: [] as unknown[], avisos: [] as unknown[] };
  const clases = opciones.clases ?? [clase('c-ahora', -10), clase('c-tarde', 180, { confirmadas: 6, enEspera: 2 }), clase('c-antes', -240, { tipo: 'Mat' })];
  const alumnas = (opciones.alumnas ?? [
    { reservaId: 'r1', nombre: 'Laura M.', estado: 'por-marcar' },
    { reservaId: 'r2', nombre: 'Carmen R.', estado: 'por-marcar' },
    { reservaId: 'r3', nombre: 'Sofía G.', estado: 'no-vino' },
  ]).map((a) => ({ ...a }));

  // ⚠️ Comodines PRIMERO: gana la ruta registrada más tarde.
  await page.route('**/rest/v1/**', (r) => json(r, []));
  await page.route('**/api/**', (r) => {
    registro.sinSembrar.push(new URL(r.request().url()).pathname);
    return json(r, { error: 'sin sembrar' }, 404);
  });
  await page.route((u) => u.pathname === '/api/auth/doble-factor', (r) => json(r, { paso: 'ok' }));
  await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => {
    registro.llamadas.push('sesion');
    if (opciones.sesion === 'sin-sesion') return json(r, { error: 'No autorizado' }, 401);
    if (opciones.sesion === 'doble-factor') return json(r, { error: 'doble_factor_requerido' }, 403);
    return json(r, {
      rol: opciones.rol, studioId: STUDIO, slug: 'pilates-centro', estudio: 'Pilates Centro', nombre: 'Cloe Martín', capacidades: capacidades(opciones.rol),
      qrAcceso: opciones.qrAcceso ?? false,
    });
  });
  // La campana: leer y marcar como leído, siempre en el ámbito del equipo.
  const avisos = (opciones.avisos ?? []).map((a) => ({
    body: '', readAt: null, studioId: STUDIO, deepLink: null, category: 'reservas', priority: 'normal', eventType: 'prueba',
    resourceType: null, resourceId: null, createdAt: new Date(Date.now() - 5 * 60_000).toISOString(), ...a,
  }));
  await page.route((u) => u.pathname === '/api/notifications', (r) => {
    if (r.request().method() === 'GET') {
      if (new URL(r.request().url()).searchParams.get('ambito') !== 'staff') return json(r, { error: 'ámbito' }, 400);
      return json(r, { items: avisos, unread: avisos.filter((a) => !a.readAt).length });
    }
    const b = r.request().postDataJSON() as { action: string; id?: string; ambito: string };
    registro.avisos.push(b);
    for (const a of avisos) if (b.action === 'read-all' || a.id === b.id) a.readAt = new Date().toISOString();
    return json(r, { ok: true });
  });
  // getUser solo se pide para distinguir «sin equipo» de «sin sesión».
  await page.route('**/auth/v1/user**', (r) => json(r, { error: 'invalid' }, 401));

  const leerLista = () => ({ clase: { ...clases[0] }, alumnas });
  const escribir = async (r: Route, ruta: string) => {
    const b = r.request().postDataJSON() as { accion: string; reservaId?: string; sesionId: string; slug?: string };
    if (b.accion === 'leer') { registro.llamadas.push(`leer:${ruta}`); return json(r, leerLista()); }
    registro.escrituras.push({ ruta, accion: b.accion, reservaId: b.reservaId, slug: b.slug });
    const a = alumnas.find((x) => x.reservaId === b.reservaId)!;
    a.estado = b.accion === 'asistio' ? 'asistio' : b.accion === 'no-vino' ? 'no-vino' : 'por-marcar';
    a.origen = a.estado === 'por-marcar' ? null : 'PERSONA';
    const aviso = b.accion === 'quitar-no-vino' ? opciones.avisoAlQuitar : undefined;
    return json(r, { ok: true, estado: a.estado, cambio: true, ...(aviso ? { aviso } : {}) });
  };
  await page.route((u) => u.pathname === '/api/gestion/lista', (r) => escribir(r, 'gestion'));
  await page.route((u) => u.pathname === '/api/portal/instructora/lista', (r) => escribir(r, 'instructora'));
  await page.route((u) => u.pathname === '/api/gestion/agenda', (r) => {
    registro.llamadas.push('agenda:gestion');
    registro.rangos.push(r.request().postDataJSON() as { desde: string; hasta: string });
    return json(r, { clases });
  });
  await page.route((u) => u.pathname === '/api/portal/instructora/agenda', (r) => {
    const b = r.request().postDataJSON() as { slug?: string };
    registro.llamadas.push(`agenda:instructora:${b.slug}`);
    return json(r, { clases: clases.map(({ instructora: _i, ...c }) => ({ ...c, baja: null })), bajas: [], puedeCrearClases: false });
  });
  // Lo que el motor le pide cubrir: por defecto, nada. El test que lo mira registra la suya encima.
  await page.route((u) => u.pathname === '/api/portal/instructora/ofertas', (r) => json(r, { ofertas: [] }));
  await page.route('**/rest/v1/rpc/mis_estudios**', (r) => json(r, opciones.sedes ?? [{ id: STUDIO, nombre: 'Pilates Centro', rol: opciones.rol }]));
  await page.route('**/rest/v1/sesion_activa**', (r) => { registro.sedeGuardada.push(r.request().postDataJSON()); return json(r, [], 201); });

  // Login y segundo paso son del panel: aquí solo importa que Manager mande allí con la vuelta bien puesta.
  for (const puerta of ['/login', '/verificar-acceso']) {
    await page.route((u) => u.pathname === puerta, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<p>${puerta}</p>` }));
  }
  // La sesión del panel. Un test la quita con `e2e-sin-sesion` en sessionStorage.
  await page.addInitScript(([k, id]) => {
    if (sessionStorage.getItem('e2e-sin-sesion')) return;
    localStorage.setItem(k, JSON.stringify({
      access_token: 't', refresh_token: 'r', expires_at: 4102444800, expires_in: 9e8, token_type: 'bearer',
      user: { id, email: 'cloe@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
    }));
  }, [STORAGE_KEY, UID] as const);
  return { registro, alumnas, clases };
}

export const filaAlumna = (page: Page, nombre: string) => page.getByTestId('alumna-en-lista').filter({ hasText: nombre });
