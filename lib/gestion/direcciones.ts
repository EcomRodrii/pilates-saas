// En el móvil, el panel ES Tentare Manager, en sus mismas direcciones (Marcos, 26-dic-2026): `/dashboard`, `/calendario` o
// `/clientas/<id>` pintan ahí las pantallas de `app/manager`, y en el ordenador las de siempre. Lo decide `proxy.ts` con
// una reescritura, no con una redirección: la barra del navegador no cambia, un enlace vale en los dos sitios y no llega a
// verse ni un instante el panel de escritorio.
//
// Lo que Manager no tiene (la configuración, la caja, una pestaña concreta de una ficha: `?pestana=`, `?tab=`) lo sirve el
// panel dentro del mismo marco del móvil (`components/manager/BarraDelEquipo.tsx`). Por eso una consulta que Manager no sabe
// atender NO se reescribe: perdería lo que pedía quien enlazó.
//
// Puro y sin `@/` (direcciones.test.ts): lo usan el proxy, el navegador y los tests.

import { MARCA_UA_MANAGER } from './rutas.ts';

/** Un teléfono. Ni la tableta ni el ordenador (tampoco con «Solicitar sitio web para ordenador»), que tienen el panel ancho. */
const UA_TELEFONO = /iPhone|iPod|Android.+Mobile/;

/** ¿Es un teléfono, o la app de iOS de Manager (también en un iPad)? */
export const esMovilDelEquipo = (userAgent: string | null | undefined): boolean =>
  !!userAgent && (UA_TELEFONO.test(userAgent) || userAgent.includes(MARCA_UA_MANAGER));

/** Lo mismo, preguntado desde el navegador. */
export const enTelefono = (): boolean => typeof navigator !== 'undefined' && esMovilDelEquipo(navigator.userAgent);

/**
 * El panel de demostración pinta un estudio de mentira interceptando las peticiones del panel: en el móvil sigue en el panel.
 * Lo dicen la dirección con la que se abre cada paso y, en lo que Next pide después, una cabecera (`lib/demo/panel`).
 */
export const CONSULTA_DEMO = 'demo';
export const CABECERA_DEMO = 'x-tentare-demo';
export const conDemo = (ruta: string): string => {
  const [direccion, ancla] = ruta.split('#');
  return `${direccion}${direccion.includes('?') ? '&' : '?'}${CONSULTA_DEMO}=1${ancla === undefined ? '' : `#${ancla}`}`;
};

/**
 * El estudio que estrena las pantallas del panel en el teléfono (piloto, `lib/pilotos.ts`): el navegador lo apunta aquí y el
 * proxy deja pasar el panel en las que ya están hechas, en vez de pintar la corta de Manager. No da permiso a nada: solo elige
 * qué pantalla se pinta. Con el kiosco puesto no se apunta nunca (`panel-completo.ts`).
 */
export const COOKIE_PANEL_COMPLETO = 'tentare_panel_movil';
const YA_COMPLETAS = new Set(['/dashboard', '/calendario', '/citas', '/clientas', '/cobros', '/equipo', '/productos', '/informes', '/configuracion']);
/** Lo de este aparato y la cuenta (avisos, bloqueo, kiosco, sesión, borrarla) solo lo tiene Manager: la Configuración del panel lleva ahí. */
export const CONFIGURACION_DEL_TELEFONO = '/configuracion?telefono=1';
const esLaDelTelefono = (pathname: string, consulta: URLSearchParams): boolean => pathname === '/configuracion' && consulta.has('telefono');
/** ¿En el teléfono del piloto esta dirección es la del panel? Las que ya tienen su forma nueva y las fichas. */
export const esPantallaCompleta = (pathname: string): boolean => YA_COMPLETAS.has(pathname) || fichaDe(pathname) !== null;

