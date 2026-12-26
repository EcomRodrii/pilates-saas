// La app «Tentare Manager» de iOS: la misma carcasa que «Tentare», abriendo `/manager`.
//
// La web la reconoce por el User-Agent que añade la carcasa (capacitor.config.ts), igual en el
// servidor (proxy.ts) y en el navegador.
//
// ⚠️ Apple no deja vender dentro de la app lo que Tentare cobra al estudio (suscripción,
// complementos, packs), ni invitar a comprarlo fuera. Por eso aquí: las pantallas de compra no se
// abren, sus rutas de escritura contestan 403 y los enlaces a ellas no se pintan. En la web no
// cambia nada. Dentro de la app tampoco hay alta ni se manda al navegador a hacerla: la portada
// solo ofrece entrar, y `/crear-estudio` va al login.
//
// El panel no se abre dentro de la app (Marcos, 26-dic-2026): es la aplicación de antes. Se llegue como se llegue
// (el login, un aviso, un enlace), acaba en Manager. En el navegador, el panel sigue siendo el de siempre.

import { esRutaDelPanel } from '../auth/admin-host.ts';
import { INICIO_MANAGER } from '../gestion/rutas.ts';

export const BUNDLE_MANAGER = 'app.tentare.manager';
export const MARCA_UA_MANAGER = 'TentareManager';
export const URL_ARRANQUE_MANAGER = 'https://admin.tentare.app/manager';
export const RUTA_NO_EN_LA_APP = '/en-la-app';

export function esAppManager(userAgent: string | null | undefined): boolean {
  return !!userAgent && userAgent.includes(MARCA_UA_MANAGER);
}

const bajo = (ruta: string, prefijo: string) => ruta === prefijo || ruta.startsWith(`${prefijo}/`);

/** Donde el estudio elige o cambia su plan de Tentare. */
const PANTALLAS_DE_COMPRA = ['/suscripcion', '/precios'] as const;
/** Un aviso que lleva ahí («elige un plan»): dentro de la app ni se manda ni se enseña. */
export const llevaAComprar = (ruta: string | null | undefined): boolean =>
  !!ruta && PANTALLAS_DE_COMPRA.some((p) => bajo(ruta.split(/[?#]/)[0], p));

/**
 * Dentro de la app, ¿la pantalla es oscura por detrás de la hora y la batería? `null`: la barra es cosa de
 * `ShellManager` (cambia con el kiosco y con el estudio cerrado) y nadie más la toca.
 */
export const fondoOscuroEnManager = (ruta: string): boolean | null =>
  ruta === '/manager' || ruta === '/login' ? true : bajo(ruta, '/manager') ? null : false;

const APIS_DE_COMPRA = [
  '/api/billing/checkout', '/api/billing/addons', '/api/billing/cambiar-plan', '/api/billing/cambio-periodo',
  '/api/billing/intervalo', '/api/billing/portal', '/api/billing/vista-previa', '/api/asistente/packs',
] as const;

export type DecisionManager =
  | { tipo: 'prohibido' }
  | { tipo: 'ir'; ruta: string }
  | null;

/** Qué hace el servidor con una petición que llega desde la app Manager. `null` = nada especial. */
export function decisionEnAppManager(ruta: string, metodo: string): DecisionManager {
  if (APIS_DE_COMPRA.some((p) => bajo(ruta, p))) {
    return metodo === 'GET' || metodo === 'HEAD' ? null : { tipo: 'prohibido' };
  }
  if (llevaAComprar(ruta) || /^\/studio\/[^/]+\/access_account(\/|$)/.test(ruta)) {
    return { tipo: 'ir', ruta: RUTA_NO_EN_LA_APP };
  }
  // `/app` es la entrada de la app de las alumnas: aquí llega el «Reintentar» de «Sin conexión».
  if (ruta === '/' || ruta === '/app') return { tipo: 'ir', ruta: '/manager' };
  if (bajo(ruta, '/crear-estudio')) return { tipo: 'ir', ruta: '/login' };
  if (esRutaDelPanel(ruta) || bajo(ruta, '/network')) return { tipo: 'ir', ruta: INICIO_MANAGER };
  return null;
}
