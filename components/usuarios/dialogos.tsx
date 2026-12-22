'use client';

import { useId, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { pedirUsuarios } from '@/components/usuarios/use-usuarios';
import { BOTON_PELIGRO, BOTON_PRINCIPAL, BOTON_SUAVE, CAMPO } from '@/components/usuarios/piezas';
import { AvisoRegistroDeCambios } from '@/components/equipo/aviso-registro-de-cambios';
import { seAnotanSusCambios } from '@/lib/auditoria/aviso-equipo';
import { ETIQUETA_ROL, puedeActivarAccesoDelRol, rolesQuePuedeAsignar } from '@/lib/permisos-reglas';
import { DESCRIPCION_ROL, ROLES_EN_ORDEN } from '@/lib/usuarios/roles';
import type { Usuario } from '@/lib/usuarios/tipos';
import type { Rol } from '@/lib/types';
import { cn } from '@/lib/utils';

const TEXTO = 'text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground';

interface Comun { usuario: Usuario; onCerrar: () => void; onHecho: (mensaje: string) => void }

/** Marco común: título, formulario, error y botones. Envía una sola vez. */
function Formulario({ titulo, descripcion, boton, peligro, valido, enviar, onCerrar, children }: {
  titulo: string; descripcion?: string; boton: string; peligro?: boolean; valido: boolean;
  enviar: () => Promise<string | null>; onCerrar: () => void; children: ReactNode;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={o => !o && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descripcion && <DialogDescription>{descripcion}</DialogDescription>}
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={async e => {
            e.preventDefault();
            if (!valido || enviando) return;
            setEnviando(true);
            setError(null);
            const fallo = await enviar();
            setEnviando(false);
            setError(fallo);
          }}
        >
          {children}
          {error && <p role="alert" className="text-[length:var(--pn-letra,0.8125rem)] text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCerrar} className={BOTON_SUAVE}>Volver</button>
            <button type="submit" disabled={!valido || enviando} className={peligro ? BOTON_PELIGRO : BOTON_PRINCIPAL}>{enviando ? 'Guardando…' : boton}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CambiarRolDialog({ usuario, miRol, onCerrar, onHecho }: Comun & { miRol: Rol }) {
  const [rol, setRol] = useState<Rol>(usuario.rol);
  // Con la cuenta ya creada, cambiar el rol activa ese acceso ahora mismo.
  const conCuenta = usuario.estado === 'ACTIVO';
  const roles = ROLES_EN_ORDEN.filter(r => rolesQuePuedeAsignar(miRol).includes(r) && (!conCuenta || puedeActivarAccesoDelRol(miRol, r)));
  return (
    <Formulario
      titulo={`Rol de ${usuario.nombre}`} boton="Guardar" valido={rol !== usuario.rol} onCerrar={onCerrar}
      enviar={async () => {
        const r = await pedirUsuarios('/api/equipo', { method: 'PATCH', body: { id: usuario.id, changes: { rol } } });
        if (!r.ok) return r.error;
        onHecho('Rol cambiado');
        return null;
      }}
    >
      <div role="radiogroup" aria-label="Rol">
        {roles.map(r => (
          <label key={r} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
            <input type="radio" name="rol" className="mt-0.5 accent-[var(--pn-boton,#101010)]" checked={rol === r} onChange={() => setRol(r)} />
            <span>
              <span className="block text-[length:var(--pn-letra,0.8125rem)] font-medium text-foreground">{ETIQUETA_ROL[r].label}</span>
              <span className={cn('block', TEXTO)}>{DESCRIPCION_ROL[r]}</span>
            </span>
          </label>
        ))}
      </div>
      {seAnotanSusCambios(rol) && <AvisoRegistroDeCambios variante="alta" />}
    </Formulario>
  );
}

export function EditarDatosDialog({ usuario, onCerrar, onHecho }: Comun) {
  const id = useId();
  const [nombre, setNombre] = useState(usuario.nombre);
  const [email, setEmail] = useState(usuario.email ?? '');
  const [telefono, setTelefono] = useState(usuario.telefono ?? '');
  const cambiaCorreo = email.trim().toLowerCase() !== (usuario.email ?? '').trim().toLowerCase();
  return (
    <Formulario
      titulo="Editar datos" boton="Guardar" valido={nombre.trim() !== ''} onCerrar={onCerrar}
      enviar={async () => {
        const changes = {
          nombre: nombre.trim(), telefono: telefono.trim(),
          // Sin cambio de correo no se manda: tocarlo reinicia el acceso.
          ...(cambiaCorreo ? { email: email.trim() } : {}),
        };
        const r = await pedirUsuarios<{ accesoReiniciado?: boolean }>('/api/equipo', { method: 'PATCH', body: { id: usuario.id, changes } });
        if (!r.ok) return r.error;
        onHecho(r.datos.accesoReiniciado ? 'Guardado. Envíale una invitación al correo nuevo.' : 'Guardado');
        return null;
      }}
    >
      {([['nombre', 'Nombre', nombre, setNombre, 'text'], ['email', 'Correo electrónico', email, setEmail, 'email'], ['tel', 'Teléfono', telefono, setTelefono, 'tel']] as const).map(([clave, etiqueta, valor, poner, tipo]) => (
        <div key={clave}>
          <label htmlFor={`${id}-${clave}`} className={TEXTO}>{etiqueta}</label>
          <input id={`${id}-${clave}`} type={tipo} className={CAMPO} value={valor} onChange={e => poner(e.target.value)} />
        </div>
      ))}
      {cambiaCorreo && usuario.estado === 'ACTIVO' && (
        <p className={TEXTO}>Al cambiar el correo deja de poder entrar con el anterior: tendrá que aceptar una invitación nueva.</p>
      )}
    </Formulario>
  );
}

/** Transferir la propiedad. La pantalla de referencia no está capturada: esto es diseño propio. */
export function TransferirDialog({ usuario, estudio, otrosPropietarios, onCerrar, onHecho }: Comun & { estudio: string; otrosPropietarios: string[] }) {
  const id = useId();
  const [nombre, setNombre] = useState('');
  return (
    <Formulario
      titulo={`Transferir la propiedad a ${usuario.nombre}`}
      descripcion="No se puede deshacer desde aquí: solo la nueva cuenta propietaria podrá devolvértela."
      boton="Transferir" peligro valido={nombre.trim() === estudio.trim()} onCerrar={onCerrar}
      enviar={async () => {
        const r = await pedirUsuarios('/api/usuarios/propiedad', { method: 'POST', body: { instructorId: usuario.id, confirmacion: nombre } });
        if (!r.ok) return r.error;
        // Mi rol ha cambiado: se recarga todo para que el panel no enseñe permisos que ya no tengo.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa a propósito
        window.location.assign('/configuracion/usuarios');
        onHecho('Propiedad transferida');
        return null;
      }}
    >
      <ul className={cn('list-disc space-y-1 pl-5', TEXTO)}>
        <li>{usuario.nombre} pasa a ser Propietario, con los cobros, los informes y la suscripción de Tentare.</li>
        <li>Tú pasas a ser {ETIQUETA_ROL.MANAGER.label}.</li>
        <li>Se anulan las claves de API y las aplicaciones que conectaste con tu cuenta.</li>
        <li>El correo de facturación de la suscripción no cambia solo: revísalo en Suscripción.</li>
        {otrosPropietarios.length > 0 && <li>Siguen con permisos de Propietario: {otrosPropietarios.join(', ')}.</li>}
      </ul>
      <div>
        <label htmlFor={`${id}-estudio`} className={TEXTO}>Escribe <strong className="text-foreground">{estudio}</strong> para confirmar</label>
        <input id={`${id}-estudio`} className={CAMPO} value={nombre} autoComplete="off" onChange={e => setNombre(e.target.value)} />
      </div>
    </Formulario>
  );
}
