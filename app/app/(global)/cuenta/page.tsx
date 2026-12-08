'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Marco } from '@/components/app-global/Marco';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { borrarCuentaTentare } from '@/lib/student/cuenta';
import { PALABRA_BORRAR_CUENTA, confirmaBorrarCuenta } from '@/lib/cuenta/borrar-cuenta';
import { CLAVE_ULTIMO_ESTUDIO } from '@/lib/app-nativa/mis-estudios';

const ENLACES: [string, string][] = [['/soporte', 'Ayuda'], ['/privacidad', 'Política de privacidad'], ['/terminos', 'Condiciones']];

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
  return (
    <Marco titulo="Cuenta" activa="cuenta" estado={estado} reintentar={reintentar}>
      {cuenta && cuenta !== 'error' && (
        <>
          <p><b>{cuenta.nombre ?? 'Tu cuenta'}</b><small>{cuenta.email}</small></p>

          {cuenta.propias.length > 0 && (
            <>
              <h2>Tu estudio</h2>
              <Link href="/app/gestion" className="gl-fila"><span>Administrar mi estudio</span>{flecha}</Link>
            </>
          )}

          <h2>Ayuda</h2>
          {ENLACES.map(([href, texto]) => (
            <Link key={href} href={href} target="_blank" className="gl-fila"><span>{texto}</span>{flecha}</Link>
          ))}
          <button type="button" className="gl-fila" onClick={() => void salir()}><span>Cerrar sesión</span></button>

          {borrando ? (
            <div className="gl-borrar">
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
            <button type="button" className="gl-enlace gl-suave" onClick={() => setBorrando(true)}>Borrar mi cuenta</button>
          )}
        </>
      )}
    </Marco>
  );
}
