import { expect, type Page, type Route } from '@playwright/test';
import { interruptoresDe } from '../lib/estudio/interruptores';
import { pantallaEnMovil } from '../lib/gestion/direcciones';
import { puedeVer } from '../lib/permisos-reglas';

// El andamiaje de Tentare Manager para los e2e: una sesión del panel, el mock con estado de
// `/api/gestion/*` y de las rutas de la instructora, y el login y el segundo paso como páginas vacías.
// Lo que no está sembrado contesta 404 y se apunta en `registro.sinSembrar`: un test que pasa con la
// pantalla vacía porque «no lo mockeé» no vale (ver e2e/panel-sembrado.ts).
//
// Lo usan los `manager*.spec.ts`: varios corren también en WebKit; `manager-escaner.spec.ts`, solo en Chromium (como los
// otros lectores de QR: la cámara falsa es un lienzo).

export const STORAGE_KEY = 'sb-example-auth-token';
export const UID = 'u-manager-1';
export const STUDIO = 'studio-centro';
const CAPTURAS = process.env.MANAGER_CAPTURAS;

/** Un iPhone: ahí las direcciones del panel pintan Manager (`lib/gestion/direcciones.ts`). */
export const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
/** Un Mac: Manager, por sus propias rutas (`/manager/…`). Las pruebas de cada función van así, también en el motor de Safari. */
export const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';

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

export function capacidades(rol: Rol) {
  const equipo = rol !== 'INSTRUCTOR';
  return { equipo, noVino: equipo, clientes: equipo, verDinero: rol === 'PROPIETARIO' || rol === 'RECEPCION', llegadas: rol === 'RECEPCION',
    negocio: rol === 'PROPIETARIO', personal: rol === 'PROPIETARIO' || rol === 'MANAGER' };
}

