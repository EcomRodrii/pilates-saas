'use client';

// Entrar en el panel sin contraseña: correo → código de 6 cifras → sesión. El mismo
// mecanismo que Tentare Manager (components/app-gestion/Acceso.tsx) y que la app del
// estudio; el código se comprueba en /api/auth/otp/verificar, con su límite de intentos.
// La verificación en dos pasos, si la cuenta la tiene, se pide después como siempre.

import { useState } from 'react';
import { supabase } from '@/lib/db/supabase';
import { useAuth } from '@/lib/auth-context';
import { captchaGastado } from '@/lib/auth/captcha-usado';
import { ERROR_CAPTCHA, useCaptcha } from '@/components/auth/turnstile-widget';
import { OtpVerificacion } from '@/components/auth/otp-verificacion';
import { enmascararCorreo } from '@/lib/student/entrada-codigo';

export function EntrarConCodigo({ crearCuenta = false, correoEsperado, antesDeEnviar, onCodigoEnviado, onEntrado }: {
  /** Solo desde una invitación: quien aún no tiene cuenta la crea con este mismo código. */
  crearCuenta?: boolean;
  /** El correo tapado de la invitación: evita mandar el código a una dirección mal escrita.
   *  No autoriza nada: quién puede unirse lo decide el servidor con el correo verificado. */
  correoEsperado?: string | null;
  /** Lo que el servidor tiene que hacer antes de mandar el código a ese correo. Si devuelve un error, no se manda. */
  antesDeEnviar?: (correo: string) => Promise<string | null>;
  onCodigoEnviado?: () => void;
  onEntrado: () => void;
}) {
  const { verificarOtpSignup } = useAuth();
  const { widget, pedirToken } = useCaptcha();
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  async function mandarCodigo(): Promise<{ error: string | null }> {
    const fallo = antesDeEnviar ? await antesDeEnviar(email.trim()) : null;
    if (fallo) return { error: fallo };
    const token = await pedirToken();
    if (token === null) return { error: ERROR_CAPTCHA };
    const { error: e } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: crearCuenta, captchaToken: token || undefined },
    });
    if (token) captchaGastado();
    // Al entrar, un correo sin cuenta recibe la misma respuesta: la pantalla no dice quién tiene cuenta.
    if (!e || (!crearCuenta && e.code === 'otp_disabled')) return { error: null };
    return { error: 'No hemos podido mandarte el código. Revisa el correo y vuelve a intentarlo en un momento.' };
  }

  async function pedir(ev: React.FormEvent) {
    ev.preventDefault();
    if (!/.+@.+\..+/.test(email.trim())) { setError('Escribe un correo válido.'); return; }
    if (correoEsperado && enmascararCorreo(email.toLowerCase()) !== correoEsperado.toLowerCase()) {
      setError(`Usa el correo al que te llegó la invitación (${correoEsperado}).`);
      return;
    }
    setOcupado(true); setError('');
    const r = await mandarCodigo();
    setOcupado(false);
    if (r.error) { setError(r.error); return; }
    setEnviado(true);
    onCodigoEnviado?.();
  }

  if (enviado) {
    return (
      <div className="text-left">
        <OtpVerificacion
          email={email.trim()}
          sinTarjeta
          onVerificar={(codigo) => verificarOtpSignup(email.trim(), codigo)}
          onReenviar={mandarCodigo}
          onCambiarEmail={() => { setEnviado(false); setError(''); }}
          onVerificado={onEntrado}
        />
        {widget}
      </div>
    );
  }

  return (
    <form onSubmit={pedir} className="flex flex-col gap-2.5 text-left" data-testid="entrar-con-codigo">
      <label className="flex flex-col gap-1 text-[12.5px] font-semibold text-foreground">
        Tu correo
        <input
          type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
          className="h-11 rounded-xl border border-border bg-background px-3 text-[16px] font-normal text-foreground"
        />
      </label>
      {widget}
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}
      <button
        type="submit" disabled={ocupado}
        className="h-11 rounded-xl bg-brand text-brand-foreground text-[13.5px] font-bold disabled:opacity-60"
      >
        {ocupado ? 'Un momento…' : 'Mandarme un código'}
      </button>
    </form>
  );
}
