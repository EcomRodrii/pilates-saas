// La pantalla a la que llega un estudio al que se le ha acabado el plazo:
// /studio/<id>/access_account/reactivate (26-nov-2026). Aquí solo la dirección y
// la decisión de qué hacer al llegar; pura, para poder probarla.
import type { Plan } from './entitlements.ts';

export const rutaReactivar = (estudioId: string) => `/studio/${encodeURIComponent(estudioId)}/access_account/reactivate`;

/** Donde está todo lo que esta pantalla no hace: elegir plan, pago anual, Cadena, descargar datos. */
export const RUTA_TODOS_LOS_PLANES = '/suscripcion#tu-plan';

/** Lo que hace falta del estado de la suscripción (/api/billing/status). */
export interface EstadoParaReactivar {
  estudioId?: string;
  esPropietaria: boolean;
  bloqueado: boolean;
  /** El servidor no ha podido saber si está cerrado (Stripe o la base sin contestar). */
  sinDecidir?: boolean;
  plan: string;
  subscriptionStatus?: string | null;
  gratis?: unknown;
  opcionesDePlan?: { soloCadena: boolean } | null;
}

export type DecisionReactivar =
  | { accion: 'pagar'; plan: Extract<Plan, 'BASE' | 'ESTUDIO'> }
  | { accion: 'ir'; a: string };

/**
 * A dónde va quien abre un estudio con el acceso cerrado, desde el panel o desde Tentare Manager; `null` si no lo está.
 * La propietaria, a reactivar; el resto del equipo (y un servidor sin `estudioId`), a /suscripcion.
 */
export function destinoSiBloqueado(estado: Pick<EstadoParaReactivar, 'bloqueado' | 'esPropietaria' | 'estudioId'> | null): string | null {
  if (!estado?.bloqueado) return null;
  return estado.esPropietaria && estado.estudioId ? rutaReactivar(estado.estudioId) : '/suscripcion';
}

/**
 * `estudioDeLaUrl` solo sirve para corregir la dirección: los datos y el cobro
 * salen siempre del estudio de la SESIÓN, nunca del que diga la URL.
 */
export function decidirReactivacion(estado: EstadoParaReactivar | null, estudioDeLaUrl: string | null): DecisionReactivar {
  // Sin estado (red caída, sesión sin verificar) manda el panel, que ya sabe qué hacer.
  if (!estado) return { accion: 'ir', a: '/dashboard' };
  if (!estado.bloqueado) return { accion: 'ir', a: '/dashboard' };
  if (!estado.esPropietaria || !estado.estudioId) return { accion: 'ir', a: RUTA_TODOS_LOS_PLANES };
  if (estudioDeLaUrl !== null && estudioDeLaUrl !== estado.estudioId) return { accion: 'ir', a: rutaReactivar(estado.estudioId) };
  // Impago definitivo: la suscripción sigue ahí y contratar otra daría «ya tienes una». Se recupera
  // pagando la factura, desde «Ver mis facturas» en /suscripcion.
  if (estado.subscriptionStatus === 'unpaid') return { accion: 'ir', a: '/suscripcion' };
  // Una sede secundaria solo puede contratar Cadena, y Cadena avisa antes de lo que cancela.
  if (estado.opcionesDePlan?.soloCadena) return { accion: 'ir', a: RUTA_TODOS_LOS_PLANES };
  // Quien viene del plan gratis pasa a Founding Studio de pago (fundador, 15-oct-2026).
  const plan = estado.gratis ? 'BASE' : estado.plan;
  if (plan !== 'BASE' && plan !== 'ESTUDIO') return { accion: 'ir', a: RUTA_TODOS_LOS_PLANES };
  return { accion: 'pagar', plan };
}

/**
 * Cómo se titula /suscripcion con un impago definitivo; `null` si no lo hay. Sin esto, a quien ya pagaba y le falló
 * el cobro se le decía «Tu prueba ha terminado».
 */
export function textosImpago(
  estado: (Pick<EstadoParaReactivar, 'subscriptionStatus' | 'esPropietaria'> & { gestionCobro?: string | null }) | null,
): { titulo: string; frase: string } | null {
  if (estado?.subscriptionStatus !== 'unpaid') return null;
  const quien = estado.gestionCobro === 'de-otra'
    ? 'El cobro del plan Cadena lo resuelve quien contrató la cadena.'
    : estado.esPropietaria
      ? 'Paga la factura pendiente desde «Ver mis facturas».'
      : 'El cobro pendiente lo resuelve el propietario.';
  return { titulo: 'Tienes un cobro pendiente', frase: `Tus datos están intactos: no se ha borrado nada. ${quien}` };
}
