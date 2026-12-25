'use client';

// «Contraseña»: un código al email de la cuenta y, con él, la nueva. Lo comprueba el servidor
// (app/api/app/cuenta/contrasena), no esta pantalla. Vale también para quien nunca tuvo contraseña.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { Marco } from '@/components/app-global/Marco';
import { CampoClave } from '@/components/app-global/CampoClave';
import { Aro } from '@/components/app-global/Aro';
import { OtpInput } from '@/components/auth/otp-input';
import { LONGITUD_OTP } from '@/lib/otp-utils';
import { MINIMO_PASSWORD, motivoClaveDeAlta } from '@/lib/student/password-regla';
import { cambiarContrasena, pedirCodigo, useEspera, type Falta } from '@/lib/cuenta/cambio-acceso-cliente';
import { verificarCodigoApp } from '@/lib/auth/codigo-app';
import { soltarPushDeLaCuenta } from '@/lib/student/push';

const VACIO = () => Array<string>(LONGITUD_OTP).fill('');

export default function CambiarContrasena() {
  const r = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [paso, setPaso] = useState<'inicio' | 'codigo'>('inicio');
  const [enviadoA, setEnviadoA] = useState('');
  const [digitos, setDigitos] = useState<string[]>(VACIO);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // Guardando: el aro del alta a pantalla completa; al acabar se cierra en verde con el tic y vuelve sola.
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState(false);
  const [despues, setDespues] = useState('Hemos cerrado la sesión en tus otros dispositivos');
  const [error, setError] = useState<{ texto: string; campo?: string } | null>(null);
  const { espera, reiniciar } = useEspera();
  // Lo que Supabase pide además de nuestro código; la sesión sigue abierta mientras tanto.
  const [extra, setExtra] = useState<{ falta: Falta; billete: string } | null>(null);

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
    setEnviadoA(res.a[0] ?? ''); setExtra(null); setDigitos(VACIO()); setPaso('codigo'); reiniciar();
  };

  const guardar = async (reenviar = false) => {
    const falta = motivoClaveDeAlta(clave);
    if (falta) { setError({ texto: falta, campo: 'contrasena' }); return; }
    setOcupado(true); setGuardando(true); setError(null);
    const volver = (e: { texto: string; campo?: string }) => { setOcupado(false); setGuardando(false); setError(e); };
    const codigo = digitos.join('');
    // El segundo paso lo comprueba Supabase aquí mismo y deja esta sesión verificada.
    if (extra?.falta === 'segundo_paso') {
      const v = await verificarCodigoApp(supabasePortal.auth, codigo);
      if (!v.ok) { setDigitos(VACIO()); volver({ texto: v.mensaje, campo: 'codigo' }); return; }
    }
    const prueba = !extra ? { codigo }
      : { billete: extra.billete, ...(extra.falta === 'reautenticacion' && !reenviar ? { nonce: codigo } : {}) };
    const res = await cambiarContrasena(prueba, clave);
    if (!res.ok) {
      if (res.campo === 'billete') { setExtra(null); setPaso('inicio'); }
      volver({ texto: res.error, campo: res.campo === 'nonce' ? 'codigo' : res.campo });
      return;
    }
    if (res.falta && res.billete) {
      setExtra({ falta: res.falta, billete: res.billete }); setDigitos(VACIO()); setOcupado(false); setGuardando(false);
      if (res.falta === 'reautenticacion') {
        reiniciar();
        if (res.enviado === false) setError({ texto: 'No hemos podido enviar el código. Vuelve a pedirlo en un momento.' });
      }
      return;
    }
    if (res.reentrar) setDespues('Entra otra vez con tu contraseña nueva');
    else if (res.otras === false) setDespues('No hemos podido cerrar la sesión en todos tus otros dispositivos');
    setClave(''); setHecho(true);
    await new Promise((ok) => setTimeout(ok, res.reentrar || res.otras === false ? 3000 : 1500));
    if (res.reentrar) {
      await soltarPushDeLaCuenta().catch(() => undefined);
      await supabasePortal.auth.signOut({ scope: 'local' }).catch(() => undefined);
      r.replace('/app');
      return;
    }
    r.replace('/app/cuenta/datos');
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
          <p className="gl-acceso__texto" aria-live="polite">
            {extra?.falta === 'segundo_paso' ? 'Escribe el código de tu app de autenticación.'
              : extra ? <>Por seguridad, un código más: te lo acabamos de enviar a <b>{email}</b>.</>
                : <>Escribe el código que te hemos enviado a <b>{enviadoA}</b>.</>}
          </p>
          <OtpInput apariencia="app" autoFocus valor={digitos} error={error?.campo === 'codigo'} disabled={ocupado}
            etiqueta={extra?.falta === 'segundo_paso' ? 'Código de tu app de autenticación' : 'Código del email'} testIdPrimera="codigo-contrasena"
            onCambiar={(d) => { setDigitos(d); if (error?.campo === 'codigo') setError(null); }} />
          {extra?.falta !== 'segundo_paso' && (
            <button type="button" className="gl-enlace gl-acceso__reenviar" disabled={ocupado || espera > 0}
              onClick={() => void (extra ? guardar(true) : enviar())}>
              {espera > 0 ? `Reenviar código en ${espera} s` : 'Reenviar código'}
            </button>
          )}
          <CampoClave etiqueta="Nueva contraseña" valor={clave} nueva minimo={MINIMO_PASSWORD}
            alCambiar={(v) => { setClave(v); if (error?.campo === 'contrasena') setError(null); }} />
          <p className="gl-acceso__ayuda">Mínimo {MINIMO_PASSWORD} caracteres, con una letra y un número.</p>
          {error && <p className="gl-fallo" role="alert">{error.texto}</p>}
          <button type="submit" className="gl-boton" disabled={ocupado || !completo || !clave}>
            {ocupado ? 'Un momento…' : 'Cambiar contraseña'}
          </button>
        </form>
      )}

      {guardando && (
        <div className="gl-conectando" role="status">
          <Aro hecho={hecho} />
          <h2>{hecho ? 'Contraseña cambiada' : 'Un momento…'}</h2>
          <p>{hecho ? despues : 'Guardando tu contraseña nueva'}</p>
        </div>
      )}
    </Marco>
  );
}
