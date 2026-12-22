'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, CalendarCheck, ChevronRight, CircleHelp, CircleUser, CreditCard, LogOut, Settings, Ticket, UserPlus, Trash2 } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { salirDeLaCuenta } from '@/lib/app-nativa/salir-cuenta';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';

export default function CuentaGlobalPagina() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const flecha = <ChevronRight size={18} aria-hidden />;
  // Lo de cada estudio (bonos, pagos, amigas) abre en el último que usó.
  const lista = cuenta && cuenta !== 'error' ? cuenta.estudios : [];
  const [ultimo, setUltimo] = useState<string | null>(null);
  useEffect(() => {
    try { setUltimo(localStorage.getItem(CLAVE_ULTIMO_ESTUDIO)); } catch { /* modo privado */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  const slug = (lista.find((e) => e.slug === ultimo) ?? lista[0])?.slug;
  const base = slug ? `/portal/${encodeURIComponent(slug)}` : null;
  return (
    <Marco titulo="Cuenta" ocultarTitulo activa="cuenta" estado={estado} reintentar={reintentar}>
      {cuenta && cuenta !== 'error' && (
        <>
          <div className="gl-ficha">
            <span className="gl-ficha-quien">
              <i aria-hidden>{(cuenta.nombreCompleto ?? cuenta.email).charAt(0).toUpperCase()}</i>
              <span><b>{cuenta.nombreCompleto ?? 'Tu cuenta'}</b><small>{cuenta.email}</small></span>
            </span>
            <small><Building2 size={16} aria-hidden />{cuenta.estudios.length === 1 ? '1 estudio' : `${cuenta.estudios.length} estudios`}</small>
            <small><CalendarCheck size={16} aria-hidden />{cuenta.proximas.length === 1 ? '1 clase reservada' : `${cuenta.proximas.length} clases reservadas`}</small>
          </div>

          <h2>Cuenta</h2>
          <div className="gl-grupo">
            <Link href="/app/cuenta/datos" className="gl-fila"><CircleUser size={20} aria-hidden /><span>Información personal</span>{flecha}</Link>
            {base && <Link href={`${base}/bonos`} className="gl-fila"><Ticket size={20} aria-hidden /><span>Mis membresías</span>{flecha}</Link>}
            {base && <Link href={`${base}/perfil/pago`} className="gl-fila"><CreditCard size={20} aria-hidden /><span>Métodos de pago</span>{flecha}</Link>}
          </div>

          <h2>Configuración</h2>
          <div className="gl-grupo">
            <Link href="/app/cuenta/asistencia" className="gl-fila"><CircleHelp size={20} aria-hidden /><span>Asistencia</span>{flecha}</Link>
            <Link href="/app/cuenta/configuracion" className="gl-fila"><Settings size={20} aria-hidden /><span>Configuración de la aplicación</span>{flecha}</Link>
            {cuenta.propias.length > 0 && <Link href="/app/gestion" className="gl-fila"><Building2 size={20} aria-hidden /><span>Administrar mi estudio</span>{flecha}</Link>}
            <Link href="/app/cuenta/borrar" className="gl-fila"><Trash2 size={20} aria-hidden /><span>Borrar mi cuenta</span>{flecha}</Link>
          </div>

          {base && (
            <>
              <h2>Recomienda y gana</h2>
              <div className="gl-grupo">
                <Link href={`${base}/amigas`} className="gl-fila"><UserPlus size={20} aria-hidden /><span>Tus amigas</span>{flecha}</Link>
              </div>
            </>
          )}
          <button type="button" className="gl-salir" onClick={() => void salirDeLaCuenta()}>Cerrar sesión <LogOut size={16} aria-hidden /></button>
          <p className="gl-legales"><Link href="/privacidad" target="_blank">Política de privacidad</Link> · <Link href="/terminos" target="_blank">Condiciones</Link></p>

        </>
      )}
    </Marco>
  );
}
