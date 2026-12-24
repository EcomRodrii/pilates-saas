'use client';

// Bienvenida, iniciar sesión, crear cuenta y verificar el email, según la maqueta del fundador (8-dic-2026).
// Registrarse e iniciar sesión van con contraseña; el código por correo verifica el email nuevo y es la
// salida de quien no tiene contraseña o la ha olvidado (muchas cuentas se crearon solo con código).
import { useCallback, useState, type RefObject } from 'react';
import Link from 'next/link';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { OtpInput } from '@/components/auth/otp-input';
import { useCaptcha, ERROR_CAPTCHA } from '@/components/auth/turnstile-widget';
import { BotonApple } from '@/components/nativo/BotonApple';
import { BotonGoogle } from '@/components/nativo/BotonGoogle';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { captchaGastado } from '@/lib/auth/captcha-usado';
import { traducirAuth } from '@/lib/student/auth-errores';
import { mensajeSeguro } from '@/lib/errores';
import { useCodigoDelCorreo } from '@/lib/student/codigo-del-correo';
import { motivoClaveDeAlta } from '@/lib/student/password-regla';
import { LONGITUD_OTP } from '@/lib/otp-utils';
import './acceso.css';

type Paso = 'bienvenida' | 'entrar' | 'crear' | 'crear-clave' | 'codigo' | 'clave';
/** Para qué es el código: confirmar la cuenta nueva, entrar, o entrar para poner contraseña nueva. */
type Motivo = 'alta' | 'entrar' | 'olvido';

const VACIO = () => Array<string>(LONGITUD_OTP).fill('');
const emailValido = (e: string) => /.+@.+\..+/.test(e.trim());
const mensaje = (crudo: string, si: string) => traducirAuth(crudo) ?? mensajeSeguro(crudo, si);

