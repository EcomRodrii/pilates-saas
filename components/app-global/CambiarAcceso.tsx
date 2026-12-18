'use client';

// Cambiar el email y la contraseña de la cuenta desde «Información personal» (pedido del fundador, 19-dic).
//
// Email: `updateUser({ email })` y Supabase manda el enlace de confirmación. Hasta que se abre, la cuenta
// sigue con el email de antes (con «cambio seguro» activo en el proyecto, hay que confirmar en los dos).
// Contraseña: un código al email de la cuenta (`reauthenticate`) y la nueva con ese código (`nonce`). Sirve
// también a quien entró con Apple, Google o un enlace y nunca tuvo contraseña.
//
// ⚠️ Que el servidor EXIJA el código depende de «Secure password change» en Supabase (Auth → Email). Sin él,
// gotrue acepta la contraseña sin mirar el código: la pantalla lo pide igual, pero no es una cerradura.
import { useState } from 'react';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { MINIMO_PASSWORD, motivoClaveDeAlta } from '@/lib/student/password-regla';

type Mensaje = { tipo: 'ok' | 'error'; texto: string } | null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lo que devuelve gotrue, dicho para ella. Nunca el texto en inglés tal cual. */
export function mensajeAcceso(m: string | undefined, porDefecto: string): string {
  const t = (m ?? '').toLowerCase();
  if (/rate limit|only request this after|too many/.test(t)) return 'Has pedido muchos seguidos. Espera un minuto e inténtalo de nuevo.';
  if (/expired|invalid.*(token|otp|nonce)|(token|otp|nonce).*invalid/.test(t)) return 'El código no es correcto o ha caducado. Pide otro.';
  if (/already (been )?registered|email.*exists|exists.*email/.test(t)) return 'Ese email no está disponible. Prueba con otro.';
  if (/same.*password|different from the old/.test(t)) return 'La nueva contraseña tiene que ser distinta de la anterior.';
  if (/weak|pwned|leaked/.test(t)) return 'Esa contraseña es poco segura. Elige otra.';
  return porDefecto;
}

