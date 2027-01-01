// «Solo lo esencial», por destinatario: la cuenta propietaria que lo pide no recibe lo que Tentare le manda por
// iniciativa propia, en ninguno de sus estudios. Inventario completo (1 ene 2027):
//   · informe mensual                         lib/emails/resumen-semanal-server.ts
//   · recuperación de estudios atascados      lib/emails/recuperacion-server.ts
//   · alta sin terminar, «primera clase», empuje y «ya puedes recibir reservas»   lib/emails/embudo-alta-server.ts
//   · «sin clases programadas», «sin primera reserva», consejo del día y resumen de apertura (motor: correo y push)
//                                              lib/notifications/channels.ts
//   · prospección comercial por SMTP          lib/marketing/prospeccion-smtp.ts
// Todo lo demás (reservas, cobros, facturas, seguridad, acceso, equipo, pausa, cierre, límites del plan) NO lee
// la marca: lo fija el test de al lado. Un envío nuevo no esencial tiene que pasar por aquí. Los «broadcasts»
// hechos a mano en el panel de Resend quedan fuera del código: hoy no hay ninguno ni contactos.
//
// La comprobación la hace cada emisor JUSTO ANTES de enviar (también en reintentos y colas).
// La marca vive en `app_metadata` de la cuenta: solo la escribe soporte. Sin imports de la app: `node --test`.
import type { SupabaseClient } from '@supabase/supabase-js';

export const CLAVE_SOLO_ESENCIALES = 'sin_correos_no_esenciales';

/** `sin_saber` tampoco envía: lo no esencial puede esperar a otra pasada; escribir a quien dijo que no, no. */
export type Permiso = 'si' | 'baja' | 'sin_saber';

type Cuenta = { email?: string | null; app_metadata?: Record<string, unknown> | null };

const pideSoloEsenciales = (u: Cuenta) => u.app_metadata?.[CLAVE_SOLO_ESENCIALES] === true;

export async function permisoNoEsencial(admin: SupabaseClient, cuentaId: string | null | undefined): Promise<Permiso> {
  if (!cuentaId) return 'sin_saber';
  try {
    const { data, error } = await admin.auth.admin.getUserById(cuentaId);
    if (error || !data?.user) return 'sin_saber';
    return pideSoloEsenciales(data.user) ? 'baja' : 'si';
  } catch {
    return 'sin_saber';
  }
}

/**
 * Para lo comercial, que solo conoce una dirección: ni una baja de la lista de interesados ni una cuenta que pidió
 * solo lo esencial. Que no haya cuenta con esa dirección es normal (un interesado).
 */
export async function permisoComercialPorCorreo(admin: SupabaseClient, correo: string): Promise<Permiso> {
  const buscado = correo.trim().toLowerCase();
  if (!buscado) return 'sin_saber';
  try {
    const leads = await admin.from('plataforma_lead').select('baja_en').eq('email', buscado);
    if (leads.error) return 'sin_saber';
    if ((leads.data ?? []).some(l => l.baja_en)) return 'baja';
    // Dos consultas acotadas, nunca recorrer las cuentas: la de acceso con esa dirección y las propietarias de los
    // estudios que la publican (puede no ser la de acceso).
    const deAcceso = await admin.rpc('plataforma_uid_por_email', { p_email: buscado });
    if (deAcceso.error) return 'sin_saber';
    // PostgREST lee `*` como `%`: se cambia por el comodín de un carácter; la igualdad exacta se comprueba abajo.
    const patron = buscado.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_');
    const estudios = await admin.from('studios').select('email, owner_auth_user_id').ilike('email', `%${patron}%`);
    if (estudios.error) return 'sin_saber';
    const cuentas = new Set<string>(deAcceso.data ? [deAcceso.data as string] : []);
    for (const s of estudios.data ?? []) {
      if (s.owner_auth_user_id && (s.email as string).trim().toLowerCase() === buscado) cuentas.add(s.owner_auth_user_id as string);
    }
    for (const id of cuentas) {
      const permiso = await permisoNoEsencial(admin, id);
      if (permiso !== 'si') return permiso;
    }
    return 'si';
  } catch {
    return 'sin_saber';
  }
}
