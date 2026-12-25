'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { KeyRound, Mail, MessageCircle, Pencil, ShieldCheck, ShieldOff, ShieldPlus, UserCheck, UserRound } from 'lucide-react';
import { Bloque, BOTON_SUAVE, Cargando, EtiquetaEstado, Fallo, PaginaUsuarios, TARJETA } from '@/components/usuarios/piezas';
import { pedirUsuarios, useUsuarios } from '@/components/usuarios/use-usuarios';
import { TablaActividad } from '@/components/usuarios/actividad';
import { CambiarRolDialog, EditarDatosDialog, TransferirDialog } from '@/components/usuarios/dialogos';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MenuAcciones, type AccionMenu } from '@/components/ui/menu-acciones';
import { Toast, useToast } from '@/components/ui/toast';
import { invitarAlEquipo } from '@/lib/api-client';
import { enlaceInvitacionWhatsApp } from '@/lib/equipo/invitacion-whatsapp';
import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { useStudio } from '@/lib/studio-context';
import { origenPublico } from '@/lib/legal-info';
import { ETIQUETA_ROL } from '@/lib/permisos-reglas';
import { DONDE_TRABAJA } from '@/lib/usuarios/roles';
import { ERROR_RED } from '@/lib/errores';
import { cn } from '@/lib/utils';

const sinSuscripcion = () => () => {};

