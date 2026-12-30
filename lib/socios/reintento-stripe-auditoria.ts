// Constancias del reintento. La auditoría no se puede borrar, así que aquí solo entran el expediente (la supresión),
// el número de caso y el resultado: nunca identificadores de Stripe. `registrar` se traga los fallos y aquí no vale:
// cada función dice `true` solo si la fila ha quedado guardada.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DepsReintento } from './reintento-stripe.ts';

export interface AutorAuditoria { userId: string; nombre: string; ip: string | null; userAgent: string | null }

export function auditoriaReintento(
  db: SupabaseClient, autor: AutorAuditoria, supresionId: string,
): Pick<DepsReintento, 'anotarIntento' | 'anotarConfirmacion'> {
  const insertar = async (accion: string, resumen: string, despues: { caso: number; resultado?: string }) => {
    const { data, error } = await db.from('plataforma_auditoria').insert({
      actor_auth_user_id: autor.userId, actor_nombre: autor.nombre, accion, objetivo_tipo: 'supresion',
      objetivo_id: supresionId, resumen, despues, ip: autor.ip, user_agent: autor.userAgent,
    }).select('id').single();
    return !error && !!data;
  };
  return {
    anotarIntento: (caso) => insertar('supresion.stripe.iniciada', `Caso ${caso}: borrado en Stripe pedido`, { caso }),
    anotarConfirmacion: (caso, resultado) =>
      insertar('supresion.stripe.confirmada', `Caso ${caso}: ${resultado}`, { caso, resultado }),
  };
}
