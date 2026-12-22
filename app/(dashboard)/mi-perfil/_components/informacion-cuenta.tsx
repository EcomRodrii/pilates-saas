'use client';

// «Información de la cuenta»: quién eres (foto, nombre, email, rol) y, en «Gestionar»,
// la foto, el memoji y tus datos.

import { useCallback, useRef, useState } from 'react';
import { Camera, Check, Loader2, Trash2 } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useAuth } from '@/lib/auth-context';
import { ProfileAvatar, AvatarPicker } from '@/components/ui/profile-avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { subirFotoAdmin, eliminarFotoAdmin, subirFotoInstructor, eliminarFotoInstructor, validarFotoPerfil } from '@/lib/portal-storage';
import { inputCls, labelCls } from '@/components/configuracion/estilos';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import type { MostrarToast } from '@/components/ui/toast';
import { Insignia, Mensaje, Tarjeta, pildora } from './piezas';

export function InformacionCuenta({ showToast }: { showToast: MostrarToast }) {
  const { studio, instructores } = useStudio();
  const { user } = useAuth();
  const [abierto, setAbierto] = useState(false);

  const yo = instructores.find(i => i.authUserId === user?.id) ?? null;
  const rol = yo?.rol ?? 'PROPIETARIO';
  const rolInfo = ETIQUETA_ROL[rol] ?? ETIQUETA_ROL.PROPIETARIO;
  const meta = user?.user_metadata as { nombre?: string; apellidos?: string } | undefined;
  const nombre = yo?.nombre ?? [meta?.nombre, meta?.apellidos].filter(Boolean).join(' ');

  return (
    <section className="space-y-2">
      <h2 className="text-[14px] font-semibold text-foreground">Información de la cuenta</h2>
      <Tarjeta>
        <div className="flex flex-wrap items-center gap-3 py-4">
          <ProfileAvatar avatarId={yo ? yo.avatar : studio?.avatarAdmin} fotoUrl={yo ? yo.fotoUrl : studio?.fotoUrl} nombre={nombre || user?.email || 'Cuenta'} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-foreground">{nombre || 'Sin nombre'}</p>
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
              {user?.email}
              {user?.email_confirmed_at && <Insignia><Check size={12} aria-hidden />Verificado</Insignia>}
              <Insignia>{rolInfo.label}</Insignia>
            </p>
          </div>
          <button type="button" className={pildora} onClick={() => setAbierto(true)}>Gestionar</button>
        </div>
      </Tarjeta>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tus datos</DialogTitle>
            <DialogDescription>Tu nombre y tu foto en el panel.</DialogDescription>
          </DialogHeader>
          {/* Se monta al abrir: los campos salen siempre de lo que hay guardado. */}
          {abierto && <Datos showToast={showToast} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Datos({ showToast }: { showToast: MostrarToast }) {
  const { studio, updateAvatarAdmin, updateStudio, instructores, updateInstructor } = useStudio();
  const { user, updateProfile } = useAuth();
  const yo = instructores.find(i => i.authUserId === user?.id) ?? null;
  const meta = user?.user_metadata as { nombre?: string; apellidos?: string } | undefined;

  // Con ficha de equipo se edita la ficha; sin ella (la propietaria, lo normal), la cuenta.
  const [form, setForm] = useState({
    nombre: yo?.nombre ?? meta?.nombre ?? '', apellidos: meta?.apellidos ?? '',
    email: yo?.email ?? user?.email ?? '', telefono: yo?.telefono ?? '',
  });
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // La foto es de QUIEN ha entrado: con ficha propia va a su fila, no a la del estudio.
  const avatarId = yo ? yo.avatar : studio?.avatarAdmin;
  const fotoUrl = yo ? yo.fotoUrl : studio?.fotoUrl;

  async function cambiarFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || (!yo && !studio)) return;
    const invalido = validarFotoPerfil(file);
    if (invalido) { setError(invalido); return; }
    setError(''); setSubiendo(true);
    const result = yo ? await subirFotoInstructor(yo.id, file) : await subirFotoAdmin(studio!.id, file);
    setSubiendo(false);
    if ('error' in result) { setError(result.error); return; }
    const res = yo ? await updateInstructor(yo.id, { fotoUrl: result.url }) : await updateStudio({ fotoUrl: result.url });
    if (!res.ok) { setError(res.error); return; }
    showToast('Foto actualizada');
  }

  async function quitarFoto() {
    if (!yo && !studio) return;
    setSubiendo(true);
    const result = yo ? await eliminarFotoInstructor(yo.id) : await eliminarFotoAdmin(studio!.id);
    setSubiendo(false);
    if ('error' in result) { setError(result.error); return; }
    const res = yo ? await updateInstructor(yo.id, { fotoUrl: null }) : await updateStudio({ fotoUrl: null });
    if (!res.ok) setError(res.error);
  }

  // useCallback: AvatarPicker está memoizado y se re-renderizaría en cada tecla.
  const cambiarAvatar = useCallback(async (id: string | null) => {
    const res = yo ? await updateInstructor(yo.id, { avatar: id }) : await updateAvatarAdmin(id);
    if (res.ok) showToast('Avatar actualizado');
    else showToast(res.error, { variant: 'error' });
  }, [yo, updateInstructor, updateAvatarAdmin, showToast]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setGuardando(true); setError('');
    let fallo: string | null = null;
    if (yo) {
      const res = await updateInstructor(yo.id, { nombre: form.nombre.trim(), email: form.email.trim() || null, telefono: form.telefono.trim() || null });
      if (!res.ok) fallo = res.error;
    } else {
      ({ error: fallo } = await updateProfile({ nombre: form.nombre.trim(), apellidos: form.apellidos.trim() }));
    }
    setGuardando(false);
    if (fallo) { setError(fallo); return; }
    showToast('Perfil actualizado');
  }

  const campo = (id: keyof typeof form, etiqueta: string, tipo = 'text') => (
    <div>
      <label htmlFor={`perfil-${id}`} className={labelCls}>{etiqueta}</label>
      <input id={`perfil-${id}`} type={tipo} className={inputCls} value={form[id]} onChange={e => setForm(f => ({ ...f, [id]: e.target.value }))} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <ProfileAvatar avatarId={avatarId} fotoUrl={fotoUrl} nombre={form.nombre || 'Cuenta'} size="lg" />
          {subiendo && <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40"><Loader2 size={18} className="animate-spin text-white" aria-label="Subiendo" /></span>}
        </div>
        <button type="button" className={pildora} onClick={() => fileRef.current?.click()} disabled={subiendo}>
          <Camera size={14} aria-hidden />Subir foto
        </button>
        {fotoUrl && (
          <button type="button" className={pildora} onClick={() => void quitarFoto()} disabled={subiendo}>
            <Trash2 size={14} aria-hidden />Quitar foto
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" onChange={cambiarFoto} className="hidden" />
      </div>
      {yo && <p className="text-[12px] text-muted-foreground">Sube una foto de tu cara: es la que verán tus compañeras en el equipo.</p>}
      <AvatarPicker value={avatarId ?? null} onChange={cambiarAvatar} />
      <form onSubmit={guardar} className="space-y-3">
        {campo('nombre', 'Nombre')}
        {yo ? (
          <>
            {campo('email', 'Email de contacto en el equipo', 'email')}
            {campo('telefono', 'Teléfono', 'tel')}
          </>
        ) : campo('apellidos', 'Apellidos')}
        <Mensaje msg={error ? { texto: error, error: true } : null} />
        <Button type="submit" className="rounded-full" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cambios'}</Button>
      </form>
    </div>
  );
}
