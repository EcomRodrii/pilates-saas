// El correo «has programado la baja», UNO por baja y venga de donde venga (nuestra pantalla, el
// portal de Stripe, el panel o soporte). Sin red propia, para probarlo con `node --test`.
//
// La constancia de «ya avisado» vive en la propia suscripción de Stripe (`metadata.bajaAvisada`), y se
// quita al reactivar. No se compara con `canceled_at`: cualquier cambio de la suscripción, también el
// de poner la marca, puede moverlo. Sí entra en la clave de idempotencia del envío, que solo cuenta
// mientras no hay marca y distingue dos bajas del mismo periodo.

export interface SubConBaja {
  id: string;
  status: string;
  cancel_at?: number | null;
  cancel_at_period_end?: boolean | null;
  canceled_at?: number | null;
  metadata?: Record<string, string> | null;
}

export interface DestinoAviso { to: string; estudioNombre: string; cadena: boolean }

export interface DependenciasAviso<S extends SubConBaja> {
  leer(id: string): Promise<S>;
  /** `null` = no hay a quién escribir. */
  destino(sub: S): Promise<DestinoAviso | null>;
  /** `descartado` = no va a salir nunca (sin clave, dirección no válida). Si conviene reintentar, lanza. */
  enviar(sub: S, destino: DestinoAviso, idempotencyKey: string): Promise<'enviado' | 'descartado'>;
  /** `true` pone la constancia; `false` la quita. */
  marcar(id: string, avisada: boolean): Promise<void>;
}

export async function avisarBajaProgramada<S extends SubConBaja>(
  deps: DependenciasAviso<S>, id: string,
): Promise<'enviado' | 'ya' | 'sin-baja' | 'descartado'> {
  const sub = await deps.leer(id);
  if (sub.status === 'canceled') return 'sin-baja';
  const avisada = Boolean(sub.metadata?.bajaAvisada);
  if (!(sub.cancel_at_period_end || sub.cancel_at)) {
    if (avisada) await deps.marcar(sub.id, false);
    return 'sin-baja';
  }
  if (avisada) return 'ya';
  const destino = await deps.destino(sub);
  if (!destino) return 'descartado';
  const r = await deps.enviar(sub, destino, `baja-${sub.id}-${sub.canceled_at ?? sub.cancel_at ?? 'sin-fecha'}`);
  if (r === 'enviado') await deps.marcar(sub.id, true);
  return r;
}

/** Si un `customer.subscription.updated` es de poner o quitar una baja (los demás no avisan). */
export function tocaLaBaja(anteriores: unknown): boolean {
  return typeof anteriores === 'object' && anteriores !== null
    && ('cancel_at_period_end' in anteriores || 'cancel_at' in anteriores);
}
