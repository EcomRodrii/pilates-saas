// El correo «has programado la baja», UNO por baja y venga de donde venga (nuestra pantalla, el
// portal de Stripe, el panel o soporte). Sin red propia, para probarlo con `node --test`.
//
// La constancia de «ya avisado» vive en la propia suscripción de Stripe (`metadata.bajaAvisada`):
// guarda cuándo se pidió ESA baja (`canceled_at`), así que reactivar y volver a cancelar avisa otra
// vez sin tener que borrar nada. Mientras la marca no está puesta, la clave de idempotencia del
// envío evita el duplicado entre la ruta y el webhook.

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
  marcar(id: string, marca: string): Promise<void>;
}

export async function avisarBajaProgramada<S extends SubConBaja>(
  deps: DependenciasAviso<S>, id: string,
): Promise<'enviado' | 'ya' | 'sin-baja' | 'descartado'> {
  const sub = await deps.leer(id);
  if (sub.status === 'canceled' || !(sub.cancel_at_period_end || sub.cancel_at)) return 'sin-baja';
  const marca = String(sub.canceled_at ?? sub.cancel_at ?? 'sin-fecha');
  if (sub.metadata?.bajaAvisada === marca) return 'ya';
  const destino = await deps.destino(sub);
  if (!destino) return 'descartado';
  const r = await deps.enviar(sub, destino, `baja-${sub.id}-${marca}`);
  if (r === 'enviado') await deps.marcar(sub.id, marca);
  return r;
}

/** Si un `customer.subscription.updated` es de poner o quitar una baja (los demás no avisan). */
export function tocaLaBaja(anteriores: unknown): boolean {
  return typeof anteriores === 'object' && anteriores !== null
    && ('cancel_at_period_end' in anteriores || 'cancel_at' in anteriores);
}
