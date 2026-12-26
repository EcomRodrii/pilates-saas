const HOSTS_PUBLICOS_TENTARE = new Set(['tentare.app', 'www.tentare.app', 'app.tentare.app']);

// Rutas servidas por `app/(dashboard)`. La ruta /network también sirve páginas
// públicas, por eso solo se fija aquí el árbol privado que pertenece al panel.
const PREFIJOS_PANEL = [
  '/actualizaciones', '/apps', '/asistente', '/automatizaciones', '/bienvenido-apertura',
  '/calendario', '/centro-de-control', '/chat', '/cierre', '/citas', '/clientas', '/cobros',
  '/comunidad', '/configuracion', '/contenido', '/dashboard', '/equipo', '/explorar-funciones',
  '/facturas', '/festivos', '/informes', '/libreta', '/marketing', '/mensajeria', '/mi-perfil',
  '/migracion', '/notificaciones', '/ondemand', '/pagos', '/pos', '/primeros-pasos',
  '/productos', '/puesta-en-marcha', '/rendimiento', '/socios', '/sustituciones', '/transacciones', '/verifactu', '/interno',
] as const;

const RUTAS_DE_ACCESO = ['/login', '/crear-estudio', '/clave-nueva', '/verificar-acceso', '/invitacion'] as const;

function coincidePrefijo(pathname: string, prefijo: string): boolean {
  return pathname === prefijo || pathname.startsWith(`${prefijo}/`);
}

/** ¿Es una pantalla del panel (`app/(dashboard)` y `/interno`)? Ni la entrada ni Tentare Manager lo son. */
export const esRutaDelPanel = (pathname: string): boolean => PREFIJOS_PANEL.some(p => coincidePrefijo(pathname, p));

/** El origen con el que un correo enlaza las pantallas de acceso: en producción, el del panel;
 *  en local y en las previews, el que venga. */
export function origenDeAcceso(appUrl: string): string {
  try {
    if (HOSTS_PUBLICOS_TENTARE.has(new URL(appUrl).hostname)) return 'https://admin.tentare.app';
  } catch { /* sin una URL válida se deja como viene */ }
  return appUrl.replace(/\/$/, '');
}

/** El panel y sus pantallas de acceso siempre viven en admin.tentare.app. */
export function debeRedirigirPanelAAdmin(hostname: string, pathname: string): boolean {
  const host = hostname.toLowerCase().replace(/:\d+$/, '');
  if (!HOSTS_PUBLICOS_TENTARE.has(host)) return false;
  if (pathname.startsWith('/network/')) {
    return !pathname.startsWith('/network/instructoras') && !pathname.startsWith('/network/oportunidades');
  }
  // Tentare Manager (la app del equipo) vive con el panel: la misma sesión y el mismo segundo
  // paso (/login, /verificar-acceso). Su portada pública, `/manager` a secas, se queda donde está.
  if (pathname.startsWith('/manager/')) return true;
  return esRutaDelPanel(pathname)
    || RUTAS_DE_ACCESO.some(p => coincidePrefijo(pathname, p));
}

/**
 * La raíz del host admin (sin ruta del panel ni de acceso) lleva a la web pública. La sesión vive solo en `localStorage`,
 * así que el proxy no puede saber si hay sesión: quien quiera entrar al panel pulsa «Entrar» en la web.
 */
export function raizAdminVaALaWeb(hostname: string, pathname: string): boolean {
  return hostname.toLowerCase().replace(/:\d+$/, '') === 'admin.tentare.app' && pathname === '/';
}
