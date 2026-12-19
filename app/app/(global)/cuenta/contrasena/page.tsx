'use client';

// «Contraseña»: un código al email de la cuenta y, con él, la nueva. Lo comprueba el servidor
// (app/api/app/cuenta/contrasena), no esta pantalla. Vale también para quien nunca tuvo contraseña.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { Marco } from '@/components/app-global/Marco';
import { CampoClave } from '@/components/app-global/CampoClave';
import { OtpInput } from '@/components/auth/otp-input';
import { LONGITUD_OTP } from '@/lib/otp-utils';
import { MINIMO_PASSWORD, motivoClaveDeAlta } from '@/lib/student/password-regla';
import { cambiarContrasena, pedirCodigo, useEspera } from '@/lib/cuenta/cambio-acceso-cliente';

const VACIO = () => Array<string>(LONGITUD_OTP).fill('');

export default function CambiarContrasena() {
  const r = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [paso, setPaso] = useState<'inicio' | 'codigo' | 'hecho'>('inicio');
  const [enviadoA, setEnviadoA] = useState('');
  const [digitos, setDigitos] = useState<string[]>(VACIO);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<{ texto: string; campo?: string } | null>(null);
  const { espera, reiniciar } = useEspera();

  useEffect(() => {
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!data.session?.user) { r.replace('/app'); return; }
      setEmail(data.session.user.email ?? '');
    });
  }, [r]);

  const enviar = async () => {
    setOcupado(true); setError(null);
    const res = await pedirCodigo({ proposito: 'contrasena' });
    setOcupado(false);
    if (!res.ok) { if (res.espera) reiniciar(res.espera); setError({ texto: res.error }); return; }
    setEnviadoA(res.a[0] ?? ''); setDigitos(VACIO()); setPaso('codigo'); reiniciar();
  };

  const guardar = async () => {
    const falta = motivoClaveDeAlta(clave);
    if (falta) { setError({ texto: falta, campo: 'contrasena' }); return; }
    setOcupado(true); setError(null);
    const res = await cambiarContrasena(digitos.join(''), clave);
    setOcupado(false);
    if (!res.ok) { setError({ texto: res.error, campo: res.campo }); return; }
    setClave(''); setPaso('hecho');
  };

  const completo = digitos.join('').length === LONGITUD_OTP;
  return (
    <Marco titulo="Contraseña" volver="/app/cuenta/datos" activa="cuenta" estado={email === null ? 'cargando' : 'listo'} reintentar={() => r.refresh()}>
      {paso === 'inicio' && email !== null && (
        <div className="gl-acceso">
          <p className="gl-acceso__texto">Para cambiar tu contraseña te enviaremos un código a <b>{email}</b>.</p>
          {error && <p className="gl-fallo" role="alert">{error.texto}</p>}
          <button type="button" className="gl-boton" disabled={ocupado || espera > 0} onClick={() => void enviar()}>
            {ocupado ? 'Enviando…' : 'Enviar código'}
          </button>
        </div>
      )}

      {paso === 'codigo' && (
        <form noValidate className="gl-acceso" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
          <p className="gl-acceso__texto">Escribe el código que te hemos enviado a <b>{enviadoA}</b>.</p>
          <OtpInput apariencia="app" autoFocus valor={digitos} error={error?.campo === 'codigo'} disabled={ocupado}
            etiqueta="Código del email" testIdPrimera="codigo-contrasena"
            onCambiar={(d) => { setDigitos(d); if (error?.campo === 'codigo') setError(null); }} />
          <button type="button" className="gl-enlace gl-acceso__reenviar" disabled={ocupado || espera > 0} onClick={() => void enviar()}>
            {espera > 0 ? `Reenviar código en ${espera} s` : 'Reenviar código'}
          </button>
          <CampoClave etiqueta="Nueva contraseña" valor={clave} nueva minimo={MINIMO_PASSWORD}
            alCambiar={(v) => { setClave(v); if (error?.campo === 'contrasena') setError(null); }} />
          <p className="gl-acceso__ayuda">Mínimo {MINIMO_PASSWORD} caracteres, con una letra y un número.</p>
          {error && <p className="gl-fallo" role="alert">{error.texto}</p>}
          <button type="submit" className="gl-boton" disabled={ocupado || !completo || !clave}>
            {ocupado ? 'Un momento…' : 'Cambiar contraseña'}
          </button>
        </form>
      )}

      {paso === 'hecho' && (
        <div className="gl-acceso gl-acceso--hecho" role="status">
          <span className="gl-acceso__ok" aria-hidden><Check size={26} strokeWidth={2.4} /></span>
          <h2>Contraseña cambiada</h2>
          <p className="gl-acceso__texto">Ya puedes entrar con ella. Hemos cerrado la sesión en tus otros dispositivos.</p>
          <Link href="/app/cuenta/datos" className="gl-boton">Hecho</Link>
        </div>
      )}
    </Marco>
  );
}
