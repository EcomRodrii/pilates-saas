'use client';

// «Borrar mi cuenta» (App Store 5.1.1(v)): se llega desde Cuenta, en Configuración. No se puede sin escribir la palabra.
import { useState } from 'react';
import { Marco } from '@/components/app-global/Marco';
import { PALABRA_BORRAR_CUENTA, confirmaBorrarCuenta } from '@/lib/cuenta/borrar-cuenta';
import { borrarCuentaTentare } from '@/lib/student/cuenta';
import { salirDeLaCuenta } from '@/lib/app-nativa/salir-cuenta';

export default function BorrarMiCuenta() {
  const [palabra, setPalabra] = useState('');
  const [error, setError] = useState('');
  const [enCurso, setEnCurso] = useState(false);

  const borrar = async () => {
    if (!confirmaBorrarCuenta(palabra) || enCurso) return;
    setEnCurso(true); setError('');
    const r = await borrarCuentaTentare(palabra);
    setEnCurso(false);
    if (!r.ok) { setError(r.error); return; }
    await salirDeLaCuenta();
  };

  return (
    <Marco titulo="Borrar mi cuenta" volver="/app/cuenta" activa="cuenta" estado="listo" reintentar={() => {}}>
      <div className="gl-borrar">
        <p>No se puede deshacer.</p>
        <label className="gl-suave">Escribe {PALABRA_BORRAR_CUENTA} para confirmar
          <input value={palabra} onChange={(e) => setPalabra(e.target.value)} autoCapitalize="characters" />
        </label>
        {error && <p role="alert" className="gl-suave">{error}</p>}
        <button type="button" className="gl-boton" disabled={!confirmaBorrarCuenta(palabra) || enCurso} onClick={() => void borrar()}>
          {enCurso ? 'Borrando…' : 'Borrar mi cuenta'}
        </button>
      </div>
    </Marco>
  );
}
