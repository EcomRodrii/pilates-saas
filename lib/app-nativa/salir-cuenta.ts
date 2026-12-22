// Cerrar la sesión de la cuenta de Tentare y volver a la entrada de la app.
import { supabasePortal } from '@/lib/db/supabase-portal';
import { soltarPushDeLaCuenta } from '@/lib/student/push';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';

export async function salirDeLaCuenta() {
  // Antes de cerrar (después el servidor no sabría de quién es): este dispositivo deja de recibir sus avisos.
  await soltarPushDeLaCuenta().catch(() => undefined);
  await supabasePortal.auth.signOut({ scope: 'local' });
  try { localStorage.removeItem(CLAVE_ULTIMO_ESTUDIO); } catch { /* modo privado */ }
  // Recarga completa: no queda en memoria nada de la cuenta.
  window.location.replace('/app');
}
