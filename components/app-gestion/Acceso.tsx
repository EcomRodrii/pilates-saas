'use client';

// Entrar como quien administra: la MISMA cuenta que en el panel, con un código al correo.
// Usa la sesión del panel (no la de la clienta): los permisos son los de siempre.
import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/db/supabase';
import { entrarConCodigoDelCorreo } from '@/lib/student/codigo-del-correo';
import { useCaptcha, ERROR_CAPTCHA } from '@/components/auth/turnstile-widget';
import { captchaGastado } from '@/lib/auth/captcha-usado';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { MARCA_GESTION } from './piezas';

export function Acceso() {
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const { widget, pedirToken } = useCaptcha();

  const mandar = async () => {
    if (!/.+@.+\..+/.test(email.trim())) { setError('Escribe un email válido'); return; }
    setOcupado(true); setError('');
    const token = await pedirToken();
    if (token === null) { setOcupado(false); setError(ERROR_CAPTCHA); return; }
    // `shouldCreateUser: false`: aquí no se crean cuentas.
    const { error: e } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, captchaToken: token || undefined } });
    if (token) captchaGastado();
    setOcupado(false);
    if (e) { setError('No hemos podido mandarte el código. Comprueba que es el email con el que entras en tu panel.'); return; }
    setEnviado(true);
  };

  const entrar = async () => {
    setOcupado(true); setError('');
    // Por nuestra ruta y no con `verifyOtp` directo: el mismo límite de intentos que el resto de entradas.
    const r = await entrarConCodigoDelCorreo(email.trim(), codigo.trim(), supabase.auth);
    if ('error' in r) { setOcupado(false); setError(r.error); return; }
    try { localStorage.setItem(MARCA_GESTION, '1'); } catch { /* modo privado */ }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: los datos del estudio se leen al arrancar.
    window.location.assign('/app/gestion');
  };

  return (
    <main className="dsc-hoja">
      <div className="ges-top"><LogoTentare alto={26} /></div>
      <h1 className="ges-t">Gestiona tu estudio</h1>
      <p className="dsc-sub">Entra con el email de tu cuenta de administración.</p>
      <form className="ges-form" onSubmit={(e) => { e.preventDefault(); void (enviado ? entrar() : mandar()); }}>
        <label>Email
          <input type="email" autoComplete="email" value={email} disabled={enviado} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {enviado && (
          <label>Código que te hemos mandado
            <input inputMode="numeric" autoComplete="one-time-code" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
          </label>
        )}
        {widget}
        {error && <p className="ges-error" role="alert">{error}</p>}
        <button type="submit" className="dsc-btn" disabled={ocupado}>{ocupado ? 'Un momento…' : enviado ? 'Entrar' : 'Mandarme el código'}</button>
        <Link href="/app" className="dsc-btn ges-suave" onClick={() => { try { localStorage.removeItem(MARCA_GESTION); } catch { /* modo privado */ } }}>
          No administro un estudio
        </Link>
        <p className="dsc-sub">¿Aún no usas Tentare? Crea tu estudio desde el ordenador, en tentare.app.</p>
      </form>
    </main>
  );
}