/** El email de la cuenta, con «Cambiar» que pide el nuevo y manda el enlace de confirmación. */
export function CambiarEmail({ email }: { email: string }) {
  const [abierto, setAbierto] = useState(false);
  const [nuevo, setNuevo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje>(null);

  const enviar = async () => {
    const e = nuevo.trim().toLowerCase();
    if (!EMAIL.test(e)) { setMensaje({ tipo: 'error', texto: 'Escribe un email válido.' }); return; }
    if (e === email.toLowerCase()) { setMensaje({ tipo: 'error', texto: 'Ese ya es tu email.' }); return; }
    setOcupado(true); setMensaje(null);
    const { data, error } = await supabasePortal.auth.updateUser({ email: e }, { emailRedirectTo: `${window.location.origin}/app` });
    setOcupado(false);
    if (error) { setMensaje({ tipo: 'error', texto: mensajeAcceso(error.message, 'No se ha podido cambiar el email. Inténtalo de nuevo.') }); return; }
    // Se lee de la respuesta, no se supone: si sigue el de antes, está pendiente de confirmar.
    const pendiente = data.user?.email?.toLowerCase() !== e;
    setMensaje({ tipo: 'ok', texto: pendiente
      ? `Te hemos enviado un enlace a ${e}. Tu email cambia cuando lo abras (mira también en spam).`
      : 'Email cambiado.' });
    setAbierto(false); setNuevo('');
  };

  return (
    <div className="gl-acceso" data-cambiar="email">
      <label className="gl-dato">
        <span>Email</span>
        <input value={email} disabled readOnly />
      </label>
      {!abierto && <button type="button" className="gl-enlace gl-acceso__abrir" onClick={() => { setAbierto(true); setMensaje(null); }}>Cambiar email</button>}
      {abierto && (
        <div className="gl-acceso__paso">
          <label className="gl-dato">
            <span>Email nuevo</span>
            <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={nuevo} onChange={(ev) => { setNuevo(ev.target.value); setMensaje(null); }} />
          </label>
          <p className="gl-nota">Te mandaremos un enlace para confirmarlo. Hasta entonces entras con el de ahora.</p>
          <div className="gl-acceso__botones">
            <button type="button" className="gl-boton gl-claro" disabled={ocupado} onClick={() => { setAbierto(false); setNuevo(''); setMensaje(null); }}>Cancelar</button>
            <button type="button" className="gl-boton" disabled={ocupado || !nuevo.trim()} onClick={() => void enviar()}>{ocupado ? 'Un momento…' : 'Enviar enlace'}</button>
          </div>
        </div>
      )}
      {mensaje && <p role={mensaje.tipo === 'error' ? 'alert' : 'status'} className={mensaje.tipo === 'error' ? 'gl-fallo' : 'gl-nota'}>{mensaje.texto}</p>}
    </div>
  );
}

/** «Contraseña»: un código a su email y, con él, la nueva. */
export function CambiarContrasena({ email }: { email: string }) {
  const [paso, setPaso] = useState<'cerrado' | 'codigo'>('cerrado');
  const [codigo, setCodigo] = useState('');
  const [clave, setClave] = useState('');
  const [repetida, setRepetida] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje>(null);

  const pedirCodigo = async () => {
    setOcupado(true); setMensaje(null);
    const { error } = await supabasePortal.auth.reauthenticate();
    setOcupado(false);
    if (error) { setMensaje({ tipo: 'error', texto: mensajeAcceso(error.message, 'No hemos podido enviarte el código. Inténtalo de nuevo.') }); return; }
    setPaso('codigo');
    setMensaje({ tipo: 'ok', texto: `Te hemos enviado un código a ${email}.` });
  };

  const guardar = async () => {
    const c = codigo.replace(/\s/g, '');
    if (!/^\d{6,10}$/.test(c)) { setMensaje({ tipo: 'error', texto: 'Escribe el código que te hemos enviado.' }); return; }
    const falta = motivoClaveDeAlta(clave);
    if (falta) { setMensaje({ tipo: 'error', texto: falta }); return; }
    if (clave !== repetida) { setMensaje({ tipo: 'error', texto: 'Las dos contraseñas no coinciden.' }); return; }
    setOcupado(true); setMensaje(null);
    const { error } = await supabasePortal.auth.updateUser({ password: clave, nonce: c });
    setOcupado(false);
    if (error) { setMensaje({ tipo: 'error', texto: mensajeAcceso(error.message, 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.') }); return; }
    setPaso('cerrado'); setCodigo(''); setClave(''); setRepetida('');
    setMensaje({ tipo: 'ok', texto: 'Contraseña cambiada.' });
  };

  return (
    <div className="gl-acceso" data-cambiar="contrasena">
      <span className="gl-acceso__titulo">Contraseña</span>
      {paso === 'cerrado' && (
        <button type="button" className="gl-enlace gl-acceso__abrir" disabled={ocupado} onClick={() => void pedirCodigo()}>
          {ocupado ? 'Enviando el código…' : 'Cambiar contraseña'}
        </button>
      )}
      {paso === 'codigo' && (
        <div className="gl-acceso__paso">
          <label className="gl-dato">
            <span>Código del email</span>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={codigo} onChange={(ev) => { setCodigo(ev.target.value); setMensaje(null); }} />
          </label>
          <label className="gl-dato">
            <span>Nueva contraseña</span>
            <input type="password" autoComplete="new-password" minLength={MINIMO_PASSWORD} value={clave} onChange={(ev) => { setClave(ev.target.value); setMensaje(null); }} />
          </label>
          <label className="gl-dato">
            <span>Repite la contraseña</span>
            <input type="password" autoComplete="new-password" value={repetida} onChange={(ev) => { setRepetida(ev.target.value); setMensaje(null); }} />
          </label>
          <div className="gl-acceso__botones">
            <button type="button" className="gl-boton gl-claro" disabled={ocupado} onClick={() => { setPaso('cerrado'); setCodigo(''); setClave(''); setRepetida(''); setMensaje(null); }}>Cancelar</button>
            <button type="button" className="gl-boton" disabled={ocupado || !codigo || !clave || !repetida} onClick={() => void guardar()}>{ocupado ? 'Un momento…' : 'Guardar'}</button>
          </div>
          <button type="button" className="gl-enlace gl-suave" disabled={ocupado} onClick={() => void pedirCodigo()}>Enviarme otro código</button>
        </div>
      )}
      {mensaje && <p role={mensaje.tipo === 'error' ? 'alert' : 'status'} className={mensaje.tipo === 'error' ? 'gl-fallo' : 'gl-nota'}>{mensaje.texto}</p>}
    </div>
  );
}