export default function UsuarioPage() {
  const { id } = useParams<{ id: string }>();
  const { datos, error, recargar } = useUsuarios();
  const { studio } = useStudio();
  const avisarPorWhatsApp = useInterruptor('invitarWhatsApp', studio?.id);
  const origenPestana = useSyncExternalStore(sinSuscripcion, () => window.location.origin, () => '');
  const origen = origenPublico(process.env.NEXT_PUBLIC_APP_URL || origenPestana);
  const { message, variant, show, showError, dismiss } = useToast();
  const [dialogo, setDialogo] = useState<'rol' | 'datos' | 'quitar' | 'propiedad' | 'reactivar' | null>(null);
  const [invitada, setInvitada] = useState(false);
  const [version, setVersion] = useState(0);

  const miga = [{ nombre: 'Usuarios', href: '/configuracion/usuarios' }];
  if (error) return <PaginaUsuarios titulo="Usuario" migas={miga}><Fallo mensaje={error} reintentar={recargar} /></PaginaUsuarios>;
  if (!datos) return <Cargando />;
  const u = datos.usuarios.find(x => x.id === id);
  if (!u) return <PaginaUsuarios titulo="Usuario" migas={miga}><div className={cn(TARJETA, 'p-6 text-center text-sm')}>Este usuario no existe o no tiene acceso al panel.</div></PaginaUsuarios>;

  const cerrar = () => setDialogo(null);
  const hecho = (mensaje: string) => { cerrar(); show(mensaje); setVersion(v => v + 1); recargar(); };

  async function cambiarAcceso(accion: 'quitar' | 'devolver') {
    const r = await pedirUsuarios('/api/usuarios/acceso', { method: 'POST', body: { instructorId: u!.id, accion } });
    if (r.ok) hecho(accion === 'quitar' ? 'Acceso quitado' : 'Acceso devuelto');
    else showError(r.error);
  }

  async function reactivar() {
    const r = await pedirUsuarios('/api/equipo', { method: 'PATCH', body: { id: u!.id, changes: { activo: true } } });
    if (r.ok) hecho('Ficha reactivada'); else showError(r.error);
  }

  async function invitar() {
    const res = await invitarAlEquipo(u!.id).catch(() => ({ error: ERROR_RED }));
    if ('ok' in res) { setInvitada(true); hecho(`Invitación enviada a ${res.email}`); }
    else showError(res.error);
  }

  const slug = studio?.slug?.trim();
  const whatsApp = avisarPorWhatsApp && u.puedeInvitar && slug && origen
    ? enlaceInvitacionWhatsApp({
      nombre: u.nombre, rol: u.rol, activo: true, email: u.email, telefono: u.telefono,
      estudio: studio?.nombre ?? '', urlApp: `${origen}/portal/${encodeURIComponent(slug)}/acceso/elegir`, invitacionEnviada: invitada,
    })
    : null;

  const soyLaDuena = datos.yo.esDuena;
  const acciones: AccionMenu[] = [
    ...(u.puedeCambiarRol && u.estado === 'DE_BAJA' ? [{ texto: 'Reactivar', icono: UserCheck, onClick: () => setDialogo('reactivar') }] : []),
    ...(u.puedeCambiarRol ? [{ texto: 'Cambiar rol', icono: KeyRound, onClick: () => setDialogo('rol') }] : []),
    ...(u.puedeInvitar ? [{ texto: 'Enviar invitación', icono: Mail, onClick: () => void invitar() }] : []),
    ...(whatsApp ? [{ texto: 'Avisar por WhatsApp', icono: MessageCircle, onClick: () => { window.open(whatsApp, '_blank', 'noopener'); } }] : []),
    ...(u.puedeCambiarAcceso && u.estado !== 'SIN_ACCESO' ? [{ texto: 'Quitar acceso', icono: ShieldOff, peligro: true, separar: true, onClick: () => setDialogo('quitar') }] : []),
    ...(u.puedeCambiarAcceso && u.estado === 'SIN_ACCESO' ? [{ texto: 'Devolver acceso', icono: ShieldPlus, onClick: () => void cambiarAcceso('devolver') }] : []),
    ...(soyLaDuena && !u.esDuena && u.estado === 'ACTIVO' ? [{ texto: 'Transferir la propiedad', icono: ShieldCheck, peligro: true, separar: true, onClick: () => setDialogo('propiedad') }] : []),
  ];
  const puedeEditarDatos = u.id !== 'duena' && !u.esYo && !u.esDuena && (datos.yo.rol === 'PROPIETARIO' || u.puedeCambiarRol);

  return (
    <PaginaUsuarios titulo={u.nombre} etiqueta={<EtiquetaEstado estado={u.estado} />} migas={miga}>
      <Bloque titulo={u.esDuena ? 'Cuenta propietaria' : 'Datos'}>
        <div className={cn(TARJETA, 'flex items-center gap-3 p-3')}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--pn-superficie-3,var(--muted))]"><UserRound size={16} aria-hidden /></span>
          <div className="min-w-0 flex-1 text-[length:var(--pn-letra,0.8125rem)]">
            <p className="truncate font-medium text-foreground">{u.nombre}</p>
            <p className="truncate text-muted-foreground">{[u.email ?? 'Sin correo', u.telefono].filter(Boolean).join(' · ')}</p>
          </div>
          {u.esYo ? (
            <Link href="/mi-perfil" aria-label="Editar mis datos" className={cn(BOTON_SUAVE, 'size-10 px-0 md:pointer-fine:size-8')}><Pencil size={14} aria-hidden /></Link>
          ) : puedeEditarDatos && (
            <button type="button" aria-label="Editar datos" onClick={() => setDialogo('datos')} className={cn(BOTON_SUAVE, 'size-10 px-0 md:pointer-fine:size-8')}><Pencil size={14} aria-hidden /></button>
          )}
        </div>
      </Bloque>

      <Bloque titulo="Roles" frase="Asigna roles para otorgar permisos.">
        <div className={cn(TARJETA, 'flex items-center gap-3 p-4')}>
          <div className="min-w-0 flex-1 text-[length:var(--pn-letra,0.8125rem)]">
            <Link href={`/configuracion/usuarios/roles/${u.rol}`} className="font-medium text-foreground hover:underline">{ETIQUETA_ROL[u.rol].label}</Link>
            <p className="text-muted-foreground">{DONDE_TRABAJA[u.rol]}{u.daClases ? ' · Da clases' : ''}</p>
          </div>
          {acciones.length > 0 && <MenuAcciones acciones={acciones} etiqueta="Acciones del usuario" />}
        </div>
        {u.esDuena && soyLaDuena && <p className="text-[length:var(--pn-letra-s,0.75rem)] text-muted-foreground">Para transferir la propiedad, abre la ficha de quien la va a recibir.</p>}
      </Bloque>

      {u.daClases && u.id !== 'duena' && (
        <Bloque titulo="Como instructor" frase="Horario, tarifa, ausencias y clases.">
          <div className={cn(TARJETA, 'flex items-center justify-between gap-3 p-4 text-[length:var(--pn-letra,0.8125rem)]')}>
            <span className="text-muted-foreground">Se gestiona en Equipo.</span>
            <Link href="/equipo" className={BOTON_SUAVE}>Abrir Equipo</Link>
          </div>
        </Bloque>
      )}

      {datos.yo.rol === 'PROPIETARIO' && (
        <Bloque titulo="Actividad reciente" accion={<Link href="/configuracion/usuarios/actividad" className={BOTON_SUAVE}>Ver toda la actividad</Link>}>
          <TablaActividad key={version} usuario={u.id} filas={8} />
        </Bloque>
      )}

      {dialogo === 'rol' && <CambiarRolDialog usuario={u} miRol={datos.yo.rol} onCerrar={cerrar} onHecho={hecho} />}
      {dialogo === 'datos' && <EditarDatosDialog usuario={u} onCerrar={cerrar} onHecho={hecho} />}
      {dialogo === 'propiedad' && (
        <TransferirDialog
          usuario={u}
          estudio={datos.estudio.nombre}
          otrosPropietarios={datos.usuarios.filter(x => x.rol === 'PROPIETARIO' && !x.esDuena && x.id !== u.id && x.estado === 'ACTIVO').map(x => x.nombre)}
          onCerrar={cerrar}
          onHecho={hecho}
        />
      )}
      <ConfirmDialog
        open={dialogo === 'reactivar'}
        onOpenChange={o => !o && cerrar()}
        titulo={`¿Reactivar a ${u.nombre}?`}
        descripcion={`Vuelve a tu equipo con el rol que tenía (${ETIQUETA_ROL[u.rol].label})${u.accesoBloqueado ? '. Se le quitó el acceso aparte: seguirá sin entrar hasta que se lo devuelvas, y puede que tengas que invitarla de nuevo.' : ' y, si tenía cuenta, puede volver a entrar con ella. Puedes cambiarle el rol o quitarle el acceso después.'}`}
        textoConfirmar="Reactivar"
        onConfirm={() => void reactivar()}
      />
      <ConfirmDialog
        open={dialogo === 'quitar'}
        onOpenChange={o => !o && cerrar()}
        titulo={`¿Quitar el acceso a ${u.nombre}?`}
        descripcion="Deja de poder entrar en el panel y en la app del estudio como equipo. Su ficha, sus clases y su historial siguen. Puedes devolvérselo cuando quieras."
        textoConfirmar="Quitar acceso"
        destructivo
        onConfirm={() => void cambiarAcceso('quitar')}
      />
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </PaginaUsuarios>
  );
}
