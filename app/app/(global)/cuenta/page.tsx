'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, CalendarCheck, ChevronRight, CircleHelp, CircleUser, CreditCard, LogOut, Settings, Ticket, UserPlus } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { borrarCuentaTentare } from '@/lib/student/cuenta';
import { PALABRA_BORRAR_CUENTA, confirmaBorrarCuenta } from '@/lib/cuenta/borrar-cuenta';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';


async function salir() {
  await supabasePortal.auth.signOut({ scope: 'local' });
  try { localStorage.removeItem(CLAVE_ULTIMO_ESTUDIO); } catch { /* modo privado */ }
  // Recarga completa: no queda en memoria nada de la cuenta.
  window.location.replace('/app');
}

export default function CuentaGlobalPagina() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const [borrando, setBorrando] = useState(false);
  const [palabra, setPalabra] = useState('');
  const [error, setError] = useState('');
  const [enCurso, setEnCurso] = useState(false);

  const borrar = async () => {
    if (!confirmaBorrarCuenta(palabra) || enCurso) return;
    setEnCurso(true); setError('');
    const r = await borrarCuentaTentare(palabra);
    setEnCurso(false);
    if (!r.ok) { setError(r.error); return; }
    await salir();
  };

  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  const flecha = <ChevronRight size={18} aria-hidden />;
  // Lo de cada estudio (bonos, pagos, amigas) abre en el último que usó.
  const lista = cuenta && cuenta !== 'error' ? cuenta.estudios : [];
  const [ultimo, setUltimo] = useState<string | null>(null);
  useEffect(() => {
    try { setUltimo(localStorage.getItem(CLAVE_ULTIMO_ESTUDIO)); } catch { /* modo privado */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  // Desde Asistencia se llega con `#borrar-cuenta`: el botón se pinta al cargar la cuenta, después que el ancla.
  useEffect(() => {
    if (estado === 'listo' && window.location.hash === '#borrar-cuenta') document.getElementById('borrar-cuenta')?.scrollIntoView({ block: 'center' });
  }, [estado]);
  // La confirmación se abre al final de la pantalla: sin esto queda tapada por la barra de abajo.
  useEffect(() => {
    if (borrando) document.getElementById('borrar-cuenta')?.scrollIntoView({ block: 'center' });
  }, [borrando]);
  const slug = (lista.find((e) => e.slug === ultimo) ?? lista[0])?.slug;
  const base = slug ? `/portal/${encodeURIComponent(slug)}` : null;
  return (
    <Marco titulo="Cuenta" ocultarTitulo activa="cuenta" estado={estado} reintentar={reintentar}>
      {cuenta && cuenta !== 'error' && (
        <>
          <div className="gl-ficha">
            <span className="gl-ficha-quien">
              <i aria-hidden>{(cuenta.nombre ?? cuenta.email).charAt(0).toUpperCase()}</i>
              <span><b>{cuenta.nombre ?? 'Tu cuenta'}</b><small>{cuenta.email}</small></span>
            </span>
            <small><Building2 size={16} aria-hidden />{cuenta.estudios.length === 1 ? '1 estudio' : `${cuenta.estudios.length} estudios`}</small>
            <small><CalendarCheck size={16} aria-hidden />{cuenta.proximas.length === 1 ? '1 clase reservada' : `${cuenta.proximas.length} clases reservadas`}</small>
          </div>

          <h2>Cuenta</h2>
          <div className="gl-grupo">
            <Link href="/app/cuenta/datos" className="gl-fila"><CircleUser size={20} aria-hidden /><span>Información personal</span>{flecha}</Link>
            {base && <Link href={`${base}/bonos`} className="gl-fila"><Ticket size={20} aria-hidden /><span>Mis bonos y cuotas</span>{flecha}</Link>}
            {base && <Link href={`${base}/perfil/pago`} className="gl-fila"><CreditCard size={20} aria-hidden /><span>Métodos de pago</span>{flecha}</Link>}
          </div>

          <h2>Configuración</h2>
          <div className="gl-grupo">
            <Link href="/app/cuenta/asistencia" className="gl-fila"><CircleHelp size={20} aria-hidden /><span>Asistencia</span>{flecha}</Link>
            {base && <Link href={`${base}/perfil`} className="gl-fila"><Settings size={20} aria-hidden /><span>Configuración de la aplicación</span>{flecha}</Link>}
            {cuenta.propias.length > 0 && <Link href="/app/gestion" className="gl-fila"><Building2 size={20} aria-hidden /><span>Administrar mi estudio</span>{flecha}</Link>}
          </div>

          {base && (
            <>
              <h2>Recomienda y gana</h2>
              <div className="gl-grupo">
                <Link href={`${base}/amigas`} className="gl-fila"><UserPlus size={20} aria-hidden /><span>Tus amigas</span>{flecha}</Link>
              </div>
            </>
          )}
          <button type="button" className="gl-salir" onClick={() => void salir()}>Cerrar sesión <LogOut size={16} aria-hidden /></button>
          <p className="gl-legales"><Link href="/privacidad" target="_blank">Política de privacidad</Link> · <Link href="/terminos" target="_blank">Condiciones</Link></p>

          {borrando ? (
            <div className="gl-borrar" id="borrar-cuenta">
              <p><b>Borrar mi cuenta de Tentare</b></p>
              <p className="gl-suave">Se borra al momento y no se puede deshacer. Los estudios conservan tu ficha y lo que la ley les obliga a guardar.</p>
              <label className="gl-suave">Escribe {PALABRA_BORRAR_CUENTA} para confirmar
                <input value={palabra} onChange={(e) => setPalabra(e.target.value)} autoCapitalize="characters" />
              </label>
              {error && <p role="alert" className="gl-suave">{error}</p>}
              <button type="button" className="gl-boton" disabled={!confirmaBorrarCuenta(palabra) || enCurso} onClick={() => void borrar()}>
                {enCurso ? 'Borrando…' : 'Borrar mi cuenta'}
              </button>
              <button type="button" className="gl-enlace" onClick={() => { setBorrando(false); setPalabra(''); setError(''); }}>Cancelar</button>
            </div>
          ) : (
            <button type="button" id="borrar-cuenta" className="gl-enlace gl-suave" onClick={() => setBorrando(true)}>Borrar mi cuenta</button>
          )}
        </>
      )}
    </Marco>
  );
}
