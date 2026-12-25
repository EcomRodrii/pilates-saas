'use client';

import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { Bloque, BOTON_PRINCIPAL, Cargando, CAMPO, PaginaUsuarios, TARJETA } from '@/components/usuarios/piezas';
import { pedirUsuarios, useUsuarios } from '@/components/usuarios/use-usuarios';
import { AvisoRegistroDeCambios } from '@/components/equipo/aviso-registro-de-cambios';
import { seAnotanSusCambios } from '@/lib/auditoria/aviso-equipo';
import { ETIQUETA_ROL, puedeActivarAccesoDelRol, rolesQuePuedeAsignar } from '@/lib/permisos-reglas';
import { DESCRIPCION_ROL, ROLES_EN_ORDEN } from '@/lib/usuarios/roles';
import { invitarAlEquipo } from '@/lib/api-client';
import { ERROR_RED } from '@/lib/errores';
import { fichaConEseCorreo } from '@/lib/equipo';
import type { Rol } from '@/lib/types';
import { cn, uid } from '@/lib/utils';

const TEXTO = 'text-[length:var(--pn-letra,0.8125rem)] text-muted-foreground';
const COLOR_INICIAL = '#6366f1';

export default function NuevoUsuarioPage() {
  const router = useRouter();
  const id = useId();
  const { datos } = useUsuarios();
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol | null>(null);
  const [invitar, setInvitar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La ficha ya se creó pero la invitación falló: no se vuelve a crear.
  const [creada, setCreada] = useState<string | null>(null);

  if (!datos) return <Cargando />;
  const roles = ROLES_EN_ORDEN.filter(r => rolesQuePuedeAsignar(datos.yo.rol).includes(r));
  const puedeInvitar = rol !== null && puedeActivarAccesoDelRol(datos.yo.rol, rol);
  const completo = nombre.trim() !== '' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && rol !== null;

  // Con el correo de alguien que está de baja no se crea otra ficha: se reactiva la suya.
  const conEseCorreo = creada ? null : fichaConEseCorreo(datos.usuarios, email);
  const deBaja = conEseCorreo?.estado === 'DE_BAJA' ? conEseCorreo : null;

  async function enviar() {
    if (!completo) return;
    setGuardando(true);
    setError(null);
    let ficha = creada;
    if (!ficha && deBaja) {
      // Con el rol elegido ahora: no se le devuelve el que tuviera antes.
      // Una ficha que fue de recepción nace sin dar clases: como instructor tiene que darlas.
      // El nombre se queda como estaba: el historial es de esa persona.
      const changes = { activo: true, rol, ...(rol === 'INSTRUCTOR' ? { daClases: true } : {}) };
      const r = await pedirUsuarios('/api/equipo', { method: 'PATCH', body: { id: deBaja.id, changes } });
      if (!r.ok) { setGuardando(false); setError(r.error); return; }
      // Con cuenta, o con el acceso quitado, no hay invitación que mandar: se sigue en su ficha.
      if (deBaja.conCuenta || deBaja.accesoBloqueado) { router.push(`/configuracion/usuarios/${deBaja.id}`); return; }
      ficha = deBaja.id;
      setCreada(deBaja.id);
    } else if (!ficha) {
      const nueva = `ins-${uid()}`;
      const r = await pedirUsuarios('/api/equipo', {
        method: 'POST',
        body: { id: nueva, nombre: nombre.trim(), email: email.trim(), rol, color: COLOR_INICIAL, daClases: rol === 'INSTRUCTOR' },
      });
      if (!r.ok) { setGuardando(false); setError(r.error); return; }
      ficha = nueva;
      setCreada(nueva);
    }
    if (invitar && puedeInvitar) {
      const res = await invitarAlEquipo(ficha).catch(() => ({ error: ERROR_RED }));
      if (!('ok' in res)) {
        setGuardando(false);
        setError(`El usuario está creado, pero la invitación no ha salido: ${res.error}`);
        return;
      }
    }
    router.push(`/configuracion/usuarios/${ficha}`);
  }

  return (
    <PaginaUsuarios titulo="Agregar usuarios" migas={[{ nombre: 'Usuarios', href: '/configuracion/usuarios' }]}>
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); void enviar(); }}>
        <Bloque titulo="Información del usuario">
          <div className={cn(TARJETA, 'space-y-3 p-4')}>
            <div>
              <label htmlFor={`${id}-nombre`} className={TEXTO}>Nombre</label>
              <input id={`${id}-nombre`} className={CAMPO} value={nombre} disabled={creada !== null} onChange={e => setNombre(e.target.value)} />
            </div>
            <div>
              <label htmlFor={`${id}-email`} className={TEXTO}>Correo electrónico</label>
              <input id={`${id}-email`} type="email" className={CAMPO} value={email} disabled={creada !== null} onChange={e => setEmail(e.target.value)} />
            </div>
          </div>
        </Bloque>

        <Bloque titulo="Roles" frase="El rol decide qué puede ver y hacer.">
          <div role="radiogroup" aria-label="Rol" className={TARJETA}>
            {roles.map(r => (
              <label key={r} className="flex cursor-pointer items-start gap-3 border-b border-border px-4 py-3 last:border-0 hover:bg-muted/50">
                <input type="radio" name="rol" className="mt-0.5 accent-[var(--pn-boton,#101010)]" checked={rol === r} disabled={creada !== null} onChange={() => setRol(r)} />
                <span>
                  <span className="block text-[length:var(--pn-letra,0.8125rem)] font-medium text-foreground">{ETIQUETA_ROL[r].label}</span>
                  <span className={cn('block', TEXTO)}>{DESCRIPCION_ROL[r]}</span>
                </span>
              </label>
            ))}
          </div>
          {rol && seAnotanSusCambios(rol) && <AvisoRegistroDeCambios variante="alta" />}
        </Bloque>

        {/* Con cuenta, o con el acceso quitado, reactivar no manda invitación: no se ofrece. */}
        {!(deBaja && (deBaja.conCuenta || deBaja.accesoBloqueado)) && (
          <div className={cn(TARJETA, 'p-4')}>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 rounded accent-[var(--pn-boton,#101010)]" checked={invitar && (rol === null || puedeInvitar)} disabled={rol !== null && !puedeInvitar} onChange={e => setInvitar(e.target.checked)} />
              <span>
                <span className="block text-[length:var(--pn-letra,0.8125rem)] font-medium text-foreground">Enviarle ahora el correo de invitación</span>
                <span className={cn('block', TEXTO)}>
                  {rol !== null && !puedeInvitar ? 'A este rol lo invita el propietario.' : 'Si no, podrás enviarlo después desde su ficha.'}
                </span>
              </span>
            </label>
          </div>
        )}

        {deBaja && (
          <p className={cn(TARJETA, 'p-4', TEXTO)} data-testid="ficha-de-baja">
            {deBaja.nombre} ya tiene ficha con ese correo y está de baja. Si es la misma persona, reactívala: {deBaja.accesoBloqueado
              ? 'conserva su nombre, sus clases y su historial. Se le quitó el acceso aparte: seguirá sin entrar hasta que se lo devuelvas, y puede que tengas que invitarla de nuevo.'
              : 'conserva su nombre, sus clases, su historial y, si la tenía, su cuenta.'} Si es otra persona, usa otro correo.
          </p>
        )}

        {error && <p role="alert" className="text-[length:var(--pn-letra,0.8125rem)] text-destructive">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" className={BOTON_PRINCIPAL} disabled={!completo || guardando}>
            {guardando ? 'Guardando…' : creada ? 'Reintentar invitación' : deBaja ? 'Reactivar su ficha' : 'Agregar'}
          </button>
        </div>
      </form>
    </PaginaUsuarios>
  );
}