function Clave({ etiqueta, valor, alCambiar, nueva }: { etiqueta: string; valor: string; alCambiar: (v: string) => void; nueva?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="acc-campo">
      <span>{etiqueta}</span>
      <span className="acc-clave">
        <input type={ver ? 'text' : 'password'} value={valor} onChange={(e) => alCambiar(e.target.value)} autoComplete={nueva ? 'new-password' : 'current-password'} />
        <button type="button" onClick={() => setVer(!ver)} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'}>
          {ver ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </span>
    </label>
  );
}

/** Los cuatro pasos del alta: email, contraseña, código y sus datos. */
function Progreso({ paso }: { paso: number }) {
  return (
    <div className="acc-progreso" role="progressbar" aria-label="Paso del registro" aria-valuemin={1} aria-valuemax={4} aria-valuenow={paso}>
      {[1, 2, 3, 4].map((n) => <i key={n} data-hecho={n <= paso ? '' : undefined} />)}
    </div>
  );
}

export function AccesoNuevo({ alEntrar, retenerRef }: {
  alEntrar: () => void;
  /** Mientras es `true`, la sesión recién abierta no saca de aquí: falta elegir la contraseña. */
  retenerRef: RefObject<boolean>;
}) {
  const [paso, setPaso] = useState<Paso>('bienvenida');
  const [motivo, setMotivo] = useState<Motivo>('alta');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [digitos, setDigitos] = useState<string[]>(VACIO);
  const { widget: captcha, pedirToken } = useCaptcha();

  const ir = (p: Paso) => { setError(''); setPass(''); retenerRef.current = false; setPaso(p); };

  /** El correo con el código. Al darse de alta lo manda `signUp`; esto es volver a pedirlo o entrar sin contraseña. */
  const mandarCodigo = useCallback(async (para: Motivo): Promise<{ ok: true } | { error: string }> => {
    const token = await pedirToken();
    if (token === null) return { error: ERROR_CAPTCHA };
    const opciones = { captchaToken: token || undefined };
    const { error: e } = para === 'alta'
      ? await supabasePortal.auth.resend({ type: 'signup', email: email.trim(), options: opciones })
      : await supabasePortal.auth.signInWithOtp({ email: email.trim(), options: { ...opciones, shouldCreateUser: false } });
    if (token) captchaGastado();
    return e ? { error: mensaje(e.message, 'No hemos podido mandarte el código. Inténtalo de nuevo.') } : { ok: true };
  }, [email, pedirToken]);

  const reenviar = useCallback(() => mandarCodigo(motivo), [mandarCodigo, motivo]);
  const alFallar = useCallback(() => setDigitos(VACIO()), []);
  const codigo = useCodigoDelCorreo(email, reenviar, () => {
    if (motivo === 'olvido') { setPass(''); setPaso('clave'); } else alEntrar();
  }, { alFallar, contrasena: pass });

  const abrirCodigo = (para: Motivo) => {
    setError(''); setMotivo(para); setDigitos(VACIO());
    retenerRef.current = para === 'olvido';
    setPaso('codigo');
    codigo.anotarEnvio();
  };

  const pedirCodigo = async (para: Motivo) => {
    if (!emailValido(email)) { setError('Escribe tu email'); return; }
    setError(''); setCargando(true);
    const r = await mandarCodigo(para);
    setCargando(false);
    if ('error' in r) { setError(r.error); return; }
    abrirCodigo(para);
  };

  const entrar = async () => {
    if (!emailValido(email)) { setError('Escribe tu email'); return; }
    if (!pass) { setError('Escribe tu contraseña'); return; }
    setError(''); setCargando(true);
    const token = await pedirToken();
    if (token === null) { setCargando(false); setError(ERROR_CAPTCHA); return; }
    const { error: e } = await supabasePortal.auth.signInWithPassword({ email: email.trim(), password: pass, options: { captchaToken: token || undefined } });
    if (token) captchaGastado();
    setCargando(false);
    if (e) { setError(mensaje(e.message, 'No se ha podido entrar. Inténtalo de nuevo en unos segundos.')); return; }
    alEntrar();
  };

  // Paso 1 del alta: el email y las condiciones. La contraseña va en el siguiente.
  const seguirAlta = () => {
    const falta = !emailValido(email) ? 'Escribe tu email' : acepta ? null : 'Marca que aceptas la política de privacidad y los términos';
    if (falta) { setError(falta); return; }
    ir('crear-clave');
  };

  const registrar = async () => {
    const falta = motivoClaveDeAlta(pass);
    if (falta) { setError(falta); return; }
    setError(''); setCargando(true);
    const token = await pedirToken();
    if (token === null) { setCargando(false); setError(ERROR_CAPTCHA); return; }
    const { data, error: e } = await supabasePortal.auth.signUp({
      email: email.trim(), password: pass,
      options: { captchaToken: token || undefined },
    });
    if (token) captchaGastado();
    setCargando(false);
    if (e) { setError(mensaje(e.message, 'No se ha podido crear la cuenta. Inténtalo de nuevo en unos segundos.')); return; }
    // Con un email que ya tiene cuenta, gotrue contesta sin identidades y no manda nada.
    if (data.user && data.user.identities?.length === 0) { setError('Ya hay una cuenta con ese email. Inicia sesión.'); return; }
    if (data.session) { alEntrar(); return; }
    abrirCodigo('alta');
  };

  const guardarClave = async () => {
    const falta = motivoClaveDeAlta(pass);
    if (falta) { setError(falta); return; }
    setError(''); setCargando(true);
    const { error: e } = await supabasePortal.auth.updateUser({ password: pass });
    setCargando(false);
    if (e) { setError(mensaje(e.message, 'No se ha podido guardar la contraseña. Inténtalo de nuevo.')); return; }
    retenerRef.current = false;
    alEntrar();
  };

  if (paso === 'bienvenida') {
    return (
      <main className="acc acc-bienvenida" data-testid="bienvenida">
        <div className="acc-marca">
          <h1>tentare</h1>
          <p>Tu bienestar, a tu ritmo.</p>
        </div>
        <button type="button" className="acc-boton acc-claro" onClick={() => ir('crear')}>Registrarse</button>
        <button type="button" className="acc-boton" onClick={() => ir('entrar')}>Iniciar sesión</button>
        <Link href="/app/buscar" className="acc-sincuenta">Ver estudios sin cuenta</Link>
      </main>
    );
  }

  const sociales = (verbo: string, separador: string) => (
    <>
      <p className="acc-o"><span>{separador}</span></p>
      <BotonGoogle texto={`${verbo} con Google`} disabled={cargando} onEntrado={() => undefined} onError={setError} />
      <BotonApple texto={`${verbo} con Apple`} claro disabled={cargando} onEntrado={() => undefined} onError={setError} />
    </>
  );
  const aviso = error && <p className="acc-error" role="alert">{error}</p>;
  const campoEmail = (
    <label className="acc-campo">
      <span>Email</span>
      <input type="email" inputMode="email" autoCapitalize="none" autoComplete="username email" placeholder="tu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
    </label>
  );
  const atras = (a: Paso) => (
    <button type="button" className="acc-atras" aria-label="Atrás" onClick={() => ir(a)}><ChevronLeft size={22} aria-hidden /></button>
  );

  return (
    <main className="acc">
      {paso === 'entrar' && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void entrar(); }}>
          {atras('bienvenida')}
          <h1>Iniciar sesión</h1>
          <p className="acc-sub">Vuelve a tu espacio. Tus clases y tu comunidad te esperan.</p>
          {aviso}
          {campoEmail}
          <Clave etiqueta="Contraseña" valor={pass} alCambiar={setPass} />
          <button type="button" className="acc-enlace" disabled={cargando} onClick={() => void pedirCodigo('olvido')}>¿Has olvidado la contraseña?</button>
          <button type="submit" className="acc-boton" disabled={cargando}>{cargando ? 'Un momento…' : 'Iniciar sesión'}</button>
          <button type="button" className="acc-enlace acc-fino" disabled={cargando} onClick={() => void pedirCodigo('entrar')}>Entrar con un código por email</button>
          {sociales('Continuar', 'o continúa con')}
          <p className="acc-pie">¿No tienes cuenta? <button type="button" onClick={() => ir('crear')}>Registrarse</button></p>
        </form>
      )}

      {paso === 'crear' && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); seguirAlta(); }}>
          {atras('bienvenida')}
          <Progreso paso={1} />
          <h1>Crear cuenta</h1>
          <p className="acc-sub">Tu primer paso hacia más movimiento y tiempo para ti.</p>
          {aviso}
          {campoEmail}
          <div className="acc-acepto">
            <input id="acc-acepto" type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
            <label htmlFor="acc-acepto">
              Acepto la <Link href="/privacidad" target="_blank">política de privacidad</Link> y los <Link href="/terminos" target="_blank">términos de uso</Link>.
            </label>
          </div>
          <button type="submit" className="acc-boton" disabled={cargando}>Continuar</button>
          {sociales('Registrarse', 'o regístrate con')}
          <p className="acc-pie">¿Ya tienes cuenta? <button type="button" onClick={() => ir('entrar')}>Iniciar sesión</button></p>
        </form>
      )}

      {paso === 'crear-clave' && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void registrar(); }}>
          {atras('crear')}
          <Progreso paso={2} />
          <h1>Crea tu contraseña</h1>
          <p className="acc-sub">Para volver a entrar en {email.trim()}.</p>
          {aviso}
          <Clave etiqueta="Contraseña" valor={pass} alCambiar={setPass} nueva />
          <p className="acc-ayuda">Mínimo 8 caracteres, con una letra y un número.</p>
          <button type="submit" className="acc-boton acc-abajo" disabled={cargando}>{cargando ? 'Un momento…' : 'Registrarse'}</button>
        </form>
      )}

      {paso === 'codigo' && (
        <form noValidate className="acc-codigo" onSubmit={(e) => { e.preventDefault(); void codigo.verificar(); }}>
          {atras(motivo === 'alta' ? 'crear' : 'entrar')}
          {motivo === 'alta' && <Progreso paso={3} />}
          <h1>Verifica tu email</h1>
          <p className="acc-sub">Te hemos enviado un código a<br /><b>{email.trim()}</b></p>
          {codigo.error && <p className="acc-error" role="alert">{codigo.error}</p>}
          <OtpInput
            apariencia="app" autoFocus valor={digitos} error={Boolean(codigo.error)} disabled={codigo.verificando}
            testIdPrimera="codigo-correo"
            onCambiar={(d) => { setDigitos(d); codigo.escribir(d.join('')); }}
          />
          <p className="acc-reenviar">¿No has recibido el email?</p>
          <button type="button" className="acc-enlace" onClick={() => void codigo.pedirOtro()} disabled={codigo.espera > 0 || codigo.reenviando}>
            {codigo.reenviando ? 'Enviando…' : codigo.espera > 0 ? `Reenviar código en ${codigo.espera} s` : 'Reenviar código'}
          </button>
          <button type="submit" className="acc-boton acc-abajo" disabled={codigo.verificando || digitos.join('').length < LONGITUD_OTP}>
            {codigo.verificando ? 'Un momento…' : 'Verificar email'}
          </button>
        </form>
      )}

      {paso === 'clave' && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void guardarClave(); }}>
          <h1>Nueva contraseña</h1>
          <p className="acc-sub">Ya has entrado. Elige la contraseña que usarás a partir de ahora.</p>
          {aviso}
          <Clave etiqueta="Contraseña nueva" valor={pass} alCambiar={setPass} nueva />
          <p className="acc-ayuda">Mínimo 8 caracteres, con una letra y un número.</p>
          <button type="submit" className="acc-boton" disabled={cargando}>{cargando ? 'Un momento…' : 'Guardar'}</button>
          <button type="button" className="acc-enlace" onClick={() => { retenerRef.current = false; alEntrar(); }}>Ahora no</button>
        </form>
      )}
      {captcha}
    </main>
  );
}
