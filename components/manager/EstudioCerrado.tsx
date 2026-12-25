'use client';

// Un estudio con el acceso cerrado por no pagar. Lo normal es lo mismo que en el panel: ir directamente a donde se
// reactiva. Dos casos se quedan aquí:
// - Quien lleva más de un estudio: puede seguir en otro. Si se fuera directamente, no tendría cómo cambiar.
// - La app de iOS: Apple no deja enseñar ni ofrecer la compra, así que solo se dice que está cerrado.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { useManager } from './contexto';
import { useSedes } from './use-sedes';

export const AJUSTES_MANAGER = '/manager/ajustes';

export function EstudioCerrado({ destino }: { destino: string }) {
  const { sesion, salir } = useManager();
  const enApp = useAppManager();
  const { sedes, lectura, cambiando, error, elegir } = useSedes();
  const [saliendo, setSaliendo] = useState(false);
  const otras = sedes.filter((s) => s.id !== sesion.studioId);
  // Sin haber podido leer sus estudios no se le manda fuera: puede tener otro abierto.
  const directo = !enApp && lectura === 'ok' && otras.length === 0;

  useEffect(() => { if (directo) window.location.replace(destino); }, [directo, destino]);

  if (!enApp && (lectura === 'leyendo' || directo)) return <main className="gm-arranque" aria-busy="true" />;
  const propietaria = sesion.rol === 'PROPIETARIO';
  return (
    <main className="gm-arranque">
      <div className="gm-vacio">
        <h1 className="gm-vacio-titulo">{sesion.estudio || 'Este estudio'} está cerrado en Tentare</h1>
        <p className="gm-vacio-texto">
          {propietaria ? 'No se ha borrado nada: tus datos siguen guardados.' : 'Lo puede volver a abrir quien lleva el estudio.'}
        </p>
        {!enApp && <a href={destino} className="gm-boton">{propietaria ? 'Volver a abrirlo' : 'Ver por qué'}</a>}
        {otras.length > 0 && (
          <ul className="gm-cerrado-otros" aria-label="Tus otros estudios">
            {otras.map((s) => (
              <li key={s.id}>
                <button type="button" className="gm-boton-secundario" aria-busy={cambiando === s.id || undefined} disabled={cambiando != null} onClick={() => void elegir(s)}>
                  Ir a {s.nombre}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="gm-nota" data-error>{error}</p>}
        {enApp && <Link href={AJUSTES_MANAGER} className="gm-enlace">Ajustes</Link>}
        <button type="button" className="gm-enlace" disabled={saliendo} onClick={() => { setSaliendo(true); void salir().finally(() => setSaliendo(false)); }}>Entrar con otra cuenta</button>
      </div>
    </main>
  );
}
