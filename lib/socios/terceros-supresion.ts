// ─────────────────────────────────────────────────────────────────────────────
// Terceros de una supresión: lo que no cabe en la transacción de
// `anonimizar_socio` (cliente de Stripe en la cuenta del estudio, cuenta de
// acceso en auth.users). Se hace DESPUÉS, con reintentos, y lo que falla se
// guarda en `supresiones.terceros_pendientes` y se le dice al panel.
//
// Puro, sin I/O (el reloj y la espera se inyectan para poder testearlo).
// ─────────────────────────────────────────────────────────────────────────────

// `foto_avatar`: una foto que no se ha podido borrar del almacenamiento (equipo y clientas).
export type TerceroSupresion = 'stripe_customer' | 'cuenta_acceso' | 'foto_avatar' | 'constancia_envios';

export interface TerceroPendiente {
  tercero: TerceroSupresion;
  /** Id en el tercero (cus_… / uuid / URL de la foto). Hace falta para reintentar. */
  ref: string;
  /** Cuenta conectada del estudio, solo para Stripe. */
  cuenta?: string | null;
  motivo: string;
  en: string;
}

export interface OpcionesReintento {
  intentos?: number;
  esperaBaseMs?: number;
  dormir?: (ms: number) => Promise<void>;
}

const dormirReal = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/**
 * Ejecuta `fn` hasta `intentos` veces con espera creciente (base, 3×base…).
 * Devuelve el último error si ninguno sale bien; nunca lanza.
 */
export async function conReintentos(
  fn: () => Promise<void>,
  { intentos = 3, esperaBaseMs = 300, dormir = dormirReal }: OpcionesReintento = {},
): Promise<{ ok: true; intentos: number } | { ok: false; intentos: number; error: string }> {
  let ultimo = 'error desconocido';
  for (let i = 1; i <= intentos; i++) {
    try {
      await fn();
      return { ok: true, intentos: i };
    } catch (e) {
      ultimo = mensajeDe(e);
      if (i < intentos) await dormir(esperaBaseMs * 3 ** (i - 1));
    }
  }
  return { ok: false, intentos, error: ultimo };
}

export function mensajeDe(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'object' && e !== null && typeof (e as { message?: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  return String(e);
}

/** Stripe: borrar un cliente que ya no existe es el resultado que queremos. */
export function stripeYaNoExiste(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const err = e as { code?: unknown; statusCode?: unknown; raw?: { code?: unknown } };
  return err.code === 'resource_missing' || err.raw?.code === 'resource_missing' || err.statusCode === 404;
}

/** gotrue: `deleteUser` de una cuenta que ya no existe, ídem. */
export function cuentaYaNoExiste(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const err = e as { status?: unknown; code?: unknown; message?: unknown };
  if (err.code === 'user_not_found' || err.status === 404) return true;
  return typeof err.message === 'string' && /user not found/i.test(err.message);
}

const AVISO_INDETERMINADA = 'Los datos del cliente se han borrado del estudio, pero no se puede comprobar que '
  + 'no queden compras suyas en Stripe. No cuenta como supresión verificada.';

/** `sin-verificar:…`: no es algo que falte por borrar, es algo que no se puede mirar. */
const noVerificable = (p: { ref?: string }) => !!p.ref?.startsWith('sin-verificar:');

/**
 * Que no quede nada CONOCIDO no es lo mismo que estar verificada. `VERIFICADA` cubre lo vinculado a su ficha y a su
 * correo; nunca dice que Stripe se haya revisado entero (una compra con otro correo no se puede detectar).
 */
export function estadoSupresion(
  pendientes: readonly { ref?: string }[], anotado: boolean,
): 'PENDIENTE' | 'INDETERMINADA' | 'VERIFICADA' {
  if (pendientes.some((p) => !noVerificable(p))) return 'PENDIENTE';
  return pendientes.length > 0 || !anotado ? 'INDETERMINADA' : 'VERIFICADA';
}

/** Motivos que repetir no arregla: ese cliente de Stripe no se borra solo, lo mira una persona. */
export const MOTIVO_NO_CONSTA_SUYO = 'No consta que este cliente de Stripe sea suyo: revísalo a mano';
export const MOTIVO_EN_OTRA_FICHA = 'El cliente de Stripe figura también en otra ficha';
export const MOTIVO_SIN_CUENTA = 'El estudio no tiene cuenta de Stripe conectada';
export const MOTIVO_SIN_CONFIRMAR = 'Stripe no ha podido confirmar que el cliente esté borrado';
export const MOTIVO_COMPRA_SIN_PAGO = 'Hay una compra suya sin identificador de pago: revísala en Stripe';
/** Ninguna cuenta del estudio conoce esos pagos: repetir no los va a encontrar. Un fallo de Stripe NO es esto. */
export const motivoPagosSinCuenta = (n: number) => `${n} de sus pagos no están en ninguna cuenta de Stripe del estudio`;
export const ES_MOTIVO_PAGOS_SIN_CUENTA = /^\d+ de sus pagos no están en ninguna cuenta de Stripe del estudio$/;

/**
 * Quita las compras anotadas cuyo pago está cancelado o caducado SIN cobro: no hay nada que revisar. `sinCobro` solo
 * dice `true` si Stripe lo confirma; ante duda o error se queda.
 */
export async function quitarSinCobro<T extends { ref?: string }>(
  pendientes: readonly T[], sinCobro: (ref: string) => Promise<boolean>,
): Promise<T[]> {
  const quedan: T[] = [];
  for (const p of pendientes) {
    const ref = p.ref?.match(/^(?:compra|sin-verificar):((?:pi|cs)_\w+)$/)?.[1];
    if (!ref || !await sinCobro(ref).catch(() => false)) quedan.push(p);
  }
  return quedan;
}

/** Texto para el panel. Sin ids: a la propietaria le basta con saber QUÉ falta. */
export function avisoPendientes(
  pendientes: readonly (Pick<TerceroPendiente, 'tercero'> & { ref?: string })[],
): string | null {
  if (pendientes.length === 0) return null;
  if (pendientes.every(noVerificable)) return AVISO_INDETERMINADA;
  // Una compra por revisar no es una ficha de cliente sin borrar: no se dice lo que no es.
  const porBorrar = pendientes.filter(p => p.tercero !== 'stripe_customer' || (!noVerificable(p) && !p.ref?.startsWith('compra:') && p.ref !== ''));
  if (porBorrar.length === 0) {
    return 'Los datos del cliente se han borrado del estudio, pero quedan compras suyas por revisar en Stripe. '
      + 'No cuenta como supresión verificada.';
  }
  const partes = new Set(porBorrar.map(p =>
    p.tercero === 'stripe_customer' ? 'su ficha de cliente en Stripe' : p.tercero === 'foto_avatar' ? 'su foto'
      : p.tercero === 'constancia_envios' ? 'el registro de sus envíos' : 'su cuenta de acceso'));
  return `Los datos del cliente se han borrado del estudio, pero ${[...partes].join(' y ')} `
    + 'no se ha podido borrar todavía. Queda registrado para completarlo; si persiste, escríbenos a soporte.';
}