/** Cada pantalla de Manager que es una del panel, y los parámetros del panel que sabe atender. */
const PARES: ReadonlyArray<{ panel: string; manager: string; atiende: readonly string[] | 'todo' }> = [
  // El Inicio de antes no se abre en el móvil con nada: lo que pedía cada enlace (`#decidir-…`) lo lleva «Hoy» a su sitio.
  { panel: '/dashboard', manager: '/manager/hoy', atiende: 'todo' },
  { panel: '/calendario', manager: '/manager/agenda', atiende: ['nueva', 'fecha'] },
  { panel: '/calendario/pase', manager: '/manager/escanear', atiende: 'todo' },
  { panel: '/clientas', manager: '/manager/clientes', atiende: ['nuevo', 'nombre'] },
  { panel: '/cobros', manager: '/manager/cobros', atiende: [] },
  { panel: '/equipo', manager: '/manager/equipo', atiende: [] },
  { panel: '/informes', manager: '/manager/informes', atiende: [] },
  { panel: '/productos', manager: '/manager/membresias', atiende: [] },
  // La Configuración corta. Una sección concreta (`?tab=`), la del panel; con un ancla, que el servidor no ve, la lleva ella.
  { panel: '/configuracion', manager: '/manager/ajustes', atiende: ['telefono'] },
];

/** Lo que hay bajo `/clientas/` y no es una ficha. */
const NO_SON_FICHAS = new Set(['importar', 'respuestas']);
/** Una clase concreta. El panel la abre con `/calendario?sesion=<id>`: en el ordenador se va ahí. */
const CLASE = '/calendario/clase/';

const fichaDe = (pathname: string): string | null => {
  const id = /^\/clientas\/([\w-]+)$/.exec(pathname)?.[1];
  return id && !NO_SON_FICHAS.has(id) ? id : null;
};

const ID = /^[\w-]+$/;
/** Lo que añaden un correo, un anuncio o el propio Next: no pide nada a la pantalla. */
const DE_PASO = /^(utm_|_|gclid$|fbclid$)/;

const pedido = (consulta: URLSearchParams): string[] => [...new Set(consulta.keys())].filter((k) => !DE_PASO.test(k));

export type EnMovil = { tipo: 'pintar'; ruta: string } | { tipo: 'ir'; ruta: string } | null;

/**
 * En el móvil, qué se hace con una dirección del panel: pintar ahí una pantalla de Manager, ir a otra dirección (la de una
 * clase, o la buena de una de `/manager/…`) o nada (`null`): el panel, con el marco del móvil.
 */
export function pantallaEnMovil(pathname: string, consulta: URLSearchParams, completo = false): EnMovil {
  if (consulta.has(CONSULTA_DEMO)) return null;
  if (completo && esPantallaCompleta(pathname) && !esLaDelTelefono(pathname, consulta)) return null;
  // Una clase, ahí, es su ficha dentro del calendario del panel, como en el ordenador.
  const clase = completo ? claseEnOrdenador(pathname) : null;
  if (clase) return { tipo: 'ir', ruta: clase };
  if (pathname.startsWith('/manager/')) {
    const direccion = direccionDe(pathname);
    return direccion === pathname ? null : { tipo: 'ir', ruta: direccion };
  }
  if (pathname.startsWith(CLASE)) {
    const id = pathname.slice(CLASE.length);
    return ID.test(id) ? { tipo: 'pintar', ruta: `/manager/clase/${id}` } : null;
  }
  const pide = pedido(consulta);
  if (pathname === '/calendario') {
    const sesion = consulta.get('sesion');
    if (sesion && ID.test(sesion) && pide.every((k) => k === 'sesion' || k === 'fecha')) return { tipo: 'ir', ruta: CLASE + sesion };
  }
  const par = PARES.find((p) => p.panel === pathname);
  if (par) return par.atiende === 'todo' || pide.every((k) => par.atiende.includes(k)) ? { tipo: 'pintar', ruta: par.manager } : null;
  const ficha = fichaDe(pathname);
  return ficha && pide.length === 0 ? { tipo: 'pintar', ruta: `/manager/clientes/${ficha}` } : null;
}

/** En el ordenador no hay página para la dirección de una clase: su calendario, con ella abierta. */
export function claseEnOrdenador(pathname: string): string | null {
  const id = pathname.startsWith(CLASE) ? pathname.slice(CLASE.length) : '';
  return ID.test(id) ? `/calendario?sesion=${id}` : null;
}

/** La dirección del panel de una pantalla de Manager. Las que solo existen en Manager (el menú, fichar…) se quedan como están. */
export function direccionDe(rutaManager: string): string {
  const par = PARES.find((p) => p.manager === rutaManager);
  if (par) return par.panel;
  const [, pantalla, id] = /^\/manager\/(clase|clientes)\/([\w-]+)$/.exec(rutaManager) ?? [];
  if (!id) return rutaManager;
  return pantalla === 'clase' ? CLASE + id : `/clientas/${id}`;
}