const HOY = fmtDia.format(new Date());
const INGRESOS = { hoy: 128, mes: 3240, mesPasadoAlDia: 2700 };
const RECIBO = { id: 'd1', concepto: 'Cuota mensual', importe: 79, fecha: '2026-01-05', metodo: null, estado: 'DEVUELTO_BANCO' };
const NEGOCIO = {
  portada: { hoy: HOY, ingresos: INGRESOS, porDia: [40, 0, 120, 90, 60, 0, 0, 200, 80, 110, 95, 0, 60, 128], teDeben: 97 },
  cobros: {
    hoy: HOY, ingresos: INGRESOS, acumulado: { este: [900, 1800, 3240], pasado: Array.from({ length: 30 }, (_, i) => 900 + i * 120) }, teDeben: 97, enElBanco: 62,
    deudas: [{ clave: 's1', socioId: 's1', nombre: 'Laura Mena', total: 97, desde: '2026-01-05', estado: 'DEVUELTO_BANCO', recibos: [RECIBO, { ...RECIBO, id: 'd2', concepto: 'Clase suelta', importe: 18, estado: 'SIN_COBRAR' }] }],
    ultimos: [{ id: 'u1', concepto: 'Bono 10 clases', importe: 110, fecha: '2026-01-20', metodo: 'TARJETA', estado: null, nombre: 'Carmen Rey' }],
  },
  informes: {
    hoy: HOY, ingresos: INGRESOS, porDia: Array.from({ length: 30 }, (_, i) => (i * 37) % 210), mediaPorCliente: 62.5,
    meses: ['ago', 'sep', 'oct', 'nov', 'dic', 'ene'].map((etiqueta, i) => ({ clave: `m${i}`, etiqueta, total: 2000 + i * 300, actual: i === 5 })),
    semana: { ocupadas: 60, plazas: 80, clases: 10, porDia: [70, 80, 60, 90, 75, 0, 0] }, semanaPasada: { ocupadas: 48, plazas: 80, clases: 10 },
    altas: { mes: 4, mesPasadoAlDia: 3, porDia: [1, 0, 2, 1] },
  },
};
const miembro = (id: string, nombre: string, rol: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, rol, color: '#7c9a6d', avatar: null, fotoUrl: null, activo: true, conAcceso: true, esYo: false, email: `${id}@example.com`, telefono: '600000000', enClaseAhora: false, claseHoyLabel: null,
  proximaClaseIso: null, ultimaClaseIso: null, clasesUltimos90Dias: 20, semana: [1, 0, 0, 0, 0, 0, 0], horasDia: ['10:00', null, null, null, null, null, null], ocupacionPct: 74,
  valoracion: { media: 4.8, total: 12 }, horasMes: 38, costeMes: 900, coincideContigo: null, disponibilidadActualizadaEn: null, ...extra,
});
const membresia = (id: string, nombre: string, tipo: string, precio: number, extra: Record<string, unknown> = {}) => ({
  id, nombre, tipo, precio, periodo: tipo === 'MENSUAL' ? 'mes' : null, incluye: tipo === 'MENSUAL' ? '2 clases por semana' : tipo === 'BONO' ? '10 sesiones' : '1 sesión',
  caducidad: tipo === 'MENSUAL' ? 'Se renueva cada mes' : 'Caduca a los 60 días', porSesion: null, clases: [], ofertaHasta: null, matricula: 0, esPrueba: false, activo: true, ventaCerrada: false, clientes: 0, ...extra,
});
/** El estudio sembrado, como lo guarda la base: sus datos, su semana (0 = domingo) y sus cierres. */
const FILA_ESTUDIO = { nombre: 'Pilates Centro', direccion: 'Calle Mayor 1', ciudad: 'Madrid', codigo_postal: '28001', telefono: '910000000', email: 'hola@example.com', sitio_web: null, cancelacion_clase_devuelve_bono: true };
const SEMANA = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dia_semana: d, abierto: d !== 0, hora_apertura: d === 0 ? null : '08:00:00', hora_cierre: d === 0 ? null : '21:00:00' }));
const EQUIPO = [miembro('m1', 'Ana Ferrer', 'INSTRUCTOR', { enClaseAhora: true }), miembro('m2', 'Noa Prieto', 'INSTRUCTOR'), miembro('m3', 'Antigua Pérez', 'INSTRUCTOR', { activo: false })];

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
  /** Las siguientes de la serie que manda `/api/gestion/lista` en una clase ya empezada. */
  proximas?: Array<{ id: string; fecha: string; hora: string }>;
  /** El estudio usa el control de acceso con QR (se ofrece «Escanear»). */
  qrAcceso?: boolean;
  /** El estudio deja que el instructor cree sus clases. Por defecto, no. */
  creaClases?: boolean;
  /** Lo que a un estudio recién creado le falta por hacer en el panel. Por defecto, nada. */
  alta?: 'bienvenida' | 'pasos';
  /** Los avisos del equipo (la campana de «Hoy»). Por defecto, ninguno. */
  avisos?: Array<{ id: string; title: string; body?: string; readAt?: string | null; studioId?: string }>;
  /** Lo que espera en «Para decidir». Por defecto, nada. */
  decidir?: Array<{ id: string; n: number; texto: string; href: string | null }>;
  /** Las clases sin quien las dé, como las manda `/api/sustituciones`. */
  porCubrir?: unknown[];
  /** El estudio tiene el acceso cerrado por no pagar. */
  bloqueado?: boolean;
  /** Encima de `montar` de `panel-sembrado.ts`, para pasar de una pantalla de Manager a una del panel: sus comodines y su sesión. */
  sobreElPanel?: { studioId: string };
  /** El marco nuevo apagado desde el servidor: las pantallas de Manager de reserva, como las ve un estudio sin él. */
  marcoApagado?: boolean;
}) {
  let porCubrir = opciones.porCubrir ?? [];
  const registro = { sinSembrar: [] as string[], llamadas: [] as string[], rangos: [] as Array<{ desde: string; hasta: string }>, escrituras: [] as Array<{ ruta: string; accion: string; reservaId?: string; slug?: string }>, sedeGuardada: [] as unknown[], avisos: [] as unknown[], sustituciones: [] as unknown[], delEstudio: [] as Array<{ que: string; cuerpo: unknown }> };
  const clases = opciones.clases ?? [clase('c-ahora', -10), clase('c-tarde', 180, { confirmadas: 6, enEspera: 2 }), clase('c-antes', -240, { tipo: 'Mat' })];
  const alumnas = (opciones.alumnas ?? [
    { reservaId: 'r1', nombre: 'Laura M.', estado: 'por-marcar' },
    { reservaId: 'r2', nombre: 'Carmen R.', estado: 'por-marcar' },
    { reservaId: 'r3', nombre: 'Sofía G.', estado: 'no-vino' },
  ]).map((a) => ({ ...a }));

  const studioId = opciones.sobreElPanel?.studioId ?? STUDIO;
  let membresias = [
    membresia('p1', 'Cuota 2 días', 'MENSUAL', 79, { clientes: 12 }), membresia('p2', 'Bono 10 clases', 'BONO', 110.5, { clientes: 1, porSesion: 11.05 }),
    membresia('p3', 'Bono de verano', 'BONO', 60, { activo: false, clases: ['Mat', 'Reformer'], ofertaHasta: '2099-08-31' }), membresia('p4', 'Clase suelta', 'PUNTUAL', 0, { activo: false }),
  ];
  // En un teléfono, sin nada recordado, el marco nuevo se da por encendido antes de que conteste el servidor:
  // para apagarlo hay que dejarlo ya recordado en el navegador.
  if (opciones.marcoApagado) await page.addInitScript((id) => {
    localStorage.setItem(`tentare-interruptores:${id}`, JSON.stringify({ d: { panelNuevo: true, shellNuevo: false }, t: Date.now() }));
  }, studioId);
  // El panel como está para todos: sin ninguna variable puesta.
  if (opciones.sobreElPanel) await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { ...interruptoresDe(studioId, {}), ...(opciones.marcoApagado ? { shellNuevo: false } : {}) }));
  if (!opciones.sobreElPanel) {
    // ⚠️ Comodines PRIMERO: gana la ruta registrada más tarde.
    await page.route('**/rest/v1/**', (r) => json(r, []));
    await page.route('**/api/**', (r) => {
      registro.sinSembrar.push(new URL(r.request().url()).pathname);
      return json(r, { error: 'sin sembrar' }, 404);
    });
    // El panel como está para todos, y el menú del estudio sin nada tocado: «Más» los lee.
    await page.route((u) => u.pathname === '/api/estudio/interruptores', (r) => json(r, { ...interruptoresDe(studioId, {}), ...(opciones.marcoApagado ? { shellNuevo: false } : {}) }));
    await page.route((u) => u.pathname === '/api/layout', (r) => json(r, { orden: [], ocultos: [], menuPosition: 'lateral', home: { orden: [], ocultos: [] } }));
    // Lo que «Hoy» dice del estudio: nadie ha escrito y nada pendiente de aceptar.
    await page.route((u) => u.pathname === '/api/mensajeria/conversaciones', (r) => json(r, { conversaciones: [] }));
    await page.route((u) => u.pathname === '/api/estudio/dpa/estado', (r) => json(r, { pendiente: false }));
    // La Configuración corta: guarda y vuelve a leer lo guardado.
    const estudio = { ...FILA_ESTUDIO };
    let semana = SEMANA;
    let cierres: Array<{ id: string; desde: string; hasta: string; motivo: string | null }> = [];
    const apuntar = (que: string, r: Route) => { const cuerpo = r.request().postDataJSON() as never; registro.delEstudio.push({ que, cuerpo }); return cuerpo; };
    await page.route('**/rest/v1/studios**', (r) => {
      if (r.request().method() === 'PATCH') { Object.assign(estudio, apuntar('studios', r)); return json(r, [{ id: STUDIO }]); }
      return json(r, r.request().headers().accept?.includes('vnd.pgrst.object') ? estudio : [estudio]);
    });
    await page.route('**/rest/v1/salas**', (r) => json(r, [{ id: 'sala-1', nombre: 'Sala Reformer', capacidad: 8 }]));
    await page.route('**/rest/v1/studio_horario**', (r) => {
      if (r.request().method() === 'POST') { semana = apuntar('studio_horario', r); return json(r, semana.map((d) => ({ dia_semana: d.dia_semana })), 201); }
      return json(r, semana);
    });
    await page.route('**/rest/v1/cierres_estudio**', (r) => json(r, cierres));
    await page.route((u) => u.pathname === '/api/cierres', (r) => {
      const c = apuntar(`cierres:${r.request().method()}`, r) as { id: string; desde: string; hasta: string; motivo: string };
      if (r.request().method() === 'DELETE') { cierres = cierres.filter((x) => x.id !== c.id); return json(r, { ok: true }); }
      cierres = [...cierres, { ...c, id: 'ci-1' }];
      return json(r, { ok: true, dias: 2, clasesCanceladas: 3, bonosAmpliados: 1, diasYaProrrogados: 0, incidencias: [] });
    });
    await page.route('**/rest/v1/planes_tarifa**', (r) => {
      if (r.request().method() !== 'PATCH') return json(r, []);
      const { activo } = apuntar('planes_tarifa', r) as { activo: boolean };
      const id = new URL(r.request().url()).searchParams.get('id')?.replace('eq.', '');
      membresias = membresias.map((m) => (m.id === id ? { ...m, activo } : m));
      return json(r, [{ id }]);
    });
  }
  await page.route((u) => u.pathname === '/api/auth/doble-factor', (r) => json(r, { paso: 'ok' }));
  // Si el estudio tiene el acceso cerrado por no pagar: lo mismo que mira el panel.
  await page.route((u) => u.pathname === '/api/billing/status', (r) => {
    registro.llamadas.push('billing');
    return json(r, { bloqueado: opciones.bloqueado ?? false, esPropietaria: opciones.rol === 'PROPIETARIO', estudioId: studioId, plan: 'BASE', activo: !opciones.bloqueado, configurado: true, subscriptionStatus: null });
  });
  await page.route((u) => u.pathname === '/api/gestion/sesion', (r) => {
    registro.llamadas.push('sesion');
    if (opciones.sesion === 'sin-sesion') return json(r, { error: 'No autorizado' }, 401);
    if (opciones.sesion === 'doble-factor') return json(r, { error: 'doble_factor_requerido' }, 403);
    return json(r, {
      rol: opciones.rol, studioId, slug: 'pilates-centro', estudio: 'Pilates Centro', nombre: 'Cloe Martín', capacidades: capacidades(opciones.rol),
      qrAcceso: opciones.qrAcceso ?? false, creaClases: opciones.rol !== 'INSTRUCTOR' || (opciones.creaClases ?? false), alta: opciones.alta ?? null,
    });
  });
  // La campana: leer y marcar como leído, siempre en el ámbito del equipo.
  const avisos = (opciones.avisos ?? []).map((a) => ({
    body: '', readAt: null, studioId, deepLink: null, category: 'reservas', priority: 'normal', eventType: 'prueba',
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
  // Lo de quien lleva el estudio. El dinero, solo a la propietaria: a cualquier otro, 403 como en el servidor.
  await page.route((u) => u.pathname === '/api/gestion/negocio', (r) => {
    const { que } = r.request().postDataJSON() as { que: 'portada' | 'cobros' | 'informes' };
    registro.llamadas.push(`negocio:${que}`);
    return opciones.rol === 'PROPIETARIO' ? json(r, { studioId, ...NEGOCIO[que] }) : json(r, { error: 'No tienes permiso para esto' }, 403);
  });
  await page.route((u) => u.pathname === '/api/gestion/membresias', (r) => (opciones.rol === 'INSTRUCTOR'
    ? json(r, { error: 'No tienes permiso para esto' }, 403) : json(r, { studioId, membresias })));
  await page.route((u) => u.pathname === '/api/estado-estudio', (r) => json(r, { aplica: true, decidir: opciones.decidir ?? [], enMarcha: [] }));
  // Clases fijas por aprobar y clases que se acaban: por defecto, nada. El test que lo mira registra la suya encima.
  await page.route((u) => u.pathname === '/api/plazas-fijas/solicitudes', (r) => json(r, { peticiones: [] }));
  await page.route((u) => u.pathname === '/api/series/renovar', (r) => json(r, { ok: true, series: [] }));
  await page.route((u) => u.pathname === '/api/equipo/tarjetas', (r) => json(r, { items: EQUIPO }));
  await page.route((u) => u.pathname === '/api/equipo/ausencias', (r) => json(r, { items: [] }));
  await page.route((u) => u.pathname === '/api/sustituciones', (r) => {
    if (r.request().method() === 'PATCH') { registro.sustituciones.push(r.request().postDataJSON()); porCubrir = []; return json(r, { ok: true }); }
    return json(r, { sustituciones: porCubrir });
  });
  // getUser solo se pide para distinguir «sin equipo» de «sin sesión».
  await page.route('**/auth/v1/user**', (r) => json(r, { error: 'invalid' }, 401));

  const leerLista = () => ({ clase: { ...clases[0] }, alumnas, ...(opciones.proximas ? { proximas: opciones.proximas } : {}) });
  const escribir = async (r: Route, ruta: string) => {
    const b = r.request().postDataJSON() as { accion: string; reservaId?: string; sesionId: string; slug?: string };
    if (b.accion === 'leer') { registro.llamadas.push(`leer:${ruta}`); return json(r, leerLista()); }
    // Recepción lo pregunta en Llegadas. El test que lo mira registra la suya encima.
    if (b.accion === 'por-aprobar') return json(r, { porAprobar: [] });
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
  await page.route('**/rest/v1/rpc/mis_estudios**', (r) => json(r, opciones.sedes ?? [{ id: studioId, nombre: 'Pilates Centro', rol: opciones.rol }]));
  await page.route('**/rest/v1/sesion_activa**', (r) => { registro.sedeGuardada.push(r.request().postDataJSON()); return json(r, [], 201); });

  // Login y segundo paso son del panel: aquí solo importa que Manager mande allí con la vuelta bien puesta.
  for (const puerta of ['/login', '/verificar-acceso']) {
    await page.route((u) => u.pathname === puerta, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<p>${puerta}</p>` }));
  }
  if (opciones.sobreElPanel) return { registro, alumnas, clases };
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

/** Cuánto se sale algo de lado, en píxeles. El marco recorta (`.panel-app[data-shell-nuevo] { overflow-x: clip }`, globals.css):
 *  medir solo la página da siempre 0 aunque haya una tarjeta cortada, así que se mide el marco, y la hoja abierta. */
const sobraDeLado = (page: Page) => page.evaluate(() => Math.max(
  ...[document.documentElement, ...document.querySelectorAll('.panel-app, dialog[open], dialog[open] :is(.gm-formulario, .gm-formulario-hoja, .gm-anadir-hoja)')].map((e) => e.scrollWidth - e.clientWidth)));

export const cabeDeLado = (page: Page, donde: string) => expect.poll(() => sobraDeLado(page), { message: donde }).toBeLessThanOrEqual(0);

/**
 * Retrata una pantalla cuando ya está: sin esqueletos y con las animaciones de entrada acabadas. Sin esto salía en blanco
 * (se capturaba durante el fundido), y una captura en blanco no prueba nada: pesa ~2,5 KB y aquí es un fallo.
 */
export async function retratar(page: Page, ruta: string) {
  await expect(page.locator('.animate-pulse, .gm-cargando, .gm-esqueleto')).toHaveCount(0, { timeout: 30_000 }).catch(() => {});
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations()
      .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
      .map((a) => a.finished.catch(() => null))),
    new Promise((seguir) => setTimeout(seguir, 5_000)),
  ]));
  const png = await page.screenshot({ path: ruta, fullPage: true, animations: 'disabled' });
  expect.soft(png.length, `${ruta} salió en blanco`).toBeGreaterThan(8_000);
}

/** Ensancha y luego estrecha: lo que se midió en ancho tiene que volver a caber (girar el móvil). */
export async function sinDesbordar(page: Page, donde: string, enCada?: (ancho: number) => Promise<unknown>) {
  for (const ancho of [768, 390, 320]) {
    await page.setViewportSize({ width: ancho, height: ancho === 768 ? 1024 : 844 });
    await cabeDeLado(page, `${donde} a ${ancho}`);
    await enCada?.(ancho);
  }
  await page.setViewportSize({ width: 390, height: 844 });
}

/**
 * Los enlaces de la pantalla que no deberían estar: los que esta persona no puede abrir. Los de Manager y los de una dirección que
 * en el móvil es de Manager valen para todos, salvo los de quien lleva el estudio. `/configuracion` a secas también: ahí están la
 * cuenta y lo legal de cada uno, y lo del estudio solo se pinta a quien puede (manager-configuracion.spec.ts).
 */
export async function enlacesQueSobran(page: Page, rol: Rol): Promise<string[]> {
  const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!).filter((h) => h.startsWith('/')));
  return [...new Set(hrefs)].filter((h) => {
    const { pathname, searchParams } = new URL(h, 'https://admin.tentare.app');
    if (/^\/(manager|soporte|privacidad|terminos|ayuda)(\/|$)/.test(pathname)) return false;
    const enMovil = pantallaEnMovil(pathname, searchParams);
    const deTodos = enMovil?.tipo === 'pintar' && !/\/(cobros|informes|equipo|membresias)$/.test(enMovil.ruta);
    return !deTodos && !puedeVer(rol, pathname);
  });
}

export const filaAlumna = (page: Page, nombre: string) => page.getByTestId('alumna-en-lista').filter({ hasText: nombre });
