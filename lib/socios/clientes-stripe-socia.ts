import {
  ES_MOTIVO_PAGOS_SIN_CUENTA, MOTIVO_COMPRA_SIN_PAGO, MOTIVO_EN_OTRA_FICHA, MOTIVO_NO_CONSTA_SUYO, MOTIVO_SIN_CONFIRMAR,
  MOTIVO_SIN_CUENTA, motivoPagosSinCuenta,
} from './terceros-supresion.ts';
// Qué clientes de Stripe tiene UNA socia (art. 17). El Checkout crea uno por compra y la ficha solo guarda el último.
// Solo se sacan de registros del propio estudio (su ficha y los pagos de SUS recibos), nunca buscando por correo:
// así no se borra el cliente de otra persona ni de otro estudio. Los recibos se conservan (obligación fiscal), de
// modo que un reintento puede volver a calcularlos aunque la ficha ya esté anonimizada.
import { stripeYaNoExiste, type TerceroPendiente } from './terceros-supresion.ts';

export interface DepsClientesStripe {
  /** Una por sitio donde queda un PaymentIntent suyo (estudio + socia). Cada una pagina y lanza si no puede leer. */
  paginasDePagos: ((desde: number, hasta: number) => Promise<string[]>)[];
  /** Cliente de ese pago en esa cuenta conectada (null = pago sin cliente). Lanza el error de Stripe. */
  clienteDelPago(paymentIntentId: string, cuenta: string): Promise<string | null>;
}

export const PAGINA_PAGOS = 500;

export interface ClienteStripe { ref: string; cuenta: string | null }

export async function clientesDeSusPagos(
  deps: DepsClientesStripe, cuentas: string[], tamPagina = PAGINA_PAGOS,
): Promise<{ clientes: ClienteStripe[]; sinComprobar: string | null }> {
  const pagos = new Set<string>();
  try {
    for (const leer of deps.paginasDePagos) {
      for (let desde = 0; ; desde += tamPagina) {
        const pagina = await leer(desde, desde + tamPagina - 1);
        for (const p of pagina) if (p) pagos.add(p);
        if (pagina.length < tamPagina) break;
      }
    }
  } catch {
    return { clientes: [], sinComprobar: 'No se han podido leer sus pagos para buscar sus clientes de Stripe' };
  }

  const clientes = new Map<string, ClienteStripe>();
  let fallidos = 0;
  let sinCuenta = 0;
  for (const pago of pagos) {
    let resuelto = false;
    let fallo = false;
    for (const cuenta of cuentas) {
      try {
        const ref = await deps.clienteDelPago(pago, cuenta);
        if (ref) clientes.set(ref, { ref, cuenta });
        resuelto = true;
        break;
      } catch (e) {
        if (!stripeYaNoExiste(e)) { fallo = true; break; }   // fallo de verdad: no se prueba otra cuenta
      }
    }
    if (!resuelto) { if (fallo) fallidos++; else sinCuenta++; }
  }
  return {
    clientes: [...clientes.values()],
    // El fallo manda: mientras quede algo por reintentar no se anuncia como definitivo.
    sinComprobar: fallidos ? `Stripe no ha dejado comprobar ${fallidos + sinCuenta} de sus pagos`
      : sinCuenta ? motivoPagosSinCuenta(sinCuenta) : null,
  };
}

const clave = (p: TerceroPendiente) => `${p.tercero}:${p.ref}`;

/** Lo ya anotado más lo que hay ahora, sin repetir. Se guarda ANTES de borrar nada, por si se corta a medias. */
export function unirPendientes(previos: readonly TerceroPendiente[], nuevos: readonly TerceroPendiente[]): TerceroPendiente[] {
  const todos = new Map<string, TerceroPendiente>();
  for (const p of [...nuevos, ...previos]) todos.set(clave(p), p);
  return [...todos.values()];
}

/** Solo hay evidencia si la supresión se ejecutó, se comprobaron los terceros y no queda ninguno. */
export function supresionConEvidencia(
  fila: { ejecutada_en?: unknown; terceros_verificados_en?: unknown; terceros_pendientes?: unknown } | null | undefined,
): boolean {
  return !!fila?.ejecutada_en && !!fila.terceros_verificados_en
    && Array.isArray(fila.terceros_pendientes) && fila.terceros_pendientes.length === 0;
}

/** Lo que repetir la eliminación no arregla. Cualquier otro motivo (fallo de red, lectura o sin terminar) bloquea. */
const DEFINITIVOS = new Set([MOTIVO_NO_CONSTA_SUYO, MOTIVO_EN_OTRA_FICHA, MOTIVO_SIN_CUENTA, MOTIVO_SIN_CONFIRMAR, MOTIVO_COMPRA_SIN_PAGO]);

/**
 * Cerrar una solicitud dejando constancia, cuando lo que queda no se puede terminar repitiendo (compras sin atribuir,
 * fichas de Stripe que se revisan a mano). No la da por verificada: lo pendiente sigue anotado.
 */
export function cierreConConstancia(
  fila: { ejecutada_en?: unknown; terceros_revisados_en?: unknown; terceros_pendientes?: unknown } | null | undefined,
): boolean {
  // Sin una pasada completa, o sin nada anotado, lo que toca es repetir la eliminación, no dejar constancia.
  if (!fila?.ejecutada_en || !fila.terceros_revisados_en) return false;
  if (!Array.isArray(fila.terceros_pendientes) || fila.terceros_pendientes.length === 0) return false;
  return (fila.terceros_pendientes as TerceroPendiente[]).every((p) => p.tercero === 'stripe_customer'
    && (/^(compra|sin-verificar):/.test(p.ref) || DEFINITIVOS.has(p.motivo) || ES_MOTIVO_PAGOS_SIN_CUENTA.test(p.motivo)));
}
