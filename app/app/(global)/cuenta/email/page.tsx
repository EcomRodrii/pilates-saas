'use client';

// «Email»: el nuevo y dos códigos, uno a cada buzón (el actual dice que es ella; el nuevo, que es suyo).
// Lo comprueba el servidor (app/api/app/cuenta/email). Sin enlaces: en la app nativa se abrirían en Safari.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { Marco } from '@/components/app-global/Marco';
import { Aro } from '@/components/app-global/Aro';
import { OtpInput } from '@/components/auth/otp-input';
import { LONGITUD_OTP } from '@/lib/otp-utils';
import { emailNormalizado } from '@/lib/cuenta/cambio-acceso-reglas';
import { cambiarEmail, comprobarEmailActual, pedirCodigo, useEspera } from '@/lib/cuenta/cambio-acceso-cliente';

const VACIO = () => Array<string>(LONGITUD_OTP).fill('');

export default function CambiarEmail() {
  const r = useRouter();
  const [actual, setActual] = useState<string | null>(null);
  const [paso, setPaso] = useState<'email' | 'actual' | 'nuevo'>('email');
  const [nuevo, setNuevo] = useState('');
  const [enviadoA, setEnviadoA] = useState<string[]>([]);
  const [codigo, setCodigo] = useState<string[]>(VACIO);
  const [codigoNuevo, setCodigoNuevo] = useState<string[]>(VACIO);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Guardando: el aro del alta a pantalla completa; al acabar se cierra en verde con el tic y vuelve sola.
  const [guardando, setGuardando] = useState(false);
  const [final, setFinal] = useState<string | null>(null);
  const { espera, reiniciar } = useEspera();

  useEffect(() => {
    void supabasePortal.auth.getSession().then(({ data }) => {
      if (!data.session?.user) { r.replace('/app'); return; }
      setActual(data.session.user.email ?? '');
    });
  }, [r]);

  const enviar = async () => {
    const e = emailNormalizado(nuevo);
    if (!e) { setError('Escribe un email válido.'); return; }
    if (e === actual?.toLowerCase()) { setError('Ese ya es tu email.'); return; }
    setOcupado(true); setError(null);
    const res = await pedirCodigo({ proposito: 'email', email: e });
    setOcupado(false);
    if (!res.ok) { if (res.espera) reiniciar(res.espera); setError(res.error); return; }
    // Enteros y no tapados: «ma•••@gmail.com» dos veces no dice qué código va en cada casilla.
    setEnviadoA([actual ?? res.a[0], e]); setCodigo(VACIO()); setCodigoNuevo(VACIO()); setPaso('actual'); reiniciar();
  };

  // Primero el del email de ahora; solo con ese bueno se pide el del nuevo.
  const comprobarActual = async () => {
    setOcupado(true); setError(null);
    const res = await comprobarEmailActual(codigo.join(''));
    setOcupado(false);
    if (!res.ok) { setError(res.error); return; }
    setPaso('nuevo');
  };

  const confirmar = async () => {
    setOcupado(true); setGuardando(true); setError(null);
    const res = await cambiarEmail(codigo.join(''), codigoNuevo.join(''));
    if (!res.ok) { setOcupado(false); setGuardando(false); setError(res.error); return; }
    // La sesión aún lleva el email de antes: se renueva para que toda la app vea el nuevo.
    await supabasePortal.auth.refreshSession().catch(() => undefined);
    setFinal(res.email);
    await new Promise((ok) => setTimeout(ok, 1500));
    r.replace('/app/cuenta/datos');
  };

  return (
    <Marco titulo="Email" volver="/app/cuenta/datos" activa="cuenta" estado={actual === null ? 'cargando' : 'listo'} reintentar={() => r.refresh()}>
      {paso === 'email' && actual !== null && (
        <form noValidate className="gl-acceso" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
          <p className="gl-acceso__texto">Ahora entras con <b>{actual}</b>.</p>
          <label className="gl-dato">
            <span>Email nuevo</span>
            <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              value={nuevo} onChange={(e) => { setNuevo(e.target.value); setError(null); }} />
          </label>
          <p className="gl-acceso__ayuda">Te enviaremos un código a cada email para confirmar el cambio.</p>
          {error && <p className="gl-fallo" role="alert">{error}</p>}
          <button type="submit" className="gl-boton" disabled={ocupado || !nuevo.trim() || espera > 0}>
            {ocupado ? 'Enviando…' : 'Continuar'}
          </button>
        </form>
      )}

      {(paso === 'actual' || paso === 'nuevo') && (
        <form noValidate className="gl-acceso"
          onSubmit={(e) => { e.preventDefault(); void (paso === 'actual' ? comprobarActual() : confirmar()); }}>
          <p className="gl-acceso__texto">
            {paso === 'actual'
              ? <>Paso 1 de 2. Escribe el código que te hemos enviado a <b>{enviadoA[0]}</b>.</>
              : <>Email actual confirmado. Paso 2 de 2: escribe el código que te hemos enviado a <b>{enviadoA[1]}</b>.</>}
          </p>
          <div className="gl-acceso__codigo">
            {paso === 'actual' ? (
              <OtpInput key="actual" apariencia="app" autoFocus valor={codigo} error={Boolean(error)} disabled={ocupado}
                etiqueta="Código del email actual" testIdPrimera="codigo-email-actual"
                onCambiar={(d) => { setCodigo(d); setError(null); }} />
            ) : (
              <OtpInput key="nuevo" apariencia="app" autoFocus valor={codigoNuevo} error={Boolean(error)} disabled={ocupado}
                etiqueta="Código del email nuevo" testIdPrimera="codigo-email-nuevo"
                onCambiar={(d) => { setCodigoNuevo(d); setError(null); }} />
            )}
          </div>
          {error && <p className="gl-fallo" role="alert">{error}</p>}
          <button type="submit" className="gl-boton"
            disabled={ocupado || (paso === 'actual' ? codigo : codigoNuevo).join('').length !== LONGITUD_OTP}>
            {ocupado ? 'Un momento…' : paso === 'actual' ? 'Confirmar código' : 'Cambiar email'}
          </button>
          <button type="button" className="gl-enlace gl-acceso__reenviar" disabled={ocupado || espera > 0} onClick={() => void enviar()}>
            {espera > 0 ? `Reenviar códigos en ${espera} s` : 'Reenviar códigos'}
          </button>
          <button type="button" className="gl-enlace gl-acceso__reenviar" disabled={ocupado} onClick={() => { setPaso('email'); setError(null); }}>
            Usar otro email
          </button>
        </form>
      )}

      {guardando && (
        <div className="gl-conectando" role="status">
          <Aro hecho={final !== null} />
          <h2>{final !== null ? 'Email cambiado' : 'Un momento…'}</h2>
          <p>{final !== null ? `Desde ahora entras con ${final}` : 'Cambiando tu email'}</p>
        </div>
      )}
    </Marco>
  );
}
