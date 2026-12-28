// El botón «Ver mi plan» de los correos a estudios. La sesión del panel vive en admin.tentare.app y el login no
// conserva la pantalla de la que se venía, así que el enlace entra por /login diciendo que va al plan. El destino es
// UNO y fijo: no se admite ningún otro (sin redirección abierta). Con sesión iniciada, /login salta solo.
// Ruta relativa: lo carga el envío del correo, que se prueba con `node --test`.
import { origenDeAcceso } from './admin-host.ts';

/** Configuración → Plan. Va dentro del panel: pide el segundo paso si toca y, con el panel cerrado, lleva a reactivar. */
export const DESTINO_PLAN = '/configuracion?tab=plan';

export const esDestinoPlan = (destino: string | null | undefined): boolean => destino === DESTINO_PLAN;

export const enlaceAlPlan = (appUrl: string): string =>
  `${origenDeAcceso(appUrl)}/login?destino=${encodeURIComponent(DESTINO_PLAN)}`;

/** A dónde va quien acaba de entrar y venía al plan; `null` = lo de siempre (cuenta nueva o de otro producto). */
export const irAlPlan = (veniaAlPlan: boolean, tipo: string | null | undefined): string | null =>
  veniaAlPlan && (!tipo || tipo === 'entra') ? DESTINO_PLAN : null;

const CLAVE = 'tentare:plan-vuelta-oauth';
const CADUCA_MS = 15 * 60_000;
type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Google y Apple devuelven a `/login` a secas: antes de irse se apunta que se iba al plan. */
export function guardarVueltaAlPlan(veniaAlPlan: boolean, ahora = Date.now(), donde?: Almacen): void {
  try {
    const pestana = donde ?? window.sessionStorage;
    if (veniaAlPlan) pestana.setItem(CLAVE, String(ahora));
    else pestana.removeItem(CLAVE);
  } catch { /* sin almacenamiento */ }
}

/** Al volver. De un solo uso y de la misma pestaña. */
export function recogerVueltaAlPlan(ahora = Date.now(), donde?: Almacen): boolean {
  try {
    const pestana = donde ?? window.sessionStorage;
    const guardado = Number(pestana.getItem(CLAVE) ?? NaN);
    pestana.removeItem(CLAVE);
    return ahora - guardado <= CADUCA_MS;
  } catch {
    return false;
  }
}
