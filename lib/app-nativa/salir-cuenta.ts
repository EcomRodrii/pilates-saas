// Cerrar la sesión de la cuenta de Tentare y volver a la entrada de la app.
import { supabasePortal } from '@/lib/db/supabase-portal';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';

export async function salirDeLaCuenta() {
  await supabasePortal.auth.signOut({ scope: 'local' });
  try { localStorage.removeItem(CLAVE_ULTIMO_ESTUDIO); } catch { /* modo privado */ }
  // Recarga completa: no queda en memoria nada de la cuenta.
  window.location.replace('/app');
}
