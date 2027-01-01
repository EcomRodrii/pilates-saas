// «Solo lo esencial», por destinatario: la cuenta propietaria que lo pide no recibe lo que Tentare manda por
// iniciativa propia (informe mensual, empujones para arrancar el estudio, recuperación), en todos sus estudios.
//
// No toca NADA de lo que hace falta para el servicio: reservas, cobros, facturas, seguridad, acceso, equipo,
// pausa, cierre ni límites del plan. Esos emisores no leen esta marca (lo fija el test de al lado).
//
// Vive en `app_metadata` de la cuenta: solo lo escribe el servidor o soporte, nunca la propia sesión. Sin
// imports de la app: `node --test` no resuelve el alias `@/`.
import type { SupabaseClient } from '@supabase/supabase-js';

export const CLAVE_SOLO_ESENCIALES = 'sin_correos_no_esenciales';

export function pideSoloEsenciales(usuario: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  return usuario?.app_metadata?.[CLAVE_SOLO_ESENCIALES] === true;
}

/** Si no se puede leer la cuenta, lanza: ante la duda, lo no esencial no sale (ya saldrá en otra pasada). */
export async function cuentaPideSoloEsenciales(admin: SupabaseClient, authUserId: string): Promise<boolean> {
  const { data, error } = await admin.auth.admin.getUserById(authUserId);
  if (error) throw new Error(`cuenta: ${error.message}`);
  return pideSoloEsenciales(data.user);
}
