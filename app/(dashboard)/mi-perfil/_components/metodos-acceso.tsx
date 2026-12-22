'use client';

// «Métodos de inicio de sesión»: email de acceso, contraseña, Google y la
// verificación en dos pasos. Solo lo que Supabase Auth hace de verdad.

import { useState } from 'react';
import { ChevronRight, Lock, Mail, Trash2 } from 'lucide-react';
import { useCuenta } from '@/components/auth/use-cuenta';
import { BloqueDobleFactor } from '@/components/auth/bloque-doble-factor';
import { GoogleIcon } from '@/components/icons/brand-icons';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { inputCls, labelCls } from '@/components/configuracion/estilos';
import { supabase } from '@/lib/db/supabase';
import { cortarAvisosDeOtros } from '@/lib/auth/cortar-avisos';
import { Bloque, Fila, Insignia, Mensaje, fechaLarga, pildora } from './piezas';

export function MetodosAcceso({ onDosPasos, onCambio }: { onDosPasos: (activa: boolean) => void; onCambio: () => void }) {
  const cuenta = useCuenta();
  const { user, tieneGoogle, tieneEmail, puedeDesconectarGoogle, conectandoAcceso, accesoMsg, conectarGoogle, desconectarGoogle } = cuenta;
  const [dialogo, setDialogo] = useState<'email' | 'password' | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const google = user?.identities?.find(i => i.provider === 'google');

  async function cambiarPassword(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    if (!await cuenta.cambiarPassword()) return;
    // Supabase ya las cierra al cambiar la contraseña; se pide también aquí para que
    // la frase del diálogo no dependa de eso.
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    if (error) setAviso({ texto: 'La contraseña ha cambiado, pero no hemos podido confirmar el cierre de las demás sesiones. Míralo abajo, en «Dispositivos».', error: true });
    else if (!await cortarAvisosDeOtros((await supabase.auth.getSession()).data.session?.access_token)) {
      setAviso({ texto: 'La contraseña ha cambiado, pero no hemos podido quitar los avisos de tus demás dispositivos. Pulsa «Cerrar las demás sesiones» abajo.', error: true });
    }
    onCambio();
  }

  const campoClave = (id: 'actual' | 'nueva' | 'confirmar', etiqueta: string, auto: string) => (
    <div>
      <label htmlFor={`perfil-password-${id}`} className={labelCls}>{etiqueta}</label>
      <input id={`perfil-password-${id}`} type="password" autoComplete={auto} className={inputCls}
        value={cuenta.passwordForm[id]} onChange={e => cuenta.setPasswordForm(f => ({ ...f, [id]: e.target.value }))} />
    </div>
  );

  return (
    <Bloque titulo="Métodos de inicio de sesión" frase="Cómo puedes entrar en tu cuenta. Puedes tener varios a la vez.">
      <div className="divide-y divide-border">
        <Fila icono={<Mail size={16} />} titulo="Email de acceso" detalle={user?.email}>
          <button type="button" className={pildora} onClick={() => setDialogo('email')}>Cambiar email<ChevronRight size={14} aria-hidden /></button>
        </Fila>
        {/* El botón sale siempre: sin identidad de email no se puede saber si hay contraseña
            (una cuenta de Google puede haberse creado una después). */}
        <Fila icono={<Lock size={16} />} titulo="Contraseña"
          detalle={tieneEmail ? undefined : '¿No tienes o no la recuerdas? Cierra sesión y usa «He olvidado mi contraseña».'}>
          <button type="button" className={pildora} onClick={() => { setAviso(null); setDialogo('password'); }}>Cambiar contraseña<ChevronRight size={14} aria-hidden /></button>
        </Fila>
        <div id="google">
          <Fila icono={<GoogleIcon size={15} />} titulo="Google"
            insignia={tieneGoogle ? <Insignia tono="exito">Conectado</Insignia> : null}
            detalle={google?.created_at ? `Inicio de sesión con Google · Conectado el ${fechaLarga(google.created_at)}` : undefined}>
            {!tieneGoogle ? (
              <button type="button" className={pildora} onClick={() => void conectarGoogle()} disabled={conectandoAcceso}>
                {conectandoAcceso ? 'Conectando…' : 'Conectar Google'}
              </button>
            ) : puedeDesconectarGoogle ? (
              <button type="button" className={pildora} onClick={() => void desconectarGoogle()} disabled={conectandoAcceso}>
                <Trash2 size={14} aria-hidden />{conectandoAcceso ? 'Un momento…' : 'Desconectar'}
              </button>
            ) : (
              <span className="text-[12px] text-muted-foreground">Añade otro método antes de desconectarlo</span>
            )}
          </Fila>
          {accesoMsg && <div className="pb-2"><Mensaje msg={accesoMsg} /></div>}
        </div>
        <div id="doble-factor"><BloqueDobleFactor onEstado={onDosPasos} /></div>
      </div>

      <Dialog open={dialogo === 'email'} onOpenChange={v => setDialogo(v ? 'email' : null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cambiar email de acceso</DialogTitle>
            <DialogDescription>Ahora entras con {user?.email}.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); void cuenta.cambiarEmail(); }}>
            <div>
              <label htmlFor="perfil-nuevo-email" className={labelCls}>Nuevo email</label>
              <input id="perfil-nuevo-email" type="email" autoComplete="email" className={inputCls}
                value={cuenta.nuevoEmail} onChange={e => cuenta.setNuevoEmail(e.target.value)} />
            </div>
            <Mensaje msg={cuenta.emailMsg} />
            <Button type="submit" className="rounded-full" disabled={cuenta.cambiandoEmail || !cuenta.nuevoEmail.trim()}>
              {cuenta.cambiandoEmail ? 'Enviando…' : 'Cambiar email'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogo === 'password'} onOpenChange={v => setDialogo(v ? 'password' : null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cambiar contraseña</DialogTitle>
            <DialogDescription>Mínimo 8 caracteres. Al cambiarla se cierra la sesión en tus demás dispositivos.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={cambiarPassword}>
            {campoClave('actual', 'Contraseña actual', 'current-password')}
            {campoClave('nueva', 'Nueva contraseña', 'new-password')}
            {campoClave('confirmar', 'Confirmar nueva contraseña', 'new-password')}
            {cuenta.pideCodigo && (
              <div>
                <label htmlFor="perfil-password-codigo" className={labelCls}>Código del correo</label>
                <input id="perfil-password-codigo" inputMode="numeric" autoComplete="one-time-code" className={inputCls}
                  value={cuenta.codigoPassword} onChange={e => cuenta.setCodigoPassword(e.target.value)} />
                <p className="mt-1 text-[12px] text-muted-foreground">Caduca en unos minutos. Para recibir otro, déjalo vacío y vuelve a pulsar.</p>
              </div>
            )}
            {cuenta.captcha}
            <Mensaje msg={cuenta.passwordMsg} />
            <Mensaje msg={aviso} />
            <Button type="submit" className="rounded-full"
              disabled={cuenta.cambiandoPassword || !cuenta.passwordForm.actual || !cuenta.passwordForm.nueva || !cuenta.passwordForm.confirmar}>
              {cuenta.cambiandoPassword ? 'Cambiando…' : 'Cambiar contraseña'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </Bloque>
  );
}
