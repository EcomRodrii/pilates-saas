'use client';

import { useEffect, useState } from 'react';
import { useManager } from './contexto';
import { Vacio } from './piezas';
import { ErrorGestion } from '@/lib/gestion/cliente';

/** Lee del servidor y repite al pulsar «Reintentar». Una respuesta atrasada no pisa a la nueva. */
export function useServidor<T>(cargar: () => Promise<T>) {
  const { alCaducar } = useManager();
  const [estado, setEstado] = useState<{ de: () => Promise<T>; datos?: T; error?: 'sin-red' | 'servidor' } | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    cargar().then(
      (datos) => { if (vivo) setEstado({ de: cargar, datos }); },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setEstado({ de: cargar, error: e instanceof ErrorGestion && e.tipo === 'sin-red' ? 'sin-red' : 'servidor' });
      },
    );
    return () => { vivo = false; };
  }, [cargar, vuelta, alCaducar]);
  return { datos: estado?.datos, error: estado?.de === cargar ? estado.error : undefined, reintentar: () => { setEstado(null); setVuelta((v) => v + 1); } };
}

export function Fallo({ error, reintentar }: { error: 'sin-red' | 'servidor'; reintentar: () => void }) {
  return (
    <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargarlo'}>
      <button type="button" className="gm-boton" onClick={reintentar}>Reintentar</button>
    </Vacio>
  );
}
