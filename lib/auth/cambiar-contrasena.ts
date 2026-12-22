// Cambiar la contraseña desde dentro, igual para el panel y la app de la alumna.
//
// El proyecto NO exige la contraseña actual al cambiarla («require current password»
// desactivado), así que la comprueba la app. Y con «secure password change», una sesión de
// más de 24 h necesita además un código enviado al correo: la actual no lo sustituye.
import { createClient, type AuthError, type SupabaseClient } from '@supabase/supabase-js';
import { captchaGastado } from './captcha-usado.ts';

export type CambioContrasena =
  | { fase: 'hecho' }
  | { fase: 'codigo' }
  | { fase: 'comprobacion' | 'cambio'; error: AuthError };

export async function cambiarContrasena({ cliente, email, actual, nueva, captchaToken, codigo }: {
  cliente: { auth: Pick<SupabaseClient['auth'], 'updateUser' | 'reauthenticate'> };
  email: string; actual: string; nueva: string; captchaToken?: string; codigo?: string;
}): Promise<CambioContrasena> {
  // Con un cliente aparte y sin guardar nada: entrar con el de la pantalla cambiaría su
  // sesión por una nueva sin el segundo paso.
  const aparte = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-comprobar-contrasena' },
  });
  const { error: mala } = await aparte.auth.signInWithPassword({
    email, password: actual,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });
  if (captchaToken) captchaGastado();
  if (mala) return { fase: 'comprobacion', error: mala };
  // La sesión de la comprobación se cierra en el acto.
  await aparte.auth.signOut({ scope: 'local' }).catch(() => {});

  const { error } = await cliente.auth.updateUser({ password: nueva, current_password: actual, ...(codigo ? { nonce: codigo } : {}) });
  if (!error) return { fase: 'hecho' };
  if (error.code !== 'reauthentication_needed') return { fase: 'cambio', error };
  const { error: envio } = await cliente.auth.reauthenticate();
  // Con menos de un minuto entre envíos se niega a mandar otro: el anterior sigue valiendo.
  return envio && !/only request this after/i.test(envio.message) ? { fase: 'cambio', error: envio } : { fase: 'codigo' };
}
