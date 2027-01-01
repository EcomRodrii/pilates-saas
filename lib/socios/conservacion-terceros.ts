// Antes de registrar un cierre se vuelve a preguntar a Stripe, desde el servidor, por los clientes de los pagos que se
// conservan. Nada que llegue en la petición vale como respuesta de un tercero. Ante cualquier duda, NO verificado.
// Lo que no se puede volver a mirar (compras sin atribuir, `sin-verificar:…`) lo frena la base: sigue en
// `terceros_pendientes` y la solicitud queda incompleta.
import { stripeYaNoExiste } from './terceros-supresion.ts';

export interface DepsVerificacion {
  /** Cuentas conectadas del estudio (la actual y la anterior). */
  cuentas(): Promise<string[]>;
  /** Todos los PaymentIntent de sus recibos conservados. Lanza si no puede leerlos todos. */
  pagos(): Promise<string[]>;
  clienteDelPago(pago: string, cuenta: string): Promise<string | null>;
  clienteBorrado(cliente: string, cuenta: string): Promise<boolean>;
}

/** Stripe contesta así cuando la plataforma ya no tiene acceso a la cuenta. */
const sinAccesoALaCuenta = (e: unknown) => (e as { code?: string } | null)?.code === 'account_invalid';

/**
 * `sinAcceso` (excepción aprobada) solo perdona lo que no se puede mirar: un pago que no aparece porque la cuenta ya
 * no nos deja, o porque se cobró en una cuenta que ya no consta (sin ninguna guardada, o anterior a la anterior). A las cuentas que sí contestan se les sigue preguntando, y un cliente vivo lo para igual.
 */
export async function stripeSigueBorrado(deps: DepsVerificacion, sinAcceso = false): Promise<boolean> {
  try {
    const pagos = [...new Set((await deps.pagos()).filter(Boolean))];
    if (!pagos.length) return true;
    const cuentas = await deps.cuentas();
    if (!cuentas.length) return sinAcceso;
    for (const pago of pagos) {
      let encontrado = false;
      for (const cuenta of cuentas) {
        let cliente: string | null;
        try { cliente = await deps.clienteDelPago(pago, cuenta); } catch (e) {
          if (stripeYaNoExiste(e)) continue;
          if (sinAcceso && sinAccesoALaCuenta(e)) continue;
          return false;
        }
        encontrado = true;
        if (cliente && !await deps.clienteBorrado(cliente, cuenta).catch(stripeYaNoExiste)) return false;
        break;
      }
      // Un pago que ninguna cuenta del estudio conoce no se puede dar por mirado.
      if (!encontrado && !sinAcceso) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface DepsStripeTentare {
  /** `deleted` del cliente en la cuenta de Tentare. */
  clienteBorrado(cliente: string): Promise<boolean>;
  /** Evidencia fiscal que justifica conservarlo: tiene al menos una factura. */
  tieneFacturas(cliente: string): Promise<boolean>;
  estadoSuscripcion(suscripcion: string): Promise<string>;
}

export const RESULTADOS_STRIPE = ['eliminado', 'retenido_fiscal', 'sin_referencia_justificada'] as const;

/**
 * Circuito Tentare: lo declarado tiene que coincidir con lo que Stripe AFIRMA. No borra ni cancela nada.
 * «No existe» no vale (una clave de otro modo contesta lo mismo), ni un fallo, ni la falta de Stripe. Sin referencia
 * anotada solo cabe `sin_referencia_justificada` (la base exige el motivo y la segunda persona).
 */
export async function stripeTentareConfirma(
  resultado: string | null, ids: { customer: string | null; subscription: string | null }, deps: DepsStripeTentare | null,
): Promise<boolean> {
  if (resultado === 'sin_referencia_justificada') return !ids.customer && !ids.subscription;
  if ((resultado !== 'eliminado' && resultado !== 'retenido_fiscal') || !ids.customer || !deps) return false;
  try {
    if (ids.subscription && await deps.estadoSuscripcion(ids.subscription) !== 'canceled') return false;
    const borrado = await deps.clienteBorrado(ids.customer);
    if (resultado === 'eliminado') return borrado === true;
    return borrado === false && await deps.tieneFacturas(ids.customer) === true;
  } catch {
    return false;
  }
}
